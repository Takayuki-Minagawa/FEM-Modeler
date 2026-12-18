import { geometryEditorJa, geometryEditorEn } from '@/i18n/locales/geometry-editor';
import { useState } from 'react';
import type { UnitSystemName } from '@/core/ir/types';
import { quantityUnitLabel, toSI } from '@/core/units';
import type { MirrorPlane } from '@/geometry/editing';
import { NumericDraftInput } from '../common/NumericField';
import { parseFiniteNumber } from '../common/numeric';

const PLANES: readonly MirrorPlane[] = ['YZ', 'XZ', 'XY'];

interface MirrorEditorProps {
  bodyIds: string[];
  isJa: boolean;
  unitSystem: UnitSystemName;
  onMirror: (plane: MirrorPlane, planeOffset: number) => void;
}

export function MirrorEditor({
  bodyIds,
  isJa,
  unitSystem,
  onMirror,
}: MirrorEditorProps) {
  const copy = isJa ? geometryEditorJa : geometryEditorEn;
  const [plane, setPlane] = useState<MirrorPlane>('YZ');
  const [offsetInput, setOffsetInput] = useState('0');
  const [error, setError] = useState('');
  const lengthUnit = quantityUnitLabel('length', unitSystem);

  return (
    <div className="space-y-3">
      <label className="block text-sm font-bold" style={{ color: 'var(--color-text-muted)' }}>
        {copy.mirrorTitle}
      </label>

      <div className="flex items-center gap-2">
        <label htmlFor="mirror-plane" className="text-sm w-28 shrink-0" style={{ color: 'var(--color-text-secondary)' }}>
          {copy.mirrorPlane}
        </label>
        <select
          id="mirror-plane"
          value={plane}
          onChange={(event) => setPlane(event.target.value as MirrorPlane)}
          className="flex-1 px-2 py-1.5 rounded text-sm outline-none"
          style={{
            backgroundColor: 'var(--color-bg-input)',
            color: 'var(--color-text)',
            border: '1px solid var(--color-border)',
          }}
        >
          {PLANES.map((option) => (
            <option key={option} value={option}>{copy.mirrorPlaneOptions[option]}</option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-2">
        <label htmlFor="mirror-plane-offset" className="text-sm w-28 shrink-0" style={{ color: 'var(--color-text-secondary)' }}>
          {copy.mirrorPlaneOffset}
        </label>
        <NumericDraftInput
          id="mirror-plane-offset"
          aria-describedby="mirror-plane-offset-unit"
          step={0.1}
          value={offsetInput}
          onValueChange={setOffsetInput}
          className="flex-1 px-2 py-1.5 rounded text-sm outline-none"
          style={{
            backgroundColor: 'var(--color-bg-input)',
            color: 'var(--color-text)',
            border: '1px solid var(--color-border)',
          }}
        />
        <span id="mirror-plane-offset-unit" className="text-xs shrink-0" style={{ color: 'var(--color-text-muted)' }}>{lengthUnit}</span>
      </div>

      <button
        type="button"
        onClick={() => {
          try {
            const offset = parseFiniteNumber(offsetInput);
            if (offset === null) throw new Error(copy.mirrorOffsetError);
            if (bodyIds.length === 0) throw new Error(copy.selectBody);
            onMirror(plane, toSI(offset, 'length', unitSystem));
            setError('');
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : String(reason));
          }
        }}
        className="w-full py-2 rounded text-sm font-bold cursor-pointer transition-colors"
        style={{ backgroundColor: 'var(--color-accent)', color: '#fff' }}
      >
        {copy.createMirror}
      </button>
      {error && <p role="alert" className="text-xs" style={{ color: 'var(--color-error)' }}>{error}</p>}
    </div>
  );
}
