import { describe, expect, it } from 'vitest';
import { createDefaultProject, createEmptyParameterSet } from '@/core/ir/defaults';
import { generateShape } from '@/geometry/primitives/generators';
import { getUnitPreset } from '@/core/units/presets';
import { exportModelBomCsv } from '@/export/project/bom-csv';
import { importSTL } from '@/geometry/import/stl-loader';

describe('exportModelBomCsv', () => {
  it('exports parts list with extents, volume, area, assignments, and mass in mm-t-s units', () => {
    const ir = createDefaultProject();
    ir.meta.project_name = 'Bracket Assembly';
    ir.units = getUnitPreset('mm-t-s');

    const box = generateShape({ shapeType: 'box', width: 2, height: 1, depth: 0.5 }, 'Base Plate');
    box.threeGeometry.dispose();
    box.body.transform.position = [1, 0, 0];
    ir.geometry.bodies.push(box.body);

    const parameter_set = createEmptyParameterSet();
    parameter_set.density = { value: 7850, status: 'confirmed' };
    ir.materials.push({
      id: 'mat_1', name: 'SS400', class: 'elastic', physical_model: 'isotropic_linear',
      parameter_set, source: '', notes: '',
    });
    ir.named_selections.push({
      id: 'ns_1', name: 'all', display_name: 'All', target_dimension: 3, entity_type: 'body',
      member_refs: [box.body.id], color: '#fff', description: '', created_by: 'user', status: 'active', usages: [],
    });
    ir.material_assignments.push({
      id: 'ma_1', material_id: 'mat_1', target_named_selection_id: 'ns_1', override_allowed: true,
    });

    const csv = exportModelBomCsv(ir);
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('# FEM Modeler - Parts List (BOM)');
    expect(lines[1]).toBe('# Project,Bracket Assembly');
    expect(lines[2]).toBe('# Unit System,mm-t-s');
    expect(lines[4]).toContain('# Known Mass Total,7.85,t,1/1 bodies');

    const header = lines[7];
    expect(header).toContain('Extent X [mm]');
    expect(header).toContain('Volume [mm³]');
    expect(header).toContain('Surface Area [mm²]');
    expect(header).toContain('Estimated Mass [t]');

    const row = lines[8];
    expect(row).toContain('Base Plate');
    expect(row).toContain(',2000,1000,500,');
    expect(row).toContain(',1000000000,7000000,');
    expect(row).toContain(',SS400,,7.85,');
    expect(row).toContain('"[1000, 0, 0]"');
  });

  it('supports empty projects, 1D frames, imported bodies with bounds, and partial known mass totals in mm-N-s', () => {
    const empty = createDefaultProject();
    const emptyCsv = exportModelBomCsv(empty);
    expect(emptyCsv).toContain('# Bodies,0');
    expect(emptyCsv).toContain('# Known Mass Total,,kg,0/0 bodies');

    const ir = createDefaultProject();
    ir.units = getUnitPreset('mm-N-s');
    const frame = generateShape({ shapeType: 'frame2d', spanX: 4, spanY: 3, columns: 2, floors: 1 }, 'Frame');
    frame.threeGeometry.dispose();
    ir.geometry.bodies.push(frame.body);
    ir.geometry.edges.push(...frame.edges);
    ir.geometry.vertices.push(...frame.vertices);

    const stl = importSTL(
      new TextEncoder().encode('solid s\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 2 0\nendloop\nendfacet\nendsolid s').buffer,
      'mesh.stl',
    );
    stl.geometry?.dispose();
    ir.geometry.bodies.push(stl.body!);
    ir.assets.push(stl.asset!);

    const params = createEmptyParameterSet();
    params.density = { value: 7850, status: 'confirmed' };
    ir.materials.push({
      id: 'mat_s', name: 'Steel', class: 'elastic', physical_model: 'isotropic_linear',
      parameter_set: params, source: '', notes: '',
    });
    ir.sections.push({
      id: 'sec_s', name: 'H-200', section_type: 'beam_rect', dimensions: {}, material_id: 'mat_s',
      area: 0.01, inertia_y: null, inertia_z: null, torsion_constant: null, thickness: null, metadata: {},
    });
    ir.named_selections.push({
      id: 'ns_f', name: 'frame', display_name: 'Frame', target_dimension: 3, entity_type: 'body',
      member_refs: [frame.body.id], color: '#fff', description: '', created_by: 'user', status: 'active', usages: [],
    });
    ir.section_assignments.push({ id: 'sa_1', section_id: 'sec_s', target_named_selection_id: 'ns_f' });

    const csv = exportModelBomCsv(ir);
    expect(csv).toContain('# Known Mass Total,785,kg,1/2 bodies');
    expect(csv).toContain('Frame,');
    expect(csv).toContain(',10000,Steel,H-200,785,');
    expect(csv).toContain('mesh,');
    expect(csv).toContain(',1000,2000,0,');
  });

  it('neutralizes spreadsheet formula payloads in project, body, material, and section names', () => {
    const ir = createDefaultProject();
    ir.meta.project_name = '=CMD("calc")';
    const box = generateShape({ shapeType: 'box', width: 1, height: 1, depth: 1 }, '+Malicious,Name');
    box.threeGeometry.dispose();
    ir.geometry.bodies.push(box.body);

    const params = createEmptyParameterSet();
    params.density = { value: 1000, status: 'confirmed' };
    ir.materials.push({
      id: 'mat_evil', name: '\t=HYPERLINK("http://x")', class: 'elastic', physical_model: 'isotropic_linear',
      parameter_set: params, source: '', notes: '',
    });
    ir.sections.push({
      id: 'sec_evil', name: '@SUM(A1:A2)', section_type: 'beam_rect', dimensions: {}, material_id: '',
      area: 0.1, inertia_y: null, inertia_z: null, torsion_constant: null, thickness: null, metadata: {},
    });
    ir.named_selections.push({
      id: 'ns_e', name: 'e', display_name: 'e', target_dimension: 3, entity_type: 'body',
      member_refs: [box.body.id], color: '#fff', description: '', created_by: 'user', status: 'active', usages: [],
    });
    ir.material_assignments.push({ id: 'ma_e', material_id: 'mat_evil', target_named_selection_id: 'ns_e', override_allowed: true });
    ir.section_assignments.push({ id: 'sa_e', section_id: 'sec_evil', target_named_selection_id: 'ns_e' });

    const csv = exportModelBomCsv(ir);
    expect(csv).toContain(`# Project,"'=CMD(""calc"")"`);
    expect(csv).toContain(`"'+Malicious,Name"`);
    expect(csv).toContain(`"'\t=HYPERLINK(""http://x"")"`);
    expect(csv).toContain(`'@SUM(A1:A2)`);
  });

  it('omits non-finite transform values and fromSI overflows cleanly instead of writing NaN or Infinity', () => {
    const ir = createDefaultProject();
    ir.units = getUnitPreset('mm-N-s');
    const box = generateShape({ shapeType: 'box', width: 1, height: 1, depth: 1 }, 'Huge');
    box.threeGeometry.dispose();
    // Finite SI volume (1e300) overflows fromSI(mm³) -> Infinity, and non-finite position/rotation must become ''
    box.body.transform.scale = [1e100, 1e100, 1e100];
    box.body.transform.position = [Number.NaN, 0, 0];
    box.body.transform.rotation = [0, Number.POSITIVE_INFINITY, 0];
    ir.geometry.bodies.push(box.body);

    const csv = exportModelBomCsv(ir);
    expect(csv).not.toContain('NaN');
    expect(csv).not.toContain('Infinity');
  });
});
