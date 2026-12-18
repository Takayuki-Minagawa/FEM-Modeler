// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore } from '@/state/store';
import { generateShape } from '@/geometry/primitives/generators';
import { GeometryForm } from '@/ui/forms/GeometryForm';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'en' } }) }));
afterEach(cleanup);
beforeEach(() => {
  useAppStore.getState().createProject('replication-ui');
});

function addBox(name: string, position: [number, number, number] = [2, 0, 0], select = true) {
  const shape = generateShape({ shapeType: 'box', width: 1, height: 1, depth: 1 }, name);
  shape.body.transform.position = [...position];
  useAppStore.getState().addBodyWithTopology(shape.body, shape);
  if (select) useAppStore.getState().setSelectedEntities([shape.body.id]);
  shape.threeGeometry.dispose();
  return shape.body.id;
}

describe('Circular pattern and Mirror UI in GeometryForm', () => {
  it('switches to Circular mode, converts center units, creates copies, and reports invalid copies/angle/center', () => {
    addBox('Part', [3, 0, 0]);
    useAppStore.getState().setUnitSystem('mm-N-s');
    render(<GeometryForm />);

    fireEvent.click(screen.getByRole('button', { name: 'Circular' }));
    fireEvent.change(screen.getByLabelText('Copies'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Rotation Axis'), { target: { value: 'Z' } });
    fireEvent.change(screen.getByLabelText('Step Angle (deg)'), { target: { value: '90' } });
    fireEvent.change(screen.getByLabelText('Center X'), { target: { value: '1000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Circular Pattern' }));

    const bodies = useAppStore.getState().ir.geometry.bodies;
    expect(bodies).toHaveLength(3);
    // Original at x=3, center at x=1m -> 90deg around Z puts copy 1 at (1, 2, 0)
    expect(bodies[1].transform.position[0]).toBeCloseTo(1, 9);
    expect(bodies[1].transform.position[1]).toBeCloseTo(2, 9);
    expect(screen.getByRole('status').textContent).toContain('2 body copies');

    for (const badCopies of ['0', '101', '1.5']) {
      fireEvent.change(screen.getByLabelText('Copies'), { target: { value: badCopies } });
      fireEvent.click(screen.getByRole('button', { name: 'Create Circular Pattern' }));
      expect(screen.getByRole('alert').textContent).toContain('between 1 and 100');
    }
    fireEvent.change(screen.getByLabelText('Copies'), { target: { value: '2' } });
    fireEvent.change(screen.getByLabelText('Step Angle (deg)'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Circular Pattern' }));
    expect(screen.getByRole('alert').textContent).toContain('nonzero');

    fireEvent.change(screen.getByLabelText('Step Angle (deg)'), { target: { value: '90' } });
    fireEvent.change(screen.getByLabelText('Center X'), { target: { value: '1e-' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Circular Pattern' }));
    expect(screen.getByRole('alert').textContent).toContain('complete finite number');
    expect(useAppStore.getState().ir.geometry.bodies).toHaveLength(3);
  });

  it('switches to Mirror mode across planes/units, mirrors multiple bodies, resets drafts on unit change, and supports Undo', () => {
    const idA = addBox('PartA', [2, 1, 3], false);
    const idB = addBox('PartB', [4, -1, 5], false);
    useAppStore.getState().setSelectedEntities([idA, idB]);
    useAppStore.getState().setUnitSystem('mm-t-s');
    render(<GeometryForm />);

    fireEvent.click(screen.getByRole('button', { name: 'Mirror' }));
    fireEvent.change(screen.getByLabelText('Mirror Plane'), { target: { value: 'XZ' } });
    fireEvent.change(screen.getByLabelText('Plane Offset'), { target: { value: '-500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Mirror Copies' }));

    const afterMulti = useAppStore.getState().ir.geometry.bodies;
    expect(afterMulti).toHaveLength(4);
    // XZ plane at y = -0.5m: y=1 -> 2*(-0.5) - 1 = -2; y=-1 -> 2*(-0.5) - (-1) = 0
    expect(afterMulti[2].transform.position).toEqual([2, -2, 3]);
    expect(afterMulti[2].transform.scale).toEqual([1, -1, 1]);
    expect(afterMulti[3].transform.position).toEqual([4, 0, 5]);
    expect(screen.getByRole('status').textContent).toContain('2 mirrored');

    act(() => useAppStore.getState().undo());
    expect(useAppStore.getState().ir.geometry.bodies).toHaveLength(2);

    // Invalid draft is cleared when switching unit system (key reset)
    act(() => useAppStore.getState().setSelectedEntities([idA]));
    fireEvent.change(screen.getByLabelText('Plane Offset'), { target: { value: '1e-' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Mirror Copies' }));
    expect(screen.getByRole('alert').textContent).toContain('finite number');

    act(() => useAppStore.getState().setUnitSystem('SI'));
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.change(screen.getByLabelText('Mirror Plane'), { target: { value: 'XY' } });
    fireEvent.change(screen.getByLabelText('Plane Offset'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Mirror Copies' }));
    const afterXY = useAppStore.getState().ir.geometry.bodies;
    expect(afterXY).toHaveLength(3);
    // z=3 across z=1 -> 2*1 - 3 = -1
    expect(afterXY[2].transform.position).toEqual([2, 1, -1]);
    expect(afterXY[2].transform.scale).toEqual([1, 1, -1]);
  });
});
