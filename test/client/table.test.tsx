// @vitest-environment jsdom
/**
 * @file The game screen: cards, bids, trades, tricks and dealing.
 */

import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { CardFace } from '../../src/client/table/CardFace.tsx'
import { GameTable } from '../../src/client/table/GameTable.tsx'
import type { Card } from '../../src/shared/cards.ts'
import { FULL_DECK } from '../../src/shared/cards.ts'
import type { TableState } from '../../src/server/table.ts'
import { actAs, allBid, allLooked, dealNext, finishHand, playing, run, trading } from '../server/driver.ts'
import { seenBy } from './fixtures.ts'

afterEach(() => { vi.useRealTimers() })

/** Shows the game as this person sees it. */
function show(viewer: string, table: TableState) {
  const send = vi.fn()
  const ui = (t: TableState) => <GameTable view={seenBy(viewer, t)} send={send} />
  const { rerender } = render(ui(table))
  return { send, user: userEvent.setup(), update: (t: TableState) => rerender(ui(t)) }
}
/** A button by its name. */
const button = (name: string | RegExp) => screen.getByRole('button', { name })
/** Looks within one player's seat. */
const player = (name: string) => within(screen.getByRole('group', { name }))

test('cards start face down with a choice, and looking is one tap', async () => {
  const t = playing()
  const { send, user } = show('bob', t)
  expect(screen.queryByRole('button', { name: / of spades/ })).toBeNull()
  await user.click(button('Look at my cards'))
  expect(send).toHaveBeenCalledWith({ t: 'act', handId: t.handId, action: { type: 'look' } })
})

test('leading at once does not cut short the trick just won', () => {
  vi.useFakeTimers()
  let t = allBid(playing())
  for (const [who, card] of [['ann', '2H'], ['bob', '2S'], ['cat', '2D']] as const) t = actAs(t, who, { type: 'play', card })
  const { update } = show('bob', t)
  t = actAs(t, 'dan', { type: 'play', card: '2C' })
  update(t)
  const cards = () => [...document.querySelectorAll('.trick')].map(e => [e.classList.contains('collect'), e.children.length])
  expect(cards()).toEqual([[true, 4]])
  update(actAs(t, 'bob', { type: 'play', card: '3S' }))
  expect(cards()).toEqual([[true, 4], [false, 1]])
  act(() => { vi.advanceTimersByTime(700) })
  expect(cards()).toEqual([[false, 1]])
})

test('a big spade appears once when spades are broken, and not on joining later', () => {
  let t = allBid(playing())
  const { update } = show('ann', t)
  const spade = () => document.querySelectorAll('.big-spade').length
  expect(spade()).toBe(0)
  t = actAs(t, 'ann', { type: 'play', card: '2H' })
  update(t)
  expect(spade()).toBe(0)
  t = actAs(t, 'bob', { type: 'play', card: '2S' })
  update(t)
  expect(spade()).toBe(1)
  expect(screen.getByText('Spades are broken.')).toBeTruthy()
  cleanup()
  show('ann', t)
  expect(spade()).toBe(0)
})

test('watching every hand shows the side hands in suits, whoever has looked', () => {
  const t = run(allLooked(playing({ spectatorView: 'all' })), 'eve', { t: 'watch', target: 'all' })
  show('eve', t)
  expect(document.querySelector('.table')!.classList.contains('all-hands')).toBe(true)
  expect(player('Bob').getAllByRole('img', { name: /of spades/ })).toHaveLength(13)
  expect(document.querySelectorAll('.at-left .suit-row')).toHaveLength(1)
  cleanup()
  show('ann', t)
  expect(document.querySelector('.all-hands')).toBeNull()
})

test('finishing a trick leaves the cards already in the middle where they are', () => {
  let t = allBid(playing())
  for (const [who, card] of [['ann', '2H'], ['bob', '2S'], ['cat', '2D']] as const) t = actAs(t, who, { type: 'play', card })
  const { update } = show('ann', t)
  const middle = () => [...document.querySelector('.trick')!.children]
  const before = middle()
  expect(before).toHaveLength(3)
  update(actAs(t, 'dan', { type: 'play', card: '2C' }))
  const after = middle()
  expect(after).toHaveLength(4)
  // The very same elements: replacing them would play their animation again.
  before.forEach((card, i) => expect(after[i]).toBe(card))
})

test('blind nil shows its value and asks before committing', async () => {
  const t = playing({ blindNilValue: 150 })
  const { send, user } = show('bob', t)
  await user.click(button(/Go blind nil.*150/))
  expect(send).not.toHaveBeenCalled()
  await user.click(button('Yes, go blind nil'))
  expect(send).toHaveBeenCalledWith({ t: 'act', handId: t.handId, action: { type: 'blind' } })
})

test('an early blind nil says when it will be announced', () => {
  show('cat', actAs(playing(), 'cat', { type: 'blind' }))
  expect(screen.getByText(/announced on your turn/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Look at my cards/ })).toBeNull()
})

test('bid buttons stop at the most you can bid', async () => {
  let t = actAs(allLooked(playing()), 'ann', { type: 'bid', tricks: 2 })
  t = actAs(t, 'bob', { type: 'bid', tricks: 3 })
  const { send, user } = show('cat', t)
  expect(screen.getAllByRole('button', { name: /^Bid \d+$/ })).toHaveLength(12)
  await user.click(button('Bid 11'))
  expect(send).toHaveBeenCalledWith({ t: 'act', handId: t.handId, action: { type: 'bid', tricks: 11 } })
  expect(screen.getByText('I bid 2')).toBeTruthy()
})

/** Ann and Cat trade a card. */
const traded = (t: TableState) => actAs(actAs(t, 'ann', { type: 'trade', card: 'AH' }), 'cat', { type: 'trade', card: '2D' })
/** The text in the message strip. */
const strip = () => document.querySelector('.strip')!.textContent

test('choosing a card to trade takes a tap and a confirmation', async () => {
  const t = trading()
  const { send, user } = show('ann', t)
  // Said in the strip, which is always there, so screen readers announce it.
  expect(strip()).toBe('Choose a card to trade with Cat.')
  const confirm = button('Trade this card') as HTMLButtonElement
  expect(confirm.disabled).toBe(true)
  await user.click(button('King of hearts'))
  expect(send).not.toHaveBeenCalled()
  expect(button('King of hearts').getAttribute('aria-pressed')).toBe('true')
  await user.click(button('Ace of hearts'))
  expect(button('King of hearts').getAttribute('aria-pressed')).toBe('false')
  await user.click(confirm)
  expect(send.mock.calls).toEqual([[{ t: 'act', handId: t.handId, action: { type: 'trade', card: 'AH' } }]])
})

test('after confirming you wait for your partner, and can no longer choose', async () => {
  const { send, user } = show('ann', actAs(trading(), 'ann', { type: 'trade', card: 'AH' }))
  expect(strip()).toBe('Waiting for Cat to choose a card.')
  expect(button('Ace of hearts').getAttribute('aria-pressed')).toBe('true')
  expect(screen.queryByRole('button', { name: 'Trade this card' })).toBeNull()
  await user.click(button('King of hearts'))
  expect(send).not.toHaveBeenCalled()
})

test('others see who is trading and who is still choosing, but no cards', () => {
  const { update } = show('bob', trading())
  expect(strip()).toBe('Ann and Cat are trading a card.')
  const ring = (name: string) => screen.getByRole('group', { name }).getAttribute('data-turn')
  expect(['Ann', 'Bob', 'Cat', 'Dan'].map(ring)).toEqual(['true', 'false', 'true', 'false'])
  update(actAs(trading(), 'ann', { type: 'trade', card: 'AH' }))
  expect(['Ann', 'Bob', 'Cat', 'Dan'].map(ring)).toEqual(['false', 'false', 'true', 'false'])
  expect(player('Cat').getByText('choosing a card')).toBeTruthy()
  expect(player('Ann').queryByText('choosing a card')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Trade this card' })).toBeNull()
})

test('when both teams trade, others are told once', () => {
  let t = allLooked(actAs(actAs(playing(), 'ann', { type: 'blind' }), 'bob', { type: 'blind' }))
  for (const who of ['cat', 'dan']) t = actAs(t, who, { type: 'bid', tricks: 3 })
  show('eve', t)
  expect(strip()).toBe('Both teams are trading a card.')
  cleanup()
  t = actAs(actAs(t, 'bob', { type: 'trade', card: 'AS' }), 'dan', { type: 'trade', card: '2C' })
  show('bob', t)
  expect(strip()).toBe('You got the 2 of clubs. The other team is still trading.')
})

test('you are told what you received until the first trick is finished', () => {
  let t = traded(trading())
  const { update } = show('cat', t)
  expect(strip()).toBe('You got the Ace of hearts. Waiting for Ann to play.')
  for (const [who, card] of [['ann', '2H'], ['bob', '2S'], ['cat', 'AH'], ['dan', '2C']] as const) t = actAs(t, who, { type: 'play', card })
  update(t)
  expect(strip()).not.toContain('You got')
})

test('the player who will lead cannot play during a trade', async () => {
  const t = actAs(trading(), 'ann', { type: 'trade', card: 'AH' })
  const { send, user, update } = show('ann', t)
  await user.click(button('2 of hearts'))
  expect(send).not.toHaveBeenCalled()
  update(actAs(t, 'cat', { type: 'trade', card: '2D' }))
  await user.click(button('2 of hearts'))
  expect(send).toHaveBeenCalledTimes(1)
})

test('a card picked in one hand is not still picked in the next', async () => {
  const { user, update } = show('ann', trading())
  await user.click(button('King of hearts'))
  update(trading())
  expect((button('Trade this card') as HTMLButtonElement).disabled).toBe(true)
})

test('says who everyone is waiting for', () => {
  const { update } = show('cat', allLooked(playing()))
  expect(screen.getByText('Waiting for Ann to bid.')).toBeTruthy()
  update(allBid(playing()))
  expect(screen.getByText('Waiting for Ann to play.')).toBeTruthy()
})

test('tapping a legal card plays it, and dimmed cards do nothing', async () => {
  let t = allBid(playing())
  const { send, user, update } = show('ann', t)
  await user.click(button('5 of hearts'))
  expect(send).toHaveBeenCalledWith({ t: 'act', handId: t.handId, action: { type: 'play', card: '5H' } })
  send.mockClear()
  const view = seenBy('ann', t)
  view.hand!.legal = ['2H']
  render(<GameTable view={view} send={send} />)
  const dim = screen.getAllByRole('button', { name: '5 of hearts' }).at(-1)!
  expect(dim.getAttribute('aria-disabled')).toBe('true')
  await user.click(dim)
  t = actAs(t, 'ann', { type: 'play', card: '2H' })
  update(t)
  expect(send).not.toHaveBeenCalled()
})

test('shows tricks against bids, the dealer, whose turn it is and blind nil', () => {
  let t = actAs(playing(), 'dan', { type: 'blind' })
  t = allBid(t)
  show('ann', t)
  expect(player('Bob').getByText('0/13')).toBeTruthy()
  expect(player('Dan').getByText('Blind')).toBeTruthy()
  expect(player('Dan').getByText('DEALER')).toBeTruthy()
  expect(screen.getByRole('group', { name: 'Ann' }).getAttribute('data-turn')).toBe('true')
})

test('both corners show the card', () => {
  const { container } = render(<CardFace card="TH" />)
  expect([...container.querySelectorAll('text')].map(t => t.textContent)).toEqual(['10', '10'])
})

test('each court card has its own picture, and other cards have none', () => {
  const picture = (card: Card) => {
    const { container, unmount } = render(<CardFace card={card} />)
    const href = container.querySelector('image')?.getAttribute('href') ?? null
    unmount()
    return href
  }
  const courts = FULL_DECK.filter(c => 'JQK'.includes(c[0]!))
  expect(new Set(courts.map(picture)).size).toBe(12)
  for (const card of courts) expect(picture(card)).toContain(card)
  expect(['2H', 'TS', 'AD'].map(c => picture(c as Card))).toEqual([null, null, null])
})

test('other players’ cards are face down, and a watched hand is shown but cannot be played', async () => {
  const t = allBid(run(playing({ spectatorView: 'one' }), 'eve', { t: 'watch', target: 0 }))
  const { send, user } = show('eve', t)
  expect(screen.queryByRole('button', { name: /of hearts/ })).toBeNull()
  await user.click(screen.getByRole('img', { name: '5 of hearts' }))
  expect(send).not.toHaveBeenCalled()
  expect(screen.queryByRole('img', { name: /of clubs/ })).toBeNull()
})

test('the score table names the teams from my side', () => {
  show('bob', dealNext(finishHand(playing()).table))
  const scores = screen.getByRole('table', { name: 'Scores' })
  expect(within(scores).getAllByRole('row').slice(1).map(r => r.textContent)).toEqual(['You & Dan2300', 'Ann & Cat2000'])
})

test('between hands, the summary explains the score and the dealer can deal', async () => {
  const t = finishHand(playing()).table
  const { send, user } = show('ann', t)
  const row = (name: RegExp) => within(screen.getByRole('table', { name: 'Hand 1' })).getByRole('row', { name }).textContent
  expect(row(/^Bids/)).toBe('BidsNil + Nil13 + Nil')
  expect(row(/^Tricks/)).toBe('Tricks0 + 013 + 0')
  expect(row(/^Contract/)).toBe('Contract–+130')
  expect(row(/^Nil/)).toBe('Nil+200+100')
  expect(row(/^This hand/)).toBe('This hand+200+230')
  expect(row(/^Score/)).toBe('Score200230')
  await user.click(button('Deal'))
  expect(send).toHaveBeenCalledWith({ t: 'deal', handNumber: 1 })
})

test('Deal appears with the summary', () => {
  show('ann', finishHand(playing()).table)
  expect(button('Deal').closest('.between')).toBe(screen.getByRole('table', { name: 'Hand 1' }).closest('.between'))
  expect(button('Deal').closest('.between')).not.toBeNull()
})

test('the strip and the hand keep their places, even when empty', () => {
  const { update } = show('ann', playing())
  const strip = document.querySelector('.strip')
  const hand = document.querySelector('.hand')
  expect(strip).not.toBeNull()
  update(finishHand(playing()).table)
  expect(document.querySelector('.strip')).toBe(strip)
  expect(document.querySelectorAll('.hand')).toHaveLength(1)
  expect(document.querySelectorAll('.hand .slot')).toHaveLength(0)
  expect(hand).not.toBeNull()
})

test('others are told who is dealing', () => {
  show('cat', finishHand(playing()).table)
  expect(screen.queryByRole('button', { name: 'Deal' })).toBeNull()
  expect(screen.getByText('Waiting for Ann to deal.')).toBeTruthy()
})

test('bid bubbles fade away when the first card is played', () => {
  vi.useFakeTimers()
  const t = allBid(playing())
  const { update } = show('bob', t)
  const bids = () => [...document.querySelectorAll('.bubble')].map(b => b.classList.contains('leaving'))
  expect(bids()).toEqual([false, false, false, false])
  update(actAs(t, 'ann', { type: 'play', card: '2H' }))
  expect(bids()).toEqual([true, true, true, true])
  act(() => { vi.advanceTimersByTime(500) })
  expect(bids()).toEqual([])
})

test('a finished trick stays up for a moment, and the next player can act meanwhile', () => {
  vi.useFakeTimers()
  let t = allBid(playing())
  t = actAs(actAs(actAs(t, 'ann', { type: 'play', card: '2H' }), 'bob', { type: 'play', card: '2S' }), 'cat', { type: 'play', card: '2D' })
  const { update } = show('bob', t)
  const trick = () => within(screen.getByRole('region', { name: 'Current trick' })).queryAllByRole('img').length
  expect(trick()).toBe(3)
  update(actAs(t, 'dan', { type: 'play', card: '2C' }))
  expect(trick()).toBe(4)
  expect(button('3 of spades').getAttribute('aria-disabled')).toBe('false')
  act(() => { vi.advanceTimersByTime(2000) })
  expect(trick()).toBe(0)
})
