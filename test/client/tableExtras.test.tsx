// @vitest-environment jsdom
/**
 * @file Everything around the game: pauses, open seats, watching, messages and the menu.
 */

import { PRESETS } from '../../src/shared/face.ts'
import { PHRASES } from '../../src/shared/phrases.ts'
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Said } from '../../src/client/connection.ts'
import { setPrefs } from '../../src/client/prefs.ts'
import { GameTable } from '../../src/client/table/GameTable.tsx'
import type { TableState } from '../../src/server/table.ts'
import { allLooked, EVERYONE, finishHand, playing, run } from '../server/driver.ts'
import { seenBy } from './fixtures.ts'

const WELL_PLAYED = PHRASES.indexOf('Well played!')
let say: (m: Omit<Said, 't'>) => void
beforeEach(() => setPrefs({ speed: 3, muted: [] }))
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

/** Shows the game as this person sees it. */
function show(viewer: string, table: TableState, connected = EVERYONE) {
  const send = vi.fn()
  let listener: (m: Said) => void = () => {}
  say = m => act(() => listener({ t: 'said', ...m }))
  render(<GameTable view={seenBy(viewer, table, connected)} send={send} onSaid={fn => { listener = fn; return () => {} }} />)
  return { send, user: userEvent.setup() }
}
/** A button by its name. */
const button = (name: string | RegExp) => screen.getByRole('button', { name })
/** Checks that there is no such button. */
const noButton = (name: string | RegExp) => expect(screen.queryByRole('button', { name })).toBeNull()
const danAway = EVERYONE.filter(p => p !== 'dan')
/** The game after Dan has given up their seat. */
const danLeft = (t = playing()) => run(t, 'dan', { t: 'stand' })

// Pausing

test('a pause names who is missing, and nobody can act', () => {
  show('ann', playing(), danAway)
  expect(screen.getByRole('heading', { name: 'Game paused' })).toBeTruthy()
  expect(screen.getByText('Dan has lost their connection.')).toBeTruthy()
  noButton('Look at my cards')
})

test('the host can open the seat or cancel the hand, after confirming', async () => {
  const t = playing()
  const { send, user } = show('ann', t, danAway)
  await user.click(button('Open seat'))
  await user.click(button('Yes, open it'))
  expect(send).toHaveBeenLastCalledWith({ t: 'openSeat', seat: 3 })
  await user.click(button('Cancel hand and redeal'))
  expect(send).toHaveBeenCalledTimes(1)
  await user.click(button('Yes, cancel the hand'))
  expect(send).toHaveBeenLastCalledWith({ t: 'cancelHand', handId: t.handId })
})

test('other players cannot do either', () => {
  show('bob', playing(), danAway)
  noButton('Open seat')
  noButton('Cancel hand and redeal')
})

test('an open seat offers itself, before any cards', async () => {
  const { send, user } = show('eve', danLeft())
  const names = screen.getAllByRole('button').map(b => b.textContent)
  expect(names.indexOf('Sit here')).toBeGreaterThanOrEqual(0)
  expect(names.indexOf('Sit here')).toBeLessThan(names.indexOf('Watch cards…'))
  await user.click(within(screen.getByRole('group', { name: 'Open seat 4' })).getByRole('button', { name: 'Sit here' }))
  expect(send).toHaveBeenCalledWith({ t: 'sit', seat: 3 })
})

test('a seat you can’t take yet says when it will be free, and why', () => {
  show('eve', danLeft(allLooked(run(playing({ spectatorView: 'one' }), 'eve', { t: 'watch', target: 1 }))))
  noButton('Sit here')
  expect(within(screen.getByRole('group', { name: 'Open seat 4' })).getByText('Free after this hand')).toBeTruthy()
  expect(screen.getByText(/You’ve seen another player’s cards this hand/)).toBeTruthy()
})

test('seated players are offered nothing', () => {
  show('bob', danLeft())
  noButton(/Sit here/)
  expect(screen.queryByText('Free after this hand')).toBeNull()
})

// Spectators

test('a spectator picks one hand to watch, then it is locked for the hand', async () => {
  const { send, user } = show('eve', playing({ spectatorView: 'one' }))
  await user.click(button('Watch cards…'))
  await user.click(button("Cat's hand"))
  expect(send).toHaveBeenCalledWith({ t: 'watch', target: 2 })
  cleanup()
  show('fay', run(playing({ spectatorView: 'one' }), 'fay', { t: 'watch', target: 2 }))
  expect(screen.getByText(/^Watching Cat’s hand\./)).toBeTruthy()
  noButton('Watch cards…')
})

test('in all-hands mode there is one choice', async () => {
  const { send, user } = show('eve', playing({ spectatorView: 'all' }))
  await user.click(button('Watch cards…'))
  await user.click(button('Watch hands'))
  expect(send).toHaveBeenCalledWith({ t: 'watch', target: 'all' })
})

test('the menu lists who is watching whom', async () => {
  const { user } = show('ann', run(playing({ spectatorView: 'one' }), 'eve', { t: 'watch', target: 1 }))
  await user.click(button('Menu'))
  expect(screen.getByText('watching Bob')).toBeTruthy()
  expect(within(screen.getByRole('listitem', { name: 'Fay' })).getByText('watching the table')).toBeTruthy()
})

// Messages

test('players can send emoji and phrases, spectators only emoji', async () => {
  const { send, user } = show('ann', playing())
  await user.click(button('Messages'))
  await user.click(button('Well played!'))
  expect(send).toHaveBeenCalledWith({ t: 'say', kind: 'phrase', index: WELL_PLAYED })
  await user.click(button('Messages'))
  await user.click(button('👏'))
  expect(send).toHaveBeenLastCalledWith({ t: 'say', kind: 'emoji', index: 16 })
})

test('the message menu can be cancelled without saying anything', async () => {
  const { send, user } = show('ann', playing())
  await user.click(button('Messages'))
  await user.click(button('Cancel'))
  noButton('Well played!')
  expect(send).not.toHaveBeenCalled()
})

test('emoji are shown larger than words', () => {
  show('ann', playing())
  say({ from: 'bob', kind: 'emoji', index: 0 })
  say({ from: 'cat', kind: 'phrase', index: 0 })
  expect(screen.getByText('😀').className).toContain('big')
  expect(screen.getByText(PHRASES[0]!).className).not.toContain('big')
})

test('an emoji stays large while it fades', () => {
  vi.useFakeTimers()
  show('ann', playing())
  say({ from: 'bob', kind: 'emoji', index: 0 })
  act(() => { vi.advanceTimersByTime(4100) })
  expect(screen.getByText('😀').className).toBe('bubble big leaving')
})

test('spectators are not offered phrases', async () => {
  const { user } = show('eve', playing())
  await user.click(button('Messages'))
  expect(button('👏')).toBeTruthy()
  noButton('Well played!')
})

test('a message shows at the sender’s seat for 4 seconds, then fades away', () => {
  vi.useFakeTimers()
  show('ann', playing())
  say({ from: 'bob', kind: 'phrase', index: WELL_PLAYED })
  expect(within(screen.getByRole('group', { name: 'Bob' })).getByText('Well played!')).toBeTruthy()
  act(() => { vi.advanceTimersByTime(3900) })
  expect(screen.getByText('Well played!').className).not.toContain('leaving')
  act(() => { vi.advanceTimersByTime(200) })
  expect(screen.getByText('Well played!').className).toContain('leaving')
  act(() => { vi.advanceTimersByTime(500) })
  expect(screen.queryByText('Well played!')).toBeNull()
})

test('a new message replaces one that is fading, and gets its full time', () => {
  vi.useFakeTimers()
  show('ann', playing())
  say({ from: 'bob', kind: 'phrase', index: WELL_PLAYED })
  act(() => { vi.advanceTimersByTime(4100) })
  say({ from: 'bob', kind: 'emoji', index: 0 })
  expect(screen.queryByText('Well played!')).toBeNull()
  act(() => { vi.advanceTimersByTime(3000) })
  expect(screen.getByText('😀').className).not.toContain('leaving')
})

test('a spectator’s emoji shows with their name', () => {
  show('ann', playing())
  say({ from: 'eve', kind: 'emoji', index: 16 })
  expect(screen.getByText('Eve: 👏')).toBeTruthy()
})

test('a spectator’s emoji fades away too', () => {
  vi.useFakeTimers()
  show('ann', playing())
  say({ from: 'eve', kind: 'emoji', index: 16 })
  act(() => { vi.advanceTimersByTime(4100) })
  expect(screen.getByText('Eve: 👏').className).toContain('leaving')
  act(() => { vi.advanceTimersByTime(500) })
  expect(screen.queryByText('Eve: 👏')).toBeNull()
})

test('muting someone hides their messages, just for me', async () => {
  const { send, user } = show('ann', playing())
  await user.click(button('Menu'))
  await user.click(button('Mute Bob'))
  say({ from: 'bob', kind: 'phrase', index: WELL_PLAYED })
  expect(screen.queryByText('Well played!')).toBeNull()
  await user.click(button('Unmute Bob'))
  say({ from: 'bob', kind: 'phrase', index: WELL_PLAYED })
  expect(screen.getByText('Well played!')).toBeTruthy()
  expect(send).not.toHaveBeenCalled()
})

// Menu

test('giving up a seat and ending the game are confirmed', async () => {
  const { send, user } = show('ann', playing())
  await user.click(button('Menu'))
  await user.click(button('Give up my seat'))
  expect(send).not.toHaveBeenCalled()
  await user.click(button('Yes, give it up'))
  expect(send).toHaveBeenLastCalledWith({ t: 'stand' })
  await user.click(button('Menu'))
  await user.click(button('End game'))
  await user.click(button('Yes, end the game'))
  expect(send).toHaveBeenLastCalledWith({ t: 'endGame' })
})

test('only the host can end the game, and spectators have no seat to give up', async () => {
  const { user } = show('eve', playing())
  await user.click(button('Menu'))
  noButton('End game')
  noButton('Give up my seat')
  expect(screen.getByText('Winning score').nextSibling?.textContent).toBe('500')
})

test('the speed slider changes only my animations', async () => {
  const { send, user } = show('ann', playing())
  await user.click(button('Menu'))
  const slider = screen.getByRole<HTMLInputElement>('slider', { name: 'Animation speed' })
  const { fireEvent } = await import('@testing-library/react')
  fireEvent.change(slider, { target: { value: '5' } })
  expect(JSON.parse(localStorage.getItem('spades-prefs')!).speed).toBe(5)
  expect(send).not.toHaveBeenCalled()
})

test('tapping a player shows their statistics', async () => {
  const stats = { games: 3, wins: 1, contracts: 0, contractsMade: 0, nils: 0, nilsMade: 0, blindNils: 0, blindNilsMade: 0, hands: 0, bags: 0, best: null, worst: null }
  const fetch = vi.fn(async () => new Response(JSON.stringify({ name: 'Bob', face: PRESETS[1], stats })))
  vi.stubGlobal('fetch', fetch)
  const { user } = show('ann', playing())
  await user.click(within(screen.getByRole('group', { name: 'Bob' })).getByRole('button'))
  expect(await screen.findByRole('row', { name: 'Win rate 33%' })).toBeTruthy()
  expect(fetch).toHaveBeenCalledWith('/api/stats/bob', { method: 'GET' })
})

// The end

test('the end shows the winners, and the host can go again', async () => {
  const { send, user } = show('ann', finishHand(playing({ target: 200 })).table)
  expect(screen.getByRole('heading', { name: 'Bob & Dan win!' })).toBeTruthy()
  expect(screen.getByText('230 to 200')).toBeTruthy()
  await user.click(button('Rematch'))
  expect(send).toHaveBeenLastCalledWith({ t: 'rematch' })
  await user.click(button('Back to lobby'))
  expect(send).toHaveBeenLastCalledWith({ t: 'toLobby' })
})

test('winners are congratulated, and others wait for the host', () => {
  show('bob', finishHand(playing({ target: 200 })).table)
  expect(screen.getByRole('heading', { name: 'You & Dan win!' })).toBeTruthy()
  noButton('Rematch')
  expect(screen.getByText('Waiting for Ann to choose what’s next.')).toBeTruthy()
})

test('a rematch needs all four players, so open seats are offered', () => {
  const over = danLeft(finishHand(playing({ target: 200 })).table)
  show('ann', over)
  expect((button('Rematch') as HTMLButtonElement).disabled).toBe(true)
  show('eve', over)
  expect(button('Sit here')).toBeTruthy()
})
