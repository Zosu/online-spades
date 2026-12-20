/**
 * @file Helpers for the browser tests: a temporary server, devices, and playing the game through the screen.
 *
 * The server runs the built site with an empty database, known deals and quick bots. The scripts that
 * take pictures use these helpers too.
 */

import type { ChildProcess } from 'node:child_process'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Browser, Page } from '@playwright/test'
import { expect } from '@playwright/test'

/** Window sizes that every screen must fit: phones upright and sideways, a tablet and a computer. */
export const SIZES = [[360, 640], [390, 844], [844, 390], [667, 375], [768, 1024], [1440, 900]] as const

/** A server for one test. It keeps its database when killed and started again. */
export interface TestServer {
  url: string
  /** Ends the process abruptly, as a crash would. */
  kill(): Promise<void>
  start(): Promise<void>
  stop(): Promise<void>
}

/** A port that nothing is using. */
const freePort = () => new Promise<number>(done => {
  const probe = createServer().listen(0, '127.0.0.1', () => {
    const { port } = probe.address() as AddressInfo
    probe.close(() => done(port))
  })
})

/** Runs the built site with its own empty database and repeatable deals. */
export async function startServer(seed = 1): Promise<TestServer> {
  const port = await freePort()
  const dataDir = mkdtempSync(join(tmpdir(), 'spades-e2e-'))
  const url = `http://127.0.0.1:${port}`
  let child: ChildProcess | null = null
  const server: TestServer = {
    url,
    async start() {
      child = spawn(process.execPath, ['src/server/main.ts'], {
        stdio: ['ignore', 'ignore', 'inherit'],
        env: { ...process.env, NODE_ENV: 'test', TEST_SEED: String(seed), PORT: String(port), DATA_DIR: dataDir, COOKIE_SECURE: 'false' },
      })
      await expect.poll(() => fetch(`${url}/healthz`).then(r => r.ok, () => false), { intervals: [50] }).toBe(true)
    },
    async kill() {
      const running = child!
      const gone = new Promise(done => running.once('exit', done))
      running.kill('SIGKILL')
      await gone
    },
    async stop() {
      await server.kill()
      rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 })
    },
  }
  await server.start()
  return server
}

/** Opens a new device. Animations are off, so positions are final at once. */
export async function openDevice(browser: Browser, url: string): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })).newPage()
  page.on('pageerror', error => { throw error })
  await page.goto(url)
  return page
}

/** Makes a profile on the welcome page. */
export async function signUp(page: Page, name: string) {
  await page.getByLabel('Your name').fill(name)
  await page.getByRole('button', { name: 'Continue' }).click()
}

/** Opens one device per name at a new table. The first four sit in order, and the first is the host. */
export async function openPlayers(browser: Browser, server: TestServer, names: string[]): Promise<Page[]> {
  const first = await openDevice(browser, server.url)
  await signUp(first, names[0]!)
  await first.getByRole('button', { name: 'Create a table' }).click()
  await first.waitForURL(/\/t\//)
  const others = await Promise.all(names.slice(1).map(async name => {
    const page = await openDevice(browser, first.url())
    await signUp(page, name)
    return page
  }))
  const pages = [first, ...others]
  for (const [i, page] of pages.slice(0, 4).entries()) {
    const seat = page.getByRole('group', { name: `Seat ${i + 1}` })
    await seat.getByRole('button', { name: 'Sit here' }).click()
    await expect(seat.getByRole('button', { name: 'Stand up' })).toBeVisible()
  }
  // Anyone may go blind nil, so that it can be tested in the first hand.
  const blind = first.getByLabel('Who can go blind nil')
  await blind.selectOption('Anyone')
  // Shown only once the server has accepted it. Changing another setting sooner would undo it.
  await expect(blind.locator('option:checked')).toHaveText('Anyone')
  return pages
}

/** Starts the game from the host's lobby. */
export const startGame = (host: Page) => host.getByRole('button', { name: 'Start game' }).click()
/** Turns everyone's cards face up. */
export const lookAll = (players: Page[]) =>
  Promise.all(players.map(p => p.getByRole('button', { name: 'Look at my cards' }).click()))

/** The page whose turn it is, judged by what it shows. */
export async function onTurn(players: Page[], text: string): Promise<Page> {
  let found: Page | undefined
  await expect.poll(async () => {
    for (const p of players) if (await p.getByText(text).isVisible()) found = p
    return found !== undefined
  }, { intervals: [10] }).toBe(true)
  return found!
}

/** Bids for everyone in turn. `bids` follows the order of `players`. */
export async function bidAll(players: Page[], bids: number[]) {
  for (let i = 0; i < bids.length; i++) {
    const page = await onTurn(players, "What's your bid?")
    await page.getByRole('button', { name: `Bid ${bids[players.indexOf(page)]}`, exact: true }).click()
    await expect(page.getByText("What's your bid?")).toBeHidden()
  }
}

/** Everyone named trades the first card in their hand. */
export const tradeAll = (players: Page[]) => Promise.all(players.map(async p => {
  const confirm = p.getByRole('button', { name: 'Trade this card' })
  await confirm.waitFor()
  await p.locator('.hand button').first().click({ position: { x: 8, y: 20 } })
  await confirm.click()
  await expect(confirm).toBeHidden()
}))

/** Goes blind nil, and confirms it. */
export async function goBlind(page: Page) {
  await page.getByRole('button', { name: /^Go blind nil/ }).click()
  await page.getByRole('button', { name: 'Yes, go blind nil' }).click()
}

/** What a player sees when it is their turn to play. */
export const YOUR_TURN = 'Your turn. Choose a card to play.'

/** Plays the first allowed card of whoever is on turn, tapping its visible left edge. */
export async function playCard(players: Page[]) {
  const page = await onTurn(players, YOUR_TURN)
  const cards = page.locator('.hand button')
  const before = await cards.count()
  await cards.and(page.locator('[aria-disabled=false]')).first().click({ position: { x: 8, y: 20 } })
  await expect(cards).toHaveCount(before - 1)
}

/** Plays a number of cards, whoever's turn it is. */
export async function playCards(players: Page[], count: number) {
  for (let i = 0; i < count; i++) await playCard(players)
}

/** Closes every device, then the server. Pages left open would keep running and slow down later tests. */
export async function cleanUp(browser: Browser, server: TestServer) {
  await Promise.all(browser.contexts().map(context => context.close()))
  await server.stop()
}

/** One person hosting a new table, with bots in the other three seats. */
export async function openSolo(browser: Browser, server: TestServer, name: string): Promise<Page> {
  const [page] = await openPlayers(browser, server, [name])
  for (const n of [2, 3, 4]) {
    const seat = page!.getByRole('group', { name: `Seat ${n}` })
    await seat.getByRole('button', { name: 'Add bot' }).click()
    await expect(seat.getByRole('button', { name: 'Remove' })).toBeVisible()
  }
  return page!
}

/** Plays simply for these people, while any bots play for themselves, until `done`. */
export async function playOn(people: Page[], done: () => Promise<boolean>) {
  await expect.poll(async () => {
    if (await done()) return true
    for (const p of people) {
      const look = p.getByRole('button', { name: 'Look at my cards' })
      if (await look.isVisible()) {
        await look.click()
        await expect(look).toBeHidden()
      } else if (await p.getByText("What's your bid?").isVisible()) {
        await p.getByRole('button', { name: /^Bid [0-3]$/ }).last().click()
        await expect(p.getByText("What's your bid?")).toBeHidden()
      } else if (await p.getByRole('button', { name: 'Trade this card' }).isVisible()) await tradeAll([p])
      else if (await p.getByText(YOUR_TURN).isVisible()) await playCard([p])
    }
    return false
  }, { intervals: [20], timeout: 120_000 }).toBe(true)
}
