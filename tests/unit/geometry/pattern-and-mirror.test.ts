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
import type { NamedSelection, Transform } from '@/core/ir/types';
import { useAppStore } from '@/state/store';
import { validateModel } from '@/modeling/validation';
import { cadExportBodies } from '@/export/cad/exporter';
import { importSTL } from '@/geometry/import/stl-loader';
import { previewSelectionEdit } from '@/core/selections/query';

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
    { plane: 'YZ', offset: 0.5, transform: { position: [1, -2, 3], rotation: [30, 89.99, 45], scale: [1.5, 2, 0.5] } },
    { plane: 'XZ', offset: 2, transform: { position: [-1, 3, 2], rotation: [15, -89.99, -60], scale: [1, 1.5, 2] } },
  ])('matches exact world reflection across $plane (offset=$offset) for arbitrary/near-gimbal-lock rotation and nonuniform scale', ({ plane, offset, transform }) => {
    const mirrored = computeMirroredTransform(transform, plane, offset);
    const axis = plane === 'YZ' ? 0 : plane === 'XZ' ? 1 : 2;
    for (const localPoint of TEST_POINTS) {
      const world = applyTransformToPoint(localPoint, transform);
      const expected: Vector3Tuple = [...world];
      expected[axis] = 2 * offset - world[axis];
      const actual = applyTransformToPoint(localPoint, mirrored);
      for (let i = 0; i < 3; i += 1) {
        expect(actual[i]).toBeCloseTo(expected[i], 11);
      }
    }
  });

  it('preserves microscopic nonzero scales and positions without clamping them to zero', () => {
    const tiny: Transform = {
      position: [5e-13, -3e-13, 2e-13],
      rotation: [10, 20, 30],
      scale: [5e-13, 1e-15, 2e-20],
    };
    const mirrored = computeMirroredTransform(tiny, 'YZ', 0);
    expect(mirrored.position).toEqual([-5e-13, -3e-13, 2e-13]);
    expect(mirrored.scale).toEqual([-5e-13, 1e-15, 2e-20]);
  });

  it('acts as an exact involution when mirroring twice across the same plane', () => {
    const original: Transform = {
      position: [2.5, -1.25, 0.75],
      rotation: [30, 89.99, -45],
      scale: [1.5, 0.75, 2.25],
    };
    const once = computeMirroredTransform(original, 'YZ', 1.5);
    const twice = computeMirroredTransform(once, 'YZ', 1.5);
    expect(twice.scale).toEqual(original.scale);
    expect(twice.rotation).toEqual(original.rotation);
    for (const localPoint of TEST_POINTS) {
      const p0 = applyTransformToPoint(localPoint, original);
      const p2 = applyTransformToPoint(localPoint, twice);
      for (let i = 0; i < 3; i += 1) {
        expect(p2[i]).toBeCloseTo(p0[i], 11);
      }
    }
  });
});

describe('computeCircularTransform', () => {
  it.each<{ axis: PatternAxis; angle: number; center: Vector3Tuple; transform: Transform }>([
    { axis: 'Z', angle: 90, center: [0, 0, 0], transform: { position: [3, 0, 1], rotation: [15, -20, 35], scale: [1.2, 0.8, 2.1] } },
    { axis: 'Y', angle: -120, center: [2, -3, 5], transform: { position: [4, 1, 2], rotation: [30, 90, 45], scale: [2, 1, 0.5] } },
    { axis: 'X', angle: 37.5, center: [-1, 2, -4], transform: { position: [0.5, -1, 2], rotation: [-45, 60, -130], scale: [-1.5, 2, 1] } },
    { axis: 'Y', angle: 89.99, center: [0, 0, 0], transform: { position: [1, 0, 0], rotation: [20, 0, 35], scale: [1, 2, 0.5] } },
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

  it('preserves microscopic radii and cleans relative trig cancellation at large radii', () => {
    const tiny = computeCircularTransform(
      { position: [5e-13, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      'Z',
      90,
      [0, 0, 0],
    );
    expect(tiny.position[0]).toBe(0);
    expect(tiny.position[1]).toBeCloseTo(5e-13, 22);

    const large = computeCircularTransform(
      { position: [1e6, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
      'Z',
      90,
      [0, 0, 0],
    );
    expect(large.position[0]).toBe(0);
    expect(large.position[1]).toBeCloseTo(1e6, 6);
  });
});

describe('duplicateBodiesCircular and mirrorBodies through the store', () => {
  it('creates multi-body circular pattern copies atomically with Undo/Redo, valid model checks, and CAD export compatibility', () => {
    useAppStore.getState().createProject('circular');
    const shapeA = generateShape({ shapeType: 'lBracket', width: 2, height: 3, thickness: 0.3, depth: 1 }, 'BracketA');
    shapeA.body.transform.position = [4, 0, 0];
    const shapeB = generateShape({ shapeType: 'box', width: 1, height: 1, depth: 1 }, 'BlockB');
    shapeB.body.transform.position = [2, 1, 0];
    useAppStore.getState().addBodyWithTopology(shapeA.body, shapeA);
    useAppStore.getState().addBodyWithTopology(shapeB.body, shapeB);
    shapeA.threeGeometry.dispose();
    shapeB.threeGeometry.dispose();

    const before = useAppStore.getState().ir.geometry;
    const created = useAppStore.getState().duplicateBodiesCircular([shapeA.body.id, shapeB.body.id], 3, 'Z', 90, [0, 0, 0]);
    const after = useAppStore.getState().ir.geometry;

    expect(created).toHaveLength(6);
    expect(after.bodies).toHaveLength(8);
    expect(after.bodies[2].transform.position[0]).toBeCloseTo(0, 9);
    expect(after.bodies[2].transform.position[1]).toBeCloseTo(4, 9);
    expect(after.bodies[3].transform.position[0]).toBeCloseTo(-1, 9);
    expect(after.bodies[3].transform.position[1]).toBeCloseTo(2, 9);

    const validation = validateModel(useAppStore.getState().ir);
    expect(validation.summary.error_count).toBe(0);
    expect(cadExportBodies(useAppStore.getState().ir)).toHaveLength(8);

    useAppStore.getState().undo();
    expect(useAppStore.getState().ir.geometry).toEqual(before);
    useAppStore.getState().redo();
    expect(useAppStore.getState().ir.geometry).toEqual(after);
  });

  it('mirrors native solid bodies with remapped edges/vertices, Undo/Redo, CAD export, and accurate selection queries', () => {
    useAppStore.getState().createProject('mirror-native');
    const box = generateShape({ shapeType: 'box', width: 2, height: 2, depth: 2 }, 'Box');
    box.body.transform.position = [3, 0, 0];
    useAppStore.getState().addBodyWithTopology(box.body, box);
    box.threeGeometry.dispose();

    const before = useAppStore.getState().ir.geometry;
    const created = useAppStore.getState().mirrorBodies([box.body.id], 'YZ', 0);
    const ir = useAppStore.getState().ir;
    expect(created).toHaveLength(1);
    const mirroredId = created[0];
    const mirroredVertices = ir.geometry.vertices.filter((v) => v.body_id === mirroredId);
    const mirroredEdges = ir.geometry.edges.filter((e) => e.body_id === mirroredId);
    const mirroredVertexIds = new Set(mirroredVertices.map((v) => v.id));
    expect(mirroredVertices).toHaveLength(box.vertices.length);
    expect(mirroredEdges).toHaveLength(box.edges.length);
    expect(mirroredEdges.every((edge) => edge.vertex_ids.every((id) => mirroredVertexIds.has(id)))).toBe(true);

    expect(validateModel(ir).summary.error_count).toBe(0);
    expect(cadExportBodies(ir)).toHaveLength(2);

    // Downstream selection queries on mirrored body:
    // Original box spans x in [2, 4]; mirrored box spans x in [-4, -2].
    // Its local 'right' face (+X) becomes world -X face at x = -4; local 'left' (-X) becomes world +X face at x = -2.
    const faceSelection: NamedSelection = {
      id: 'ns_test', name: 'test', display_name: 'test', target_dimension: 2, entity_type: 'face',
      member_refs: [], color: '#fff', description: '', created_by: 'user', status: 'active', usages: [],
    };
    const negXRange = previewSelectionEdit(ir, faceSelection, {
      version: 1, coordinate_frame: 'world', length_unit: 'm',
      operation: 'replace', base_member_refs: [],
      predicate: { kind: 'coordinate_range', axis: 0, min: -4.1, max: -3.9 },
    });
    expect(negXRange.matchedRefs).toHaveLength(1);
    const mirroredOuterFace = ir.geometry.faces.find((f) => f.id === negXRange.matchedRefs[0])!;
    expect(mirroredOuterFace.body_id).toBe(mirroredId);

    const posXNormals = previewSelectionEdit(ir, faceSelection, {
      version: 1, coordinate_frame: 'world', length_unit: 'm',
      operation: 'replace', base_member_refs: [],
      predicate: { kind: 'face_normal', direction: [1, 0, 0], tolerance_degrees: 5 },
    });
    expect(posXNormals.matchedRefs.filter((id) => ir.geometry.faces.find((f) => f.id === id)?.body_id === mirroredId)).toHaveLength(1);

    useAppStore.getState().undo();
    expect(useAppStore.getState().ir.geometry).toEqual(before);
    useAppStore.getState().redo();
    expect(useAppStore.getState().ir.geometry.bodies).toHaveLength(2);
  });

  it('mirrors multi-body STL selections with unique names and shared assets', () => {
    useAppStore.getState().createProject('mirror-stl');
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

  it('leaves state and undo history untouched for unknown body IDs', () => {
    useAppStore.getState().createProject('noop');
    const before = useAppStore.getState().ir;
    expect(useAppStore.getState().duplicateBodiesCircular(['missing'], 2, 'Z', 90, [0, 0, 0])).toEqual([]);
    expect(useAppStore.getState().mirrorBodies(['missing'], 'YZ', 0)).toEqual([]);
    expect(useAppStore.getState().ir).toBe(before);
    expect(useAppStore.getState().canUndo).toBe(false);
  });

  it('rejects invalid arguments, angle/coordinate overflows, and excessive entities cleanly without mutating state', () => {
    const shape = generateShape({ shapeType: 'box', width: 1, height: 1, depth: 1 }, 'B');
    shape.threeGeometry.dispose();
    const snapshot = { bodies: [shape.body], faces: shape.faces, edges: shape.edges, vertices: shape.vertices };

    expect(() => duplicateBodiesCircular(snapshot, [shape.body.id], 0, 'Z', 90, [0, 0, 0])).toThrow(/Copies/);
    expect(() => duplicateBodiesCircular(snapshot, [shape.body.id], MAX_PATTERN_COPIES + 1, 'Z', 90, [0, 0, 0])).toThrow(/Copies/);
    expect(() => duplicateBodiesCircular(snapshot, [shape.body.id], 2, 'Z', 0, [0, 0, 0])).toThrow(/Rotation angle/);
    expect(() => duplicateBodiesCircular(snapshot, [shape.body.id], 2, 'Z', Number.NaN, [0, 0, 0])).toThrow(/Rotation angle/);
    expect(() => duplicateBodiesCircular(snapshot, [shape.body.id], 2, 'Z', 1e308, [0, 0, 0])).toThrow(/coordinate range/);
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

    // Mirror hitting MAX_PATTERN_ENTITIES via multi-body snapshot leaves state untouched
    const hugeVertices = Array.from({ length: 100_001 }, (_, i) => ({
      id: `v_${i}`, name: `v${i}`, body_id: shape.body.id, position: [0, 0, 0] as Vector3Tuple,
    }));
    expect(() => mirrorBodies(
      { bodies: [shape.body], faces: [], edges: [], vertices: hugeVertices },
      [shape.body.id],
      'YZ',
      0,
    )).toThrow(/100,000 entities/);
  });
});
