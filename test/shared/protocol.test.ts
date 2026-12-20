/**
 * @file Checking messages from browsers.
 */

import { expect, test } from 'vitest'
import { EMOJI, PHRASES } from '../../src/shared/phrases.ts'
import { clientMsgSchema } from '../../src/shared/protocol.ts'
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts'

/** Whether a command is accepted. */
const ok = (cmd: unknown) => clientMsgSchema.safeParse({ id: 1, cmd }).success

test('there are 32 different phrases and 26 different emoji', () => expect([new Set(PHRASES).size, PHRASES.length, new Set(EMOJI).size, EMOJI.length]).toEqual([32, 32, 26, 26]))

test.each([
  { t: 'sit', seat: 0 }, { t: 'stand' }, { t: 'settings', settings: DEFAULT_SETTINGS }, { t: 'start' },
  { t: 'deal', handNumber: 0 }, { t: 'act', handId: 'x', action: { type: 'play', card: 'TD' } }, { t: 'act', handId: 'x', action: { type: 'trade', card: 'TD' } },
  { t: 'act', handId: 'x', action: { type: 'bid', tricks: 0 } }, { t: 'watch', target: 'all' }, { t: 'watch', target: null },
  { t: 'openSeat', seat: 3 }, { t: 'cancelHand', handId: 'x' }, { t: 'endGame' }, { t: 'rematch' }, { t: 'toLobby' },
  { t: 'say', kind: 'phrase', index: 31 }, { t: 'say', kind: 'emoji', index: 25 },
  { t: 'bot', seat: 1, level: 'easy' }, { t: 'bot', seat: 1, level: 'medium' }, { t: 'bot', seat: 1, level: 'hard' },
])('accepts %o', cmd => expect(ok(cmd)).toBe(true))

test.each([
  null, {}, { t: 'sit', seat: 4 }, { t: 'sit' }, { t: 'nope' }, { t: 'watch', target: 5 },
  { t: 'settings', settings: { ...DEFAULT_SETTINGS, target: 1 } },
  { t: 'act', handId: 'x', action: { type: 'play', card: '1H' } }, { t: 'act', handId: 'x', action: { type: 'trade' } },
  { t: 'act', handId: 'x', action: { type: 'bid', tricks: 14 } },
  { t: 'say', kind: 'phrase', index: 32 }, { t: 'say', kind: 'emoji', index: 26 }, { t: 'say', kind: 'text', index: 0 },
  { t: 'bot', seat: 1, level: 'expert' }, { t: 'bot', seat: 4, level: 'easy' }, { t: 'bot', seat: 1 },
])('rejects %o', cmd => expect(ok(cmd)).toBe(false))

test('messages need a numeric id', () => {
  expect(clientMsgSchema.safeParse({ cmd: { t: 'start' } }).success).toBe(false)
  expect(clientMsgSchema.safeParse(null).success).toBe(false)
})
