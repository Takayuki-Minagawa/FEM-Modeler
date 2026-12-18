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

function addSelectedBox(position: [number, number, number] = [2, 0, 0]) {
  const shape = generateShape({ shapeType: 'box', width: 1, height: 1, depth: 1 }, 'Part');
  shape.body.transform.position = [...position];
  useAppStore.getState().addBodyWithTopology(shape.body, shape);
  useAppStore.getState().setSelectedEntities([shape.body.id]);
  shape.threeGeometry.dispose();
  return shape.body.id;
}

describe('Circular pattern and Mirror UI in GeometryForm', () => {
  it('switches to Circular mode, converts center units, creates copies, and reports errors cleanly', () => {
    addSelectedBox([3, 0, 0]);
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

    fireEvent.change(screen.getByLabelText('Step Angle (deg)'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Circular Pattern' }));
    expect(screen.getByRole('alert').textContent).toContain('nonzero');
    expect(useAppStore.getState().ir.geometry.bodies).toHaveLength(3);
  });

  it('switches to Mirror mode, converts plane offset in display units, mirrors body, and supports Undo', () => {
    const id = addSelectedBox([2, 1, 0]);
    useAppStore.getState().setUnitSystem('mm-N-s');
    render(<GeometryForm />);

    fireEvent.click(screen.getByRole('button', { name: 'Mirror' }));
    fireEvent.change(screen.getByLabelText('Mirror Plane'), { target: { value: 'YZ' } });
    fireEvent.change(screen.getByLabelText('Plane Offset'), { target: { value: '500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Mirror Copies' }));

    const bodies = useAppStore.getState().ir.geometry.bodies;
    expect(bodies).toHaveLength(2);
    // x = 2 mirrored across x = 0.5 -> 2*0.5 - 2 = -1
    expect(bodies[1].transform.position).toEqual([-1, 1, 0]);
    expect(bodies[1].transform.scale).toEqual([-1, 1, 1]);
    expect(screen.getByRole('status').textContent).toContain('1 mirrored');

    act(() => useAppStore.getState().undo());
    expect(useAppStore.getState().ir.geometry.bodies).toHaveLength(1);
    expect(useAppStore.getState().ir.geometry.bodies[0].id).toBe(id);

    act(() => useAppStore.getState().setSelectedEntities([id]));
    fireEvent.change(screen.getByLabelText('Plane Offset'), { target: { value: '1e-' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create Mirror Copies' }));
    expect(screen.getByRole('alert').textContent).toContain('finite number');
  });
});
