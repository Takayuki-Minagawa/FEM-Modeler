import { describe, expect, it } from 'vitest';
import { createDefaultProject, createEmptyParameterSet } from '@/core/ir/defaults';
import { generateShape } from '@/geometry/primitives/generators';
import { computeBodyMassProperties } from '@/geometry/mass-properties';
import type { AnyShapeParams } from '@/geometry/primitives/types';
import type { Material, NamedSelection, ProjectIR, Section } from '@/core/ir/types';

function projectWithShape(params: AnyShapeParams, scale: [number, number, number] = [1, 1, 1]) {
  const ir = createDefaultProject('mass-test');
  const shape = generateShape(params, 'Part');
  shape.threeGeometry.dispose();
  shape.body.transform.scale = [...scale];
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
  it('computes exact volume and surface area across all 7 native solid shapes', () => {
    const cases: Array<{ params: AnyShapeParams; scale?: [number, number, number]; volume: number; area: number }> = [
      { params: { shapeType: 'box', width: 2, height: 3, depth: 4 }, scale: [2, -1, 0.5], volume: 24, area: 52 },
      { params: { shapeType: 'channel', length: 6, height: 1, depth: 2 }, volume: 12, area: 40 },
      { params: { shapeType: 'plate', width: 4, depth: 3, thickness: 0.5 }, volume: 6, area: 31 },
      {
        params: { shapeType: 'cylinder', radius: 1, height: 3, segments: 32 },
        volume: Math.PI * 3,
        area: 2 * Math.PI + 6 * Math.PI,
      },
      {
        params: { shapeType: 'pipe', outerRadius: 2, innerRadius: 1, length: 5, segments: 32 },
        volume: Math.PI * 3 * 5,
        area: 2 * Math.PI * 3 + 2 * Math.PI * (2 + 1) * 5,
      },
      {
        params: { shapeType: 'plateWithHole', width: 4, depth: 3, thickness: 0.2, holeRadius: 0.5 },
        volume: (12 - Math.PI * 0.25) * 0.2,
        area: 2 * (12 - Math.PI * 0.25) + (2 * 7 + Math.PI) * 0.2,
      },
      {
        params: { shapeType: 'lBracket', width: 2, height: 3, thickness: 0.5, depth: 4 },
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
    // Exact elliptic cylinder volume = pi * a * b * h = pi * 2 * 3 * 2 = 12*pi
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

  it('computes total length, member volume, and mass for 1D frames with edge-level sections and materials', () => {
    const { ir, body, edges } = projectWithShape({ shapeType: 'frame2d', spanX: 6, spanY: 6, columns: 2, floors: 1 }, [2, 1, 1]);
    // Columns: 2 * 6m = 12m; Beam: 1 * 12m (scaled by sx=2) = 12m -> totalLength = 24m
    const cols = edges.filter((e) => e.name.startsWith('column')).map((e) => e.id);
    const beams = edges.filter((e) => e.name.startsWith('beam')).map((e) => e.id);
    addSelection(ir, 'ns_cols', 'edge', cols);
    addSelection(ir, 'ns_beams', 'edge', beams);
    addMaterial(ir, 'mat_col', 'Steel', 8000);
    addSection(ir, 'sec_col', 'ColSec', 0.1, 'mat_col');
    addSection(ir, 'sec_beam', 'BeamSec', 0.05, 'mat_col');

    // Only columns assigned -> volume/mass incomplete -> null, but totalLength is still known
    ir.section_assignments.push({ id: 'sa_1', section_id: 'sec_col', target_named_selection_id: 'ns_cols' });
    const partial = computeBodyMassProperties(ir, body);
    expect(partial.totalLength).toBeCloseTo(24, 9);
    expect(partial.volume).toBeNull();
    expect(partial.mass).toBeNull();

    // Assign beam section too -> complete volume = 12*0.1 + 12*0.05 = 1.8 m³, mass = 1.8 * 8000 = 14400 kg
    ir.section_assignments.push({ id: 'sa_2', section_id: 'sec_beam', target_named_selection_id: 'ns_beams' });
    const complete = computeBodyMassProperties(ir, body);
    expect(complete.totalLength).toBeCloseTo(24, 9);
    expect(complete.volume).toBeCloseTo(1.8, 9);
    expect(complete.mass).toBeCloseTo(14_400, 6);
    expect(complete.assignedSections).toEqual(['ColSec', 'BeamSec']);
    expect(complete.assignedMaterials).toEqual(['Steel']);
  });

  it('returns null geometry metrics for imported bodies and invalid zero scales', () => {
    const { ir, body } = projectWithShape({ shapeType: 'box', width: 1, height: 1, depth: 1 });
    body.transform.scale = [0, 1, 1];
    expect(computeBodyMassProperties(ir, body)).toMatchObject({ volume: null, surfaceArea: null, mass: null });

    body.transform.scale = [1, 1, 1];
    body.metadata = { shapeType: 'imported_cad' };
    expect(computeBodyMassProperties(ir, body)).toMatchObject({ volume: null, surfaceArea: null, totalLength: null, mass: null });
  });
});
