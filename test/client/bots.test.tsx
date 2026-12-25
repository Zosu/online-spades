// @vitest-environment jsdom
/**
 * @file Bots on screen: adding, changing and removing them, and how they appear at the table.
 */

import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import { setPrefs } from '../../src/client/prefs.ts'
import { Lobby } from '../../src/client/screens/Lobby.tsx'
import { RulesText } from '../../src/client/screens/RulesText.tsx'
import { GameTable } from '../../src/client/table/GameTable.tsx'
import type { TableState } from '../../src/server/table.ts'
import { allLooked, annAndBots, EVERYONE, finishHand, playing, run, withBot, without } from '../server/driver.ts'
import { seenBy } from './fixtures.ts'

beforeEach(() => setPrefs({ speed: 3, muted: [] }))

const danAway = without('dan').connected
/** Ann's game against three bots, just dealt. */
const started = () => run(annAndBots(), 'ann', { t: 'start' })
/** Dan has dropped out and a bot named Chip has his seat. */
const chipForDan = (t = playing()) => withBot(t, 3, 'medium', { connected: danAway })

/** Shows the lobby as this person sees it. */
function lobby(viewer: string, t = annAndBots()) {
  const send = vi.fn()
  render(<Lobby view={seenBy(viewer, t)} send={send} />)
  return { send, user: userEvent.setup() }
}
/** Shows the game as this person sees it. */
function table(viewer: string, t: TableState, connected = EVERYONE) {
  const send = vi.fn()
  render(<GameTable view={seenBy(viewer, t, connected)} send={send} />)
  return { send, user: userEvent.setup() }
}
/** Looks within one seat in the lobby. */
const seat = (n: number) => within(screen.getByRole('group', { name: `Seat ${n}` }))
/** A button by its name. */
const button = (name: string) => screen.getByRole('button', { name })
/** Checks that there is no such button. */
const noButton = (name: string) => expect(screen.queryByRole('button', { name })).toBeNull()
/** Looks within one person in the menu's list. */
const person = (name: string) => within(screen.getByRole('listitem', { name }))

// Lobby

/** Ann's lobby with one bot removed. */
const oneEmpty = () => run(annAndBots(), 'ann', { t: 'openSeat', seat: 2 })

test('the host can add a bot to an empty seat', async () => {
  const { send, user } = lobby('ann', oneEmpty())
  expect(seat(3).getByRole('button', { name: 'Sit here' })).toBeTruthy()
  await user.click(seat(3).getByRole('button', { name: 'Add bot' }))
  expect(send).toHaveBeenCalledWith({ t: 'bot', seat: 2, level: 'medium' })
})

test('others cannot add, change or remove bots', () => {
  lobby('eve', oneEmpty())
  noButton('Add bot')
  noButton('Remove')
  expect(screen.queryByLabelText("Chip's strength")).toBeNull()
  expect(seat(2).getByText('Bot, Medium')).toBeTruthy()
})

test('the host can change a bot’s strength or remove it', async () => {
  const { send, user } = lobby('ann')
  await user.selectOptions(seat(2).getByLabelText("Chip's strength"), 'hard')
  expect(send).toHaveBeenLastCalledWith({ t: 'bot', seat: 1, level: 'hard' })
  await user.click(seat(2).getByRole('button', { name: 'Remove' }))
  expect(send).toHaveBeenLastCalledWith({ t: 'openSeat', seat: 1 })
})

test.each(['ann', 'eve'])('%s can sit in a bot’s seat', async viewer => {
  const { send, user } = lobby(viewer)
  await user.click(seat(4).getByRole('button', { name: 'Sit here' }))
  expect(send).toHaveBeenCalledWith({ t: 'sit', seat: 3 })
})

test('one person and three bots are ready to start', () => {
  lobby('ann')
  expect((button('Start game') as HTMLButtonElement).disabled).toBe(false)
  expect(screen.getByText('Everyone is here.')).toBeTruthy()
})

// During a game

test('the host can let a bot play for a missing player, choosing its strength', async () => {
  const { send, user } = table('ann', playing(), danAway)
  await user.click(button('Let a bot play'))
  expect(send).toHaveBeenLastCalledWith({ t: 'bot', seat: 3, level: 'medium' })
  await user.selectOptions(screen.getByLabelText("New bot's strength"), 'easy')
  await user.click(button('Let a bot play'))
  expect(send).toHaveBeenLastCalledWith({ t: 'bot', seat: 3, level: 'easy' })
})

test('a bot can fill an open seat, also when the game is over', async () => {
  const over = finishHand(playing({ target: 200 })).table
  const { send, user } = table('ann', run(over, 'dan', { t: 'stand' }))
  await user.click(button('Let a bot play'))
  expect(send).toHaveBeenCalledWith({ t: 'bot', seat: 3, level: 'medium' })
})

test('other players cannot call in a bot', () => {
  table('bob', playing(), danAway)
  noButton('Let a bot play')
})

test('a bot’s seat offers itself by name, before any cards', async () => {
  const { send, user } = table('eve', chipForDan(), danAway)
  const names = screen.getAllByRole('button').map(b => b.getAttribute('aria-label') ?? b.textContent)
  expect(names.indexOf('Sit here instead of Chip')).toBeGreaterThanOrEqual(0)
  expect(names.indexOf('Sit here instead of Chip')).toBeLessThan(names.indexOf('Watch cards…'))
  await user.click(button('Sit here instead of Chip'))
  expect(send).toHaveBeenCalledWith({ t: 'sit', seat: 3 })
})

test('a spectator who has seen other cards is not offered the seat, nor is a player', () => {
  const seen = chipForDan(allLooked(run(playing({ spectatorView: 'one' }), 'eve', { t: 'watch', target: 1 })))
  table('eve', seen, danAway)
  noButton('Sit here instead of Chip')
  table('bob', seen, danAway)
  noButton('Sit here instead of Chip')
})

test('a bot is marked at the table and has no statistics to open', () => {
  table('ann', started())
  const chip = within(screen.getByRole('group', { name: 'Chip' }))
  expect(chip.getByText('Bot')).toBeTruthy()
  expect(chip.queryByRole('button')).toBeNull()
  expect(within(screen.getByRole('group', { name: 'Ann' })).queryByText('Bot')).toBeNull()
})

test('the menu lets the host change a bot, and says statistics are off', async () => {
  const { send, user } = table('ann', started())
  await user.click(button('Menu'))
  expect(person('Chip').queryByRole('button')).toBeNull()
  await user.selectOptions(person('Chip').getByLabelText("Chip's strength"), 'hard')
  expect(send).toHaveBeenLastCalledWith({ t: 'bot', seat: 1, level: 'hard' })
  expect(screen.getByText('Statistics are off for this game because a bot has played.')).toBeTruthy()
})

test('others see a bot’s strength in the menu but cannot change it', async () => {
  const { user } = table('bob', chipForDan(), danAway)
  await user.click(button('Menu'))
  expect(person('Chip').getByText('Bot, Medium')).toBeTruthy()
  expect(screen.queryByLabelText("Chip's strength")).toBeNull()
})

test('nothing is said about statistics in a game without bots', async () => {
  const { user } = table('ann', playing())
  await user.click(button('Menu'))
  expect(screen.queryByText(/Statistics are off/)).toBeNull()
})

test('when a bot is the dealer, others wait for the host', () => {
  const t = finishHand(chipForDan()).table
  const botDeals = { ...t, game: { ...t.game!, nextDealer: 3 as const } }
  table('bob', botDeals, danAway)
  expect(screen.getByText('Waiting for Ann to deal.')).toBeTruthy()
})

test('the rules explain bots', () => {
  render(<RulesText />)
  expect(screen.getByRole('heading', { name: 'Bots' })).toBeTruthy()
})
