import { describe, expect, it } from 'vitest';
import { solidMaterialDisplayProps } from '@/viewer/display-mode';

describe('solidMaterialDisplayProps', () => {
  it('returns opaque shaded properties by default and hover transparency in dark and light themes', () => {
    expect(solidMaterialDisplayProps('shaded', false, false, true)).toEqual({
      wireframe: false,
      transparent: false,
      opacity: 1,
      depthWrite: true,
      edgeColor: '#000000',
      edgeOpacity: 0.15,
    });
    expect(solidMaterialDisplayProps('shaded', false, true, true)).toEqual({
      wireframe: false,
      transparent: true,
      opacity: 0.85,
      depthWrite: true,
      edgeColor: '#aaccff',
      edgeOpacity: 1,
    });
    expect(solidMaterialDisplayProps('shaded', true, true, true)).toEqual({
      wireframe: false,
      transparent: false,
      opacity: 1,
      depthWrite: true,
      edgeColor: '#ffffff',
      edgeOpacity: 1,
    });
    expect(solidMaterialDisplayProps('shaded', false, false, false).edgeColor).toBe('#1e293b');
    expect(solidMaterialDisplayProps('shaded', true, false, false).edgeColor).toBe('#1d4ed8');
    expect(solidMaterialDisplayProps('shaded', false, true, false).edgeColor).toBe('#2563eb');
  });

  it('enables mesh wireframe with high-contrast edges across idle, hovered, selected, and themes', () => {
    expect(solidMaterialDisplayProps('wireframe', false, false, true)).toEqual({
      wireframe: true,
      transparent: false,
      opacity: 1,
      depthWrite: true,
      edgeColor: '#cbd5e1',
      edgeOpacity: 0.7,
    });
    expect(solidMaterialDisplayProps('wireframe', false, true, true)).toEqual({
      wireframe: true,
      transparent: false,
      opacity: 1,
      depthWrite: true,
      edgeColor: '#aaccff',
      edgeOpacity: 1,
    });
    expect(solidMaterialDisplayProps('wireframe', true, true, true)).toEqual({
      wireframe: true,
      transparent: false,
      opacity: 1,
      depthWrite: true,
      edgeColor: '#ffffff',
      edgeOpacity: 1,
    });
    expect(solidMaterialDisplayProps('wireframe', false, false, false)).toMatchObject({
      edgeColor: '#1e293b',
      edgeOpacity: 0.7,
    });
    expect(solidMaterialDisplayProps('wireframe', true, false, false)).toMatchObject({
      edgeColor: '#1d4ed8',
      edgeOpacity: 1,
    });
  });

  it('enables translucent depthWrite=false rendering and selection precedence in transparent mode', () => {
    const idleDark = solidMaterialDisplayProps('transparent', false, false, true);
    const hoveredDark = solidMaterialDisplayProps('transparent', false, true, true);
    const selectedAndHoveredDark = solidMaterialDisplayProps('transparent', true, true, true);
    const idleLight = solidMaterialDisplayProps('transparent', false, false, false);

    expect(idleDark).toEqual({
      wireframe: false,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
      edgeColor: '#cbd5e1',
      edgeOpacity: 0.45,
    });
    expect(hoveredDark).toMatchObject({ opacity: 0.48, edgeColor: '#aaccff', edgeOpacity: 1 });
    expect(selectedAndHoveredDark).toMatchObject({ opacity: 0.55, edgeColor: '#ffffff', edgeOpacity: 1 });
    expect(idleLight).toMatchObject({ opacity: 0.35, edgeColor: '#1e293b', edgeOpacity: 0.45 });
  });
});
