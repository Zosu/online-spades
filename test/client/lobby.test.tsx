// @vitest-environment jsdom
/**
 * @file The lobby: taking seats, changing rules and starting.
 */

import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { Lobby } from '../../src/client/screens/Lobby.tsx'
import { newTable } from '../../src/server/table.ts'
import { DEFAULT_SETTINGS } from '../../src/shared/settings.ts'
import type { Settings } from '../../src/shared/settings.ts'
import { EVERYONE, lobby4, run } from '../server/driver.ts'
import { seenBy } from './fixtures.ts'

/** Shows the lobby as this person sees it. */
function show(viewer: string, table = lobby4(), connected = EVERYONE) {
  const send = vi.fn()
  render(<Lobby view={seenBy(viewer, table, connected)} send={send} />)
  return { send, user: userEvent.setup() }
}
/** The button that starts the game. */
const start = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Start game' })
/** Looks within one seat. */
const seat = (n: number) => within(screen.getByRole('group', { name: `Seat ${n}` }))

test('an empty seat can be taken', async () => {
  const { send, user } = show('eve', newTable('ABCDE', 0))
  await user.click(seat(3).getByRole('button', { name: 'Sit here' }))
  expect(send).toHaveBeenCalledWith({ t: 'sit', seat: 2 })
  expect(screen.getByText('ABCDE')).toBeTruthy()
})

test('my own seat can be given up, and other people’s cannot be touched', async () => {
  const { send, user } = show('bob')
  expect(seat(1).queryByRole('button')).toBeNull()
  await user.click(seat(2).getByRole('button', { name: 'Stand up' }))
  expect(send).toHaveBeenCalledWith({ t: 'stand' })
})

test('the host starts once four players are here', async () => {
  const { send, user } = show('ann')
  expect(start().disabled).toBe(false)
  await user.click(start())
  expect(send).toHaveBeenCalledWith({ t: 'start' })
})

test('explains what the game is waiting for', () => {
  show('ann', run(lobby4(), 'dan', { t: 'stand' }))
  expect(start().disabled).toBe(true)
  expect(screen.getByText('Waiting for 1 more player.')).toBeTruthy()
})

test('names a player who has lost their connection, whose seat the host can open', async () => {
  const { send, user } = show('ann', lobby4(), EVERYONE.filter(p => p !== 'dan'))
  expect(start().disabled).toBe(true)
  expect(screen.getByText('Waiting for Dan to reconnect.')).toBeTruthy()
  await user.click(seat(4).getByRole('button', { name: 'Open seat' }))
  expect(send).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Yes, open it' }))
  expect(send).toHaveBeenCalledWith({ t: 'openSeat', seat: 3 })
})

test('others see who will start, and the settings as text', () => {
  show('bob')
  expect(screen.queryByRole('button', { name: 'Start game' })).toBeNull()
  expect(screen.getByText('Waiting for Ann to start the game.')).toBeTruthy()
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(screen.getByText('Winning score').nextSibling?.textContent).toBe('500')
  expect(screen.getByText('Spectators see').nextSibling?.textContent).toBe("One player's hand")
})

test.each<[string, string, Partial<Settings>]>([
  ['Winning score', '300', { target: 300 }],
  ['Losing score', '-200', { floor: -200 }],
  ['Bag penalty', 'Off', { bagLimit: null }],
  ['Bag penalty', 'Every 5 bags', { bagLimit: 5 }],
  ['Points lost for bags', '50', { bagPenalty: 50 }],
  ['Team bid limit', 'No limit', { teamBidCap: false }],
  ['Who can go blind nil', 'A team trailing by 100 or more', { blindNilDeficit: 100 }],
  ['Who can go blind nil', 'Anyone', { blindNilDeficit: null }],
  ['Spectators see', 'All four hands', { spectatorView: 'all' }],
])('changing %s to %s sends the full settings', async (label, option, change) => {
  const { send, user } = show('ann', lobby4(DEFAULT_SETTINGS))
  await user.selectOptions(screen.getByLabelText(label), option)
  expect(send).toHaveBeenCalledWith({ t: 'settings', settings: { ...DEFAULT_SETTINGS, ...change } })
})

test('settings that do not apply are hidden', () => {
  show('ann', lobby4({ blindNil: false, bagLimit: null }))
  for (const label of ['Blind nil value', 'Who can go blind nil', 'Points lost for bags']) {
    expect(screen.queryByLabelText(label), label).toBeNull()
  }
})

test('shares the link with the phone’s share sheet, or copies it', async () => {
  const { user } = show('ann')
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
  await user.click(screen.getByRole('button', { name: 'Share link' }))
  expect(writeText).toHaveBeenCalledWith('http://localhost:3000/t/ABCDE')
  expect(screen.getByText('Link copied.')).toBeTruthy()
  const share = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { share })
  await user.click(screen.getByRole('button', { name: 'Share link' }))
  expect(share).toHaveBeenCalledWith({ title: 'Spades', url: 'http://localhost:3000/t/ABCDE' })
  Reflect.deleteProperty(navigator, 'share')
})

test('lists who is watching', () => {
  show('ann')
  expect(screen.getByText(/Watching: Eve, Fay/)).toBeTruthy()
})

test('the trade setting shows only with blind nil, and a table from before it existed says Off', () => {
  const { blindNilTrade: _, ...older } = DEFAULT_SETTINGS
  const shown = () => screen.queryByText('Blind nil card trade')?.nextSibling?.textContent
  show('bob')
  expect(shown()).toBe('On')
  cleanup()
  show('bob', lobby4({ blindNil: false }))
  expect(shown()).toBeUndefined()
  cleanup()
  show('bob', { ...lobby4(), settings: older as Settings })
  expect(shown()).toBe('Off')
})
