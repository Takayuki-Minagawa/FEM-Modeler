import type { ProjectIR } from '@/core/ir/types';
import { fromSI, quantityUnitLabel } from '@/core/units';
import { bodyLocalExtents } from '@/geometry/body-extents';
import { computeBodyMassProperties } from '@/geometry/mass-properties';
import { sanitizeArtifactName, serializeCsv, type ArtifactScalar } from '@/export/shared/artifact-sanitization';
import type { DownloadedArtifact } from '@/export/shared/packaging';

function roundDisplay(value: number): number {
  return Number(value.toPrecision(8));
}

function vectorText(values: readonly number[]): string {
  return `[${values.map(roundDisplay).join(', ')}]`;
}

/**
 * Serialize a parts list / Bill of Materials (BOM) CSV in the project's active
 * display unit system with explicit unit labels in column headers.
 * All cells pass through RFC 4180 + spreadsheet formula-injection sanitization.
 */
export function exportModelBomCsv(ir: ProjectIR): string {
  const unitSystem = ir.units.system_name;
  const lengthUnit = quantityUnitLabel('length', unitSystem);
  const areaUnit = quantityUnitLabel('area', unitSystem);
  const volumeUnit = quantityUnitLabel('volume', unitSystem);
  const massUnit = quantityUnitLabel('mass', unitSystem);

  const assetsById = new Map(ir.assets.map((asset) => [asset.id, asset]));
  let totalKnownMassSI = 0;
  let bodiesWithMass = 0;

  const bodyRows: ArtifactScalar[][] = ir.geometry.bodies.map((body) => {
    const asset = body.asset_ref ? assetsById.get(body.asset_ref) : undefined;
    const extents = bodyLocalExtents(body, asset);
    const props = computeBodyMassProperties(ir, body);
    if (props.mass !== null) {
      totalKnownMassSI += props.mass;
      bodiesWithMass += 1;
    }

    const posDisplay = body.transform.position.map((v) => fromSI(v, 'length', unitSystem));
    return [
      body.name,
      body.id,
      String(body.metadata.shapeType ?? ''),
      body.category,
      body.visible,
      extents ? roundDisplay(fromSI(extents[0], 'length', unitSystem)) : '',
      extents ? roundDisplay(fromSI(extents[1], 'length', unitSystem)) : '',
      extents ? roundDisplay(fromSI(extents[2], 'length', unitSystem)) : '',
      props.volume !== null ? roundDisplay(fromSI(props.volume, 'volume', unitSystem)) : '',
      props.surfaceArea !== null ? roundDisplay(fromSI(props.surfaceArea, 'area', unitSystem)) : '',
      props.totalLength !== null ? roundDisplay(fromSI(props.totalLength, 'length', unitSystem)) : '',
      props.assignedMaterials.join('; '),
      props.assignedSections.join('; '),
      props.mass !== null ? roundDisplay(fromSI(props.mass, 'mass', unitSystem)) : '',
      vectorText(posDisplay),
      vectorText(body.transform.rotation),
      vectorText(body.transform.scale),
    ];
  });

  const records: ArtifactScalar[][] = [
    ['# FEM Modeler - Parts List (BOM)'],
    ['# Project', ir.meta.project_name],
    ['# Unit System', unitSystem],
    ['# Bodies', ir.geometry.bodies.length],
    ['# Known Mass Total', bodiesWithMass > 0 ? roundDisplay(fromSI(totalKnownMassSI, 'mass', unitSystem)) : '', massUnit, `${bodiesWithMass}/${ir.geometry.bodies.length} bodies`],
    ['# Exported', new Date().toISOString()],
    [],
    [
      'Body Name',
      'Body ID',
      'Shape Type',
      'Category',
      'Visible',
      `Extent X [${lengthUnit}]`,
      `Extent Y [${lengthUnit}]`,
      `Extent Z [${lengthUnit}]`,
      `Volume [${volumeUnit}]`,
      `Surface Area [${areaUnit}]`,
      `Total Length [${lengthUnit}]`,
      'Assigned Materials',
      'Assigned Sections',
      `Estimated Mass [${massUnit}]`,
      `Position [${lengthUnit}]`,
      'Rotation XYZ [deg]',
      'Scale XYZ [1]',
    ],
    ...bodyRows,
  ];

  return serializeCsv(records);
}

export function downloadModelBomCsv(ir: ProjectIR): DownloadedArtifact {
  const csv = exportModelBomCsv(ir);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const fileName = `${sanitizeArtifactName(ir.meta.project_name, 'project')}_bom.csv`;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { fileName, bytes: blob.size };
}
