import { describe, expect, it } from 'vitest';
import { generateShape } from '@/geometry/primitives/generators';
import { resolvePickedFace } from '@/viewer/face-picking';

describe('resolvePickedFace', () => {
  it('prefers explicit triangle index match on box faces', () => {
    const box = generateShape({ shapeType: 'box', width: 2, height: 2, depth: 2 });
    box.threeGeometry.dispose();
    const picked = resolvePickedFace(box.body, box.faces, { faceIndex: 4 });
    expect(picked?.name).toBe('top');
  });

  it('falls back to face normal dot product when triangle index is absent', () => {
    const box = generateShape({ shapeType: 'box', width: 2, height: 2, depth: 2 });
    box.threeGeometry.dispose();
    const picked = resolvePickedFace(box.body, box.faces, { normal: { x: 0, y: -1, z: 0 } });
    expect(picked?.name).toBe('bottom');
  });

  it('resolves cylinder side face when normal is not aligned with top or bottom', () => {
    const cyl = generateShape({ shapeType: 'cylinder', radius: 1, height: 3, segments: 16 });
    cyl.threeGeometry.dispose();
    expect(resolvePickedFace(cyl.body, cyl.faces, { normal: { x: 1, y: 0, z: 0 } })?.name).toBe('side');
    expect(resolvePickedFace(cyl.body, cyl.faces, { normal: { x: 0, y: 1, z: 0 } })?.name).toBe('top');
  });

  it('distinguishes pipe outer and inner surfaces by radial distance', () => {
    const pipe = generateShape({ shapeType: 'pipe', outerRadius: 2, innerRadius: 1, length: 4, segments: 16 });
    pipe.threeGeometry.dispose();
    expect(resolvePickedFace(pipe.body, pipe.faces, {
      normal: { x: 1, y: 0, z: 0 },
      getLocalPoint: () => ({ x: 2, y: 0, z: 0 }),
    })?.name).toBe('outer_surface');
    expect(resolvePickedFace(pipe.body, pipe.faces, {
      normal: { x: -1, y: 0, z: 0 },
      getLocalPoint: () => ({ x: 1, y: 0, z: 0 }),
    })?.name).toBe('inner_surface');
  });

  it('resolves plateWithHole hole_surface and outer perimeter faces within tolerance', () => {
    const plate = generateShape({ shapeType: 'plateWithHole', width: 4, depth: 3, thickness: 0.2, holeRadius: 0.5 });
    plate.threeGeometry.dispose();
    expect(resolvePickedFace(plate.body, plate.faces, {
      normal: { x: -1, y: 0, z: 0 },
      getLocalPoint: () => ({ x: 0.5, y: 0, z: 0 }),
    })?.name).toBe('hole_surface');
    expect(resolvePickedFace(plate.body, plate.faces, {
      normal: { x: 1, y: 0, z: 0 },
      getLocalPoint: () => ({ x: 2, y: 0, z: 0.2 }),
    })?.name).toBe('right');
    expect(resolvePickedFace(plate.body, plate.faces, {
      normal: { x: 0, y: 0, z: 1 },
      getLocalPoint: () => ({ x: 0.5, y: 0, z: 0.5 }),
    })).toBeUndefined();
  });

  it('returns undefined when neither triangle index nor normal is provided', () => {
    const box = generateShape({ shapeType: 'box', width: 1, height: 1, depth: 1 });
    box.threeGeometry.dispose();
    expect(resolvePickedFace(box.body, box.faces, {})).toBeUndefined();
  });
});
