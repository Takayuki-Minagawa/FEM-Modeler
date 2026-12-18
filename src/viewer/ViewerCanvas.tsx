import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { SceneCanvas } from './SceneCanvas';
import { OrbitControls, GizmoHelper, GizmoViewport, Grid } from '@react-three/drei';
import { useAppStore } from '@/state/store';
import { useAppUiContext } from '@/hooks/useAppUiContext';
import { GeometryRenderer } from './GeometryRenderer';
import { FocusController } from './FocusController';
import { MaterialOverlays } from './MaterialOverlays';
import { ViewerControls } from './ViewerControls';

/** Explicitly invalidate the demand-rendered canvas when display toggles change. */
function DisplayStateInvalidator({ isDark }: { isDark: boolean }) {
  const viewMode = useAppStore((s) => s.viewMode);
  const showGrid = useAppStore((s) => s.showGrid);
  const showAxes = useAppStore((s) => s.showAxes);
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    invalidate();
  }, [viewMode, showGrid, showAxes, isDark, invalidate]);

  return null;
}

export function ViewerCanvas() {
  const showGrid = useAppStore((s) => s.showGrid);
  const showAxes = useAppStore((s) => s.showAxes);
  const { theme } = useAppUiContext();
  const isDark = theme !== 'light';

  const bgColor = isDark ? '#1a1a2e' : '#e8ecf0';
  const gridCellColor = isDark ? '#2a2a4a' : '#c0c8d0';
  const gridSectionColor = isDark ? '#3a3a5a' : '#a0a8b0';

  return (
    <div className="w-full h-full relative">
      <ViewerControls />
      <SceneCanvas
        style={{ background: bgColor }}
      >
        <DisplayStateInvalidator isDark={isDark} />
        <ambientLight intensity={isDark ? 0.4 : 0.6} />
        <directionalLight position={[10, 20, 10]} intensity={isDark ? 0.8 : 1.0} />
        <directionalLight position={[-10, -5, -10]} intensity={isDark ? 0.3 : 0.4} />

        <OrbitControls makeDefault enableDamping dampingFactor={0.1} />

        {showGrid && (
          <Grid
            infiniteGrid
            cellSize={1}
            sectionSize={5}
            cellColor={gridCellColor}
            sectionColor={gridSectionColor}
            fadeDistance={50}
            fadeStrength={1}
          />
        )}

        {showAxes && <axesHelper args={[5]} />}

        <GeometryRenderer isDark={isDark} />
        <MaterialOverlays />
        <FocusController />

        <GizmoHelper alignment="bottom-right" margin={[60, 60]}>
          <GizmoViewport
            axisColors={['#f44336', '#4caf50', '#2196f3']}
            labelColor={isDark ? '#ffffff' : '#333333'}
          />
        </GizmoHelper>
      </SceneCanvas>
    </div>
  );
}
