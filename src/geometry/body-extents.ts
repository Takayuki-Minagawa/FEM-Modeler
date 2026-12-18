import type { GeometryAsset, GeometryBody } from '@/core/ir/types';
import { nativeShapeBounds, type NativeShapeBounds } from './native-bounds';
import type { Vector3Tuple } from './transforms';

/**
 * Resolve validated, non-inverted, finite local bounds for a native or imported body.
 */
export function resolveValidBodyBounds(
  body: Pick<GeometryBody, 'metadata'>,
  asset?: Pick<GeometryAsset, 'bounds'>,
): NativeShapeBounds | null {
  const bounds = asset?.bounds ?? nativeShapeBounds(body.metadata);
  if (!bounds) return null;
  for (let axis = 0; axis < 3; axis += 1) {
    const min = bounds.min[axis];
    const max = bounds.max[axis];
    const span = max - min;
    if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(span) || span < 0) {
      return null;
    }
  }
  return bounds;
}

/**
 * ボディのローカル軸方向の外形寸法(SI)。スケールを反映し、回転・移動は含まない。
 * ネイティブ形状、またはアセット境界を持つ取込形状（CAD/STL）に対応。境界やスケールが不正時は null。
 */
export function bodyLocalExtents(body: GeometryBody, asset?: Pick<GeometryAsset, 'bounds'>): Vector3Tuple | null {
  const bounds = resolveValidBodyBounds(body, asset);
  if (!bounds) return null;
  const { scale } = body.transform;
  const extents: Vector3Tuple = [0, 0, 0];
  for (let axis = 0; axis < 3; axis += 1) {
    const s = Math.abs(scale[axis]);
    const extent = (bounds.max[axis] - bounds.min[axis]) * s;
    if (!Number.isFinite(s) || !Number.isFinite(extent) || extent < 0) {
      return null;
    }
    extents[axis] = extent;
  }
  return extents;
}
