/**
 * @file Whole games with bots, including bots standing in for people, and a server crash.
 */

import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import type { TestServer } from './support.ts'
import { cleanUp, openDevice, openPlayers, openSolo, playOn, signUp, startGame, startServer } from './support.ts'

let server: TestServer
test.beforeEach(async () => { server = await startServer() })
test.afterEach(({ browser }) => cleanUp(browser, server))

/** The names of the cards in this person's hand. */
const handOf = (page: Page) =>
  page.locator('.hand button svg').evaluateAll(cards => cards.map(c => c.getAttribute('aria-label')!))
/** A check that this person has some cards left, but at most this many. */
const holds = (page: Page, most: number) => async () => {
  const count = await page.locator('.hand button').count()
  return count > 0 && count <= most
}
/** The summary shown after a hand. */
const summary = (page: Page) => page.getByRole('table', { name: /^Hand \d+$/ })

test('one person and three bots play to a winner, then a rematch', async ({ browser }) => {
  test.setTimeout(240_000)
  const ann = await openSolo(browser, server, 'Ann')
  await ann.getByLabel('Winning score').fill('100')
  await ann.getByLabel('Winning score').press('Enter')
  await startGame(ann)
  const won = ann.getByRole('heading', { name: / win!$/ })
  const deal = ann.getByRole('button', { name: 'Deal' })
  for (;;) {
    await playOn([ann], async () => await won.isVisible() || await deal.isVisible())
    if (await won.isVisible()) break
    await deal.click()
    await expect(deal).toBeHidden()
  }
  await ann.getByRole('button', { name: 'Rematch' }).click()
  await expect(ann.getByRole('group', { name: 'Chip' })).toBeVisible()
  await playOn([ann], holds(ann, 12))
})

test('a bot fills in for a player who left, who returns mid-hand to the same seat and cards', async ({ browser }) => {
  test.setTimeout(150_000)
  const [ann, bob, cat, dan] = await openPlayers(browser, server, ['Ann', 'Bob', 'Cat', 'Dan']) as [Page, Page, Page, Page]
  await startGame(ann)
  await playOn([ann, bob, cat, dan], holds(dan, 9))
  const before = await handOf(dan)
  const storageState = await dan.context().storageState()
  await dan.context().close()
  await ann.getByRole('button', { name: 'Let a bot play' }).click({ timeout: 15_000 })
  await expect(ann.getByText('Game paused')).toBeHidden()
  await expect(ann.getByRole('group', { name: 'Chip' })).toBeVisible()
  await playOn([ann, bob, cat], holds(ann, 5))
  const back = await (await browser.newContext({ storageState, reducedMotion: 'reduce' })).newPage()
  await back.goto(server.url)
  await back.getByRole('link', { name: /playing/ }).click()
  await expect(ann.getByRole('group', { name: 'Dan' })).toBeVisible()
  await expect.poll(async () => (await handOf(back)).length).toBeGreaterThan(0)
  const after = await handOf(back)
  expect(after.length).toBeLessThan(before.length)
  expect(before).toEqual(expect.arrayContaining(after))
  await playOn([ann, bob, cat, back], () => summary(ann).isVisible())
})

test('a spectator takes over from a bot mid-hand and finishes the hand', async ({ browser }) => {
  test.setTimeout(150_000)
  const ann = await openSolo(browser, server, 'Ann')
  const eve = await openDevice(browser, ann.url())
  await signUp(eve, 'Eve')
  await startGame(ann)
  await playOn([ann], holds(ann, 9))
  await eve.getByRole('button', { name: 'Sit here instead of Dot' }).click()
  await expect(ann.getByRole('group', { name: 'Eve' })).toBeVisible()
  await expect(eve.locator('.hand button').first()).toBeVisible()
  await playOn([ann, eve], () => summary(ann).isVisible())
})

test('a server crash mid-hand with bots is picked up again', async ({ browser }) => {
  test.setTimeout(150_000)
  const ann = await openSolo(browser, server, 'Ann')
  await startGame(ann)
  await playOn([ann], holds(ann, 9))
  const before = await handOf(ann)
  await server.kill()
  await expect(ann.getByText('Connection lost. Reconnecting…')).toBeVisible()
  await server.start()
  await expect(ann.getByText('Connection lost. Reconnecting…')).toBeHidden({ timeout: 15_000 })
  expect(await handOf(ann)).toEqual(before)
  await playOn([ann], () => summary(ann).isVisible())
})
