import { describe, expect, it } from 'vitest';
import { createDefaultProject, createEmptyParameterSet } from '@/core/ir/defaults';
import { generateShape } from '@/geometry/primitives/generators';
import { getUnitPreset } from '@/core/units/presets';
import { exportModelBomCsv } from '@/export/project/bom-csv';

describe('exportModelBomCsv', () => {
  it('exports parts list with extents, volume, area, assignments, and mass in active display units', () => {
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

  it('neutralizes spreadsheet formula payloads in project, body, and material names', () => {
    const ir = createDefaultProject();
    ir.meta.project_name = '=CMD("calc")';
    const box = generateShape({ shapeType: 'box', width: 1, height: 1, depth: 1 }, '+Malicious,Name');
    box.threeGeometry.dispose();
    ir.geometry.bodies.push(box.body);

    const csv = exportModelBomCsv(ir);
    expect(csv).toContain(`# Project,"'=CMD(""calc"")"`);
    expect(csv).toContain(`"'+Malicious,Name"`);
  });
});
