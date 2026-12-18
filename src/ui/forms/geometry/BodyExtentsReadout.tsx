import { useMemo } from 'react';
import type { GeometryAsset, GeometryBody, ProjectIR, UnitSystemName } from '@/core/ir/types';
import { fromSI, quantityUnitLabel } from '@/core/units';
import { bodyLocalExtents } from '@/geometry/body-extents';
import { computeBodyMassProperties } from '@/geometry/mass-properties';
import { geometryEditorEn, geometryEditorJa } from '@/i18n/locales/geometry-editor';

interface Props {
  ir?: Pick<ProjectIR, 'geometry' | 'materials' | 'material_assignments' | 'sections' | 'section_assignments' | 'named_selections'>;
  body: GeometryBody;
  asset?: Pick<GeometryAsset, 'bounds'>;
  isJa: boolean;
  unitSystem: UnitSystemName;
}

function formatMetric(value: number): string {
  return `${Number(value.toPrecision(6))}`;
}

export function BodyExtentsReadout({ ir, body, asset, isJa, unitSystem }: Props) {
  const extents = bodyLocalExtents(body, asset);
  const massProps = useMemo(
    () => (ir ? computeBodyMassProperties(ir, body) : null),
    [ir, body],
  );
  const hasMassMetrics = massProps !== null && (
    massProps.volume !== null
    || massProps.surfaceArea !== null
    || massProps.totalLength !== null
    || massProps.mass !== null
  );

  if (!extents && !hasMassMetrics) return null;

  const copy = isJa ? geometryEditorJa : geometryEditorEn;
  const lengthUnit = quantityUnitLabel('length', unitSystem);
  const areaUnit = quantityUnitLabel('area', unitSystem);
  const volumeUnit = quantityUnitLabel('volume', unitSystem);
  const massUnit = quantityUnitLabel('mass', unitSystem);

  return (
    <div className="space-y-1 text-xs" style={{ color: 'var(--color-text-muted)' }}>
      {extents && (
        <p data-testid="body-extents">
          {copy.extents}: {extents.map((value) => formatMetric(fromSI(value, 'length', unitSystem))).join(' × ')} {lengthUnit}
        </p>
      )}
      {hasMassMetrics && massProps && (
        <dl className="space-y-0.5" data-testid="body-mass-properties">
          {massProps.totalLength !== null && (
            <div className="flex justify-between gap-2">
              <dt>{copy.totalLength}</dt>
              <dd>{formatMetric(fromSI(massProps.totalLength, 'length', unitSystem))} {lengthUnit}</dd>
            </div>
          )}
          {massProps.volume !== null && (
            <div className="flex justify-between gap-2">
              <dt>{copy.volume}</dt>
              <dd>{formatMetric(fromSI(massProps.volume, 'volume', unitSystem))} {volumeUnit}</dd>
            </div>
          )}
          {massProps.surfaceArea !== null && (
            <div className="flex justify-between gap-2">
              <dt>{copy.surfaceArea}</dt>
              <dd>{formatMetric(fromSI(massProps.surfaceArea, 'area', unitSystem))} {areaUnit}</dd>
            </div>
          )}
          {massProps.mass !== null && (
            <div className="flex justify-between gap-2">
              <dt>{copy.estimatedMass}</dt>
              <dd>{formatMetric(fromSI(massProps.mass, 'mass', unitSystem))} {massUnit}</dd>
            </div>
          )}
        </dl>
      )}
    </div>
  );
}
