import type { GeometryAsset, GeometryBody } from '@/core/ir/types';
import { resolveValidBodyBounds } from '@/geometry/body-extents';
import type { TupleInput } from './tuple-inputs';

export function estimatePatternOffset(
  body: GeometryBody | null,
  asset?: Pick<GeometryAsset, 'bounds'>,
): TupleInput {
  if (!body) {
    return ['2', '0', '0'];
  }

  const rawScaleX = body.transform.scale[0];
  const scaleX = Number.isFinite(rawScaleX) ? Math.max(Math.abs(rawScaleX), 0.01) : 1;
  const bounds = resolveValidBodyBounds(body, asset);
  const rawX = bounds ? bounds.max[0] - bounds.min[0] : 2;
  const offsetX = rawX * scaleX + 0.5;

  return [Number.isFinite(offsetX) ? String(offsetX) : '2', '0', '0'];
}

export function bodyEditorKey(body: GeometryBody): string {
  const { position, rotation, scale } = body.transform;
  return `${body.id}:${body.name}:${body.visible}:${position}:${rotation}:${scale}`;
}
