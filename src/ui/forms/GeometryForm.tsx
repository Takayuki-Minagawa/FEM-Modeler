import { shapesJa, shapesEn } from '@/i18n/locales/shapes';
import { geometryEditorJa, geometryEditorEn } from '@/i18n/locales/geometry-editor';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAppStore } from '@/state/store';
import { REGENERABLE_PARAMETERS } from '@/geometry/regeneration';
import { ShapeCreation } from './geometry/ShapeCreation';
import { BodyExtentsReadout } from './geometry/BodyExtentsReadout';
import { BodyTransformEditor } from './geometry/BodyTransformEditor';
import { LinearPatternEditor } from './geometry/LinearPatternEditor';
import { CircularPatternEditor } from './geometry/CircularPatternEditor';
import { MirrorEditor } from './geometry/MirrorEditor';
import { DimensionEditor } from './geometry/DimensionEditor';
import { bodyEditorKey, estimatePatternOffset } from './geometry/body-editing';

export function GeometryForm() {
  const { t, i18n } = useTranslation();
  const ir = useAppStore((s) => s.ir);
  const removeBodies = useAppStore((s) => s.removeBodies);
  const updateBody = useAppStore((s) => s.updateBody);
  const duplicateBodiesLinear = useAppStore((s) => s.duplicateBodiesLinear);
  const duplicateBodiesCircular = useAppStore((s) => s.duplicateBodiesCircular);
  const mirrorBodies = useAppStore((s) => s.mirrorBodies);
  const setSelectedEntities = useAppStore((s) => s.setSelectedEntities);
  const selectedIds = useAppStore((s) => s.selectedEntityIds);
  const unitSystem = ir.units.system_name;
  const isJa = i18n.language === 'ja';
  const copy = isJa ? geometryEditorJa : geometryEditorEn;
  const [patternStatus, setPatternStatus] = useState('');
  const [replicationMode, setReplicationMode] = useState<'linear' | 'circular' | 'mirror'>('linear');
  const bodies = ir.geometry.bodies;
  const selectedBodies = bodies.filter((body) => selectedIds.includes(body.id));
  const selectedBody = selectedIds.length === 1 ? bodies.find((body) => body.id === selectedIds[0]) ?? null : null;
  const primaryBody = selectedBody ?? selectedBodies[0] ?? null;
  const primaryAsset = primaryBody?.asset_ref
    ? ir.assets.find((asset) => asset.id === primaryBody.asset_ref)
    : undefined;
  const handleDeleteSelected = () => {
    removeBodies(selectedBodies.map((body) => body.id));
    setSelectedEntities([]);
  };
  return (
    <div className="space-y-4">
      <ShapeCreation isJa={isJa} unitSystem={unitSystem} />
      {/* Existing bodies list */}
      {bodies.length > 0 && (
        <div>
          <label
            className="block text-sm font-bold mb-2"
            style={{ color: 'var(--color-text-muted)' }}
          >
            {copy.bodies}
          </label>
          <div className="space-y-1">
            {bodies.map((body) => {
              const isSelected = selectedIds.includes(body.id);
              return (
                <div
                  key={body.id}
                  className="flex items-center gap-2 px-2 py-1.5 rounded text-sm"
                  style={{
                    backgroundColor: isSelected ? 'var(--color-bg-panel)' : 'var(--color-bg-input)',
                    color: 'var(--color-text-secondary)',
                  }}
                >
                  <span
                    className="w-3 h-3 rounded-sm shrink-0"
                    style={{ backgroundColor: body.color }}
                  />
                  <button type="button" data-entity-id={body.id} aria-label={t('workflow.selectEntity', { name: `${body.name} (${body.id})` })} aria-pressed={isSelected} onClick={() => useAppStore.getState().setSelectedEntities([body.id])} className="flex-1 truncate text-left cursor-pointer">
                    {body.name}
                    {!body.visible && (
                      <span className="ml-2 text-xs" style={{ color: 'var(--color-text-muted)' }}>
                        {copy.hidden}
                      </span>
                    )}
                  </button>
                  <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                    {(isJa ? shapesJa : shapesEn)[String(body.metadata.shapeType)] ?? String(body.metadata.shapeType ?? '')}
                  </span>
                  <button
                    type="button"
                    aria-label={`${body.visible ? (copy.hide) : (copy.show)}: ${body.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      updateBody(body.id, { visible: !body.visible });
                    }}
                    className="px-2 py-0.5 rounded text-xs cursor-pointer"
                    style={{
                      backgroundColor: 'transparent',
                      color: 'var(--color-text-muted)',
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    {body.visible
                      ? (copy.hideShort)
                      : (copy.show)}
                  </button>
                </div>
              );
            })}
          </div>

          {selectedIds.length > 0 && (
            <button
              onClick={handleDeleteSelected}
              className="w-full mt-2 py-1.5 rounded text-sm cursor-pointer transition-colors"
              style={{
                backgroundColor: 'transparent',
                color: 'var(--color-error)',
                border: '1px solid var(--color-error)',
              }}
            >
              {copy.deleteSelected}
            </button>
          )}
        </div>
      )}

      {selectedBody && (
        <BodyTransformEditor
          key={`${bodyEditorKey(selectedBody)}:${unitSystem}`}
          body={selectedBody}
          isJa={isJa}
          unitSystem={unitSystem}
          onApply={(updates) => updateBody(selectedBody.id, updates)}
        />
      )}

      {selectedBody && <BodyExtentsReadout ir={ir} body={selectedBody} asset={primaryAsset} isJa={isJa} unitSystem={unitSystem} />}

      {selectedBody && REGENERABLE_PARAMETERS[String(selectedBody.metadata.shapeType)] && <DimensionEditor key={`${selectedBody.id}:${JSON.stringify(selectedBody.metadata)}:${unitSystem}`} body={selectedBody} isJa={isJa} unitSystem={unitSystem} onApplied={setPatternStatus} />}

      {selectedBodies.length > 0 && (
        <div className="space-y-3">
          <div role="group" aria-label={copy.patternMode} className="grid grid-cols-3 gap-1">
            {([
              ['linear', copy.linearMode],
              ['circular', copy.circularMode],
              ['mirror', copy.mirrorMode],
            ] as const).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                aria-pressed={replicationMode === mode}
                onClick={() => setReplicationMode(mode)}
                className="px-2 py-1 rounded text-xs font-bold cursor-pointer"
                style={{
                  backgroundColor: replicationMode === mode ? 'var(--color-accent)' : 'var(--color-bg-input)',
                  color: replicationMode === mode ? '#fff' : 'var(--color-text-secondary)',
                  border: `1px solid ${replicationMode === mode ? 'var(--color-accent)' : 'var(--color-border)'}`,
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {replicationMode === 'linear' && (
            <LinearPatternEditor
              key={`${selectedBodies.map((body) => body.id).join(':')}:${unitSystem}`}
              bodyIds={selectedBodies.map((body) => body.id)}
              defaultOffset={estimatePatternOffset(primaryBody, primaryAsset)}
              isJa={isJa}
              unitSystem={unitSystem}
              onCreate={(copies, offset) => {
                const createdIds = duplicateBodiesLinear(selectedBodies.map((body) => body.id), copies, offset);
                if (createdIds.length > 0) {
                  setSelectedEntities(createdIds);
                  setPatternStatus(copy.patternCreated.replace('{{count}}', String(createdIds.length)));
                }
              }}
            />
          )}

          {replicationMode === 'circular' && (
            <CircularPatternEditor
              key={`circular:${selectedBodies.map((body) => body.id).join(':')}:${unitSystem}`}
              bodyIds={selectedBodies.map((body) => body.id)}
              isJa={isJa}
              unitSystem={unitSystem}
              onCreate={(copies, axis, angleDeg, center) => {
                const createdIds = duplicateBodiesCircular(selectedBodies.map((body) => body.id), copies, axis, angleDeg, center);
                if (createdIds.length > 0) {
                  setSelectedEntities(createdIds);
                  setPatternStatus(copy.patternCreated.replace('{{count}}', String(createdIds.length)));
                }
              }}
            />
          )}

          {replicationMode === 'mirror' && (
            <MirrorEditor
              key={`mirror:${selectedBodies.map((body) => body.id).join(':')}:${unitSystem}`}
              bodyIds={selectedBodies.map((body) => body.id)}
              isJa={isJa}
              unitSystem={unitSystem}
              onMirror={(plane, planeOffset) => {
                const createdIds = mirrorBodies(selectedBodies.map((body) => body.id), plane, planeOffset);
                if (createdIds.length > 0) {
                  setSelectedEntities(createdIds);
                  setPatternStatus(copy.mirroredCreated.replace('{{count}}', String(createdIds.length)));
                }
              }}
            />
          )}
        </div>
      )}
      {patternStatus && <p role="status" className="text-xs">{patternStatus}</p>}
    </div>
  );
}
