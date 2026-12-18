import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateShape } from '@/geometry/primitives/generators';
import {
  computeCircularTransform,
  computeMirroredTransform,
  duplicateBodiesCircular,
  MAX_PATTERN_COPIES,
  mirrorBodies,
  type MirrorPlane,
  type PatternAxis,
} from '@/geometry/editing';
import { applyTransformToPoint, type Vector3Tuple } from '@/geometry/transforms';
import type { Transform } from '@/core/ir/types';
import { useAppStore } from '@/state/store';
import { validateModel } from '@/modeling/validation';
import { cadExportBodies } from '@/export/cad/exporter';
import { importSTL } from '@/geometry/import/stl-loader';

const TEST_POINTS: Vector3Tuple[] = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [1.2, -0.7, 2.3],
  [-0.5, 1.8, -1.1],
];

describe('computeMirroredTransform', () => {
  it.each<{ plane: MirrorPlane; offset: number; transform: Transform }>([
    { plane: 'YZ', offset: 0, transform: { position: [2, 3, 4], rotation: [25, -40, 70], scale: [1.5, 2.5, 0.75] } },
    { plane: 'XZ', offset: -1.5, transform: { position: [1, 2, -3], rotation: [30, 90, 45], scale: [2, 0.5, 3] } },
    { plane: 'XY', offset: 4.25, transform: { position: [-2, 0.5, 1.5], rotation: [30, -90, 45], scale: [-1, 2, -0.5] } },
  ])('matches exact world reflection across $plane (offset=$offset) for arbitrary rotation and nonuniform scale', ({ plane, offset, transform }) => {
    const mirrored = computeMirroredTransform(transform, plane, offset);
    const axis = plane === 'YZ' ? 0 : plane === 'XZ' ? 1 : 2;
    for (const localPoint of TEST_POINTS) {
      const world = applyTransformToPoint(localPoint, transform);
      const expected: Vector3Tuple = [...world];
      expected[axis] = 2 * offset - world[axis];
      const actual = applyTransformToPoint(localPoint, mirrored);
      for (let i = 0; i < 3; i += 1) {
        expect(actual[i]).toBeCloseTo(expected[i], 9);
      }
    }
  });
});

describe('computeCircularTransform', () => {
  it.each<{ axis: PatternAxis; angle: number; center: Vector3Tuple; transform: Transform }>([
    { axis: 'Z', angle: 90, center: [0, 0, 0], transform: { position: [3, 0, 1], rotation: [15, -20, 35], scale: [1.2, 0.8, 2.1] } },
    { axis: 'Y', angle: -120, center: [2, -3, 5], transform: { position: [4, 1, 2], rotation: [30, 90, 45], scale: [2, 1, 0.5] } },
    { axis: 'X', angle: 37.5, center: [-1, 2, -4], transform: { position: [0.5, -1, 2], rotation: [-45, 60, -130], scale: [-1.5, 2, 1] } },
  ])('matches exact world rotation around $axis by $angle deg around center', ({ axis, angle, center, transform }) => {
    const rotated = computeCircularTransform(transform, axis, angle, center);
    const axisVec = axis === 'X' ? new THREE.Vector3(1, 0, 0) : axis === 'Y' ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(0, 0, 1);
    const rotMat = new THREE.Matrix4().makeRotationAxis(axisVec, THREE.MathUtils.degToRad(angle));
    const centerVec = new THREE.Vector3(...center);

    for (const localPoint of TEST_POINTS) {
      const world = new THREE.Vector3(...applyTransformToPoint(localPoint, transform));
      const expected = world.sub(centerVec).applyMatrix4(rotMat).add(centerVec);
      const actual = applyTransformToPoint(localPoint, rotated);
      expect(actual[0]).toBeCloseTo(expected.x, 9);
      expect(actual[1]).toBeCloseTo(expected.y, 9);
      expect(actual[2]).toBeCloseTo(expected.z, 9);
    }
  });
});

describe('duplicateBodiesCircular and mirrorBodies through the store', () => {
  it('creates circular pattern copies atomically with Undo/Redo, valid model checks, and CAD export compatibility', () => {
    useAppStore.getState().createProject('circular');
    const shape = generateShape({ shapeType: 'lBracket', width: 2, height: 3, thickness: 0.3, depth: 1 }, 'Bracket');
    shape.body.transform.position = [4, 0, 0];
    useAppStore.getState().addBodyWithTopology(shape.body, shape);
    shape.threeGeometry.dispose();

    const before = useAppStore.getState().ir.geometry;
    const created = useAppStore.getState().duplicateBodiesCircular([shape.body.id], 3, 'Z', 90, [0, 0, 0]);
    const after = useAppStore.getState().ir.geometry;

    expect(created).toHaveLength(3);
    expect(after.bodies).toHaveLength(4);
    expect(after.bodies[1].transform.position[0]).toBeCloseTo(0, 9);
    expect(after.bodies[1].transform.position[1]).toBeCloseTo(4, 9);
    expect(after.bodies[2].transform.position[0]).toBeCloseTo(-4, 9);
    expect(after.bodies[2].transform.position[1]).toBeCloseTo(0, 9);
    expect(after.bodies[3].transform.position[0]).toBeCloseTo(0, 9);
    expect(after.bodies[3].transform.position[1]).toBeCloseTo(-4, 9);

    const validation = validateModel(useAppStore.getState().ir);
    expect(validation.summary.error_count).toBe(0);
    expect(cadExportBodies(useAppStore.getState().ir)).toHaveLength(4);

    useAppStore.getState().undo();
    expect(useAppStore.getState().ir.geometry).toEqual(before);
    useAppStore.getState().redo();
    expect(useAppStore.getState().ir.geometry).toEqual(after);
  });

  it('mirrors bodies with unique names, independent topology, shared assets, and valid model checks', () => {
    useAppStore.getState().createProject('mirror');
    const imported = importSTL(
      new TextEncoder().encode('solid t\nfacet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 1 0\nendloop\nendfacet\nendsolid t').buffer,
      'part.stl',
    );
    expect(imported.success).toBe(true);
    imported.body!.transform.position = [3, 1, 0];
    useAppStore.getState().addBodyWithTopology(imported.body!, { faces: imported.faces, assets: [imported.asset!] });
    imported.geometry?.dispose();

    const beforeAssets = useAppStore.getState().ir.assets;
    const first = useAppStore.getState().mirrorBodies([imported.body!.id], 'YZ', 1);
    const second = useAppStore.getState().mirrorBodies([imported.body!.id], 'YZ', 1);
    const bodies = useAppStore.getState().ir.geometry.bodies;

    expect(first).toHaveLength(1);
    expect(second).toHaveLength(1);
    expect(bodies.map((b) => b.name)).toEqual(['part', 'part Mirror', 'part Mirror 2']);
    expect(bodies[1].transform.position).toEqual([-1, 1, 0]);
    expect(bodies[1].transform.scale).toEqual([-1, 1, 1]);
    expect(useAppStore.getState().ir.assets).toBe(beforeAssets);
    expect(validateModel(useAppStore.getState().ir).summary.error_count).toBe(0);
  });

  it('rejects invalid arguments, overflowing transforms, and excessive entities cleanly', () => {
    const shape = generateShape({ shapeType: 'box', width: 1, height: 1, depth: 1 }, 'B');
    shape.threeGeometry.dispose();
    const snapshot = { bodies: [shape.body], faces: shape.faces, edges: shape.edges, vertices: shape.vertices };

    expect(() => duplicateBodiesCircular(snapshot, [shape.body.id], 0, 'Z', 90, [0, 0, 0])).toThrow(/Copies/);
    expect(() => duplicateBodiesCircular(snapshot, [shape.body.id], MAX_PATTERN_COPIES + 1, 'Z', 90, [0, 0, 0])).toThrow(/Copies/);
    expect(() => duplicateBodiesCircular(snapshot, [shape.body.id], 2, 'Z', 0, [0, 0, 0])).toThrow(/Rotation angle/);
    expect(() => duplicateBodiesCircular(snapshot, [shape.body.id], 2, 'Z', Number.NaN, [0, 0, 0])).toThrow(/Rotation angle/);
    expect(() => duplicateBodiesCircular(snapshot, [shape.body.id], 2, 'Z', 90, [Number.NaN, 0, 0])).toThrow(/center/i);
    expect(() => duplicateBodiesCircular(snapshot, [shape.body.id], 1, 'Z', 180, [Number.MAX_VALUE, 0, 0])).toThrow(/coordinate range/);
    expect(duplicateBodiesCircular(snapshot, [], 2, 'Z', 90, [0, 0, 0]).createdBodyIds).toEqual([]);

    expect(() => mirrorBodies(snapshot, [shape.body.id], 'YZ', Number.NaN)).toThrow(/offset/i);
    expect(() => mirrorBodies(snapshot, [shape.body.id], 'YZ', Number.MAX_VALUE)).toThrow(/coordinate range/);
    expect(mirrorBodies(snapshot, [], 'YZ', 0).createdBodyIds).toEqual([]);

    const frame = generateShape({ shapeType: 'frame2d', spanX: 100, spanY: 30, columns: 100, floors: 10 });
    frame.threeGeometry.dispose();
    expect(() => duplicateBodiesCircular(
      { bodies: [frame.body], faces: frame.faces, edges: frame.edges, vertices: frame.vertices },
      [frame.body.id],
      100,
      'Z',
      10,
      [0, 0, 0],
    )).toThrow(/100,000 entities/);
  });
});
