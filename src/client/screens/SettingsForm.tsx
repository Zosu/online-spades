/**
 * @file A table's rules, as a form for the host and as plain text for everyone else.
 */

import { useEffect, useId, useState } from 'react'
import { DEFAULT_SETTINGS, SETTING_LIMITS } from '../../shared/settings.ts'
import type { Settings } from '../../shared/settings.ts'

/** One option in a drop-down: its value and its words. */
type Choice<T> = [value: T, text: string]
/** Bounds for a whole-number setting. */
type Limits = { readonly min: number; readonly max: number }

/** A drop-down setting. */
interface ChoiceField<K extends keyof Settings = keyof Settings> {
  kind: 'choice'
  key: K
  label: string
  choices: Choice<Settings[K]>[]
  applies?: (s: Settings) => boolean
}

/** A whole-number setting typed into a box. */
interface NumberField<K extends keyof Settings = keyof Settings> {
  kind: 'number'
  key: K
  label: string
  limits: Limits
  applies?: (s: Settings) => boolean
}

/** A setting that is either off/unrestricted (`null`) or a typed whole number. */
interface HybridField<K extends keyof Settings = keyof Settings> {
  kind: 'hybrid'
  key: K
  label: string
  limits: Limits
  /** Display name for the companion number input. */
  inputLabel: string
  offText: string
  onText: string
  /** Value used when switching from `null` to a number. */
  fallback: number
  /** Show a fixed `-` inside the box and store the negative value. */
  negate?: boolean
  prefix?: string
  suffix?: (n: number) => string
  format: (value: number | null) => string
  applies?: (s: Settings) => boolean
}

type Field = ChoiceField | NumberField | HybridField

/** Describes a drop-down setting. */
const choice = <K extends keyof Settings>(
  key: K, label: string, choices: Choice<Settings[K]>[], applies?: (s: Settings) => boolean,
) => ({ kind: 'choice', key, label, choices, ...(applies && { applies }) }) as unknown as ChoiceField

/** Describes a whole-number setting. */
const numberField = <K extends keyof Settings>(
  key: K, label: string, limits: Limits, applies?: (s: Settings) => boolean,
) => ({ kind: 'number', key, label, limits, ...(applies && { applies }) }) as unknown as NumberField

/** Describes a setting that toggles between `null` and a whole number. */
const hybridField = <K extends keyof Settings>(
  def: Omit<HybridField<K>, 'kind'>,
) => ({ kind: 'hybrid', ...def }) as unknown as HybridField

/** Every setting, in display order. Limits come from `src/shared/settings.ts`. */
const FIELDS: Field[] = [
  numberField('target', 'Winning score', SETTING_LIMITS.target),
  hybridField({
    key: 'floor',
    label: 'Losing score',
    limits: SETTING_LIMITS.floor,
    inputLabel: 'Losing score amount',
    offText: 'None',
    onText: 'At a score',
    fallback: -200,
    negate: true,
    format: v => (v === null ? 'None' : String(v)),
  }),
  hybridField({
    key: 'bagLimit',
    label: 'Bag penalty',
    limits: SETTING_LIMITS.bagLimit,
    inputLabel: 'Bags before penalty',
    offText: 'Off',
    onText: 'On',
    fallback: DEFAULT_SETTINGS.bagLimit ?? 10,
    prefix: 'Every',
    suffix: n => (n === 1 ? 'bag' : 'bags'),
    format: v => (v === null ? 'Off' : v === 1 ? 'Every bag' : `Every ${v} bags`),
  }),
  numberField('bagPenalty', 'Points lost for bags', SETTING_LIMITS.bagPenalty, s => s.bagLimit !== null),
  numberField('nilValue', 'Nil value', SETTING_LIMITS.nilValue),
  choice('failedNilCounts', "A failed nil's tricks", [[false, 'Count as bags only'], [true, "Also count towards partner's bid"]]),
  choice('teamBidCap', 'Team bid limit', [[true, '13 together'], [false, 'No limit']]),
  choice('blindNil', 'Blind nil', [[true, 'On'], [false, 'Off']]),
  numberField('blindNilValue', 'Blind nil value', SETTING_LIMITS.blindNilValue, s => s.blindNil),
  hybridField({
    key: 'blindNilDeficit',
    label: 'Who can go blind nil',
    limits: SETTING_LIMITS.blindNilDeficit,
    inputLabel: 'Blind nil trailing amount',
    offText: 'Anyone',
    onText: 'A team trailing by…',
    fallback: DEFAULT_SETTINGS.blindNilDeficit ?? 200,
    prefix: 'A team trailing by',
    suffix: () => 'or more',
    format: v => (v === null ? 'Anyone' : `A team trailing by ${v} or more`),
    applies: s => s.blindNil,
  }),
  choice('blindNilTrade', 'Blind nil card trade', [[true, 'On'], [false, 'Off']], s => s.blindNil),
  choice('spectatorView', 'Spectators see', [['one', "One player's hand"], ['all', 'All four hands']]),
]

/** Plain-text value of one setting for non-hosts and the in-game menu. */
function describeSetting(f: Field, settings: Settings): string {
  // A setting missing from an older table is off.
  const value = settings[f.key] === undefined ? false : settings[f.key]
  if (f.kind === 'choice') return f.choices.find(([v]) => v === value)?.[1] ?? ''
  if (f.kind === 'number') return String(value)
  return f.format(value as number | null)
}

/** A whole-number text input that brings up a numeric keypad on mobile and commits on blur or Enter. */
function NumberInput({ value, limits, negate, ariaLabel, errorId, onCommit, onError }: {
  value: number
  limits: Limits
  negate?: boolean
  ariaLabel?: string
  errorId: string
  onCommit: (value: number) => void
  onError: (message: string | null) => void
}) {
  const displayValue = negate ? Math.abs(value) : value
  const displayMin = negate ? Math.abs(limits.max) : limits.min
  const displayMax = negate ? Math.abs(limits.min) : limits.max
  const [draft, setDraft] = useState(String(displayValue))
  const [invalid, setInvalid] = useState(false)

  useEffect(() => {
    setDraft(String(displayValue))
    setInvalid(false)
    onError(null)
  }, [displayValue, onError])

  const commit = () => {
    const trimmed = draft.trim()
    if (trimmed === String(displayValue)) return
    const validDigits = /^\d+$/.test(trimmed)
    const n = validDigits ? Number(trimmed) : NaN
    const actual = negate ? -n : n
    if (!Number.isSafeInteger(n) || actual < limits.min || actual > limits.max) {
      setDraft(String(displayValue))
      setInvalid(true)
      onError(`Enter a whole number from ${displayMin} to ${displayMax}.`)
      return
    }
    setDraft(String(n))
    setInvalid(false)
    onError(null)
    if (actual !== value) onCommit(actual)
  }

  const input = (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      aria-label={ariaLabel}
      aria-invalid={invalid || undefined}
      aria-describedby={invalid ? errorId : undefined}
      value={draft}
      onChange={e => {
        setDraft(e.target.value)
        if (invalid) {
          setInvalid(false)
          onError(null)
        }
      }}
      onBlur={commit}
      onKeyDown={e => {
        if (e.key === 'Enter') {
          e.preventDefault()
          commit()
        } else if (e.key === 'Escape') {
          setDraft(String(displayValue))
          setInvalid(false)
          onError(null)
        }
      }}
    />
  )

  if (!negate) return input
  return (
    <span className="prefix-input">
      <span className="prefix" aria-hidden="true">-</span>
      {input}
    </span>
  )
}

/** One editable row for a plain whole-number rule. */
function NumberSettingRow({ field, value, onCommit }: {
  field: NumberField
  value: number
  onCommit: (value: number) => void
}) {
  const errorId = useId()
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="setting-row">
      <label>
        {field.label}
        <NumberInput value={value} limits={field.limits} errorId={errorId} onCommit={onCommit} onError={setError} />
      </label>
      {error && <small id={errorId} role="alert" className="hint setting-error">{error}</small>}
    </div>
  )
}

/** One editable row for a rule that switches between `null` and a whole number. */
function HybridSettingRow({ field, value, onCommit }: {
  field: HybridField
  value: number | null
  onCommit: (value: number | null) => void
}) {
  const selectId = useId()
  const errorId = useId()
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="setting-row">
      <div className="setting-pair">
        <label htmlFor={selectId}>{field.label}</label>
        <select
          id={selectId}
          value={value === null ? 'off' : 'on'}
          onChange={e => {
            setError(null)
            onCommit(e.target.value === 'off' ? null : field.fallback)
          }}
        >
          <option value="off">{field.offText}</option>
          <option value="on">{field.onText}</option>
        </select>
      </div>
      {value !== null && (
        <div className="setting-inline">
          {field.prefix && <span>{field.prefix}</span>}
          <NumberInput
            value={value}
            limits={field.limits}
            negate={field.negate}
            ariaLabel={field.inputLabel}
            errorId={errorId}
            onCommit={onCommit}
            onError={setError}
          />
          {field.suffix && <span>{field.suffix(value)}</span>}
        </div>
      )}
      {error && <small id={errorId} role="alert" className="hint setting-error">{error}</small>}
    </div>
  )
}

/** The table's rules: editable fields for the host in the lobby, plain text for everyone else. */
export function SettingsForm({ settings, onChange }: { settings: Settings; onChange?: (settings: Settings) => void }) {
  const fields = FIELDS.filter(f => f.applies?.(settings) ?? true)
  if (!onChange) {
    return (
      <dl className="settings">
        {fields.map(f => <div key={f.key}><dt>{f.label}</dt><dd>{describeSetting(f, settings)}</dd></div>)}
      </dl>
    )
  }
  return (
    <div className="settings">
      {fields.map(f => {
        if (f.kind === 'number') {
          return (
            <NumberSettingRow
              key={f.key}
              field={f}
              value={settings[f.key] as number}
              onCommit={next => onChange({ ...settings, [f.key]: next })}
            />
          )
        }
        if (f.kind === 'hybrid') {
          return (
            <HybridSettingRow
              key={f.key}
              field={f}
              value={settings[f.key] as number | null}
              onCommit={next => onChange({ ...settings, [f.key]: next })}
            />
          )
        }
        const chosen = f.choices.findIndex(([v]) => v === (settings[f.key] === undefined ? false : settings[f.key]))
        return (
          <label key={f.key}>
            {f.label}
            <select value={chosen} onChange={e => onChange({ ...settings, [f.key]: f.choices[Number(e.target.value)]![0] })}>
              {f.choices.map(([, text], i) => <option key={text} value={i}>{text}</option>)}
            </select>
          </label>
        )
      })}
    </div>
  )
}