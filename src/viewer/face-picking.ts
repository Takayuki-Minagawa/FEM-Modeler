import type { GeometryBody, GeometryFace } from '@/core/ir/types';

export interface Vector3Like {
  x: number;
  y: number;
  z: number;
}

export interface FacePickHit {
  faceIndex?: number | null;
  normal?: Vector3Like | null;
  getLocalPoint?: () => Vector3Like;
}

/**
 * Resolve a 3D mesh click hit to a topological GeometryFace of a solid body.
 * Matches explicit triangle indices first, then falls back to face normals and
 * analytic surface classification for curved primitives (cylinder, pipe, holed plate).
 */
export function resolvePickedFace(
  body: Pick<GeometryBody, 'metadata'>,
  bodyFaces: readonly GeometryFace[],
  hit: FacePickHit,
): GeometryFace | undefined {
  const triangleIndex = hit.faceIndex;
  const face = triangleIndex == null
    ? undefined
    : bodyFaces.find((item) => item.triangle_indices.includes(triangleIndex));

  if (face || !hit.normal) {
    return face;
  }

  const normalLen = Math.hypot(hit.normal.x, hit.normal.y, hit.normal.z);
  if (!Number.isFinite(normalLen) || normalLen <= 1e-12) {
    return undefined;
  }
  const nx = hit.normal.x / normalLen;
  const ny = hit.normal.y / normalLen;
  const nz = hit.normal.z / normalLen;

  const scored = bodyFaces
    .filter((item) => item.normal)
    .map((item) => ({
      item,
      score: item.normal![0] * nx + item.normal![1] * ny + item.normal![2] * nz,
    }))
    .sort((left, right) => right.score - left.score);

  if (scored[0]?.score >= 0.9 && (scored[1] === undefined || scored[0].score - scored[1].score > 1e-6)) {
    return scored[0].item;
  }

  const shapeType = String(body.metadata.shapeType ?? '');
  if (shapeType === 'cylinder' && Math.abs(ny) < 0.9) {
    return bodyFaces.find((item) => item.name === 'side');
  }

  if ((shapeType === 'pipe' || shapeType === 'plateWithHole') && Math.abs(ny) < 0.9 && hit.getLocalPoint) {
    const localPoint = hit.getLocalPoint();
    if (shapeType === 'pipe') {
      const radius = Math.hypot(localPoint.x, localPoint.z);
      const outerRadius = Number(body.metadata.outerRadius);
      const innerRadius = Number(body.metadata.innerRadius);
      if (Number.isFinite(radius) && Number.isFinite(outerRadius) && Number.isFinite(innerRadius)) {
        const targetName = Math.abs(radius - outerRadius) <= Math.abs(radius - innerRadius)
          ? 'outer_surface'
          : 'inner_surface';
        return bodyFaces.find((item) => item.name === targetName);
      }
    }
    if (shapeType === 'plateWithHole') {
      const width = Number(body.metadata.width);
      const depth = Number(body.metadata.depth);
      const holeRadius = Number(body.metadata.holeRadius);
      const radial = Math.hypot(localPoint.x, localPoint.z);
      const distances = [
        ['hole_surface', Math.abs(radial - holeRadius)],
        ['right', Math.abs(localPoint.x - width / 2)],
        ['left', Math.abs(localPoint.x + width / 2)],
        ['front', Math.abs(localPoint.z - depth / 2)],
        ['back', Math.abs(localPoint.z + depth / 2)],
      ] as const;
      const nearest = distances
        .filter(([, distance]) => Number.isFinite(distance))
        .sort((left, right) => left[1] - right[1])[0];
      const scaleBasis = Math.max(1, ...[width, depth, holeRadius].filter(Number.isFinite));
      const tolerance = scaleBasis * 1e-5;
      if (nearest && nearest[1] <= tolerance) {
        return bodyFaces.find((item) => item.name === nearest[0]);
      }
    }
  }

  return undefined;
}
