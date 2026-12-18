import { describe, expect, it } from 'vitest';
import { bodyLocalExtents, resolveValidBodyBounds } from '@/geometry/body-extents';
import { generateShape } from '@/geometry/primitives/generators';
import { estimatePatternOffset } from '@/ui/forms/geometry/body-editing';

describe('bodyLocalExtents', () => {
  it('returns box dimensions', () => {
    const generated = generateShape({ shapeType: 'box', width: 2, height: 3, depth: 4 }, 'B');
    generated.threeGeometry.dispose();
    expect(bodyLocalExtents(generated.body)).toEqual([2, 3, 4]);
  });

  it('applies absolute scale including negative values', () => {
    const generated = generateShape({ shapeType: 'box', width: 2, height: 3, depth: 4 }, 'B');
    generated.threeGeometry.dispose();
    generated.body.transform.scale = [2, -1, 0.5];
    expect(bodyLocalExtents(generated.body)).toEqual([4, 3, 2]);
  });

  it('returns null for non-native shapes without asset bounds', () => {
    const generated = generateShape({ shapeType: 'box', width: 1, height: 1, depth: 1 }, 'B');
    generated.threeGeometry.dispose();
    generated.body.metadata = { shapeType: 'imported_stl' };
    expect(bodyLocalExtents(generated.body)).toBeNull();
  });

  it('computes scaled extents for imported shapes when asset bounds are provided', () => {
    const generated = generateShape({ shapeType: 'box', width: 1, height: 1, depth: 1 }, 'CAD');
    generated.threeGeometry.dispose();
    generated.body.metadata = { shapeType: 'imported_cad' };
    generated.body.transform.scale = [2, -0.5, 3];
    const extents = bodyLocalExtents(generated.body, { bounds: { min: [-1, 0, 2], max: [3, 4, 5] } });
    expect(extents).toEqual([8, 2, 9]);
  });

  it('returns null for inverted, overflowing, or non-finite bounds and scales', () => {
    const generated = generateShape({ shapeType: 'box', width: 2, height: 2, depth: 2 }, 'B');
    generated.threeGeometry.dispose();
    expect(resolveValidBodyBounds(generated.body, { bounds: { min: [5, 0, 0], max: [1, 1, 1] } })).toBeNull();
    expect(resolveValidBodyBounds(generated.body, { bounds: { min: [-1e308, 0, 0], max: [1e308, 1, 1] } })).toBeNull();
    expect(bodyLocalExtents(generated.body, { bounds: { min: [5, 0, 0], max: [1, 1, 1] } })).toBeNull();
    generated.body.transform.scale = [Number.NaN, 1, 1];
    expect(bodyLocalExtents(generated.body)).toBeNull();
  });
});

describe('estimatePatternOffset', () => {
  it('derives X offset from native shape bounds and scale', () => {
    const generated = generateShape({ shapeType: 'cylinder', radius: 1.5, height: 4, segments: 16 }, 'C');
    generated.threeGeometry.dispose();
    generated.body.transform.scale = [-2, 1, 1];
    expect(estimatePatternOffset(generated.body)).toEqual(['6.5', '0', '0']);
    generated.body.transform.scale = [0, 1, 1];
    expect(estimatePatternOffset(generated.body)).toEqual([String(3 * 0.01 + 0.5), '0', '0']);
  });

  it('uses imported asset bounds when valid and falls back cleanly otherwise', () => {
    const generated = generateShape({ shapeType: 'box', width: 1, height: 1, depth: 1 }, 'CAD');
    generated.threeGeometry.dispose();
    generated.body.metadata = { shapeType: 'imported_cad' };
    expect(estimatePatternOffset(generated.body, { bounds: { min: [0, 0, 0], max: [5, 1, 1] } })).toEqual(['5.5', '0', '0']);
    expect(estimatePatternOffset(generated.body, { bounds: { min: [5, 0, 0], max: [1, 1, 1] } })).toEqual(['2.5', '0', '0']);
    expect(estimatePatternOffset(generated.body)).toEqual(['2.5', '0', '0']);
    generated.body.transform.scale = [Number.NaN, 1, 1];
    expect(estimatePatternOffset(generated.body)).toEqual(['2.5', '0', '0']);
    expect(estimatePatternOffset(null)).toEqual(['2', '0', '0']);
  });
});
