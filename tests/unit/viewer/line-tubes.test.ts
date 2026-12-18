import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { buildMergedLineTubes } from '@/viewer/line-tubes';

describe('buildMergedLineTubes', () => {
  it('merges cylinder pick volumes along X, Y, Z, and diagonal axes while skipping degenerate/non-finite segments', () => {
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0, 2, 0, 0,          // +X segment
      0, 0, 0, -2, 0, 0,         // -X anti-parallel segment
      0, 0, 0, 0, 3, 0,          // +Y segment
      0, 0, 0, 0, 0, -4,         // -Z segment
      0, 0, 0, 1, 2, 3,          // diagonal segment
      1, 1, 1, 1, 1, 1,          // degenerate zero-length segment (skipped)
      0, 0, 0, Number.NaN, 1, 0, // non-finite segment (skipped)
      5, 5, 5,                   // trailing unpaired odd vertex (ignored)
    ], 3));

    const disposeSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const radius = 0.1;
    const merged = buildMergedLineTubes(lineGeo, radius, 6);
    try {
      // Exactly 5 temporary CylinderGeometry instances created and disposed
      expect(disposeSpy).toHaveBeenCalledTimes(5);
      const pos = merged.getAttribute('position');
      const idx = merged.getIndex();
      expect(pos).toBeDefined();
      expect(idx).toBeDefined();
      expect(pos.count).toBeGreaterThan(0);
      expect(Array.from(pos.array).every(Number.isFinite)).toBe(true);
      merged.computeBoundingBox();
      expect(merged.boundingBox!.min.x).toBeCloseTo(-2, 4);
      expect(merged.boundingBox!.max.x).toBeCloseTo(2, 4);
      expect(merged.boundingBox!.min.y).toBeGreaterThanOrEqual(-radius - 1e-4);
      expect(merged.boundingBox!.max.y).toBeCloseTo(3, 4);
      expect(merged.boundingBox!.min.z).toBeCloseTo(-4, 4);
      expect(merged.boundingBox!.max.z).toBeCloseTo(3 + radius, 1);
    } finally {
      disposeSpy.mockRestore();
      merged.dispose();
      lineGeo.dispose();
    }
  });

  it('returns an empty BufferGeometry for empty, all-degenerate, or invalid-radius inputs', () => {
    const empty = new THREE.BufferGeometry();
    const degenerate = new THREE.BufferGeometry();
    degenerate.setAttribute('position', new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1], 3));
    const valid = new THREE.BufferGeometry();
    valid.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0], 3));

    const mergedEmpty = buildMergedLineTubes(empty);
    const mergedDegenerate = buildMergedLineTubes(degenerate);
    const mergedBadRadius = buildMergedLineTubes(valid, 0);
    try {
      expect(mergedEmpty.getAttribute('position')).toBeUndefined();
      expect(mergedDegenerate.getAttribute('position')).toBeUndefined();
      expect(mergedBadRadius.getAttribute('position')).toBeUndefined();
    } finally {
      mergedEmpty.dispose();
      mergedDegenerate.dispose();
      mergedBadRadius.dispose();
      empty.dispose();
      degenerate.dispose();
      valid.dispose();
    }
  });
});
