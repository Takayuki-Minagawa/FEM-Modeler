import { describe, expect, it } from 'vitest';
import { createDefaultProject, createEmptyParameterSet } from '@/core/ir/defaults';
import { generateShape } from '@/geometry/primitives/generators';
import { computeBodyMassProperties } from '@/geometry/mass-properties';
import type { AnyShapeParams } from '@/geometry/primitives/types';
import type { Material, NamedSelection, ProjectIR, Section } from '@/core/ir/types';

function projectWithShape(
  params: AnyShapeParams,
  scale: [number, number, number] = [1, 1, 1],
  position: [number, number, number] = [0, 0, 0],
  rotation: [number, number, number] = [0, 0, 0],
) {
  const ir = createDefaultProject();
  const shape = generateShape(params, 'Part');
  shape.threeGeometry.dispose();
  shape.body.transform = { position: [...position], rotation: [...rotation], scale: [...scale] };
  ir.geometry.bodies.push(shape.body);
  ir.geometry.faces.push(...shape.faces);
  ir.geometry.edges.push(...shape.edges);
  ir.geometry.vertices.push(...shape.vertices);
  return { ir, body: shape.body, edges: shape.edges };
}

function addMaterial(ir: ProjectIR, id: string, name: string, density: number | null): Material {
  const parameter_set = createEmptyParameterSet();
  parameter_set.density = { value: density, status: density === null ? 'missing' : 'confirmed' };
  const material: Material = {
    id, name, class: 'elastic', physical_model: 'isotropic_linear',
    parameter_set, source: '', notes: '',
  };
  ir.materials.push(material);
  return material;
}

function addSection(ir: ProjectIR, id: string, name: string, area: number | null, materialId = ''): Section {
  const section: Section = {
    id, name, section_type: 'beam_rect', dimensions: {}, material_id: materialId,
    area, inertia_y: null, inertia_z: null, torsion_constant: null, thickness: null, metadata: {},
  };
  ir.sections.push(section);
  return section;
}

function addSelection(ir: ProjectIR, id: string, entityType: 'body' | 'edge', refs: string[], status: NamedSelection['status'] = 'active') {
  ir.named_selections.push({
    id, name: id, display_name: id, target_dimension: entityType === 'body' ? 3 : 1,
    entity_type: entityType, member_refs: refs, color: '#fff', description: '',
    created_by: 'user', status, usages: [],
  });
}

describe('computeBodyMassProperties', () => {
  it('computes exact volume and surface area across all 7 native solid shapes including negative scales', () => {
    const cases: Array<{ params: AnyShapeParams; scale?: [number, number, number]; volume: number; area: number }> = [
      { params: { shapeType: 'box', width: 2, height: 3, depth: 4 }, scale: [2, -1, 0.5], volume: 24, area: 52 },
      { params: { shapeType: 'channel', length: 6, height: 1, depth: 2 }, scale: [-1, 1, 1], volume: 12, area: 40 },
      { params: { shapeType: 'plate', width: 4, depth: 3, thickness: 0.5 }, scale: [1, -1, 1], volume: 6, area: 31 },
      {
        params: { shapeType: 'cylinder', radius: 1, height: 3, segments: 32 },
        scale: [-1, -1, 1],
        volume: Math.PI * 3,
        area: 2 * Math.PI + 6 * Math.PI,
      },
      {
        params: { shapeType: 'pipe', outerRadius: 2, innerRadius: 1, length: 5, segments: 32 },
        scale: [-1, 1, -1],
        volume: Math.PI * 3 * 5,
        area: 2 * Math.PI * 3 + 2 * Math.PI * (2 + 1) * 5,
      },
      {
        params: { shapeType: 'plateWithHole', width: 4, depth: 3, thickness: 0.2, holeRadius: 0.5 },
        scale: [-1, 1, 1],
        volume: (12 - Math.PI * 0.25) * 0.2,
        area: 2 * (12 - Math.PI * 0.25) + (2 * 7 + Math.PI) * 0.2,
      },
      {
        params: { shapeType: 'lBracket', width: 2, height: 3, thickness: 0.5, depth: 4 },
        scale: [-1, 1, -1],
        volume: (2 * 0.5 + 2.5 * 0.5) * 4,
        area: 2 * (2 * 0.5 + 2.5 * 0.5) + 2 * (2 + 3) * 4,
      },
    ];

    for (const c of cases) {
      const { ir, body } = projectWithShape(c.params, c.scale);
      const props = computeBodyMassProperties(ir, body);
      expect(props.volume).toBeCloseTo(c.volume, 10);
      expect(props.surfaceArea).toBeCloseTo(c.area, 10);
      expect(props.totalLength).toBeNull();
      expect(props.mass).toBeNull();
    }
  });

  it('handles non-uniform elliptical radial scaling for cylinder volume (exact) and lateral area', () => {
    const { ir, body } = projectWithShape({ shapeType: 'cylinder', radius: 1, height: 2, segments: 32 }, [2, 1, 3]);
    const props = computeBodyMassProperties(ir, body);
    expect(props.volume).toBeCloseTo(12 * Math.PI, 10);
    expect(props.surfaceArea).toBeGreaterThan(2 * Math.PI * 6);
  });

  it('computes estimated mass from active body material density and ignores stale selections', () => {
    const { ir, body } = projectWithShape({ shapeType: 'box', width: 2, height: 1, depth: 1 });
    addMaterial(ir, 'mat_steel', 'Steel', 7850);
    addSelection(ir, 'ns_body', 'body', [body.id], 'stale');
    ir.material_assignments.push({ id: 'ma_1', material_id: 'mat_steel', target_named_selection_id: 'ns_body', override_allowed: true });

    expect(computeBodyMassProperties(ir, body).mass).toBeNull();

    ir.named_selections[0].status = 'active';
    const props = computeBodyMassProperties(ir, body);
    expect(props.volume).toBeCloseTo(2, 10);
    expect(props.mass).toBeCloseTo(15_700, 6);
    expect(props.assignedMaterials).toEqual(['Steel']);
  });

  it('treats conflicting overlapping assignments and disallowed section-material overrides as ambiguous', () => {
    const { ir, body } = projectWithShape({ shapeType: 'box', width: 2, height: 1, depth: 1 });
    addMaterial(ir, 'mat_steel', 'Steel', 7850);
    addMaterial(ir, 'mat_alu', 'Aluminum', 2700);
    addSelection(ir, 'ns_1', 'body', [body.id]);
    addSelection(ir, 'ns_2', 'body', [body.id]);

    // Conflicting direct material assignments
    ir.material_assignments.push(
      { id: 'ma_1', material_id: 'mat_steel', target_named_selection_id: 'ns_1', override_allowed: true },
      { id: 'ma_2', material_id: 'mat_alu', target_named_selection_id: 'ns_2', override_allowed: true },
    );
    const conflict = computeBodyMassProperties(ir, body);
    expect(conflict.mass).toBeNull();
    expect(conflict.assignedMaterials).toEqual(['Steel', 'Aluminum']);

    // Respect override_allowed: false against section.material_id
    ir.material_assignments = [
      { id: 'ma_1', material_id: 'mat_alu', target_named_selection_id: 'ns_1', override_allowed: false },
    ];
    addSection(ir, 'sec_1', 'SecA', 0.2, 'mat_steel');
    ir.section_assignments.push({ id: 'sa_1', section_id: 'sec_1', target_named_selection_id: 'ns_1' });
    const blockedOverride = computeBodyMassProperties(ir, body);
    expect(blockedOverride.mass).toBeNull();
    expect(blockedOverride.assignedMaterials).toEqual(['Aluminum', 'Steel']);

    // Allowing override resolves cleanly to Aluminum
    ir.material_assignments[0].override_allowed = true;
    const allowedOverride = computeBodyMassProperties(ir, body);
    expect(allowedOverride.mass).toBeCloseTo(5400, 6);
    expect(allowedOverride.assignedMaterials).toEqual(['Aluminum']);
  });

  it('computes total length, volume, and mass for rotated/translated 1D frames and trusses without translation cancellation', () => {
    const { ir, body, edges } = projectWithShape(
      { shapeType: 'frame2d', spanX: 6, spanY: 6, columns: 2, floors: 1 },
      [-2, 1, 1],
      [1e17, -1e17, 1e17],
      [25, -40, 70],
    );
    const cols = edges.filter((e) => e.name.startsWith('column')).map((e) => e.id);
    const beams = edges.filter((e) => e.name.startsWith('beam')).map((e) => e.id);
    addSelection(ir, 'ns_cols', 'edge', cols);
    addSelection(ir, 'ns_beams', 'edge', beams);
    addMaterial(ir, 'mat_col', 'Steel', 8000);
    addSection(ir, 'sec_col', 'ColSec', 0.1, 'mat_col');
    addSection(ir, 'sec_beam', 'BeamSec', 0.05, 'mat_col');

    ir.section_assignments.push({ id: 'sa_1', section_id: 'sec_col', target_named_selection_id: 'ns_cols' });
    const partial = computeBodyMassProperties(ir, body);
    expect(partial.totalLength).toBeCloseTo(24, 9);
    expect(partial.volume).toBeNull();
    expect(partial.mass).toBeNull();

    ir.section_assignments.push({ id: 'sa_2', section_id: 'sec_beam', target_named_selection_id: 'ns_beams' });
    const complete = computeBodyMassProperties(ir, body);
    expect(complete.totalLength).toBeCloseTo(24, 9);
    expect(complete.volume).toBeCloseTo(1.8, 9);
    expect(complete.mass).toBeCloseTo(14_400, 6);
    expect(complete.assignedSections).toEqual(['ColSec', 'BeamSec']);
    expect(complete.assignedMaterials).toEqual(['Steel']);

    // Conflicting section assignments on the same edge nullify volume & mass
    addSection(ir, 'sec_alt', 'AltSec', 0.2, 'mat_col');
    addSelection(ir, 'ns_cols_dup', 'edge', cols);
    ir.section_assignments.push({ id: 'sa_3', section_id: 'sec_alt', target_named_selection_id: 'ns_cols_dup' });
    const ambiguousSec = computeBodyMassProperties(ir, body);
    expect(ambiguousSec.totalLength).toBeCloseTo(24, 9);
    expect(ambiguousSec.volume).toBeNull();
    expect(ambiguousSec.mass).toBeNull();
    expect(ambiguousSec.assignedSections).toEqual(['ColSec', 'AltSec', 'BeamSec']);

    // Truss2D check
    const truss = projectWithShape({ shapeType: 'truss2d', span: 4, height: 2, divisions: 2 });
    // Bottom chords: 2 + 2 = 4; top sloped chords: 2 * sqrt(2^2 + 2^2) = 4*sqrt(2); center web: 2
    const trussProps = computeBodyMassProperties(truss.ir, truss.body);
    expect(trussProps.totalLength).toBeCloseTo(6 + 4 * Math.SQRT2, 9);
  });

  it('rejects zero/invalid scales on solids and beam_regions, invalid density/area, and overflow', () => {
    const solid = projectWithShape({ shapeType: 'box', width: 1, height: 1, depth: 1 });
    solid.body.transform.scale = [0, 1, 1];
    expect(computeBodyMassProperties(solid.ir, solid.body)).toMatchObject({ volume: null, surfaceArea: null, mass: null });

    solid.body.transform.scale = [1, 1, 1];
    solid.body.transform.position = [Number.NaN, 0, 0];
    expect(computeBodyMassProperties(solid.ir, solid.body)).toMatchObject({ volume: null, surfaceArea: null, mass: null });

    solid.body.transform.position = [0, 0, 0];
    addMaterial(solid.ir, 'mat_zero', 'Zero', 0);
    addSelection(solid.ir, 'ns_z', 'body', [solid.body.id]);
    solid.ir.material_assignments.push({ id: 'ma_z', material_id: 'mat_zero', target_named_selection_id: 'ns_z', override_allowed: true });
    expect(computeBodyMassProperties(solid.ir, solid.body).mass).toBeNull();

    // Overflowing density * volume -> mass is null
    solid.ir.materials[0].parameter_set.density.value = Number.MAX_VALUE;
    solid.body.transform.scale = [10, 10, 10];
    expect(computeBodyMassProperties(solid.ir, solid.body).mass).toBeNull();

    // Zero scale on beam_region must reject totalLength/volume/mass
    const frame = projectWithShape({ shapeType: 'frame2d', spanX: 4, spanY: 3, columns: 2, floors: 1 }, [0, 1, 1]);
    expect(computeBodyMassProperties(frame.ir, frame.body)).toMatchObject({ totalLength: null, volume: null, mass: null });
    frame.body.transform.scale = [1, 1, 0];
    expect(computeBodyMassProperties(frame.ir, frame.body)).toMatchObject({ totalLength: null, volume: null, mass: null });

    // Imported body returns null geometry metrics
    solid.body.transform.scale = [1, 1, 1];
    solid.body.metadata = { shapeType: 'imported_cad' };
    expect(computeBodyMassProperties(solid.ir, solid.body)).toMatchObject({ volume: null, surfaceArea: null, totalLength: null, mass: null });
  });
});
