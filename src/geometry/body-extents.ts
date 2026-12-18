import type { GeometryAsset, GeometryBody } from '@/core/ir/types';
import { nativeShapeBounds } from './native-bounds';
import type { Vector3Tuple } from './transforms';

/**
 * ボディのローカル軸方向の外形寸法(SI)。スケールを反映し、回転・移動は含まない。
 * ネイティブ形状、またはアセット境界を持つ取込形状（CAD/STL）に対応。境界不明時は null。
 */
export function bodyLocalExtents(body: GeometryBody, asset?: Pick<GeometryAsset, 'bounds'>): Vector3Tuple | null {
  const bounds = asset?.bounds ?? nativeShapeBounds(body.metadata);
  if (!bounds) return null;
  const { scale } = body.transform;
  return [0, 1, 2].map((axis) => (bounds.max[axis] - bounds.min[axis]) * Math.abs(scale[axis])) as Vector3Tuple;
}
