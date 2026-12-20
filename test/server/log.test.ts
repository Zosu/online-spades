/**
 * @file The server's log: its format, safety against forged lines, and limits.
 */

import { expect, test } from 'vitest'
import { createLog } from '../../src/server/log.ts'

/** A log that keeps its lines, with a clock that tests move. */
const setup = () => {
  const lines: string[] = []
  const clock = { time: 0 }
  return { lines, clock, log: createLog(line => lines.push(line), () => clock.time) }
}

test('writes one readable line per event and leaves out missing details', () => {
  const { lines, log } = setup()
  log('joined', { table: 'ABCDE', player: 'Ann Lee#12', seat: 0, watching: undefined, host: null })
  log('stopped')
  expect(lines).toEqual(['joined table=ABCDE player="Ann Lee#12" seat=0 host=null', 'stopped'])
})

test('text from people cannot forge lines or control the terminal', () => {
  const { lines, log } = setup()
  log('client-error', { message: 'a\nstopped \u001b[2J\u009b2J\u2028\u202eb"', stack: 'x=1' })
  expect(lines).toHaveLength(1)
  expect(lines[0]).not.toMatch(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u)
  expect(lines[0]).toContain('message="a\\nstopped ')
  expect(lines[0]).toContain('stack="x=1"')
})

test('one busy table cannot drown out the rest', () => {
  const { lines, clock, log } = setup()
  for (let i = 0; i < 200; i++) log('refused', { table: 'BUSYY' })
  log('refused', { table: 'QUIET' })
  expect(lines).toHaveLength(52)
  expect(lines.slice(-2)).toEqual(['log-limited event=refused table=BUSYY', 'refused table=QUIET'])
  clock.time = 10_000
  log('refused', { table: 'BUSYY' })
  expect(lines.at(-1)).toBe('refused table=BUSYY')
})
