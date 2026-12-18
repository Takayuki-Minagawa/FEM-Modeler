import type { ViewMode } from '@/state/store';

export interface SolidDisplayProps {
  wireframe: boolean;
  transparent: boolean;
  opacity: number;
  depthWrite: boolean;
  edgeColor: string;
  edgeOpacity: number;
}

/**
 * Compute surface and edge material properties for a solid mesh under the
 * active viewer display mode, interaction state, and color theme.
 */
export function solidMaterialDisplayProps(
  viewMode: ViewMode,
  isSelected: boolean,
  isHovered: boolean,
  isDark = true,
): SolidDisplayProps {
  const edgeColor = isSelected
    ? (isDark ? '#ffffff' : '#1d4ed8')
    : isHovered
      ? (isDark ? '#aaccff' : '#2563eb')
      : isDark
        ? (viewMode === 'shaded' ? '#000000' : '#cbd5e1')
        : '#1e293b';

  if (viewMode === 'wireframe') {
    return {
      wireframe: true,
      transparent: false,
      opacity: 1,
      depthWrite: true,
      edgeColor,
      edgeOpacity: isSelected || isHovered ? 1 : 0.7,
    };
  }
  if (viewMode === 'transparent') {
    return {
      wireframe: false,
      transparent: true,
      opacity: isSelected ? 0.55 : isHovered ? 0.48 : 0.35,
      depthWrite: false,
      edgeColor,
      edgeOpacity: isSelected || isHovered ? 1 : 0.45,
    };
  }
  return {
    wireframe: false,
    transparent: isHovered && !isSelected,
    opacity: isHovered && !isSelected ? 0.85 : 1,
    depthWrite: true,
    edgeColor,
    edgeOpacity: isSelected || isHovered ? 1 : 0.15,
  };
}
