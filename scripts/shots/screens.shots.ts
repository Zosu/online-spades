/**
 * @file Photographs every main screen at every tested size.
 *
 * Run through `npm run shots`, not directly. It shares its helpers with the browser tests, so the screens
 * are reached the same way. To add a screen, take it to the state you want and call `shoot` with a new
 * number.
 */

import { join } from 'node:path'
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import type { TestServer } from '../../test/e2e/support.ts'
import {
  bidAll, cleanUp, goBlind, lookAll, onTurn, openDevice, openPlayers, openSolo, playCards, SIZES, startGame, startServer, tradeAll, YOUR_TURN,
} from '../../test/e2e/support.ts'

/** The folder for the pictures, set by scripts/shots.ts. */
const OUT = process.env.SHOTS_DIR!
const SEED = Number(process.env.SHOTS_SEED || 1)
let server: TestServer
test.beforeEach(async () => { server = await startServer(SEED) })
test.afterEach(({ browser }) => cleanUp(browser, server))

/** Photographs a page at every tested size. The name starts with a number, which sets its place in the gallery. */
async function shoot(page: Page, name: string) {
  const before = page.viewportSize()!
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height })
    // Longer than buttons ignore taps after an action, which also greys them out.
    await page.waitForTimeout(450)
    await page.screenshot({ path: join(OUT, `${name}--${width}x${height}.png`) })
  }
  await page.setViewportSize(before)
}
/** Includes a long name and the widest one allowed, which are the hardest to fit. */
const NAMES = ['Ann', 'Bob', 'Christopher Lee', 'WWWWWWWWWWWWWWWW', 'Eve']

test('pages outside the table', async ({ browser }) => {
  const page = await openDevice(browser, server.url)
  await page.getByLabel('Your name').waitFor()
  await shoot(page, '01 welcome')
  await page.getByLabel('Your name').fill('Ann')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Create a table' }).waitFor()
  await shoot(page, '02 home')
  await page.goto(`${server.url}/rules`)
  await shoot(page, '03 rules')
})

test('the lobby', async ({ browser }) => {
  await shoot(await openSolo(browser, server, 'Ann'), '04 lobby with bots')
})

test('an ordinary hand', async ({ browser }) => {
  const pages = await openPlayers(browser, server, NAMES)
  const players = pages.slice(0, 4)
  const [ann, , , dan, eve] = pages as [Page, Page, Page, Page, Page]
  await startGame(ann)
  await ann.getByRole('button', { name: 'Look at my cards' }).waitFor()
  await shoot(ann, '05 look or go blind')
  await lookAll(players)
  await shoot(await onTurn(players, "What's your bid?"), '06 bidding')
  await bidAll(players, [0, 5, 0, 5])
  await playCards(players, 6)
  await shoot(await onTurn(players, YOUR_TURN), '07 playing')
  await shoot(eve, '08 spectator')
  await ann.getByRole('button', { name: 'Messages' }).click()
  await shoot(ann, '09 messages')
  await ann.getByRole('button', { name: 'Cancel' }).click()
  await ann.getByRole('button', { name: 'Menu' }).click()
  await shoot(ann, '10 menu')
  await ann.keyboard.press('Escape')
  await playCards(players, 46)
  await ann.getByRole('table', { name: 'Hand 1' }).waitFor()
  await shoot(ann, '11 hand summary')
  await ann.getByRole('button', { name: 'Deal' }).click()
  await ann.getByRole('button', { name: 'Look at my cards' }).waitFor()
  await dan.context().close()
  await expect(ann.getByText('Game paused')).toBeVisible({ timeout: 15_000 })
  await shoot(ann, '12 paused')
})

test('a blind nil trade', async ({ browser }) => {
  const players = await openPlayers(browser, server, NAMES.slice(0, 4))
  const ann = players[0]!
  await startGame(ann)
  await Promise.all(players.map(goBlind))
  await ann.getByRole('button', { name: 'Trade this card' }).waitFor()
  await ann.locator('.hand button').nth(4).click({ position: { x: 8, y: 20 } })
  await shoot(ann, '13 choosing a card to trade')
  await tradeAll(players)
  await onTurn(players, YOUR_TURN)
  await shoot(ann, '14 after a trade')
})

test('watching every hand', async ({ browser }) => {
  const pages = await openPlayers(browser, server, NAMES)
  const players = pages.slice(0, 4)
  const eve = pages[4]!
  const choice = players[0]!.getByLabel('Spectators see')
  await choice.selectOption('All four hands')
  await expect(choice.locator('option:checked')).toHaveText('All four hands')
  await startGame(players[0]!)
  await eve.getByRole('button', { name: 'Watch cards…' }).click()
  await eve.getByRole('button', { name: 'Watch hands' }).click()
  await lookAll(players)
  await bidAll(players, [3, 3, 3, 3])
  await playCards(players, 6)
  await shoot(eve, '15 watching every hand')
})
