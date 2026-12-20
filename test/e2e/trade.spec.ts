/**
 * @file The blind nil card trade, between people and with bots.
 */

import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import type { TestServer } from './support.ts'
import { cleanUp, goBlind, lookAll, onTurn, openPlayers, openSolo, playCards, playOn, startGame, startServer, tradeAll } from './support.ts'

let server: TestServer
test.beforeEach(async () => { server = await startServer() })
test.afterEach(({ browser }) => cleanUp(browser, server))

/** The names of the cards in this person's hand. */
const handOf = (page: Page) =>
  page.locator('.hand button svg').evaluateAll(cards => cards.map(c => c.getAttribute('aria-label')!))
/** The summary shown after a hand. */
const summary = (page: Page) => page.getByRole('table', { name: /^Hand \d+$/ })

test('a blind nil trade with a server crash halfway', async ({ browser }) => {
  const players = await openPlayers(browser, server, ['Ann', 'Bob', 'Cat', 'Dan'])
  const [ann, bob, cat, dan] = players as [Page, Page, Page, Page]
  await startGame(ann)
  await goBlind(ann)
  await lookAll([bob, cat, dan])
  for (let i = 0; i < 3; i++) {
    const bidder = await onTurn([bob, cat, dan], "What's your bid?")
    await bidder.getByRole('button', { name: 'Bid 3', exact: true }).click()
    await expect(bidder.getByText("What's your bid?")).toBeHidden()
  }
  await ann.getByRole('button', { name: 'Trade this card' }).waitFor()
  const before = [await handOf(ann), await handOf(cat)] as const
  await expect(bob.getByText('Ann and Cat are trading a card.')).toBeVisible()
  await tradeAll([ann])

  await server.kill()
  await expect(cat.getByText('Connection lost. Reconnecting…')).toBeVisible()
  await server.start()
  for (const p of players) await expect(p.getByText('Connection lost. Reconnecting…')).toBeHidden({ timeout: 15_000 })
  await expect(ann.getByText('Waiting for Cat to choose a card.')).toBeVisible({ timeout: 15_000 })
  expect(await handOf(ann)).toEqual(before[0])
  await tradeAll([cat])

  await expect(ann.getByText(`You got the ${before[1][0]}.`)).toBeVisible()
  await expect(cat.getByText(`You got the ${before[0][0]}.`)).toBeVisible()
  expect((await handOf(ann)).sort()).toEqual([...before[0].slice(1), before[1][0]!].sort())
  expect((await handOf(cat)).sort()).toEqual([...before[1].slice(1), before[0][0]!].sort())
  await playCards(players, 8)
})

test('both teams trade at once, and the hand plays out', async ({ browser }) => {
  test.setTimeout(150_000)
  const players = await openPlayers(browser, server, ['Ann', 'Bob', 'Cat', 'Dan'])
  await startGame(players[0]!)
  await Promise.all(players.map(goBlind))
  await tradeAll(players)
  await playCards(players, 52)
  await expect(summary(players[0]!)).toBeVisible()
})

test('a bot trades with its blind nil partner', async ({ browser }) => {
  test.setTimeout(150_000)
  const ann = await openSolo(browser, server, 'Ann')
  await startGame(ann)
  await goBlind(ann)
  await tradeAll([ann])
  await expect(ann.getByText(/^You got the /)).toBeVisible({ timeout: 15_000 })
  expect(await handOf(ann)).toHaveLength(13)
  await playOn([ann], () => summary(ann).isVisible())
})
