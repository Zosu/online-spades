/**
 * @file A table's rules, as a form for the host and as plain text for everyone else.
 */

import type { Settings } from '../../shared/settings.ts'

/** One option in a drop-down: its value and its words. */
type Choice<T> = [value: T, text: string]
/** One setting. `applies` hides it when another setting makes it meaningless. */
interface Field<K extends keyof Settings = keyof Settings> {
  key: K
  label: string
  choices: Choice<Settings[K]>[]
  applies?: (s: Settings) => boolean
}

/** Choices from one number to another, in steps. */
const range = (from: number, to: number, step: number): Choice<number>[] =>
  Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => [from + i * step, String(from + i * step)])
/** Describes one setting. TypeScript checks that its choices suit it. */
const field = <K extends keyof Settings>(
  key: K, label: string, choices: Choice<Settings[K]>[], applies?: (s: Settings) => boolean,
) => ({ key, label, choices, ...(applies && { applies }) }) as unknown as Field

/** Every setting, in display order. The choices must stay within the limits in `src/shared/settings.ts`. */
const FIELDS: Field[] = [
  field('target', 'Winning score', range(100, 1000, 50)),
  field('floor', 'Losing score', [[null, 'None'], ...range(-1000, -100, 50).reverse()]),
  field('bagLimit', 'Bag penalty', [
    [null, 'Off'], ...range(1, 20, 1).map(([n]): Choice<number> => [n, n === 1 ? 'Every bag' : `Every ${n} bags`]),
  ]),
  field('bagPenalty', 'Points lost for bags', range(10, 500, 10), s => s.bagLimit !== null),
  field('nilValue', 'Nil value', range(0, 500, 10)),
  field('failedNilCounts', "A failed nil's tricks", [[false, 'Count as bags only'], [true, "Also count towards partner's bid"]]),
  field('teamBidCap', 'Team bid limit', [[true, '13 together'], [false, 'No limit']]),
  field('blindNil', 'Blind nil', [[true, 'On'], [false, 'Off']]),
  field('blindNilValue', 'Blind nil value', range(0, 1000, 10), s => s.blindNil),
  field('blindNilDeficit', 'Who can go blind nil', [
    [null, 'Anyone'], [100, 'A team trailing by 100 or more'], [200, 'A team trailing by 200 or more'],
  ], s => s.blindNil),
  field('blindNilTrade', 'Blind nil card trade', [[true, 'On'], [false, 'Off']], s => s.blindNil),
  field('spectatorView', 'Spectators see', [['one', "One player's hand"], ['all', 'All four hands']]),
]

/** The table's rules: drop-downs for the host in the lobby, plain text for everyone else. */
export function SettingsForm({ settings, onChange }: { settings: Settings; onChange?: (settings: Settings) => void }) {
  const fields = FIELDS.filter(f => f.applies?.(settings) ?? true)
  // A setting missing from an older table is off.
  const chosen = (f: Field) => f.choices.findIndex(([value]) => value === (settings[f.key] === undefined ? false : settings[f.key]))
  if (!onChange) {
    return (
      <dl className="settings">
        {fields.map(f => <div key={f.key}><dt>{f.label}</dt><dd>{f.choices[chosen(f)]?.[1]}</dd></div>)}
      </dl>
    )
  }
  return (
    <div className="settings">
      {fields.map(f => (
        <label key={f.key}>
          {f.label}
          <select value={chosen(f)} onChange={e => onChange({ ...settings, [f.key]: f.choices[Number(e.target.value)]![0] })}>
            {f.choices.map(([, text], i) => <option key={text} value={i}>{text}</option>)}
          </select>
        </label>
      ))}
    </div>
  )
}
