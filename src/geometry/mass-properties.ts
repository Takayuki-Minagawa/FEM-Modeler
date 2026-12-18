import type { GeometryBody, GeometryEdge, GeometryVertex, Material, ProjectIR, Section } from '@/core/ir/types';
import { parseNativeShapeMetadata } from '@/core/ir/schema/shapes';
import { groupByBodyId } from './editing';

export type MassPropertiesInput = Pick<
  ProjectIR,
  'geometry' | 'materials' | 'material_assignments' | 'sections' | 'section_assignments' | 'named_selections'
>;

export interface BodyMassProperties {
  /** Total solid or member volume in canonical SI (m³), or null when unavailable/incomplete/ambiguous. */
  volume: number | null;
  /** External surface area in canonical SI (m²) for native solids, or null for 1D/imported bodies. */
  surfaceArea: number | null;
  /** Total centerline length in canonical SI (m) for 1D beam regions, or null for solids. */
  totalLength: number | null;
  /** Estimated mass in canonical SI (kg) from assigned material density, or null when unavailable/incomplete/ambiguous. */
  mass: number | null;
  /** Names of active materials assigned to this body (or its beam edges). */
  assignedMaterials: string[];
  /** Names of active sections assigned to this body (or its beam edges). */
  assignedSections: string[];
}

interface MaterialBinding {
  material: Material;
  overrideAllowed: boolean;
}

export interface MassPropertiesIndex {
  materialsById: Map<string, Material>;
  bodyMaterials: Map<string, MaterialBinding[]>;
  edgeMaterials: Map<string, MaterialBinding[]>;
  bodySections: Map<string, Section[]>;
  edgeSections: Map<string, Section[]>;
  edgesByBody: Map<string, GeometryEdge[]>;
  verticesByBody: Map<string, Map<string, GeometryVertex>>;
}

function pushBucket<T>(map: Map<string, T[]>, key: string, value: T) {
  const bucket = map.get(key);
  if (bucket) bucket.push(value);
  else map.set(key, [value]);
}

/**
 * Pre-index active material/section assignments and topology once per model so
 * multi-body queries (such as BOM CSV export) run in O(B + M + S + A + E + V).
 */
export function createMassPropertiesIndex(ir: MassPropertiesInput): MassPropertiesIndex {
  const materialsById = new Map(ir.materials.map((m) => [m.id, m]));
  const sectionsById = new Map(ir.sections.map((s) => [s.id, s]));
  const activeSelectionsById = new Map(
    ir.named_selections.filter((s) => s.status === 'active').map((s) => [s.id, s]),
  );

  const bodyMaterials = new Map<string, MaterialBinding[]>();
  const edgeMaterials = new Map<string, MaterialBinding[]>();
  for (const assignment of ir.material_assignments) {
    const material = materialsById.get(assignment.material_id);
    const selection = activeSelectionsById.get(assignment.target_named_selection_id);
    if (!material || !selection) continue;
    const binding: MaterialBinding = { material, overrideAllowed: assignment.override_allowed };
    if (selection.entity_type === 'body') {
      for (const ref of selection.member_refs) pushBucket(bodyMaterials, ref, binding);
    } else if (selection.entity_type === 'edge') {
      for (const ref of selection.member_refs) pushBucket(edgeMaterials, ref, binding);
    }
  }

  const bodySections = new Map<string, Section[]>();
  const edgeSections = new Map<string, Section[]>();
  for (const assignment of ir.section_assignments) {
    const section = sectionsById.get(assignment.section_id);
    const selection = activeSelectionsById.get(assignment.target_named_selection_id);
    if (!section || !selection) continue;
    if (selection.entity_type === 'body') {
      for (const ref of selection.member_refs) pushBucket(bodySections, ref, section);
    } else if (selection.entity_type === 'edge') {
      for (const ref of selection.member_refs) pushBucket(edgeSections, ref, section);
    }
  }

  const edgesByBody = groupByBodyId(ir.geometry.edges);
  const verticesGrouped = groupByBodyId(ir.geometry.vertices);
  const verticesByBody = new Map<string, Map<string, GeometryVertex>>();
  for (const [bodyId, vertices] of verticesGrouped) {
    verticesByBody.set(bodyId, new Map(vertices.map((vertex) => [vertex.id, vertex])));
  }

  return {
    materialsById,
    bodyMaterials,
    edgeMaterials,
    bodySections,
    edgeSections,
    edgesByBody,
    verticesByBody,
  };
}

function ellipsePerimeter(a: number, b: number): number {
  if (Math.abs(a - b) <= 1e-12 * Math.max(a, b)) {
    return 2 * Math.PI * a;
  }
  // Ramanujan's second approximation (accurate to < 4e-4 across aspect ratios).
  const sum = a + b;
  const h = ((a - b) / sum) ** 2;
  return Math.PI * sum * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
}

function validPositiveFinite(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function resolveValidScales(body: GeometryBody): [number, number, number] | null {
  if (!body.transform.position.every(Number.isFinite) || !body.transform.rotation.every(Number.isFinite)) {
    return null;
  }
  const sx = Math.abs(body.transform.scale[0]);
  const sy = Math.abs(body.transform.scale[1]);
  const sz = Math.abs(body.transform.scale[2]);
  if (!validPositiveFinite(sx) || !validPositiveFinite(sy) || !validPositiveFinite(sz)) {
    return null;
  }
  return [sx, sy, sz];
}

function computeNativeSolidGeometry(
  body: GeometryBody,
  scales: [number, number, number],
): { volume: number; surfaceArea: number } | null {
  const [sx, sy, sz] = scales;

  let shape;
  try {
    shape = parseNativeShapeMetadata(body.metadata);
  } catch {
    return null;
  }

  let volume: number;
  let surfaceArea: number;

  switch (shape.shapeType) {
    case 'box': {
      const w = shape.width * sx;
      const h = shape.height * sy;
      const d = shape.depth * sz;
      volume = w * h * d;
      surfaceArea = 2 * (w * h + h * d + d * w);
      break;
    }
    case 'channel': {
      const l = shape.length * sx;
      const h = shape.height * sy;
      const d = shape.depth * sz;
      volume = l * h * d;
      surfaceArea = 2 * (l * h + h * d + d * l);
      break;
    }
    case 'plate': {
      const w = shape.width * sx;
      const t = shape.thickness * sy;
      const d = shape.depth * sz;
      volume = w * t * d;
      surfaceArea = 2 * (w * t + t * d + d * w);
      break;
    }
    case 'cylinder': {
      const rx = shape.radius * sx;
      const rz = shape.radius * sz;
      const h = shape.height * sy;
      const capArea = Math.PI * rx * rz;
      volume = capArea * h;
      surfaceArea = 2 * capArea + ellipsePerimeter(rx, rz) * h;
      break;
    }
    case 'pipe': {
      const rox = shape.outerRadius * sx;
      const roz = shape.outerRadius * sz;
      const rix = shape.innerRadius * sx;
      const riz = shape.innerRadius * sz;
      const l = shape.length * sy;
      const annulusArea = Math.PI * (rox * roz - rix * riz);
      volume = annulusArea * l;
      surfaceArea = 2 * annulusArea + (ellipsePerimeter(rox, roz) + ellipsePerimeter(rix, riz)) * l;
      break;
    }
    case 'plateWithHole': {
      const w = shape.width * sx;
      const t = shape.thickness * sy;
      const d = shape.depth * sz;
      const rhx = shape.holeRadius * sx;
      const rhz = shape.holeRadius * sz;
      const topArea = w * d - Math.PI * rhx * rhz;
      if (!(topArea > 0)) return null;
      volume = topArea * t;
      surfaceArea = 2 * topArea + (2 * (w + d) + ellipsePerimeter(rhx, rhz)) * t;
      break;
    }
    case 'lBracket': {
      const w = shape.width * sx;
      const h = shape.height * sy;
      const tx = shape.thickness * sx;
      const ty = shape.thickness * sy;
      const d = shape.depth * sz;
      const faceArea = w * ty + (h - ty) * tx;
      volume = faceArea * d;
      surfaceArea = 2 * faceArea + 2 * (w + h) * d;
      break;
    }
    case 'frame2d':
    case 'truss2d':
      return null;
  }

  if (!validPositiveFinite(volume) || !validPositiveFinite(surfaceArea)) {
    return null;
  }
  return { volume, surfaceArea };
}

function materialDensity(material: Material | undefined): number | null {
  const value = material?.parameter_set.density.value ?? null;
  return value !== null && validPositiveFinite(value) ? value : null;
}

function sectionArea(section: Section | undefined): number | null {
  const value = section?.area ?? null;
  return value !== null && validPositiveFinite(value) ? value : null;
}

function uniqueById<T extends { id: string }>(items: readonly T[]): T[] {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const item of items) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      unique.push(item);
    }
  }
  return unique;
}

function uniqueNames(items: ReadonlyArray<{ name: string }>): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const item of items) {
    if (!seen.has(item.name)) {
      seen.add(item.name);
      names.push(item.name);
    }
  }
  return names;
}

function resolveSectionBindings(bindings: readonly Section[]): { section: Section | undefined; ambiguous: boolean; all: Section[] } {
  const distinct = uniqueById(bindings);
  if (distinct.length > 1) {
    return { section: undefined, ambiguous: true, all: distinct };
  }
  return { section: distinct[0], ambiguous: false, all: distinct };
}

function resolveMaterialBindings(
  bindings: readonly MaterialBinding[],
  section: Section | undefined,
  materialsById: Map<string, Material>,
): { material: Material | undefined; ambiguous: boolean; all: Material[] } {
  const sectionMaterial = section?.material_id ? materialsById.get(section.material_id) : undefined;
  const distinctMaterials = uniqueById(bindings.map((b) => b.material));
  const all = uniqueById([...distinctMaterials, ...(sectionMaterial ? [sectionMaterial] : [])]);

  if (distinctMaterials.length > 1) {
    return { material: undefined, ambiguous: true, all };
  }
  if (distinctMaterials.length === 1) {
    const chosen = distinctMaterials[0];
    // Respect override_allowed === false when a section specifies a different material.
    const anyOverrideAllowed = bindings.some((b) => b.material.id === chosen.id && b.overrideAllowed);
    if (sectionMaterial && sectionMaterial.id !== chosen.id && !anyOverrideAllowed) {
      return { material: undefined, ambiguous: true, all };
    }
    return { material: chosen, ambiguous: false, all: [chosen] };
  }
  return { material: sectionMaterial, ambiguous: false, all: sectionMaterial ? [sectionMaterial] : [] };
}

/**
 * Compute geometric and mass properties for one body in canonical SI units
 * (m, m², m³, kg). Honors active material and section assignments at both
 * body level and (for 1D beam regions) edge level. Conflicting overlapping
 * assignments surface all assigned names while reporting null for the
 * ambiguous metric.
 */
export function computeBodyMassProperties(
  ir: MassPropertiesInput,
  body: GeometryBody,
  index: MassPropertiesIndex = createMassPropertiesIndex(ir),
): BodyMassProperties {
  const scales = resolveValidScales(body);
  const bodyMatBindings = index.bodyMaterials.get(body.id) ?? [];
  const bodySecBindings = index.bodySections.get(body.id) ?? [];

  if (body.category === 'beam_region') {
    const bodyEdges = index.edgesByBody.get(body.id) ?? [];
    const verticesById = index.verticesByBody.get(body.id) ?? new Map<string, GeometryVertex>();

    const usedMaterials: Material[] = [];
    const usedSections: Section[] = [];

    if (bodyEdges.length === 0) {
      const secResolved = resolveSectionBindings(bodySecBindings);
      const matResolved = resolveMaterialBindings(bodyMatBindings, secResolved.section, index.materialsById);
      return {
        volume: null,
        surfaceArea: null,
        totalLength: null,
        mass: null,
        assignedMaterials: uniqueNames(matResolved.all),
        assignedSections: uniqueNames(secResolved.all),
      };
    }

    let totalLength = 0;
    let totalVolume = 0;
    let totalMass = 0;
    let allEdgesValid = scales !== null;
    let allEdgesHaveSection = true;
    let allEdgesHaveDensity = true;

    for (const edge of bodyEdges) {
      const edgeSecList = [...(index.edgeSections.get(edge.id) ?? []), ...bodySecBindings];
      const secResolved = resolveSectionBindings(edgeSecList);
      usedSections.push(...secResolved.all);

      const edgeMatList = [...(index.edgeMaterials.get(edge.id) ?? []), ...bodyMatBindings];
      const matResolved = resolveMaterialBindings(edgeMatList, secResolved.section, index.materialsById);
      usedMaterials.push(...matResolved.all);

      if (!scales) {
        allEdgesValid = false;
        continue;
      }

      const start = verticesById.get(edge.vertex_ids[0]);
      const end = verticesById.get(edge.vertex_ids[1]);
      if (!start || !end) {
        allEdgesValid = false;
        continue;
      }
      // Compute length directly from scaled local deltas (rotation is orthogonal,
      // avoiding translation cancellation and per-edge matrix allocations).
      const len = Math.hypot(
        (end.position[0] - start.position[0]) * scales[0],
        (end.position[1] - start.position[1]) * scales[1],
        (end.position[2] - start.position[2]) * scales[2],
      );
      if (!validPositiveFinite(len)) {
        allEdgesValid = false;
        continue;
      }
      totalLength += len;

      const area = secResolved.ambiguous ? null : sectionArea(secResolved.section);
      if (area === null) {
        allEdgesHaveSection = false;
        allEdgesHaveDensity = false;
        continue;
      }
      const edgeVolume = len * area;
      totalVolume += edgeVolume;

      const density = matResolved.ambiguous ? null : materialDensity(matResolved.material);
      if (density === null) {
        allEdgesHaveDensity = false;
        continue;
      }
      totalMass += edgeVolume * density;
    }

    if (!allEdgesValid || !validPositiveFinite(totalLength)) {
      return {
        volume: null,
        surfaceArea: null,
        totalLength: null,
        mass: null,
        assignedMaterials: uniqueNames(usedMaterials),
        assignedSections: uniqueNames(usedSections),
      };
    }

    const volume = allEdgesHaveSection && validPositiveFinite(totalVolume) ? totalVolume : null;
    const mass = volume !== null && allEdgesHaveDensity && validPositiveFinite(totalMass) ? totalMass : null;

    return {
      volume,
      surfaceArea: null,
      totalLength,
      mass,
      assignedMaterials: uniqueNames(usedMaterials),
      assignedSections: uniqueNames(usedSections),
    };
  }

  // Solid / fluid_region / imported bodies
  const secResolved = resolveSectionBindings(bodySecBindings);
  const matResolved = resolveMaterialBindings(bodyMatBindings, secResolved.section, index.materialsById);
  const solid = scales ? computeNativeSolidGeometry(body, scales) : null;
  const density = matResolved.ambiguous ? null : materialDensity(matResolved.material);
  const volume = solid?.volume ?? null;
  const surfaceArea = solid?.surfaceArea ?? null;
  const rawMass = volume !== null && density !== null ? volume * density : null;
  const mass = rawMass !== null && validPositiveFinite(rawMass) ? rawMass : null;

  return {
    volume,
    surfaceArea,
    totalLength: null,
    mass,
    assignedMaterials: uniqueNames(matResolved.all),
    assignedSections: uniqueNames(secResolved.all),
  };
}
