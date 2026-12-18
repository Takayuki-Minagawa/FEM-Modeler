import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { buildMergedLineTubes } from '@/viewer/line-tubes';

describe('buildMergedLineTubes', () => {
  it('merges cylinder pick volumes for valid segments and skips degenerate segments', () => {
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0, 2, 0, 0,   // +X segment
      0, 0, 0, -2, 0, 0,  // -X anti-parallel segment
      1, 1, 1, 1, 1, 1,   // degenerate zero-length segment (skipped)
    ], 3));

    const disposeSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const merged = buildMergedLineTubes(lineGeo, 0.1, 6);
    try {
      // Exactly 2 temporary CylinderGeometry instances created and disposed
      expect(disposeSpy).toHaveBeenCalledTimes(2);
      const pos = merged.getAttribute('position');
      const idx = merged.getIndex();
      expect(pos).toBeDefined();
      expect(idx).toBeDefined();
      expect(pos.count).toBeGreaterThan(0);
      expect(Array.from(pos.array).every(Number.isFinite)).toBe(true);
      merged.computeBoundingBox();
      expect(merged.boundingBox!.min.x).toBeCloseTo(-2, 4);
      expect(merged.boundingBox!.max.x).toBeCloseTo(2, 4);
    } finally {
      disposeSpy.mockRestore();
      merged.dispose();
      lineGeo.dispose();
    }
  });

  it('returns an empty BufferGeometry when input has fewer than 2 vertices', () => {
    const empty = new THREE.BufferGeometry();
    const merged = buildMergedLineTubes(empty);
    try {
      expect(merged.getAttribute('position')).toBeUndefined();
    } finally {
      merged.dispose();
      empty.dispose();
    }
  });
});
