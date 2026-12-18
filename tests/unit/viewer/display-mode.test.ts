import { describe, expect, it } from 'vitest';
import { solidMaterialDisplayProps } from '@/viewer/display-mode';

describe('solidMaterialDisplayProps', () => {
  it('returns opaque shaded properties by default and slight hover transparency', () => {
    expect(solidMaterialDisplayProps('shaded', false, false)).toEqual({
      wireframe: false,
      transparent: false,
      opacity: 1,
      depthWrite: true,
      edgeTransparent: true,
      edgeOpacity: 0.15,
    });
    expect(solidMaterialDisplayProps('shaded', false, true)).toEqual({
      wireframe: false,
      transparent: true,
      opacity: 0.85,
      depthWrite: true,
      edgeTransparent: false,
      edgeOpacity: 1,
    });
    expect(solidMaterialDisplayProps('shaded', true, true)).toEqual({
      wireframe: false,
      transparent: false,
      opacity: 1,
      depthWrite: true,
      edgeTransparent: false,
      edgeOpacity: 1,
    });
  });

  it('enables mesh wireframe and emphasized edges in wireframe mode', () => {
    expect(solidMaterialDisplayProps('wireframe', false, false)).toEqual({
      wireframe: true,
      transparent: false,
      opacity: 1,
      depthWrite: true,
      edgeTransparent: true,
      edgeOpacity: 0.7,
    });
    expect(solidMaterialDisplayProps('wireframe', true, false)).toEqual({
      wireframe: true,
      transparent: false,
      opacity: 1,
      depthWrite: true,
      edgeTransparent: false,
      edgeOpacity: 1,
    });
  });

  it('enables translucent depthWrite=false rendering in transparent mode', () => {
    const idle = solidMaterialDisplayProps('transparent', false, false);
    const hovered = solidMaterialDisplayProps('transparent', false, true);
    const selected = solidMaterialDisplayProps('transparent', true, false);
    expect(idle).toMatchObject({ wireframe: false, transparent: true, depthWrite: false, opacity: 0.35, edgeOpacity: 0.45 });
    expect(hovered).toMatchObject({ wireframe: false, transparent: true, depthWrite: false, opacity: 0.48, edgeOpacity: 1 });
    expect(selected).toMatchObject({ wireframe: false, transparent: true, depthWrite: false, opacity: 0.55, edgeOpacity: 1 });
  });
});
