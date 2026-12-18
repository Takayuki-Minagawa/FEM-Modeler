// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyParameterSet } from '@/core/ir/defaults';
import { generateShape } from '@/geometry/primitives/generators';
import { useAppStore } from '@/state/store';
import { GeometryForm } from '@/ui/forms/GeometryForm';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
afterEach(cleanup);
beforeEach(() => {
  useAppStore.getState().createProject('mass-ui');
});

describe('BodyExtentsReadout mass properties in GeometryForm', () => {
  it('displays volume, surface area, and estimated mass in the selected unit system', () => {
    const box = generateShape({ shapeType: 'box', width: 2, height: 1, depth: 0.5 }, 'Block');
    box.threeGeometry.dispose();
    const store = useAppStore.getState();
    store.addBodyWithTopology(box.body, box);
    const params = createEmptyParameterSet();
    params.density = { value: 7850, status: 'confirmed' };
    store.addMaterial({
      id: 'mat_steel', name: 'Steel', class: 'elastic', physical_model: 'isotropic_linear',
      parameter_set: params, source: '', notes: '',
    });
    store.addNamedSelection({
      id: 'ns_block', name: 'block', display_name: 'Block', target_dimension: 3, entity_type: 'body',
      member_refs: [box.body.id], color: '#fff', description: '', created_by: 'user', status: 'active', usages: [],
    });
    store.addMaterialAssignment({
      id: 'ma_1', material_id: 'mat_steel', target_named_selection_id: 'ns_block', override_allowed: true,
    });
    store.setSelectedEntities([box.body.id]);

    render(<GeometryForm />);
    expect(screen.getByTestId('body-extents').textContent).toContain('2 × 1 × 0.5 m');
    const massPanel = screen.getByTestId('body-mass-properties').textContent;
    expect(massPanel).toContain('Volume');
    expect(massPanel).toContain('1 m³');
    expect(massPanel).toContain('Surface Area');
    expect(massPanel).toContain('7 m²');
    expect(massPanel).toContain('Est. Mass');
    expect(massPanel).toContain('7850 kg');
  });

  it('displays total length for 1D beam frames', () => {
    const frame = generateShape({ shapeType: 'frame2d', spanX: 4, spanY: 3, columns: 2, floors: 1 }, 'Portal');
    frame.threeGeometry.dispose();
    const store = useAppStore.getState();
    store.addBodyWithTopology(frame.body, frame);
    store.setSelectedEntities([frame.body.id]);

    render(<GeometryForm />);
    const massPanel = screen.getByTestId('body-mass-properties').textContent;
    expect(massPanel).toContain('Total Length');
    expect(massPanel).toContain('10 m');
  });
});
