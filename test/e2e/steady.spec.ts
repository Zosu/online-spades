/**
 * @file That nothing moves in the lobby or at the table while a game goes on.
 */

import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import type { TestServer } from './support.ts'
import { cleanUp, goBlind, lookAll, onTurn, openDevice, openPlayers, playCard, playCards, signUp, SIZES, startGame, startServer, tradeAll, YOUR_TURN } from './support.ts'

let server: TestServer
test.beforeEach(async () => { server = await startServer() })
test.afterEach(({ browser }) => cleanUp(browser, server))

type Places = Record<string, [x: number, y: number]>

/** The centre of everything on the table that should never move. */
const places = (page: Page): Promise<Places> => page.evaluate(() => {
  const found: Record<string, [number, number]> = {}
  for (const selector of ['.at-top .face', '.at-left .face', '.at-right .face', '.at-bottom .face', '.tricks', '.hand', '.scores', '.talk', '.table header']) {
    const all = document.querySelectorAll(selector)
    if (all.length !== 1) { found[selector] = [NaN, all.length]; continue }
    const r = all[0]!.getBoundingClientRect()
    found[selector] = [r.x + r.width / 2, r.y + r.height / 2]
  }
  return found
})

/** Compares each stage with the first one seen by the same person at the same size. */
function steadiness(read: (page: Page) => Promise<Places>) {
  const first = new Map<string, Places>()
  return async (who: string, page: Page, stage: string) => {
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height })
      const key = `${who} ${width}x${height}`
      const now = await read(page)
      const before = first.get(key) ?? now
      first.set(key, before)
      const moved = Object.keys({ ...before, ...now }).flatMap(name => {
        const [x1, y1] = before[name] ?? [NaN, NaN]
        const [x2, y2] = now[name] ?? [NaN, NaN]
        const [dx, dy] = [x2 - x1, y2 - y1]
        return Math.abs(dx) <= 0.5 && Math.abs(dy) <= 0.5 ? [] : [`${name} moved ${dx.toFixed(1)}, ${dy.toFixed(1)}`]
      })
      expect.soft(moved, `${stage}, ${key}`).toEqual([])
    }
    await page.setViewportSize({ width: 390, height: 844 })
  }
}

/** The same for the lobby, which can scroll. */
const lobbyPlaces = (page: Page): Promise<Places> => page.evaluate(() => {
  const found: Record<string, [number, number]> = {}
  const note = (name: string, e: Element | null | undefined) => {
    const r = e?.getBoundingClientRect()
    found[name] = r ? [r.x + r.width / 2, r.y + r.height / 2 + window.scrollY] : [NaN, NaN]
  }
  for (const n of [0, 1, 2, 3]) {
    for (const part of ['face', 'team']) note(`seat ${n} ${part}`, document.querySelector(`.lobby-seat.at-${n} .${part}`))
  }
  for (const selector of ['.code', '.waiting', '.lobby-seats']) note(selector, document.querySelector(selector))
  note('rules heading', [...document.querySelectorAll('h2')].find(h => h.textContent === 'Rules for this table'))
  return found
})

test('nothing moves in the lobby', async ({ browser }) => {
  test.setTimeout(120_000)
  const ann = await openDevice(browser, server.url)
  await signUp(ann, 'Ann')
  await ann.getByRole('button', { name: 'Create a table' }).click()
  await ann.waitForURL(/\/t\//)
  const join = async (name: string) => {
    const page = await openDevice(browser, ann.url())
    await signUp(page, name)
    await page.getByRole('button', { name: 'Share link' }).waitFor()
    return page
  }
  const eve = await join('Eve')
  const compare = steadiness(lobbyPlaces)
  const both = async (stage: string) => {
    await compare('host', ann, stage)
    await compare('spectator', eve, stage)
  }
  const seat = (page: Page, n: number) => page.getByRole('group', { name: `Seat ${n}` })
  await both('nobody seated')
  await seat(ann, 1).getByRole('button', { name: 'Sit here' }).click()
  await ann.getByRole('button', { name: 'Start game' }).waitFor()
  await both('host seated')
  for (const n of [2, 3, 4]) {
    await seat(ann, n).getByRole('button', { name: 'Add bot' }).click()
    await seat(ann, n).getByRole('button', { name: 'Remove' }).waitFor()
    await seat(eve, n).getByText('Bot, Medium').waitFor()
  }
  await both('three bots')
  await seat(ann, 2).getByRole('button', { name: 'Remove' }).click()
  await seat(eve, 2).getByText('Bot, Medium').waitFor({ state: 'detached' })
  await both('a bot removed')
  const long = await join('WWWWWWWWWWWWWWWW')
  await ann.getByText(/Watching:.*WWWW/).waitFor()
  await both('another spectator')
  await seat(long, 2).getByRole('button', { name: 'Sit here' }).click()
  await seat(eve, 2).getByText(/WWWW/).waitFor()
  await both('a long name seated')
  const storageState = await long.context().storageState()
  await long.context().close()
  await seat(ann, 2).getByText('Reconnecting…').waitFor({ timeout: 15_000 })
  await seat(eve, 2).getByText('Reconnecting…').waitFor()
  await both('a player dropped')
  const back = await (await browser.newContext({ storageState, reducedMotion: 'reduce' })).newPage()
  await back.goto(ann.url())
  await seat(ann, 2).getByText('Reconnecting…').waitFor({ state: 'detached' })
  await both('the player returned')
  await ann.getByRole('button', { name: 'Share link' }).click()
  await ann.getByText(/Link copied|Share this link/).waitFor()
  await both('link shared')
})

test('nothing moves from the deal to the next deal', async ({ browser }) => {
  test.setTimeout(180_000)
  const pages = await openPlayers(browser, server, ['Ann', 'Bob', 'Christopher Lee', 'WWWWWWWWWWWWWWWW', 'Eve'])
  const players = pages.slice(0, 4)
  const [ann, bob, , dan, eve] = pages as [Page, Page, Page, Page, Page]
  const compare = steadiness(places)
  const both = async (stage: string) => {
    await compare('player', ann, stage)
    await compare('spectator', eve, stage)
  }
  await startGame(ann)
  await ann.getByRole('button', { name: 'Look at my cards' }).waitFor()
  await both('blind nil choice')
  await lookAll(players)
  const bidder = await onTurn(players, "What's your bid?")
  await both(bidder === ann ? 'bidding' : 'waiting to bid')
  for (let i = 0; i < 4; i++) {
    const page = await onTurn(players, "What's your bid?")
    if (page === ann) await both('bidding')
    await page.getByRole('button', { name: 'Bid 3', exact: true }).click()
    await expect(page.getByText("What's your bid?")).toBeHidden()
  }
  await both('all bids in')
  for (let i = 0; i < 4; i++) {
    if (await onTurn(players, YOUR_TURN) === ann) await both('own turn')
    else await both('waiting to play')
    await playCard(players)
  }
  await playCards(players, 2)
  await both('mid-trick')
  await playCards(players, 42)
  await both('last card')
  await playCards(players, 4)
  await expect(ann.getByRole('table', { name: 'Hand 1' })).toBeVisible()
  await expect(eve.getByRole('table', { name: 'Hand 1' })).toBeVisible()
  await both('hand summary')
  await ann.getByRole('button', { name: 'Deal' }).click()
  await ann.getByRole('button', { name: 'Look at my cards' }).waitFor()
  await both('next deal')

  await Promise.all([bob.context().close(), dan.context().close()])
  await expect(ann.getByRole('button', { name: 'Let a bot play' })).toHaveCount(2, { timeout: 15_000 })
  await both('paused')
  await ann.getByRole('button', { name: 'Let a bot play' }).first().click()
  await expect(ann.getByRole('button', { name: 'Let a bot play' })).toHaveCount(1)
  await both('a bot in a seat')
})

test('nothing moves during a trade', async ({ browser }) => {
  test.setTimeout(120_000)
  const pages = await openPlayers(browser, server, ['WWWWWWWWWWWWWWWW', 'MMMMMMMMMMMMMMMM', 'Cat', 'Dan', 'Eve'])
  const players = pages.slice(0, 4)
  const [ann, bob, cat, dan, eve] = pages as [Page, Page, Page, Page, Page]
  const compare = steadiness(places)
  const both = async (stage: string) => {
    await compare('player', ann, stage)
    await compare('spectator', eve, stage)
  }
  await startGame(ann)
  await ann.getByRole('button', { name: 'Look at my cards' }).waitFor()
  await both('blind nil choice')
  await Promise.all([ann, bob].map(goBlind))
  await lookAll([cat, dan])
  for (let i = 0; i < 2; i++) {
    const bidder = await onTurn([cat, dan], "What's your bid?")
    await bidder.getByRole('button', { name: 'Bid 3', exact: true }).click()
    await expect(bidder.getByText("What's your bid?")).toBeHidden()
  }
  await ann.getByRole('button', { name: 'Trade this card' }).waitFor()
  await both('both teams trading')
  await ann.locator('.hand button').first().click({ position: { x: 8, y: 20 } })
  await both('a card picked')
  await ann.getByRole('button', { name: 'Trade this card' }).click()
  await ann.getByText('Waiting for Cat to choose a card.').waitFor()
  await both('waiting for a partner')
  await tradeAll([bob, dan])
  await both('one team done')
  await tradeAll([cat])
  await onTurn(players, YOUR_TURN)
  await both('cards swapped')
})
