import { useMemo } from 'react';
import type { GeometryAsset, GeometryBody, UnitSystemName } from '@/core/ir/types';
import { fromSI, quantityUnitLabel } from '@/core/units';
import { bodyLocalExtents } from '@/geometry/body-extents';
import { computeBodyMassProperties, type MassPropertiesInput } from '@/geometry/mass-properties';
import { geometryEditorEn, geometryEditorJa } from '@/i18n/locales/geometry-editor';

interface Props {
  ir?: MassPropertiesInput;
  body: GeometryBody;
  asset?: Pick<GeometryAsset, 'bounds'>;
  isJa: boolean;
  unitSystem: UnitSystemName;
}

function formatMetric(value: number | null): string | null {
  if (value === null || !Number.isFinite(value)) return null;
  const rounded = Number(value.toPrecision(6));
  return Number.isFinite(rounded) ? `${rounded}` : null;
}

export function BodyExtentsReadout({ ir, body, asset, isJa, unitSystem }: Props) {
  const extents = bodyLocalExtents(body, asset);
  const geometry = ir?.geometry;
  const materials = ir?.materials;
  const materialAssignments = ir?.material_assignments;
  const sections = ir?.sections;
  const sectionAssignments = ir?.section_assignments;
  const namedSelections = ir?.named_selections;

  const massProps = useMemo(
    () => (
      geometry && materials && materialAssignments && sections && sectionAssignments && namedSelections
        ? computeBodyMassProperties(
          {
            geometry,
            materials,
            material_assignments: materialAssignments,
            sections,
            section_assignments: sectionAssignments,
            named_selections: namedSelections,
          },
          body,
        )
        : null
    ),
    [geometry, materials, materialAssignments, sections, sectionAssignments, namedSelections, body],
  );

  const extentParts = extents
    ? extents.map((value) => formatMetric(fromSI(value, 'length', unitSystem)))
    : null;
  const extentsText = extentParts && extentParts.every((part): part is string => part !== null)
    ? extentParts.join(' × ')
    : null;

  const totalLengthText = massProps?.totalLength != null
    ? formatMetric(fromSI(massProps.totalLength, 'length', unitSystem))
    : null;
  const volumeText = massProps?.volume != null
    ? formatMetric(fromSI(massProps.volume, 'volume', unitSystem))
    : null;
  const surfaceAreaText = massProps?.surfaceArea != null
    ? formatMetric(fromSI(massProps.surfaceArea, 'area', unitSystem))
    : null;
  const massText = massProps?.mass != null
    ? formatMetric(fromSI(massProps.mass, 'mass', unitSystem))
    : null;

  const hasMassMetrics = totalLengthText !== null || volumeText !== null || surfaceAreaText !== null || massText !== null;

  if (!extentsText && !hasMassMetrics) return null;

  const copy = isJa ? geometryEditorJa : geometryEditorEn;
  const lengthUnit = quantityUnitLabel('length', unitSystem);
  const areaUnit = quantityUnitLabel('area', unitSystem);
  const volumeUnit = quantityUnitLabel('volume', unitSystem);
  const massUnit = quantityUnitLabel('mass', unitSystem);

  return (
    <div className="space-y-1 text-xs" style={{ color: 'var(--color-text-muted)' }}>
      {extentsText && (
        <p data-testid="body-extents">
          {copy.extents}: {extentsText} {lengthUnit}
        </p>
      )}
      {hasMassMetrics && (
        <dl className="space-y-0.5" data-testid="body-mass-properties">
          {totalLengthText !== null && (
            <div className="flex justify-between gap-2">
              <dt>{copy.totalLength}</dt>
              <dd>{totalLengthText} {lengthUnit}</dd>
            </div>
          )}
          {volumeText !== null && (
            <div className="flex justify-between gap-2">
              <dt>{copy.volume}</dt>
              <dd>{volumeText} {volumeUnit}</dd>
            </div>
          )}
          {surfaceAreaText !== null && (
            <div className="flex justify-between gap-2">
              <dt>{copy.surfaceArea}</dt>
              <dd>{surfaceAreaText} {areaUnit}</dd>
            </div>
          )}
          {massText !== null && (
            <div className="flex justify-between gap-2">
              <dt>{copy.estimatedMass}</dt>
              <dd>{massText} {massUnit}</dd>
            </div>
          )}
        </dl>
      )}
    </div>
  );
}
