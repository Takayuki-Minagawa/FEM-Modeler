import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore, type ViewMode } from '@/state/store';
import { materialOverlays } from './material-data';
import { useViewerState } from './view-state';
import { geometryFocusPoints } from './focus-bounds';

const VIEW_MODES: readonly ViewMode[] = ['shaded', 'wireframe', 'transparent'];

export function ViewerControls() {
  const { t } = useTranslation();
  const ir = useAppStore((state) => state.ir);
  const selectedIds = useAppStore((state) => state.selectedEntityIds);
  const viewMode = useAppStore((state) => state.viewMode);
  const setViewMode = useAppStore((state) => state.setViewMode);
  const showGrid = useAppStore((state) => state.showGrid);
  const toggleGrid = useAppStore((state) => state.toggleGrid);
  const showAxes = useAppStore((state) => state.showAxes);
  const toggleAxes = useAppStore((state) => state.toggleAxes);
  const allPoints = useMemo(() => geometryFocusPoints({ geometry: ir.geometry, assets: ir.assets }), [ir.geometry, ir.assets]);
  const selectedPoints = useMemo(() => geometryFocusPoints({ geometry: ir.geometry, assets: ir.assets }, selectedIds), [ir.geometry, ir.assets, selectedIds]);
  const state = useViewerState();
  const overlays = useMemo(() => state.showMaterials ? materialOverlays(ir) : [], [ir, state.showMaterials]);
  return <div className="absolute top-2 left-2 z-10 max-w-[min(24rem,calc(100%-1rem))] rounded p-2 text-xs space-y-1.5 max-h-[45%] overflow-auto" style={{ backgroundColor: 'var(--color-bg-panel)', color: 'var(--color-text)' }}>
    <div role="group" aria-label={t('viewerControls.controls')} className="flex flex-wrap gap-2">
      <button type="button" disabled={!allPoints.length} onClick={() => state.focusPoints(allPoints)}>{t('viewerControls.fitAll')}</button>
      <button type="button" disabled={!selectedPoints.length} onClick={() => state.focusPoints(selectedPoints)}>{t('viewerControls.fitSelected')}</button>
      {(['front', 'top', 'right', 'isometric'] as const).map((direction) => <button key={direction} type="button" disabled={!allPoints.length} onClick={() => state.focusPoints(selectedPoints.length ? selectedPoints : allPoints, direction)}>{t(`viewerControls.${direction}`)}</button>)}
    </div>
    <div role="group" aria-label={t('viewerControls.displayMode')} className="flex flex-wrap gap-1.5">
      {VIEW_MODES.map((mode) => (
        <button
          key={mode}
          type="button"
          aria-pressed={viewMode === mode}
          onClick={() => setViewMode(mode)}
          className="px-1.5 py-0.5 rounded cursor-pointer"
          style={{
            backgroundColor: viewMode === mode ? 'var(--color-accent)' : 'var(--color-bg-input)',
            color: viewMode === mode ? '#fff' : 'var(--color-text-secondary)',
            border: `1px solid ${viewMode === mode ? 'var(--color-accent)' : 'var(--color-border)'}`,
          }}
        >
          {t(`viewerControls.${mode}`)}
        </button>
      ))}
    </div>
    <div role="group" aria-label={t('viewerControls.overlays')} className="flex flex-wrap gap-3">
      <label className="flex items-center gap-1 cursor-pointer">
        <input type="checkbox" checked={showGrid} onChange={toggleGrid} /> {t('viewerControls.grid')}
      </label>
      <label className="flex items-center gap-1 cursor-pointer">
        <input type="checkbox" checked={showAxes} onChange={toggleAxes} /> {t('viewerControls.axes')}
      </label>
      <label className="flex items-center gap-1 cursor-pointer">
        <input type="checkbox" checked={state.showMaterials} onChange={(event) => state.set({ showMaterials: event.target.checked })} /> {t('viewerControls.materials')}
      </label>
    </div>
    {state.showMaterials && <>
      <p>{t('viewerControls.materialsHelp')}</p>
      {overlays.length === 0 && <p>{t('viewerControls.noMaterials')}</p>}
      {overlays.map((item) => <div key={item.id} className="flex gap-2 justify-between">
        <span style={{ color: item.color }}>{item.name} · {item.selectionName}</span>
        <button type="button" aria-label={t('workflow.targetZoom', { name: `${item.name} (${item.id})` })} disabled={!item.target.points.length} onClick={() => state.focusPoints(item.target.points)}>{t('viewerControls.zoom')}</button>
      </div>)}
    </>}
  </div>;
}
