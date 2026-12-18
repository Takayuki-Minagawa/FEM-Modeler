// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyParameterSet } from '@/core/ir/defaults';
import { generateShape } from '@/geometry/primitives/generators';
import { importSTL } from '@/geometry/import/stl-loader';
import { useAppStore } from '@/state/store';
import { GeometryForm } from '@/ui/forms/GeometryForm';
import { BodyExtentsReadout } from '@/ui/forms/geometry/BodyExtentsReadout';

let mockLanguage = 'en';
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { get language() { return mockLanguage; } } }) }));
afterEach(cleanup);
beforeEach(() => {
  mockLanguage = 'en';
  useAppStore.getState().createProject('mass-ui');
});

describe('BodyExtentsReadout mass properties in GeometryForm', () => {
  it('displays volume, surface area, and estimated mass in SI, mm-N-s, mm-t-s, and Japanese locale', () => {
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

    const { rerender } = render(<GeometryForm />);
    expect(screen.getByTestId('body-extents').textContent).toContain('2 × 1 × 0.5 m');
    const siPanel = screen.getByTestId('body-mass-properties').textContent;
    expect(siPanel).toContain('Volume');
    expect(siPanel).toContain('1 m³');
    expect(siPanel).toContain('Surface Area');
    expect(siPanel).toContain('7 m²');
    expect(siPanel).toContain('Est. Mass');
    expect(siPanel).toContain('7850 kg');

    useAppStore.getState().setUnitSystem('mm-t-s');
    mockLanguage = 'ja';
    rerender(<GeometryForm />);
    expect(screen.getByTestId('body-extents').textContent).toContain('2000 × 1000 × 500 mm');
    const jaPanel = screen.getByTestId('body-mass-properties').textContent;
    expect(jaPanel).toContain('体積');
    expect(jaPanel).toContain('1000000000 mm³');
    expect(jaPanel).toContain('表面積');
    expect(jaPanel).toContain('7000000 mm²');
    expect(jaPanel).toContain('推定質量');
    expect(jaPanel).toContain('7.85 t');
  });

  it('displays total length for 1D beam frames and omits mass properties for imported bodies while keeping extents', () => {
    const frame = generateShape({ shapeType: 'frame2d', spanX: 4, spanY: 3, columns: 2, floors: 1 }, 'Portal');
    frame.threeGeometry.dispose();
    const store = useAppStore.getState();
    store.addBodyWithTopology(frame.body, frame);
    store.setSelectedEntities([frame.body.id]);

    render(<GeometryForm />);
    const massPanel = screen.getByTestId('body-mass-properties').textContent;
    expect(massPanel).toContain('Total Length');
    expect(massPanel).toContain('10 m');
    cleanup();

    const stl = importSTL(
      new TextEncoder().encode('solid s\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 2 0 0\nvertex 0 3 0\nendloop\nendfacet\nendsolid s').buffer,
      'part.stl',
    );
    stl.geometry?.dispose();
    store.addBodyWithTopology(stl.body!, { faces: stl.faces, assets: [stl.asset!] });
    store.setSelectedEntities([stl.body!.id]);

    render(<GeometryForm />);
    expect(screen.getByTestId('body-extents').textContent).toContain('2 × 3 × 0 m');
    expect(screen.queryByTestId('body-mass-properties')).toBeNull();
  });

  it('omits non-finite display-unit overflow metrics without rendering Infinity', () => {
    const box = generateShape({ shapeType: 'box', width: 1, height: 1, depth: 1 }, 'Overflow');
    box.threeGeometry.dispose();
    // Finite SI volume (1e300 m³) overflows when converted to mm³ (* 1e9 -> Infinity)
    box.body.transform.scale = [1e100, 1e100, 1e100];
    const ir = useAppStore.getState().ir;
    render(<BodyExtentsReadout ir={ir} body={box.body} isJa={false} unitSystem="mm-N-s" />);
    expect(screen.queryByText(/Infinity|NaN/)).toBeNull();
    expect(screen.getByTestId('body-extents').textContent).toContain('mm');
    // Volume overflows to Infinity and is omitted, while surfaceArea (6e200 * 1e6 = 6e206 mm²) still renders cleanly
    expect(screen.getByTestId('body-mass-properties').textContent).not.toContain('Volume');
    expect(screen.getByTestId('body-mass-properties').textContent).toContain('Surface Area');
  });
});
