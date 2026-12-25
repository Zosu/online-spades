/**
 * @file Whole games between people: playing to a winner, reconnecting, changing devices and losing the host.
 */

import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import type { TestServer } from './support.ts'
import {
  bidAll, cleanUp, goBlind, lookAll, onTurn, openDevice, openPlayers, playCard, playCards, signUp, startGame, startServer, tradeAll, YOUR_TURN,
} from './support.ts'

type Four = [Page, Page, Page, Page]
let server: TestServer
test.beforeEach(async () => { server = await startServer() })
test.afterEach(({ browser }) => cleanUp(browser, server))

const NAMES = ['Ann', 'Bob', 'Cat', 'Dan']
/** The names of the cards in this person's hand. */
const handOf = (page: Page) =>
  page.locator('.hand button svg').evaluateAll(cards => cards.map(c => c.getAttribute('aria-label')!))

/** Starts a game and gets everyone through bidding. */
async function underway(players: Page[]) {
  await startGame(players[0]!)
  await lookAll(players)
  await bidAll(players, [3, 3, 3, 3])
}

/** The cells of one row of the hand summary, with this player's own team first. */
const summaryRow = async (page: Page, label: string) =>
  page.getByRole('table', { name: /^Hand \d+$/ }).getByRole('row', { name: new RegExp(`^${label} `) }).locator('td').allInnerTexts()

test('four people play to a winner and have a rematch', async ({ browser }) => {
  test.setTimeout(240_000)
  const players = await openPlayers(browser, server, NAMES)
  const ann = players[0]!
  await ann.getByLabel('Winning score').fill('100')
  await ann.getByLabel('Winning score').press('Enter')
  await underway(players)
  const won = ann.getByRole('heading', { name: / win!$/ })
  for (;;) {
    await playCards(players, 52)
    await expect(ann.getByRole('table', { name: /^Hand \d+$/ })).toBeVisible()
    if (await won.isVisible()) break
    await ann.getByRole('button', { name: 'Deal' }).click()
    await lookAll(players)
    await bidAll(players, [3, 3, 3, 3])
  }
  const [mine, theirs] = (await summaryRow(ann, 'Score')).map(Number) as [number, number]
  expect(Math.max(mine, theirs)).toBeGreaterThanOrEqual(100)
  await expect(won).toHaveText(mine > theirs ? 'You & Cat win!' : 'Bob & Dan win!')
  await ann.getByRole('button', { name: 'Rematch' }).click()
  await lookAll(players)
  await expect(ann.getByRole('table', { name: 'Scores' }).getByRole('row').nth(1)).toHaveText(/You & Cat\s*0\s*0/)
})

test('closing the browser mid-hand and coming back keeps the same seat and cards', async ({ browser }) => {
  const players = await openPlayers(browser, server, NAMES) as Four
  await underway(players)
  await playCards(players, 5)
  const [ann, , , dan] = players
  const before = await handOf(dan)
  const storageState = await dan.context().storageState()
  await dan.context().close()
  await expect(ann.getByText('Dan has lost their connection.')).toBeVisible({ timeout: 15_000 })
  const back = await (await browser.newContext({ storageState, reducedMotion: 'reduce' })).newPage()
  await back.goto(server.url)
  await back.getByRole('link', { name: /playing/ }).click()
  await expect.poll(() => handOf(back)).toEqual(before)
  await expect(ann.getByText('Game paused')).toBeHidden()
  await playCard([ann, players[1], players[2], back])
})

test('a player code moves a seat to another device mid-hand, without the host', async ({ browser }) => {
  const players = await openPlayers(browser, server, NAMES) as Four
  await underway(players)
  const [ann, , , dan] = players
  const before = await handOf(dan)
  await dan.goto(`${server.url}/profile`)
  const code = await dan.locator('.code').innerText()
  const phone = await openDevice(browser, server.url)
  await phone.getByRole('button', { name: 'I have a player code' }).click()
  await phone.getByLabel('Player code').fill(code.toLowerCase())
  await phone.getByRole('button', { name: 'Continue' }).click()
  await phone.getByRole('link', { name: /playing/ }).click()
  await expect.poll(() => handOf(phone)).toEqual(before)
  await expect(ann.getByText('Game paused')).toBeHidden()
})

test('when the host vanishes, the next host can hand their seat to a newcomer, who finishes the hand', async ({ browser }) => {
  test.setTimeout(150_000)
  const players = await openPlayers(browser, server, NAMES) as Four
  await underway(players)
  await playCards(players, 4)
  const [ann, bob, cat, dan] = players
  const cards = await handOf(ann)
  const storageState = await ann.context().storageState()
  const table = ann.url()
  await ann.context().close()
  await bob.getByRole('button', { name: 'Open seat' }).click({ timeout: 45_000 })
  await bob.getByRole('button', { name: 'Yes, open it' }).click()
  const eve = await openDevice(browser, table)
  await signUp(eve, 'Eve')
  await eve.getByRole('button', { name: 'Sit here' }).click()
  await expect.poll(() => handOf(eve)).toEqual(cards)
  await playCards([eve, bob, cat, dan], 48)
  await expect(bob.getByRole('table', { name: 'Hand 1' })).toBeVisible()
  const back = await (await browser.newContext({ storageState, reducedMotion: 'reduce' })).newPage()
  await back.goto(table)
  await expect(back.getByRole('button', { name: 'Watch cards…' })).toBeVisible()
})

test('a face changed during a game shows at the table, wearing the dealer hat when dealing', async ({ browser }) => {
  const players = await openPlayers(browser, server, NAMES) as Four
  await underway(players)
  const [ann, bob] = players
  const atTable = ann.getByRole('group', { name: 'Bob' })
  const faceAtTable = () => atTable.locator('.face svg').evaluate(svg => svg.innerHTML)
  const before = await faceAtTable()
  const profile = await bob.context().newPage()
  await profile.goto(`${server.url}/profile`)
  await profile.getByRole('tab', { name: 'Pre-made' }).click()
  await profile.getByTitle('Robot').click()
  await profile.getByRole('button', { name: 'Save' }).click()
  await expect(profile.getByText('Saved.')).toBeVisible()
  await expect.poll(faceAtTable).not.toBe(before)
  const robot = await profile.locator('.face-preview svg').evaluate(svg => svg.innerHTML)
  expect((await faceAtTable()).startsWith(robot)).toBe(true)
  await expect(ann.getByText('Game paused')).toBeHidden()
  expect(await ann.locator('.face svg', { hasText: 'DEALER' }).count()).toBe(1)
})

test('a spectator who saw cards must wait until the hand is cancelled', async ({ browser }) => {
  const pages = await openPlayers(browser, server, [...NAMES, 'Eve'])
  const players = pages.slice(0, 4)
  const [ann, , , dan, eve] = pages as [...Four, Page]
  await ann.getByLabel('Spectators see').selectOption("One player's hand")
  await startGame(ann)
  await eve.getByRole('button', { name: 'Watch cards…' }).click()
  await eve.getByRole('button', { name: "Bob's hand" }).click()
  await lookAll(players)
  await expect(eve.locator('.hand').getByRole('img')).toHaveCount(13)
  await dan.getByRole('button', { name: 'Menu' }).click()
  await dan.getByRole('button', { name: 'Give up my seat' }).click()
  await dan.getByRole('button', { name: 'Yes, give it up' }).click()
  await expect(eve.getByText(/You’ve seen another player’s cards this hand/)).toBeVisible()
  await expect(eve.getByRole('button', { name: 'Sit here' })).toHaveCount(0)
  await expect(dan.getByRole('button', { name: 'Sit here' })).toBeVisible()
  await ann.getByRole('button', { name: 'Cancel hand and redeal' }).click()
  await ann.getByRole('button', { name: 'Yes, cancel the hand' }).click()
  await eve.getByRole('button', { name: 'Sit here' }).click()
  await ann.getByRole('button', { name: 'Deal' }).click()
  await lookAll([...players.slice(0, 3), eve])
  await expect(eve.locator('.hand button')).toHaveCount(13)
})

test('blind nil scores correctly both made and failed', async ({ browser }) => {
  test.setTimeout(240_000)
  const players = await openPlayers(browser, server, NAMES)
  const ann = players[0]!
  await ann.getByLabel('Winning score').fill('1000')
  await ann.getByLabel('Winning score').press('Enter')
  await startGame(ann)
  const outcomes = new Set<string>()
  for (let hand = 1; outcomes.size < 2; hand++) {
    expect(hand, 'hands needed to see both outcomes').toBeLessThan(9)
    if (hand > 1) await ann.getByRole('button', { name: 'Deal' }).click()
    await Promise.all(players.map(goBlind))
    await tradeAll(players)
    await playCards(players, 52)
    await expect(ann.getByRole('table', { name: `Hand ${hand}` })).toBeVisible()
    const tricks = (await summaryRow(ann, 'Tricks')).map(cell => cell.split(' + ').map(Number))
    const nils = (await summaryRow(ann, 'Nil')).map(Number)
    tricks.forEach((pair, team) => {
      expect(nils[team]).toBe(pair.reduce((sum, taken) => sum + (taken === 0 ? 200 : -200), 0))
      pair.forEach(taken => outcomes.add(taken === 0 ? 'made' : 'failed'))
    })
  }
})

test('a server crash mid-hand is picked up again without anyone reloading', async ({ browser }) => {
  const players = await openPlayers(browser, server, NAMES)
  await underway(players)
  await playCards(players, 6)
  const before = await Promise.all(players.map(handOf))
  await server.kill()
  await expect(players[0]!.getByText('Connection lost. Reconnecting…')).toBeVisible()
  await server.start()
  for (const p of players) {
    await expect(p.getByText('Connection lost. Reconnecting…')).toBeHidden({ timeout: 15_000 })
    await expect(p.getByText('Game paused')).toBeHidden({ timeout: 15_000 })
  }
  expect(await Promise.all(players.map(handOf))).toEqual(before)
  await playCards(players, 3)
})

test('a spectator is never sent cards from a hand they are not watching', async ({ browser }) => {
  const pages = await openPlayers(browser, server, [...NAMES, 'Eve'])
  const players = pages.slice(0, 4)
  const [ann, bob, cat, dan, eve] = pages as [...Four, Page]
  const received: string[] = []
  eve.on('websocket', socket => socket.on('framereceived', frame => received.push(String(frame.payload))))
  await eve.reload()
  await ann.getByLabel('Spectators see').selectOption("One player's hand")
  await startGame(ann)
  await eve.getByRole('button', { name: 'Watch cards…' }).click()
  await eve.getByRole('button', { name: "Bob's hand" }).click()
  await lookAll(players)
  await bidAll(players, [3, 3, 3, 3])
  await playCards(players, 9)
  await onTurn(players, YOUR_TURN)

  const ranks: Record<string, string> = { 10: 'T', Jack: 'J', Queen: 'Q', King: 'K', Ace: 'A' }
  const code = (name: string) => {
    const [rank, , suit] = name.split(' ') as [string, string, string]
    return `"${ranks[rank] ?? rank}${suit[0]!.toUpperCase()}"`
  }
  const traffic = received.join('\n')
  const unplayed = (await Promise.all([ann, cat, dan].map(handOf))).flat().map(code)
  expect(unplayed.length).toBeGreaterThan(25)
  expect(unplayed.filter(c => traffic.includes(c))).toEqual([])
  for (const c of (await handOf(bob)).map(code)) expect(traffic).toContain(c)
})
