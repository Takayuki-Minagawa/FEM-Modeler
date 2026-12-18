import { geometryEditorJa, geometryEditorEn } from '@/i18n/locales/geometry-editor';
import { useState } from 'react';
import type { UnitSystemName } from '@/core/ir/types';
import { quantityUnitLabel, toSI } from '@/core/units';
import { MAX_PATTERN_COPIES, type PatternAxis } from '@/geometry/editing';
import { NumericDraftInput } from '../common/NumericField';
import { parseFiniteNumber } from '../common/numeric';
import { TupleEditor } from './TupleEditor';
import { parseTuple, type TupleInput } from './tuple-inputs';

const AXES: readonly PatternAxis[] = ['X', 'Y', 'Z'];

interface CircularPatternEditorProps {
  bodyIds: string[];
  isJa: boolean;
  unitSystem: UnitSystemName;
  onCreate: (copies: number, axis: PatternAxis, angleDeg: number, center: [number, number, number]) => void;
}

export function CircularPatternEditor({
  bodyIds,
  isJa,
  unitSystem,
  onCreate,
}: CircularPatternEditorProps) {
  const copy = isJa ? geometryEditorJa : geometryEditorEn;
  const [copiesInput, setCopiesInput] = useState('3');
  const [axis, setAxis] = useState<PatternAxis>('Z');
  const [angleInput, setAngleInput] = useState('90');
  const [centerInput, setCenterInput] = useState<TupleInput>(['0', '0', '0']);
  const [error, setError] = useState('');

  return (
    <div className="space-y-3">
      <label className="block text-sm font-bold" style={{ color: 'var(--color-text-muted)' }}>
        {copy.circularPattern}
      </label>

      <div className="flex items-center gap-2">
        <label htmlFor="circular-pattern-copies" className="text-sm w-28 shrink-0" style={{ color: 'var(--color-text-secondary)' }}>
          {copy.copies}
        </label>
        <NumericDraftInput
          id="circular-pattern-copies"
          min={1}
          max={MAX_PATTERN_COPIES}
          integer
          step={1}
          value={copiesInput}
          onValueChange={setCopiesInput}
          className="flex-1 px-2 py-1.5 rounded text-sm outline-none"
          style={{
            backgroundColor: 'var(--color-bg-input)',
            color: 'var(--color-text)',
            border: '1px solid var(--color-border)',
          }}
        />
      </div>

      <div className="flex items-center gap-2">
        <label htmlFor="circular-pattern-axis" className="text-sm w-28 shrink-0" style={{ color: 'var(--color-text-secondary)' }}>
          {copy.rotationAxis}
        </label>
        <select
          id="circular-pattern-axis"
          value={axis}
          onChange={(event) => setAxis(event.target.value as PatternAxis)}
          className="flex-1 px-2 py-1.5 rounded text-sm outline-none"
          style={{
            backgroundColor: 'var(--color-bg-input)',
            color: 'var(--color-text)',
            border: '1px solid var(--color-border)',
          }}
        >
          {AXES.map((option) => (
            <option key={option} value={option}>{option}</option>
          ))}
        </select>
      </div>

      <div className="flex items-center gap-2">
        <label htmlFor="circular-pattern-angle" className="text-sm w-28 shrink-0" style={{ color: 'var(--color-text-secondary)' }}>
          {copy.stepAngle}
        </label>
        <NumericDraftInput
          id="circular-pattern-angle"
          step={15}
          value={angleInput}
          onValueChange={setAngleInput}
          className="flex-1 px-2 py-1.5 rounded text-sm outline-none"
          style={{
            backgroundColor: 'var(--color-bg-input)',
            color: 'var(--color-text)',
            border: '1px solid var(--color-border)',
          }}
        />
      </div>

      <TupleEditor
        label={copy.patternCenter}
        values={centerInput}
        onChange={setCenterInput}
        step="0.1"
        unit={quantityUnitLabel('length', unitSystem)}
      />

      <button
        type="button"
        onClick={() => {
          try {
            const copies = parseFiniteNumber(copiesInput);
            if (copies === null || !Number.isInteger(copies) || copies < 1 || copies > MAX_PATTERN_COPIES) {
              throw new Error(copy.patternCountError.replace('{{max}}', String(MAX_PATTERN_COPIES)));
            }
            const angleDeg = parseFiniteNumber(angleInput);
            if (angleDeg === null || angleDeg === 0) {
              throw new Error(copy.circularAngleError);
            }
            if (bodyIds.length === 0) throw new Error(copy.selectBody);
            const center = parseTuple(centerInput, copy.invalidCoordinate)
              .map((value) => toSI(value, 'length', unitSystem)) as [number, number, number];
            onCreate(copies, axis, angleDeg, center);
            setError('');
          } catch (reason) {
            setError(reason instanceof Error ? reason.message : String(reason));
          }
        }}
        className="w-full py-2 rounded text-sm font-bold cursor-pointer transition-colors"
        style={{ backgroundColor: 'var(--color-accent)', color: '#fff' }}
      >
        {copy.createCircular}
      </button>
      <p className="text-xs">{copy.patternLimit.replace('{{max}}', String(MAX_PATTERN_COPIES))}</p>
      {error && <p role="alert" className="text-xs" style={{ color: 'var(--color-error)' }}>{error}</p>}
    </div>
  );
}
