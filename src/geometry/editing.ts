import * as THREE from 'three';
import { generateId } from '@/core/ir/id-generator';
import { uniqueNameInSet } from '@/core/ir/names';
import type {
  GeometryBody,
  GeometryEdge,
  GeometryFace,
  GeometryVertex,
  Transform,
} from '@/core/ir/types';
import { toRadiansTuple, type Vector3Tuple } from './transforms';

interface GeometrySnapshot {
  bodies: GeometryBody[];
  faces: GeometryFace[];
  edges: GeometryEdge[];
  vertices: GeometryVertex[];
}

export interface DuplicateBodiesResult {
  bodies: GeometryBody[];
  faces: GeometryFace[];
  edges: GeometryEdge[];
  vertices: GeometryVertex[];
  createdBodyIds: string[];
}

export type PatternAxis = 'X' | 'Y' | 'Z';
export type MirrorPlane = 'YZ' | 'XZ' | 'XY';

export const MAX_PATTERN_COPIES = 100;
export const MAX_PATTERN_ENTITIES = 100_000;

const ANGLE_ZERO_EPSILON = 1e-12;
const RELATIVE_ZERO_EPSILON = 1e-12;
const GIMBAL_LOCK_THRESHOLD = 1 - 1e-12;

function normalizeZero(value: number): number {
  return value === 0 ? 0 : value;
}

function cleanAngleZero(value: number): number {
  return Math.abs(value) < ANGLE_ZERO_EPSILON ? 0 : value;
}

function cleanRelativeZero(value: number, scaleRef: number): number {
  if (scaleRef > 0 && Math.abs(value) < scaleRef * RELATIVE_ZERO_EPSILON) {
    return 0;
  }
  return normalizeZero(value);
}

function cloneMetadata(metadata: Record<string, unknown>): Record<string, unknown> {
  if (typeof structuredClone === 'function') {
    return structuredClone(metadata);
  }
  return JSON.parse(JSON.stringify(metadata)) as Record<string, unknown>;
}

export function groupByBodyId<T extends { body_id: string }>(items: readonly T[]): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const item of items) {
    const bucket = grouped.get(item.body_id);
    if (bucket) {
      bucket.push(item);
    } else {
      grouped.set(item.body_id, [item]);
    }
  }
  return grouped;
}

function isTransformValid(transform: Transform): boolean {
  return transform.position.every(Number.isFinite)
    && transform.rotation.every(Number.isFinite)
    && transform.scale.every((value) => Number.isFinite(value) && value !== 0);
}

function rotationMatrixFromDegrees(rotation: Vector3Tuple): THREE.Matrix4 {
  const [rx, ry, rz] = toRadiansTuple(rotation);
  return new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'XYZ'));
}

/**
 * Extract intrinsic XYZ Euler angles (degrees) from a proper 3x3 rotation matrix
 * with a tight gimbal-lock threshold (1 - 1e-12) to avoid precision cliffs near ±90°.
 */
function degreesFromRotationMatrix(matrix: THREE.Matrix4): Vector3Tuple {
  const e = matrix.elements;
  const m11 = e[0], m21 = e[1];
  const m12 = e[4], m22 = e[5], m32 = e[6];
  const m13 = e[8], m23 = e[9], m33 = e[10];

  const ry = Math.asin(Math.max(-1, Math.min(1, m13)));
  let rx: number;
  let rz: number;
  if (Math.abs(m13) < GIMBAL_LOCK_THRESHOLD) {
    rx = Math.atan2(-m23, m33);
    rz = Math.atan2(-m12, m11);
  } else {
    rx = Math.atan2(m32, m22);
    rz = 0;
  }
  // Keep m21 referenced only if needed by future extensions; suppress unused check cleanly.
  void m21;

  return [
    cleanAngleZero(THREE.MathUtils.radToDeg(rx)),
    cleanAngleZero(THREE.MathUtils.radToDeg(ry)),
    cleanAngleZero(THREE.MathUtils.radToDeg(rz)),
  ];
}

/**
 * Compute exact mirror transform across a world-aligned plane:
 * - 'YZ': x = planeOffset (normal X)
 * - 'XZ': y = planeOffset (normal Y)
 * - 'XY': z = planeOffset (normal Z)
 *
 * Uses analytic Euler conjugation: for D = diag(s0, s1, s2) with det(D) = -1,
 * D * Rx(rx) * Ry(ry) * Rz(rz) * D = Rx(-s0 * rx) * Ry(-s1 * ry) * Rz(-s2 * rz),
 * and S' = D * S. This is exact to machine precision with zero gimbal-lock error
 * and zero shear for arbitrary 3D rotations and non-uniform scales.
 */
export function computeMirroredTransform(
  transform: Transform,
  plane: MirrorPlane,
  planeOffset: number,
): Transform {
  const axisIndex = plane === 'YZ' ? 0 : plane === 'XZ' ? 1 : 2;
  const signs: Vector3Tuple = [
    axisIndex === 0 ? -1 : 1,
    axisIndex === 1 ? -1 : 1,
    axisIndex === 2 ? -1 : 1,
  ];

  const reflectCoord = (axis: number): number => {
    const coord = transform.position[axis];
    if (axis !== axisIndex) return coord;
    const scaleRef = planeOffset === 0 ? 0 : Math.max(Math.abs(2 * planeOffset), Math.abs(coord));
    return cleanRelativeZero(2 * planeOffset - coord, scaleRef);
  };

  const position: Vector3Tuple = [reflectCoord(0), reflectCoord(1), reflectCoord(2)];
  const rotation: Vector3Tuple = [
    normalizeZero(-signs[0] * transform.rotation[0]),
    normalizeZero(-signs[1] * transform.rotation[1]),
    normalizeZero(-signs[2] * transform.rotation[2]),
  ];
  const scale: Vector3Tuple = [
    normalizeZero(transform.scale[0] * signs[0]),
    normalizeZero(transform.scale[1] * signs[1]),
    normalizeZero(transform.scale[2] * signs[2]),
  ];

  return { position, rotation, scale };
}

/**
 * Compute exact circular-pattern transform rotated by `angleDeg` around the
 * given world axis passing through `center`.
 */
export function computeCircularTransform(
  transform: Transform,
  axis: PatternAxis,
  angleDeg: number,
  center: Vector3Tuple,
): Transform {
  const axisVector = axis === 'X'
    ? new THREE.Vector3(1, 0, 0)
    : axis === 'Y'
      ? new THREE.Vector3(0, 1, 0)
      : new THREE.Vector3(0, 0, 1);
  const stepRot = new THREE.Matrix4().makeRotationAxis(axisVector, THREE.MathUtils.degToRad(angleDeg));

  const relative = new THREE.Vector3(
    transform.position[0] - center[0],
    transform.position[1] - center[1],
    transform.position[2] - center[2],
  );
  const radius = relative.length();
  relative.applyMatrix4(stepRot);

  const position: Vector3Tuple = [
    cleanRelativeZero(center[0] + relative.x, Math.max(radius, Math.abs(center[0]))),
    cleanRelativeZero(center[1] + relative.y, Math.max(radius, Math.abs(center[1]))),
    cleanRelativeZero(center[2] + relative.z, Math.max(radius, Math.abs(center[2]))),
  ];

  const combinedRot = new THREE.Matrix4().multiplyMatrices(stepRot, rotationMatrixFromDegrees(transform.rotation));
  const rotation = degreesFromRotationMatrix(combinedRot);
  const scale: Vector3Tuple = [...transform.scale];

  return { position, rotation, scale };
}

interface CopySpec {
  source: GeometryBody;
  baseName: string;
  transform: Transform;
}

function emptyResult(): DuplicateBodiesResult {
  return { bodies: [], faces: [], edges: [], vertices: [], createdBodyIds: [] };
}

function cloneBodiesWithSpecs(
  geometry: GeometrySnapshot,
  selectedBodies: GeometryBody[],
  copiesPerBody: number,
  buildSpecs: (bodies: GeometryBody[]) => CopySpec[],
): DuplicateBodiesResult {
  const selected = new Set(selectedBodies.map((body) => body.id));
  const entityCount = selectedBodies.length
    + geometry.faces.filter((entity) => selected.has(entity.body_id)).length
    + geometry.edges.filter((entity) => selected.has(entity.body_id)).length
    + geometry.vertices.filter((entity) => selected.has(entity.body_id)).length;
  if (entityCount * copiesPerBody > MAX_PATTERN_ENTITIES) {
    throw new Error(`A pattern may create at most ${MAX_PATTERN_ENTITIES.toLocaleString('en-US')} entities. Reduce the copies or selected bodies. / 複製数または選択ボディ数を減らしてください。`);
  }

  const specs = buildSpecs(selectedBodies);
  if (specs.some((spec) => !isTransformValid(spec.transform))) {
    throw new Error('Pattern positions exceed the finite coordinate range. / 複製位置が数値の範囲を超えています。');
  }

  const facesByBody = groupByBodyId(geometry.faces);
  const edgesByBody = groupByBodyId(geometry.edges);
  const verticesByBody = groupByBodyId(geometry.vertices);

  const newBodies: GeometryBody[] = [];
  const newFaces: GeometryFace[] = [];
  const newEdges: GeometryEdge[] = [];
  const newVertices: GeometryVertex[] = [];
  const createdBodyIds: string[] = [];
  const usedNames = new Set(geometry.bodies.map((body) => body.name));

  for (const spec of specs) {
    const body = spec.source;
    const vertexIdMap = new Map<string, string>();
    const bodyVertices = verticesByBody.get(body.id) ?? [];
    const bodyEdges = edgesByBody.get(body.id) ?? [];
    const bodyFaces = facesByBody.get(body.id) ?? [];
    const newBodyId = generateId('body');
    const name = uniqueNameInSet(spec.baseName, usedNames);
    usedNames.add(name);

    const clonedBody: GeometryBody = {
      ...body,
      id: newBodyId,
      name,
      transform: spec.transform,
      metadata: cloneMetadata(body.metadata),
    };

    for (const vertex of bodyVertices) {
      const newVertexId = generateId('vertex');
      vertexIdMap.set(vertex.id, newVertexId);
      newVertices.push({
        ...vertex,
        id: newVertexId,
        body_id: newBodyId,
        position: [...vertex.position] as Vector3Tuple,
      });
    }

    for (const edge of bodyEdges) {
      const [startId, endId] = edge.vertex_ids;
      const mappedStart = vertexIdMap.get(startId);
      const mappedEnd = vertexIdMap.get(endId);
      if (!mappedStart || !mappedEnd) {
        continue;
      }
      newEdges.push({
        ...edge,
        id: generateId('edge'),
        body_id: newBodyId,
        vertex_ids: [mappedStart, mappedEnd],
      });
    }

    for (const face of bodyFaces) {
      newFaces.push({
        ...face,
        id: generateId('face'),
        body_id: newBodyId,
        normal: face.normal ? [...face.normal] as Vector3Tuple : undefined,
        triangle_indices: [...face.triangle_indices],
      });
    }

    newBodies.push(clonedBody);
    createdBodyIds.push(newBodyId);
  }

  return {
    bodies: newBodies,
    faces: newFaces,
    edges: newEdges,
    vertices: newVertices,
    createdBodyIds,
  };
}

export function duplicateBodiesLinear(
  geometry: GeometrySnapshot,
  bodyIds: string[],
  copies: number,
  offset: Vector3Tuple,
): DuplicateBodiesResult {
  if (!Number.isInteger(copies) || copies < 1 || copies > MAX_PATTERN_COPIES) {
    throw new Error(`Copies must be an integer between 1 and ${MAX_PATTERN_COPIES}. / 複製数は1〜${MAX_PATTERN_COPIES}の整数にしてください。`);
  }
  if (!offset.every(Number.isFinite)) {
    throw new Error('Pattern offsets must be finite numbers. / オフセットには有限の数値を指定してください。');
  }
  if (bodyIds.length === 0) return emptyResult();

  const selectedBodies = geometry.bodies.filter((body) => bodyIds.includes(body.id));
  if (selectedBodies.length === 0) return emptyResult();

  return cloneBodiesWithSpecs(geometry, selectedBodies, copies, (bodies) => {
    const specs: CopySpec[] = [];
    for (let copyIndex = 1; copyIndex <= copies; copyIndex += 1) {
      for (const body of bodies) {
        specs.push({
          source: body,
          baseName: `${body.name} Copy ${copyIndex}`,
          transform: {
            position: [
              body.transform.position[0] + offset[0] * copyIndex,
              body.transform.position[1] + offset[1] * copyIndex,
              body.transform.position[2] + offset[2] * copyIndex,
            ],
            rotation: [...body.transform.rotation] as Vector3Tuple,
            scale: [...body.transform.scale] as Vector3Tuple,
          },
        });
      }
    }
    return specs;
  });
}

export function duplicateBodiesCircular(
  geometry: GeometrySnapshot,
  bodyIds: string[],
  copies: number,
  axis: PatternAxis,
  angleDeg: number,
  center: Vector3Tuple,
): DuplicateBodiesResult {
  if (!Number.isInteger(copies) || copies < 1 || copies > MAX_PATTERN_COPIES) {
    throw new Error(`Copies must be an integer between 1 and ${MAX_PATTERN_COPIES}. / 複製数は1〜${MAX_PATTERN_COPIES}の整数にしてください。`);
  }
  if (!Number.isFinite(angleDeg) || angleDeg === 0) {
    throw new Error('Rotation angle must be a finite nonzero number. / 回転角には0以外の有限の数値を指定してください。');
  }
  if (!Number.isFinite(angleDeg * copies)) {
    throw new Error('Pattern positions exceed the finite coordinate range. / 複製位置が数値の範囲を超えています。');
  }
  if (!center.every(Number.isFinite)) {
    throw new Error('Pattern center coordinates must be finite numbers. / 中心座標には有限の数値を指定してください。');
  }
  if (bodyIds.length === 0) return emptyResult();

  const selectedBodies = geometry.bodies.filter((body) => bodyIds.includes(body.id));
  if (selectedBodies.length === 0) return emptyResult();

  return cloneBodiesWithSpecs(geometry, selectedBodies, copies, (bodies) => {
    const specs: CopySpec[] = [];
    for (let copyIndex = 1; copyIndex <= copies; copyIndex += 1) {
      const totalAngle = angleDeg * copyIndex;
      for (const body of bodies) {
        specs.push({
          source: body,
          baseName: `${body.name} Copy ${copyIndex}`,
          transform: computeCircularTransform(body.transform, axis, totalAngle, center),
        });
      }
    }
    return specs;
  });
}

export function mirrorBodies(
  geometry: GeometrySnapshot,
  bodyIds: string[],
  plane: MirrorPlane,
  planeOffset = 0,
): DuplicateBodiesResult {
  if (!Number.isFinite(planeOffset)) {
    throw new Error('Mirror plane offset must be a finite number. / ミラー平面の位置には有限の数値を指定してください。');
  }
  if (bodyIds.length === 0) return emptyResult();

  const selectedBodies = geometry.bodies.filter((body) => bodyIds.includes(body.id));
  if (selectedBodies.length === 0) return emptyResult();

  return cloneBodiesWithSpecs(geometry, selectedBodies, 1, (bodies) =>
    bodies.map((body) => ({
      source: body,
      baseName: `${body.name} Mirror`,
      transform: computeMirroredTransform(body.transform, plane, planeOffset),
    })),
  );
}
