/**
 * @file The server's log: one line per event, such as `joined table=ABCDE player=Ann#1a2b3c4d`.
 *
 * docs/deploy.md, "The log", explains how to read it on the VM. `scripts/lib/audit.ts` reads this format,
 * so change both together.
 */

import type { Profile } from './profiles.ts'
import { rateLimiter } from './rateLimit.ts'

/** Writes one event, with any details as names and values. Details that are undefined are left out. */
export type Log = (event: string, details?: Record<string, unknown>) => void

const MAX_LINES = 50
const WINDOW_MS = 10_000

/** Characters that could forge a line, hide text or control a terminal. */
const UNSAFE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu
/** Writes an unsafe character as its code. */
const escape = (c: string) => `\\u{${c.codePointAt(0)!.toString(16)}}`

/** One value as it appears in the log, in quotes unless it is simple. */
function show(value: unknown): string {
  const text = String(value)
  return /^[\w.:#/+-]+$/.test(text) ? text : JSON.stringify(text).replace(UNSAFE, escape)
}

/** A whole log line. */
const format = (event: string, details: Record<string, unknown>) =>
  [event, ...Object.entries(details).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${show(v)}`)].join(' ')

/**
 * Writes one line per event. On the VM systemd adds the time and stores it.
 * Never pass it player codes, sign-in tokens or cards nobody has played.
 * Repeats of one event at one table are cut off at 50 in 10 seconds, so nobody can flood the log.
 */
export function createLog(write: (line: string) => void = console.log, now?: () => number): Log {
  const lines = rateLimiter(MAX_LINES, WINDOW_MS, now)
  const notices = rateLimiter(1, WINDOW_MS, now)
  return (event, details = {}) => {
    const { table } = details
    const key = `${event} ${String(table)}`
    if (lines.take(key)) write(format(event, details))
    else if (notices.take(key)) write(format('log-limited', { event, table }))
  }
}

/** Names need not be unique, so part of the id follows. */
export const playerName = ({ name, id }: Pick<Profile, 'name' | 'id'>) => `${name}#${id.slice(0, 8)}`

const MAX_DEVICE_LENGTH = 200
/** The browser's own description of itself, shortened. */
export const deviceName = (userAgent: string | undefined) => (userAgent ?? 'unknown').slice(0, MAX_DEVICE_LENGTH)
