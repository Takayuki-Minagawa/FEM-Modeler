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

const ZERO_EPSILON = 1e-12;

function cleanZero(value: number): number {
  return Math.abs(value) < ZERO_EPSILON ? 0 : value;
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

function degreesFromRotationMatrix(matrix: THREE.Matrix4): Vector3Tuple {
  const euler = new THREE.Euler().setFromRotationMatrix(matrix, 'XYZ');
  return [
    cleanZero(THREE.MathUtils.radToDeg(euler.x)),
    cleanZero(THREE.MathUtils.radToDeg(euler.y)),
    cleanZero(THREE.MathUtils.radToDeg(euler.z)),
  ];
}

/**
 * Compute exact mirror transform across a world-aligned plane:
 * - 'YZ': x = planeOffset (normal X)
 * - 'XZ': y = planeOffset (normal Y)
 * - 'XY': z = planeOffset (normal Z)
 *
 * Uses conjugation R' = D * R * D and S' = D * S (where D = diag(±1)) so
 * T(p') * R' * S' = F * T(p) * R * S holds exactly for arbitrary 3D rotation
 * and non-uniform scale without introducing shear.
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

  const position: Vector3Tuple = [
    axisIndex === 0 ? cleanZero(2 * planeOffset - transform.position[0]) : transform.position[0],
    axisIndex === 1 ? cleanZero(2 * planeOffset - transform.position[1]) : transform.position[1],
    axisIndex === 2 ? cleanZero(2 * planeOffset - transform.position[2]) : transform.position[2],
  ];

  const rotMat = rotationMatrixFromDegrees(transform.rotation);
  const diagMat = new THREE.Matrix4().makeScale(signs[0], signs[1], signs[2]);
  const mirroredRotMat = new THREE.Matrix4().multiplyMatrices(diagMat, rotMat).multiply(diagMat);
  const rotation = degreesFromRotationMatrix(mirroredRotMat);

  const scale: Vector3Tuple = [
    cleanZero(transform.scale[0] * signs[0]),
    cleanZero(transform.scale[1] * signs[1]),
    cleanZero(transform.scale[2] * signs[2]),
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
  ).applyMatrix4(stepRot);
  const position: Vector3Tuple = [
    cleanZero(center[0] + relative.x),
    cleanZero(center[1] + relative.y),
    cleanZero(center[2] + relative.z),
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
