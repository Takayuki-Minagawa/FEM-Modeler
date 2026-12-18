import type { ViewMode } from '@/state/store';

export interface SolidDisplayProps {
  wireframe: boolean;
  transparent: boolean;
  opacity: number;
  depthWrite: boolean;
  edgeTransparent: boolean;
  edgeOpacity: number;
}

/**
 * Compute surface and edge material properties for a solid mesh under the
 * active viewer display mode and interaction state.
 */
export function solidMaterialDisplayProps(
  viewMode: ViewMode,
  isSelected: boolean,
  isHovered: boolean,
): SolidDisplayProps {
  if (viewMode === 'wireframe') {
    return {
      wireframe: true,
      transparent: false,
      opacity: 1,
      depthWrite: true,
      edgeTransparent: !isSelected && !isHovered,
      edgeOpacity: isSelected || isHovered ? 1 : 0.7,
    };
  }
  if (viewMode === 'transparent') {
    return {
      wireframe: false,
      transparent: true,
      opacity: isSelected ? 0.55 : isHovered ? 0.48 : 0.35,
      depthWrite: false,
      edgeTransparent: !isSelected && !isHovered,
      edgeOpacity: isSelected || isHovered ? 1 : 0.45,
    };
  }
  return {
    wireframe: false,
    transparent: isHovered && !isSelected,
    opacity: isHovered && !isSelected ? 0.85 : 1,
    depthWrite: true,
    edgeTransparent: !isSelected && !isHovered,
    edgeOpacity: isSelected || isHovered ? 1 : 0.15,
  };
}
