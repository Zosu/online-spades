// @vitest-environment jsdom
/**
 * @file Protection against double taps. Other tests turn it off in test/setup.ts, so it is turned on here.
 */

import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { GameTable } from '../../src/client/table/GameTable.tsx'
import { tapGuard } from '../../src/client/tapGuard.ts'
import { ConfirmButton } from '../../src/client/ui.tsx'
import type { TableState } from '../../src/server/table.ts'
import { actAs, allBid, finishHand, playing } from '../server/driver.ts'
import { seenBy } from './fixtures.ts'

beforeEach(() => { tapGuard.ms = 400; vi.useFakeTimers() })
afterEach(() => { tapGuard.ms = 0; vi.useRealTimers() })

/** Shows the game as this person sees it. */
function show(viewer: string, table: TableState) {
  const send = vi.fn()
  const ui = (t: TableState) => <GameTable view={seenBy(viewer, t)} send={send} />
  const { rerender } = render(ui(table))
  return { send, update: (t: TableState) => rerender(ui(t)) }
}
/** Taps a button at once, as a double tap would. */
const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
/** Waits until taps count again. */
const later = () => act(() => { vi.advanceTimersByTime(400) })

test('the second tap on Look cannot place a bid', () => {
  const t = playing()
  const { send, update } = show('ann', t)
  tap('Look at my cards')
  update(actAs(t, 'ann', { type: 'look' }))
  tap('Bid 8')
  expect(send).toHaveBeenCalledTimes(1)
  later()
  tap('Bid 4')
  expect(send).toHaveBeenCalledTimes(2)
})

test('the second tap on a winning card cannot lead the next one', () => {
  let t = allBid(playing())
  t = actAs(t, 'ann', { type: 'play', card: '2H' })
  t = actAs(actAs(actAs(actAs(t, 'bob', { type: 'play', card: '2S' }), 'cat', { type: 'play', card: '2D' }), 'dan', { type: 'play', card: '2C' }), 'bob', { type: 'play', card: '3S' })
  // Cat plays, and is put straight on lead, as happens when the fourth card wins the trick.
  const { send, update } = show('cat', t)
  tap('3 of diamonds')
  t = actAs(actAs(actAs(t, 'cat', { type: 'play', card: '3D' }), 'dan', { type: 'play', card: '3C' }), 'ann', { type: 'play', card: '3H' })
  t = { ...t, game: { ...t.game!, hand: { ...t.game!.hand!, turn: 2 } } }
  update(t)
  tap('4 of diamonds')
  expect(send).toHaveBeenCalledTimes(1)
  later()
  tap('4 of diamonds')
  expect(send).toHaveBeenCalledTimes(2)
})

test('the second tap on Deal cannot turn the cards over', () => {
  const t = finishHand(playing()).table
  const { send, update } = show('ann', t)
  tap('Deal')
  update(playing())
  tap('Look at my cards')
  expect(send).toHaveBeenCalledTimes(1)
})

test('a confirmation cannot be accepted by the tap that opened it', () => {
  const onConfirm = vi.fn()
  render(<ConfirmButton label="End" question="End?" confirm="Yes" onConfirm={onConfirm} />)
  tap('End')
  tap('Yes')
  expect(onConfirm).not.toHaveBeenCalled()
  later()
  tap('Yes')
  expect(onConfirm).toHaveBeenCalledTimes(1)
})
