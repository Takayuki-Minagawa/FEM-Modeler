import type { GeometryBody, Material, ProjectIR, Section } from '@/core/ir/types';
import { parseNativeShapeMetadata } from '@/core/ir/schema/shapes';
import { applyTransformToPoint } from './transforms';

export interface BodyMassProperties {
  /** Total solid or member volume in canonical SI (m³), or null when unavailable/incomplete. */
  volume: number | null;
  /** External surface area in canonical SI (m²) for native solids, or null for 1D/imported bodies. */
  surfaceArea: number | null;
  /** Total centerline length in canonical SI (m) for 1D beam regions, or null for solids. */
  totalLength: number | null;
  /** Estimated mass in canonical SI (kg) from assigned material density, or null when unavailable/incomplete. */
  mass: number | null;
  /** Names of active materials assigned to this body (or its beam edges). */
  assignedMaterials: string[];
  /** Names of active sections assigned to this body (or its beam edges). */
  assignedSections: string[];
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

function computeNativeSolidGeometry(
  body: GeometryBody,
): { volume: number; surfaceArea: number } | null {
  const [rawSx, rawSy, rawSz] = body.transform.scale;
  const sx = Math.abs(rawSx);
  const sy = Math.abs(rawSy);
  const sz = Math.abs(rawSz);
  if (!validPositiveFinite(sx) || !validPositiveFinite(sy) || !validPositiveFinite(sz)) {
    return null;
  }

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

/**
 * Compute geometric and mass properties for one body in canonical SI units
 * (m, m², m³, kg). Honors active material and section assignments at both
 * body level and (for 1D beam regions) edge level.
 */
export function computeBodyMassProperties(
  ir: Pick<ProjectIR, 'geometry' | 'materials' | 'material_assignments' | 'sections' | 'section_assignments' | 'named_selections'>,
  body: GeometryBody,
): BodyMassProperties {
  const materialsById = new Map(ir.materials.map((m) => [m.id, m]));
  const sectionsById = new Map(ir.sections.map((s) => [s.id, s]));
  const activeSelectionsById = new Map(
    ir.named_selections.filter((s) => s.status === 'active').map((s) => [s.id, s]),
  );

  // Resolve last matching active material/section assignment per target ref.
  let bodyMaterial: Material | undefined;
  const edgeMaterial = new Map<string, Material>();
  for (const assignment of ir.material_assignments) {
    const material = materialsById.get(assignment.material_id);
    const selection = activeSelectionsById.get(assignment.target_named_selection_id);
    if (!material || !selection) continue;
    if (selection.entity_type === 'body' && selection.member_refs.includes(body.id)) {
      bodyMaterial = material;
    } else if (selection.entity_type === 'edge') {
      for (const ref of selection.member_refs) {
        edgeMaterial.set(ref, material);
      }
    }
  }

  let bodySection: Section | undefined;
  const edgeSection = new Map<string, Section>();
  for (const assignment of ir.section_assignments) {
    const section = sectionsById.get(assignment.section_id);
    const selection = activeSelectionsById.get(assignment.target_named_selection_id);
    if (!section || !selection) continue;
    if (selection.entity_type === 'body' && selection.member_refs.includes(body.id)) {
      bodySection = section;
    } else if (selection.entity_type === 'edge') {
      for (const ref of selection.member_refs) {
        edgeSection.set(ref, section);
      }
    }
  }

  if (body.category === 'beam_region') {
    const bodyEdges = ir.geometry.edges.filter((edge) => edge.body_id === body.id);
    const verticesById = new Map(
      ir.geometry.vertices
        .filter((vertex) => vertex.body_id === body.id)
        .map((vertex) => [vertex.id, vertex]),
    );

    if (bodyEdges.length === 0) {
      return {
        volume: null,
        surfaceArea: null,
        totalLength: null,
        mass: null,
        assignedMaterials: bodyMaterial ? [bodyMaterial.name] : [],
        assignedSections: bodySection ? [bodySection.name] : [],
      };
    }

    let totalLength = 0;
    let totalVolume = 0;
    let totalMass = 0;
    let allEdgesValid = true;
    let allEdgesHaveSection = true;
    let allEdgesHaveDensity = true;
    const usedMaterials: Material[] = [];
    const usedSections: Section[] = [];

    for (const edge of bodyEdges) {
      const start = verticesById.get(edge.vertex_ids[0]);
      const end = verticesById.get(edge.vertex_ids[1]);
      if (!start || !end) {
        allEdgesValid = false;
        break;
      }
      const p1 = applyTransformToPoint(start.position, body.transform);
      const p2 = applyTransformToPoint(end.position, body.transform);
      const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]);
      if (!Number.isFinite(len) || len < 0) {
        allEdgesValid = false;
        break;
      }
      totalLength += len;

      const sec = edgeSection.get(edge.id) ?? bodySection;
      if (sec) usedSections.push(sec);
      const mat = edgeMaterial.get(edge.id)
        ?? bodyMaterial
        ?? (sec?.material_id ? materialsById.get(sec.material_id) : undefined);
      if (mat) usedMaterials.push(mat);

      const area = sectionArea(sec);
      if (area === null) {
        allEdgesHaveSection = false;
        allEdgesHaveDensity = false;
        continue;
      }
      const edgeVolume = len * area;
      totalVolume += edgeVolume;

      const density = materialDensity(mat);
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
  const solid = computeNativeSolidGeometry(body);
  const resolvedMaterial = bodyMaterial ?? (bodySection?.material_id ? materialsById.get(bodySection.material_id) : undefined);
  const density = materialDensity(resolvedMaterial);
  const volume = solid?.volume ?? null;
  const surfaceArea = solid?.surfaceArea ?? null;
  const rawMass = volume !== null && density !== null ? volume * density : null;
  const mass = rawMass !== null && validPositiveFinite(rawMass) ? rawMass : null;

  return {
    volume,
    surfaceArea,
    totalLength: null,
    mass,
    assignedMaterials: resolvedMaterial ? [resolvedMaterial.name] : [],
    assignedSections: bodySection ? [bodySection.name] : [],
  };
}
