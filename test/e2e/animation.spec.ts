/**
 * @file Animations: that each runs once, at the right time, and ends in the right place.
 *
 * Positions read from a page can be right while the browser draws something else, so after changing an
 * animation also watch it with `node scripts/shots.ts --film`.
 */

import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import type { TestServer } from './support.ts'
import { bidAll, cleanUp, lookAll, onTurn, openPlayers, openSolo, playCard, playCards, playOn, startGame, startServer, YOUR_TURN } from './support.ts'

let server: TestServer
test.beforeEach(async () => { server = await startServer() })
test.afterEach(({ browser }) => cleanUp(browser, server))

interface Started { name: string; card: string | null }
type Recording = typeof globalThis & { started: Started[] }

/** Turns animations on and notes each one that starts, with the card in the middle it belongs to. */
async function record(page: Page) {
  await page.evaluate(() => {
    const log: Started[] = (globalThis as Recording).started = []
    document.addEventListener('animationstart', e => {
      const card = (e.target as Element).querySelector(':scope > svg')?.getAttribute('aria-label') ?? null
      log.push({ name: e.animationName, card })
    })
  })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
}
/** The animations of this name that have started since `record`. */
const started = (page: Page, name: string) =>
  page.evaluate(wanted => (globalThis as Recording).started.filter(s => s.name === wanted), name)

test('looking at your cards turns them over without dealing them again', async ({ browser }) => {
  const ann = await openSolo(browser, server, 'Ann')
  await record(ann)
  await startGame(ann)
  await expect.poll(async () => (await started(ann, 'deal-in')).length).toBe(13)

  await ann.getByRole('button', { name: 'Look at my cards' }).click()
  await expect(ann.locator('.hand button')).toHaveCount(13)
  await expect.poll(async () => (await started(ann, 'turn-over')).length).toBe(13)
  expect(await started(ann, 'deal-in')).toHaveLength(13)
})

test('each card played moves to the middle once', async ({ browser }) => {
  test.setTimeout(150_000)
  const ann = await openSolo(browser, server, 'Ann')
  await record(ann)
  await startGame(ann)
  await playOn([ann], () => ann.getByRole('table', { name: /^Hand \d+$/ }).isVisible())
  const played = (await started(ann, 'play-in')).map(s => s.card)
  expect(played).toHaveLength(52)
  expect(new Set(played).size).toBe(52)
})

const PLACES = ['bottom', 'left', 'top', 'right'] as const
/** How many tricks each player has taken, in the order of PLACES. */
const tallies = (page: Page) => Promise.all(PLACES.map(place => page.locator(`.at-${place} .tally`).innerText().then(text => parseInt(text))))

/**
 * How far from a player's face the trick being collected is headed. Read from the animation itself: Chrome once
 * drew tricks flying to the previous winner while reporting positions on the way to the right one.
 */
const missedBy = (page: Page, place: string) => page.evaluate(async at => {
  // A new window size reaches the page with the next frame.
  for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame)
  const trick = document.querySelector('.trick')!
  const middle = (e: Element) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] as const }
  const collect = trick.getAnimations().find(a => !('animationName' in a))
  if (!collect) return 'nothing is being collected'
  collect.pause()
  const [dx, dy] = String((collect.effect as KeyframeEffect).getKeyframes().at(-1)!.translate).split(' ').map(parseFloat)
  const [[x1, y1], [x2, y2]] = [middle(trick.parentElement!), middle(document.querySelector(`.at-${at} .face`)!)]
  return Math.round(Math.hypot(x1 + dx! - x2, y1 + dy! - y2))
}, place)

test('leading at once still sends the trick to the winner, and the new card does not wait', async ({ browser }) => {
  test.setTimeout(120_000)
  const players = await openPlayers(browser, server, ['Ann', 'Bob', 'Cat', 'Dan'])
  await startGame(players[0]!)
  await lookAll(players)
  await bidAll(players, [3, 3, 3, 3])
  for (const p of players) await p.emulateMedia({ reducedMotion: 'no-preference' })
  await playCards(players, 4)
  const winner = await onTurn(players, YOUR_TURN)
  await playCard([winner])
  await expect(winner.locator('.trick:not(.collect) .card')).toHaveCount(1, { timeout: 250 })
  expect(await missedBy(winner, 'bottom')).toBeLessThanOrEqual(3)
})

test('a collected trick ends on the winner, even if the window changes size', async ({ browser }) => {
  test.setTimeout(180_000)
  const players = await openPlayers(browser, server, ['Ann', 'Bob', 'Cat', 'Dan'])
  const ann = players[0]!
  await ann.evaluate(() => localStorage.setItem('spades-prefs', JSON.stringify({ speed: 1, muted: [] })))
  await ann.reload()
  await startGame(ann)
  const seen = new Set<string>()
  for (let hand = 1; seen.size < 4; hand++) {
    expect(hand, `only ${[...seen].join(', ')} won tricks`).toBeLessThan(5)
    await lookAll(players)
    await bidAll(players, [3, 3, 3, 3])
    await ann.emulateMedia({ reducedMotion: 'no-preference' })
    for (let trick = 1; trick <= 13; trick++) {
      const before = await tallies(ann)
      await playCards(players, 4)
      if (trick === 13) break
      const total = (counts: number[]) => counts.reduce((a, b) => a + b)
      await expect.poll(async () => total(await tallies(ann))).toBe(trick)
      const after = await tallies(ann)
      const winner = PLACES[after.findIndex((n, i) => n > before[i]!)]!
      if (seen.has(winner)) continue
      seen.add(winner)
      for (const [width, height] of [[390, 844], [844, 390], [2560, 1080], [1440, 900], [1000, 900]] as const) {
        await ann.setViewportSize({ width, height })
        const missed = await missedBy(ann, winner)
        expect.soft(typeof missed === 'number' && missed <= 3, `${winner} at ${width}x${height} missed by ${missed}`).toBe(true)
      }
      await ann.setViewportSize({ width: 390, height: 844 })
    }
    await ann.emulateMedia({ reducedMotion: 'reduce' })
    // Ann is the host, so she can always deal.
    if (seen.size < 4) await ann.getByRole('button', { name: 'Deal' }).click()
  }
})

test('a speech bubble appears at once and fades away', async ({ browser }) => {
  const ann = await openSolo(browser, server, 'Ann')
  await record(ann)
  await startGame(ann)
  await ann.getByRole('button', { name: 'Messages' }).click()
  await ann.getByRole('button', { name: '🍀', exact: true }).click()
  const bubble = ann.locator('.bubble', { hasText: '🍀' })
  await expect(bubble).toBeVisible()
  await expect.poll(async () => (await started(ann, 'fade-out')).length, { timeout: 10_000 }).toBe(1)
  await expect(bubble).toHaveCount(0)
  expect(await started(ann, 'appear')).toHaveLength(0)
})
