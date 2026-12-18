import type { GeometryAsset, GeometryBody } from '@/core/ir/types';
import { nativeShapeBounds } from '@/geometry/native-bounds';
import type { TupleInput } from './tuple-inputs';

export function estimatePatternOffset(
  body: GeometryBody | null,
  asset?: Pick<GeometryAsset, 'bounds'>,
): TupleInput {
  if (!body) {
    return ['2', '0', '0'];
  }

  const scaleX = Math.max(Math.abs(body.transform.scale[0]), 0.01);
  const bounds = asset?.bounds ?? nativeShapeBounds(body.metadata);
  const rawX = bounds ? bounds.max[0] - bounds.min[0] : 2;
  const stepX = rawX * scaleX;

  return [String(stepX + 0.5), '0', '0'];
}

export function bodyEditorKey(body: GeometryBody): string {
  const { position, rotation, scale } = body.transform;
  return `${body.id}:${body.name}:${body.visible}:${position}:${rotation}:${scale}`;
}
