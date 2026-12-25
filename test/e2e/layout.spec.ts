/**
 * @file That every screen fits every size, nothing is covered or cut off, and cards can be read.
 */

import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import type { TestServer } from './support.ts'
import { bidAll, cleanUp, goBlind, lookAll, onTurn, openDevice, openPlayers, playCards, SIZES, startGame, startServer, tradeAll, YOUR_TURN } from './support.ts'

let server: TestServer
test.beforeEach(async () => { server = await startServer() })
test.afterEach(({ browser }) => cleanUp(browser, server))

/** Describes everything wrong with the current layout. */
function findProblems(): string[] {
  const problems: string[] = []
  const box = (e: Element) => e.getBoundingClientRect()
  const visible = (e: Element) => box(e).width > 0
  const { innerWidth: W, innerHeight: H } = window
  if (document.scrollingElement!.scrollWidth > W) problems.push('scrolls sideways')

  const table = document.querySelector('.table')
  if (table && document.scrollingElement!.scrollHeight > H) problems.push('table scrolls')
  const inside = (e: Element, name: string) => {
    const r = box(e)
    if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) problems.push(`${name} is off screen`)
  }
  document.querySelectorAll('.prompt, .strip, .watch, .tally, .between, .scores, .talk, .seat .person, .toast').forEach(e => inside(e, e.className))

  const dialog = document.querySelector('dialog[open]')
  if (dialog) inside(dialog, 'dialog')
  if (dialog?.querySelector('.emoji') && (dialog.scrollHeight > dialog.clientHeight + 1 || dialog.scrollWidth > dialog.clientWidth + 1)) {
    problems.push(`the message picker needs ${dialog.scrollWidth}x${dialog.scrollHeight} but has ${dialog.clientWidth}x${dialog.clientHeight}`)
  }

  const slots = [...document.querySelectorAll('.hand .slot')]
  slots.forEach((slot, i) => {
    const card = slot.firstElementChild!
    const r = box(card)
    inside(card, `card ${i}`)
    const next = slots[i + 1]
    if (next && box(next).left - r.left < 24) problems.push(`card ${i} shows only ${(box(next).left - r.left).toFixed(1)}px`)
    if (!dialog && !document.querySelector('.watch') && !card.contains(document.elementFromPoint(r.left + 8, r.top + 20))) problems.push(`card ${i} is covered`)
  })

  const code = document.querySelector('.table-code')
  for (const face of document.querySelectorAll('.all-hands .seat .face')) {
    for (const e of [code!, document.querySelector('.menu-button')!]) if (box(face).left < box(e).right && box(e).left < box(face).right && box(face).top < box(e).bottom - 4) problems.push('a player is under the header')
  }
  const hand = document.querySelector('.hand')
  const prompt = document.querySelector('.prompt')
  const strip = document.querySelector('.strip')
  const overlap = (a: Element, b: Element) =>
    box(a).left < box(b).right - 1 && box(b).left < box(a).right - 1 && box(a).top < box(b).bottom - 1 && box(b).top < box(a).bottom - 1
  if (prompt) {
    // An empty strip is invisible, so the bid box may use its space.
    const gap = box(strip!.textContent ? strip! : hand!).top - box(prompt).bottom
    if (gap > 10) problems.push(`the box is ${gap.toFixed(0)}px above where it belongs`)
    const lines = new Set([...document.querySelectorAll('.bids button')].map(b => Math.round(box(b).top))).size
    if (lines > (W < 700 ? 2 : 1)) problems.push(`the bids take ${lines} lines`)
    for (const e of [hand!, ...(strip!.textContent ? [strip!] : []), ...document.querySelectorAll('.seat:not(.at-bottom) .who')]) if (overlap(prompt, e)) problems.push(`the box covers ${e.parentElement!.className} ${e.className}`)
  }
  if (strip && (strip.scrollHeight > strip.clientHeight + 1 || strip.scrollWidth > strip.clientWidth + 1)) problems.push(`the strip is too small for "${strip.textContent}"`)
  const between = document.querySelector('.between')
  // Only several missing players at once may need more room than a phone has.
  const crowded = document.querySelectorAll('.missing li').length > 1
  if (between && !crowded && between.scrollHeight > box(between).height + 8) problems.push(`the box in the middle has to scroll: ${between.scrollHeight} in ${box(between).height}`)

  for (const b of document.querySelectorAll('button')) {
    if (!visible(b) || b.closest('.hand')) continue
    const middle = document.elementFromPoint(box(b).left + box(b).width / 2, box(b).top + box(b).height / 2)
    // Players can be hidden behind the box in the middle for a while.
    if (table && !dialog && !b.contains(middle) && !(b.closest('.seat') && middle?.closest('.between')) && !(crowded && b.closest('.between'))) problems.push(`button "${b.textContent}" is covered`)
    // The message picker trades size for showing everything at once.
    const least = b.closest('.picker') ? 30 : b.closest('.bids') ? 36 : 44
    if (box(b).height < least - 0.5) problems.push(`button "${b.textContent}" is ${box(b).height}px tall`)
  }
  return problems
}

/** Looks for layout problems at every size, and for accessibility problems. */
async function check(page: Page, stage: string) {
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height })
    expect.soft(await page.evaluate(findProblems), `${stage} at ${width}x${height}`).toEqual([])
  }
  const { violations } = await new AxeBuilder({ page }).analyze()
  const serious = violations.filter(v => v.impact === 'serious' || v.impact === 'critical')
  expect.soft(serious.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).join(', ')}`), `${stage} accessibility`).toEqual([])
  await page.setViewportSize({ width: 390, height: 844 })
}

test('every stage fits every screen', async ({ browser }) => {
  const pages = await openPlayers(browser, server, ['Ann', 'Bob', 'Christopher Lee', 'WWWWWWWWWWWWWWWW', 'Eve'])
  const players = pages.slice(0, 4)
  const [ann, , , dan, eve] = pages as [Page, Page, Page, Page, Page]
  await check(ann, 'lobby')
  await ann.getByLabel('Spectators see').selectOption("One player's hand")
  await startGame(ann)
  await ann.getByRole('button', { name: 'Look at my cards' }).waitFor()
  await check(ann, 'blind nil choice')
  await check(eve, 'spectator choice')
  await eve.getByRole('button', { name: 'Watch cards…' }).click()
  await check(eve, 'choosing whose cards to watch')
  await eve.getByRole('button', { name: "Bob's hand" }).click()
  await lookAll(players)
  const bidder = await onTurn(players, "What's your bid?")
  await check(bidder, 'bidding')
  await bidAll(players, [3, 3, 3, 3])
  await check(eve, 'spectator watching')
  // Midway through a trick, so that some cards are dimmed.
  await playCards(players, 6)
  await check(await onTurn(players, YOUR_TURN), 'playing')

  await dan.context().close()
  await expect(ann.getByText('Game paused')).toBeVisible({ timeout: 15_000 })
  await check(ann, 'paused')
  await ann.getByRole('button', { name: 'Menu' }).click()
  await check(ann, 'menu')
})

test('trading fits every screen, with the longest names', async ({ browser }) => {
  test.setTimeout(150_000)
  const pages = await openPlayers(browser, server, ['WWWWWWWWWWWWWWWW', 'MMMMMMMMMMMMMMMM', 'WWWWWWWWWWWWWWWW', 'MMMMMMMMMMMMMMMM', 'Eve'])
  const players = pages.slice(0, 4)
  const [ann, bob, cat, dan, eve] = pages as [Page, Page, Page, Page, Page]
  await ann.getByLabel('Spectators see').selectOption("One player's hand")
  await startGame(ann)
  await eve.getByRole('button', { name: 'Watch cards…' }).click()
  await eve.getByRole('button', { name: /'s hand$/ }).first().click()
  await Promise.all([ann, bob].map(goBlind))
  await lookAll([cat, dan])
  const first = await onTurn([cat, dan], "What's your bid?")
  await first.getByRole('button', { name: 'Bid 3', exact: true }).click()
  await expect(first.getByText("What's your bid?")).toBeHidden()
  const last = await onTurn([cat, dan], "What's your bid?")
  await check(last, 'bidding after others')
  await last.getByRole('button', { name: 'Bid 3', exact: true }).click()
  await ann.getByRole('button', { name: 'Trade this card' }).waitFor()
  await check(ann, 'choosing a card to trade')
  await check(eve, 'watching both teams trade')
  await ann.locator('.hand button').first().click({ position: { x: 8, y: 20 } })
  await check(ann, 'a card picked to trade')
  await tradeAll([bob, dan])
  await check(bob, 'told of the card received, while others trade')
  await check(eve, 'watching someone while one team trades')
  await tradeAll([ann])
  await check(ann, 'waiting for a partner to choose')
  await tradeAll([cat])
  const waiting = await onTurn(players, YOUR_TURN) === ann ? bob : ann
  await waiting.getByText(/You got the .* Waiting for/).waitFor()
  await check(waiting, 'told of the card received')
})

test('a spectator watching every hand can read every card', async ({ browser }) => {
  test.setTimeout(150_000)
  const pages = await openPlayers(browser, server, ['Ann', 'Bob', 'Christopher Lee', 'WWWWWWWWWWWWWWWW', 'Eve'])
  const players = pages.slice(0, 4)
  const [ann, eve] = [pages[0]!, pages[4]!]
  await ann.getByLabel('Spectators see').selectOption('All four hands')
  await startGame(ann)
  await eve.getByRole('button', { name: 'Watch cards…' }).click()
  await eve.getByRole('button', { name: 'Watch hands' }).click()
  await check(eve, 'watching every hand, face down')
  const readable = async (stage: string) => {
    await check(eve, stage)
    for (const [width, height] of SIZES) {
      await eve.setViewportSize({ width, height })
      const hidden = await eve.evaluate(() => [...document.querySelectorAll('.seat .card:not(.back)')].flatMap(card => {
        const text = card.querySelector('text')!
        const suit = text.nextElementSibling!
        const seen = [text, suit].every(part => {
          const r = part.getBoundingClientRect()
          return [0.3, 0.5].every(x => [0.3, 0.6].every(y => card.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * y))))
        })
        return seen ? [] : [`${card.closest('.seat')!.className}: ${card.querySelector('svg')!.getAttribute('aria-label')}`]
      }))
      expect.soft(hidden, `${stage} at ${width}x${height}`).toEqual([])
    }
    await eve.setViewportSize({ width: 390, height: 844 })
  }
  await lookAll(players)
  await expect(eve.locator('.seat .card:not(.back)')).toHaveCount(39)
  await readable('watching every hand')
  await bidAll(players, [3, 3, 3, 3])
  await playCards(players, 10)
  await readable('watching every hand, mid-trick')
})

test('the message picker and the longest message fit every screen', async ({ browser }) => {
  const players = await openPlayers(browser, server, ['Ann', 'Bob', 'Cat', 'Dan'])
  const ann = players[0]!
  await startGame(ann)
  const open = ann.getByRole('button', { name: 'Messages' })
  await open.click()
  await check(ann, 'message picker')
  // With Safari's bars showing, small iPhones have about this much room.
  for (const [width, height] of [[375, 548], [667, 331]] as const) {
    await ann.setViewportSize({ width, height })
    // The table behind it is not meant for so little room.
    const problems = (await ann.evaluate(findProblems)).filter(p => p.includes('message picker') || p.includes('dialog'))
    expect.soft(problems, `message picker at ${width}x${height}`).toEqual([])
  }
  await ann.setViewportSize({ width: 390, height: 844 })
  for (const name of [/Mr\. Frodo/, '🍀']) {
    if (!await ann.getByRole('dialog').isVisible()) await open.click()
    await ann.getByRole('button', { name, exact: true }).click()
  }
  for (const p of players.slice(1)) {
    await p.getByRole('button', { name: 'Messages' }).click()
    await p.getByRole('button', { name: /Mr\. Frodo/ }).click()
  }
  await expect(ann.locator('.bubble')).toHaveCount(4)
  for (const [width, height] of SIZES) {
    await ann.setViewportSize({ width, height })
    const outside = await ann.evaluate(() => [...document.querySelectorAll('.bubble')].filter(e => {
      const r = e.getBoundingClientRect()
      return r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight
    }).map(e => e.parentElement!.className))
    expect.soft(outside, `messages at ${width}x${height}`).toEqual([])
  }
})

test('every card in a trick can be read, whatever order they were played in', async ({ browser }) => {
  const players = await openPlayers(browser, server, ['Ann', 'Bob', 'Cat', 'Dan'])
  const ann = players[0]!
  await startGame(ann)
  await lookAll(players)
  await bidAll(players, [3, 3, 3, 3])
  for (const [width, height] of SIZES) {
    await ann.setViewportSize({ width, height })
    await playCards(players, 4)
    let hidden: string[] | null = null
    const read = () => ann.evaluate(() => {
      const trick = document.querySelector('.trick')!
      const cards = [...trick.children]
      if (cards.length !== 4) return null
      const orders = (list: Element[]): Element[][] => list.length < 2 ? [list] : list.flatMap((c, i) => orders(list.toSpliced(i, 1)).map(rest => [c, ...rest]))
      const readable = (card: Element) => [...card.querySelectorAll('text')].some(text => {
        const r = text.getBoundingClientRect()
        return [0.2, 0.5, 0.8].every(x => [0.3, 0.7].every(y => card.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * y))))
      })
      const unread = orders(cards).flatMap(order => {
        trick.append(...order)
        return order.filter(card => !readable(card)).map(card => `${card.className}, played ${order.indexOf(card) + 1}`)
      })
      trick.append(...cards)
      return [...new Set(unread)]
    })
    await expect.poll(async () => (hidden = await read()) !== null, { intervals: [20] }).toBe(true)
    expect.soft(hidden, `${width}x${height}`).toEqual([])
  }
})

test('every bot screen fits every screen', async ({ browser }) => {
  const [ann, bob, cat, dan, eve] = await openPlayers(browser, server, ['WWWWWWWWWWWWWWWW', 'Bob', 'Christopher Lee', 'Dan', 'Eve']) as [Page, Page, Page, Page, Page]
  await startGame(ann)
  await lookAll([ann])
  await Promise.all([bob, cat, dan].map(p => p.context().close()))
  const addBot = ann.getByRole('button', { name: 'Let a bot play' })
  await expect(addBot).toHaveCount(3, { timeout: 15_000 })
  await check(ann, 'paused with three seats missing')
  // Taps just after the first one are ignored on purpose.
  await expect(async () => {
    if (await addBot.count() > 0) await addBot.first().click({ timeout: 500 })
    await expect(addBot).toHaveCount(0, { timeout: 500 })
  }).toPass({ timeout: 10_000 })
  await eve.getByRole('button', { name: 'Sit here instead of Gizmo' }).waitFor()
  await check(eve, 'spectator offered three seats')
  await ann.getByRole('button', { name: 'Menu' }).click()
  await ann.getByText(/Statistics are off/).waitFor()
  await check(ann, 'menu with bots')
  await ann.getByRole('button', { name: 'End game' }).click()
  await ann.getByRole('button', { name: 'Yes, end the game' }).click()
  await ann.getByRole('button', { name: 'Remove' }).first().waitFor()
  await check(ann, 'lobby with bots, as host')
  await check(eve, 'lobby with bots, as spectator')
})

test('the hand summary and game end fit every screen', async ({ browser }) => {
  const players = await openPlayers(browser, server, ['Ann', 'Bob', 'Christopher Lee', 'WWWWWWWWWWWWWWWW'])
  const ann = players[0]!
  await ann.getByLabel('Winning score').fill('100')
  await ann.getByLabel('Winning score').press('Enter')
  await startGame(ann)
  await lookAll(players)
  await bidAll(players, [0, 5, 0, 5])
  await playCards(players, 52)
  await expect(ann.getByRole('table', { name: 'Hand 1' })).toBeVisible()
  await check(ann, 'hand finished')
})

test('the pages outside the table fit every screen', async ({ browser }) => {
  const page = await openDevice(browser, server.url)
  await page.getByLabel('Your name').waitFor()
  await check(page, 'welcome')
  await page.getByRole('button', { name: 'Customize' }).click()
  await check(page, 'welcome, customizing')
  await page.getByLabel('Your name').fill('Ann')
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByRole('button', { name: 'Create a table' }).waitFor()
  await check(page, 'home')
  await page.getByRole('link', { name: 'Profile and statistics' }).click()
  await page.getByText('Your player code').waitFor()
  await check(page, 'profile')
  for (const tab of ['Hair', 'Pre-made']) {
    await page.getByRole('tab', { name: tab, exact: true }).click()
    await check(page, `face builder, ${tab}`)
  }
  await page.goto(`${server.url}/rules`)
  await check(page, 'rules')
})

test('can be installed, and explains itself when offline', async ({ browser, browserName }) => {
  const page = await openDevice(browser, server.url)
  const manifest = await (await page.request.get(`${server.url}/manifest.webmanifest`)).json()
  expect(manifest).toMatchObject({ name: 'Spades', display: 'standalone', start_url: '/' })
  for (const { src, sizes } of manifest.icons) {
    const icon = await page.request.get(server.url + src)
    expect([icon.headers()['content-type'], (await icon.body()).readUInt32BE(16)]).toEqual(['image/png', parseInt(sizes)])
  }
  await expect(page.locator('link[rel=apple-touch-icon]')).toHaveAttribute('href', '/icons/apple-touch-icon.png')
  // Playwright supports offline pages from a service worker only in Chromium.
  if (browserName !== 'chromium') return
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await server.kill()
  await page.reload()
  await expect(page.getByRole('heading', { name: "Can't reach Spades" })).toBeVisible()
  expect(await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async k => (await (await caches.open(k)).keys()).map(r => new URL(r.url).pathname)))).flat()))
    .toEqual(['/offline.html'])
  await server.start()
  await page.getByRole('link', { name: 'Try again' }).click()
  await expect(page.getByLabel('Your name')).toBeVisible()
})

test('opening a menu highlights nothing, and the keyboard still reaches its first button', async ({ browser }) => {
  const [ann] = await openPlayers(browser, server, ['Ann', 'Bob', 'Cat', 'Dan']) as [Page]
  await startGame(ann)
  await ann.getByRole('button', { name: 'Messages' }).click()
  const dialog = ann.getByRole('dialog')
  await expect(dialog).toBeFocused()
  await expect(dialog).toHaveCSS('outline-style', 'none')
  await expect(dialog.locator('button:focus-visible')).toHaveCount(0)
  await ann.keyboard.press('Tab')
  await expect(dialog.getByRole('button', { name: '😀' })).toBeFocused()
})
