/**
 * @file Films a whole hand at real speed, for checking animations by eye.
 *
 * Run through `node scripts/shots.ts --film`, not directly.
 */

import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { signUp } from '../../test/e2e/support.ts'

/** The folder for the film, set by scripts/shots.ts. */
const OUT = process.env.SHOTS_DIR!
const SIZE = { width: 1000, height: 800 }

// The usual test server makes bots play at once. This one keeps the real pace, with animations on.
// A label shows who really won each trick, taken from the server's own messages, so that it can be
// compared with where the cards go. Positions read from a page can be right while it draws something else.
test('a whole hand at real speed', async ({ browser }) => {
  const probe = createServer().listen(0, '127.0.0.1')
  await new Promise(done => probe.once('listening', done))
  const { port } = probe.address() as AddressInfo
  await new Promise(done => probe.close(done))
  const dataDir = mkdtempSync(join(tmpdir(), 'spades-film-'))
  const url = `http://127.0.0.1:${port}`
  const server = spawn(process.execPath, ['src/server/main.ts'], {
    stdio: 'ignore', env: { ...process.env, NODE_ENV: 'production', PORT: String(port), DATA_DIR: dataDir, COOKIE_SECURE: 'false' },
  })
  const context = await browser.newContext({ viewport: SIZE, recordVideo: { dir: OUT, size: SIZE } })
  try {
    await expect.poll(() => fetch(`${url}/healthz`).then(r => r.ok, () => false)).toBe(true)
    await context.addInitScript(() => {
      // The slowest speed, which is easiest to follow.
      localStorage.setItem('spades-prefs', JSON.stringify({ speed: 1, muted: [] }))
      let last = ''
      let count = 0
      const Original = window.WebSocket
      window.WebSocket = class extends Original {
        constructor(address: string | URL, protocols?: string | string[]) {
          super(address, protocols)
          this.addEventListener('message', event => {
            const { view } = JSON.parse(String(event.data))
            const trick = view?.lastTrick
            if (!trick || JSON.stringify(trick) === last) return
            last = JSON.stringify(trick)
            let label = document.querySelector<HTMLElement>('#film-label')
            if (!label) {
              label = document.createElement('div')
              label.id = 'film-label'
              label.style.cssText = 'position:fixed;left:60px;top:8px;z-index:99;padding:4px 12px;background:#fff;color:#000;font:bold 24px Arial'
              document.body.append(label)
            }
            const place = ['BOTTOM', 'LEFT', 'TOP', 'RIGHT'][(trick.winner - view.you.seat + 4) % 4]
            label.textContent = `Trick ${++count} won by ${place}`
          })
        }
      }
    })
    const page = await context.newPage()
    await page.goto(url)
    await signUp(page, 'Ann')
    await page.getByRole('button', { name: 'Create a table' }).click()
    await page.getByRole('group', { name: 'Seat 1' }).getByRole('button', { name: 'Sit here' }).click()
    for (const n of [2, 3, 4]) {
      const seat = page.getByRole('group', { name: `Seat ${n}` })
      await seat.getByRole('button', { name: 'Add bot' }).click()
      await seat.getByRole('button', { name: 'Remove' }).waitFor()
    }
    await page.getByRole('button', { name: 'Start game' }).click()
    const look = page.getByRole('button', { name: 'Look at my cards' })
    const bid = page.getByRole('button', { name: 'Bid 3', exact: true })
    await expect.poll(async () => {
      // Leaves time to see where each trick goes before playing again.
      if (await page.locator('.trick.collect').count() > 0) return false
      for (const button of [look, bid]) if (await button.isVisible()) await button.click({ timeout: 1000 }).catch(() => {})
      if (await page.getByText(/Your turn\. Choose/).isVisible()) {
        await page.locator('.hand button[aria-disabled=false]').first().click({ position: { x: 8, y: 20 }, timeout: 1000 }).catch(() => {})
      }
      return page.getByRole('table', { name: 'Hand 1' }).isVisible()
    }, { intervals: [50], timeout: 200_000 }).toBe(true)
    await page.waitForTimeout(1500)
    const video = page.video()!
    await context.close()
    await video.saveAs(join(OUT, 'hand.webm'))
    await video.delete()
  } finally {
    await context.close()
    const gone = new Promise(done => server.once('exit', done))
    server.kill()
    await gone
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 })
  }
})
