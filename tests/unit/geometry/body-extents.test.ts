import { describe, expect, it } from 'vitest';
import { bodyLocalExtents } from '@/geometry/body-extents';
import { generateShape } from '@/geometry/primitives/generators';
import { estimatePatternOffset } from '@/ui/forms/geometry/body-editing';

describe('bodyLocalExtents', () => {
  it('returns box dimensions', () => {
    const { body } = generateShape({ shapeType: 'box', width: 2, height: 3, depth: 4 }, 'B');
    expect(bodyLocalExtents(body)).toEqual([2, 3, 4]);
  });
  it('applies absolute scale including negative values', () => {
    const { body } = generateShape({ shapeType: 'box', width: 2, height: 3, depth: 4 }, 'B');
    body.transform.scale = [2, -1, 0.5];
    expect(bodyLocalExtents(body)).toEqual([4, 3, 2]);
  });
  it('returns null for non-native shapes without asset bounds', () => {
    const { body } = generateShape({ shapeType: 'box', width: 1, height: 1, depth: 1 }, 'B');
    body.metadata = { shapeType: 'imported_stl' };
    expect(bodyLocalExtents(body)).toBeNull();
  });
  it('computes scaled extents for imported shapes when asset bounds are provided', () => {
    const { body } = generateShape({ shapeType: 'box', width: 1, height: 1, depth: 1 }, 'CAD');
    body.metadata = { shapeType: 'imported_cad' };
    body.transform.scale = [2, -0.5, 3];
    const extents = bodyLocalExtents(body, { bounds: { min: [-1, 0, 2], max: [3, 4, 5] } });
    expect(extents).toEqual([8, 2, 9]);
  });
});

describe('estimatePatternOffset', () => {
  it('derives X offset from native shape bounds and scale', () => {
    const { body } = generateShape({ shapeType: 'cylinder', radius: 1.5, height: 4, segments: 16 }, 'C');
    body.transform.scale = [2, 1, 1];
    expect(estimatePatternOffset(body)).toEqual(['6.5', '0', '0']);
  });
  it('uses imported asset bounds when available and falls back cleanly otherwise', () => {
    const { body } = generateShape({ shapeType: 'box', width: 1, height: 1, depth: 1 }, 'CAD');
    body.metadata = { shapeType: 'imported_cad' };
    expect(estimatePatternOffset(body, { bounds: { min: [0, 0, 0], max: [5, 1, 1] } })).toEqual(['5.5', '0', '0']);
    expect(estimatePatternOffset(body)).toEqual(['2.5', '0', '0']);
    expect(estimatePatternOffset(null)).toEqual(['2', '0', '0']);
  });
});
