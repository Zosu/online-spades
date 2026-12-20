/**
 * @file Command: checks games people have really played, using the live site's log.
 *
 * This file reads the options, fetches the log and prints the report. The checking itself is in
 * `lib/audit.ts`. Run it with --help for usage, or see docs/scripts.md.
 */

import { readFileSync } from 'node:fs'
import { Problem, readOptions, runMain, UsageError } from './lib/cli.ts'
import type { Audit } from './lib/audit.ts'
import { audit, parseLog } from './lib/audit.ts'
import { DEFAULT_HOST, requireHost, runOnVm } from './lib/vm.ts'

const HELP = `
Checks games that people have played. It reads the game's log, replays every card, and
reports illegal plays, wrong winners and wrong scores, as well as drops, pauses and errors.

  node scripts/audit-game.ts                           the last 12 hours on the live site
  node scripts/audit-game.ts --since "2 days ago"      further back
  node scripts/audit-game.ts --table ABCDE             one table only
  node scripts/audit-game.ts --file saved.log          a saved log, from: journalctl -o short-iso-precise
  node scripts/audit-game.ts --redact                  hide player names in the output

It only reads. It needs SSH access to the VM. Pass --host NAME or set the SPADES_SSH_HOST variable
to your alias in ~/.ssh/config. The log holds people's names, so treat what this prints as private
and don't commit it.
Exit code: 0 if no rule was broken, 1 if one was, 2 if the command was used wrongly.
`

/** A time as "YYYY-MM-DD HH:MM:SS", in UTC. */
const time = (at: number) => new Date(at).toISOString().slice(0, 19).replace('T', ' ')

/** Masks a player name while keeping the short id suffix for correlation. */
const redactPlayer = (value: string) => {
  const hash = value.lastIndexOf('#')
  return hash >= 0 ? `player#${value.slice(hash + 1)}` : '[redacted]'
}

/** Prints the report and returns the exit code: 1 if any hand has a problem. */
function print({ hands, pauses, restarts, warnings, drops, finished }: Audit, redact: boolean): number {
  const broken = hands.filter(h => h.problems.length > 0)
  const unchecked = hands.filter(h => h.notes.length > 0)
  for (const h of hands) {
    console.log(`${time(h.endedAt)}  ${h.table} hand ${h.hand}: bids ${h.bids}; tricks ${h.tricks}; score ${h.scores}${h.trades ? `; ${h.trades} cards traded` : ''}`)
    for (const p of h.problems) console.log(`    PROBLEM: ${p}`)
    for (const n of h.notes) console.log(`    Note: ${n}`)
  }
  for (const f of finished) console.log(`${time(f.at)}  ${f.table} finished: ${f.scores}`)
  console.log(`\nHands: ${hands.length}, of which ${broken.length} with problems and ${unchecked.length} not fully checked.`)
  const lengths = pauses.map(p => (p.seconds === null ? 'not resumed' : `${p.seconds}s`))
  console.log(`Broken connections: ${drops}. Pauses: ${pauses.length}${lengths.length ? ` (${lengths.join(', ')})` : ''}.`)
  if (restarts.length > 0) {
    console.log(`Server restarts: ${restarts.map(r => `${r.event}${r.detail ? `(${r.detail})` : ''} at ${time(r.at)}`).join(', ')}.`)
  }
  const counts = new Map<string, number>()
  for (const w of warnings) counts.set(w.event, (counts.get(w.event) ?? 0) + 1)
  const breakdown = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}: ${n}`).join(', ')
  console.log(`Events worth a look: ${warnings.length}${breakdown ? ` (${breakdown})` : ''}.`)
  for (const w of warnings) {
    const fields = Object.entries(w.fields)
      .filter(([k]) => k !== 'device')
      .map(([k, v]) => `${k}=${redact && k === 'player' ? redactPlayer(v) : v}`)
      .join(' ')
    console.log(`    ${time(w.at)}  ${w.event} ${fields}`.slice(0, 300))
  }
  return broken.length > 0 ? 1 : 0
}

/** Reads the log from the VM or a file, then audits and prints it. */
function main(): number {
  const { values } = readOptions(HELP, {
    since: { type: 'string', default: '12 hours ago' },
    table: { type: 'string' },
    file: { type: 'string' },
    host: { type: 'string', default: DEFAULT_HOST },
    redact: { type: 'boolean', default: false },
  })
  const { since, table, file, host, redact } = values as { since: string; table?: string; file?: string; host: string; redact: boolean }
  // Both end up in a command on the VM.
  if (!/^[\w :.+-]+$/.test(since)) throw new UsageError('--since may contain only letters, numbers, spaces and : . + -')
  if (table && !/^[A-Z]{5}$/i.test(table)) throw new UsageError('--table must be a five-letter table code.')

  let text: string
  if (file) text = readFileSync(file, 'utf8')
  else {
    const target = requireHost(host)
    const { code, output, errors } = runOnVm(target, `sudo journalctl -u spades --since "${since}" --no-pager --utc -o short-iso-precise`)
    if (code !== 0) throw new Problem(`Could not read the log from ${target}: ${errors.trim()}`)
    text = output
  }
  const entries = parseLog(text)
  return print(audit(table ? entries.filter(e => e.fields.table === table.toUpperCase()) : entries), redact)
}

if (import.meta.main) await runMain(main)
