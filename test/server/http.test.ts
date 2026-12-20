/**
 * @file The web API and the site's files, over real requests to a temporary server.
 */

import { PRESETS } from '../../src/shared/face.ts'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Db } from '../../src/server/db.ts'
import { openDb } from '../../src/server/db.ts'
import type { TableDirectory } from '../../src/server/http.ts'
import { createHttp } from '../../src/server/http.ts'
import { rateLimiter } from '../../src/server/rateLimit.ts'

let db: Db, server: Server, base: string, dir: string
const tables = {
  create: vi.fn<TableDirectory['create']>(() => 'ABCDE'), seatedAt: vi.fn(() => [{ code: 'ABCDE', phase: 'playing' }]),
  sharesTable: vi.fn((_a: string, _b: string) => false), refreshPlayer: vi.fn(), signOut: vi.fn(),
} satisfies TableDirectory

const log = vi.fn()

/** Starts the web server on a free port. */
async function start(secure: boolean) {
  server = createHttp({ db, tables, distDir: dir, secure, log })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}
beforeEach(async () => {
  vi.clearAllMocks()
  dir = mkdtempSync(join(tmpdir(), 'spades-dist-'))
  mkdirSync(join(dir, 'assets'))
  writeFileSync(join(dir, 'index.html'), '<p>home</p>')
  writeFileSync(join(dir, 'assets', 'app-123.js'), 'let a')
  db = openDb(':memory:')
  await start(false)
})
afterEach(() => { server.close(); server.closeAllConnections(); db.close(); rmSync(dir, { recursive: true }) })

/** Sends a request. */
const send = (method: string, path: string, body?: unknown, cookie = '', headers: Record<string, string> = {}) =>
  fetch(base + path, { method, headers: { cookie, ...headers }, body: body === undefined ? null : JSON.stringify(body) })
/** The cookie a response sets, as the browser would send it back. */
const cookieOf = (r: Response) => r.headers.get('set-cookie')!.split(';')[0]!
/** Creates a profile, and returns it with its cookie. */
const join_ = async (name = 'Ann') => {
  const r = await send('POST', '/api/profile', { name, face: PRESETS[2] })
  return { cookie: cookieOf(r), profile: (await r.json()).profile }
}

test('creating a profile signs the device in', async () => {
  const { cookie } = await join_(' Ann ')
  const me = await (await send('GET', '/api/me', undefined, cookie)).json()
  expect(me).toMatchObject({ profile: { name: 'Ann', face: PRESETS[2] }, stats: { games: 0 }, tables: [{ code: 'ABCDE' }] })
  expect((await send('GET', '/api/me')).status).toBe(401)
})

test.each([{ name: '  ', face: PRESETS[0] }, { name: 'Ann', face: { ...PRESETS[0], eyes: 'lasers' } }, { name: 'Ann' }, { name: 5, face: PRESETS[0] }, []])(
  'refuses the profile %o', async body => expect((await send('POST', '/api/profile', body)).status).toBe(400))

test('the cookie cannot be read by scripts and lasts 400 days', async () => {
  const plain = (await send('POST', '/api/profile', { name: 'Ann', face: PRESETS[0] })).headers.get('set-cookie')!
  for (const part of ['HttpOnly', 'SameSite=Lax', 'Path=/', 'Max-Age=34560000']) expect(plain).toContain(part)
  expect(plain).not.toContain('Secure')
  server.close()
  await start(true)
  expect((await send('POST', '/api/profile', { name: 'Ann', face: PRESETS[0] })).headers.get('set-cookie')).toContain('; Secure')
})

test('a player code signs in another device', async () => {
  const { profile } = await join_()
  const r = await send('POST', '/api/profile/claim', { code: profile.code })
  expect((await (await send('GET', '/api/me', undefined, cookieOf(r))).json()).profile.id).toBe(profile.id)
})

test('ten wrong player codes block that address for a while', async () => {
  const { profile } = await join_()
  const from = (ip: string, code: string) => send('POST', '/api/profile/claim', { code }, '', { 'x-forwarded-for': ip })
  for (let i = 0; i < 10; i++) expect((await from('203.0.113.1', 'WRONGXXX')).status).toBe(404)
  expect((await from('203.0.113.1', profile.code)).status).toBe(429)
  expect((await from('198.51.100.9, 203.0.113.1', profile.code)).status).toBe(429)
  expect((await from('203.0.113.2', profile.code)).status).toBe(200)
})

test('changing a profile updates tables', async () => {
  const { cookie, profile } = await join_()
  const r = await send('PATCH', '/api/profile', { name: 'Anna', face: PRESETS[4] }, cookie)
  expect((await r.json()).profile).toMatchObject({ name: 'Anna', face: PRESETS[4] })
  expect(tables.refreshPlayer).toHaveBeenCalledWith(profile.id)
  expect((await send('PATCH', '/api/profile', { name: 'X', face: PRESETS[0] })).status).toBe(401)
})

test('replacing the code signs out other devices', async () => {
  const { cookie, profile } = await join_()
  const other = cookieOf(await send('POST', '/api/profile/claim', { code: profile.code }))
  const { code } = await (await send('POST', '/api/profile/code', {}, cookie)).json()
  expect(code).not.toBe(profile.code)
  expect((await send('GET', '/api/me', undefined, other)).status).toBe(401)
  expect(tables.signOut).toHaveBeenCalledWith(profile.id, cookie.split('=')[1])
})

test("statistics are shown only to people at the same table, without the player's code", async () => {
  const ann = await join_()
  const bob = await join_('Bob')
  const look = () => send('GET', `/api/stats/${bob.profile.id}`, undefined, ann.cookie)
  expect((await look()).status).toBe(404)
  tables.sharesTable.mockReturnValueOnce(true)
  expect(await (await look()).json()).toEqual({ name: 'Bob', face: PRESETS[2], stats: expect.objectContaining({ games: 0 }) })
})

test('creating a table needs a profile and is limited to 20 an hour', async () => {
  expect((await send('POST', '/api/tables', {})).status).toBe(401)
  const { cookie } = await join_()
  for (let i = 0; i < 20; i++) expect(await (await send('POST', '/api/tables', {}, cookie)).json()).toEqual({ code: 'ABCDE' })
  expect((await send('POST', '/api/tables', {}, cookie)).status).toBe(429)
})

test('serves the app for page addresses, and real files as themselves', async () => {
  for (const path of ['/', '/t/ABCDE', '/..%2f..%2fpackage.json', '/%', '/%00']) {
    expect(await (await fetch(base + path)).text(), path).toBe('<p>home</p>')
  }
  const asset = await fetch(`${base}/assets/app-123.js`)
  expect([await asset.text(), asset.headers.get('content-type')]).toEqual(['let a', 'text/javascript; charset=utf-8'])
  expect(asset.headers.get('cache-control')).toContain('immutable')
  expect((await fetch(base)).headers.get('cache-control')).toBe('no-cache')
  expect((await fetch(`${base}/assets/old.js`)).status).toBe(404)
  expect((await fetch(`${base}/api/nothing`)).status).toBe(401)
  expect(await (await fetch(`${base}/healthz`)).text()).toBe('ok')
})

test('refuses oversized, malformed and cross-site requests', async () => {
  expect((await send('POST', '/api/profile', { name: 'a'.repeat(5000), face: PRESETS[0] })).status).toBe(413)
  expect((await fetch(`${base}/api/profile`, { method: 'POST', body: '{' })).status).toBe(400)
  expect((await send('POST', '/api/profile', { name: 'Ann', face: PRESETS[0] }, '', { origin: 'https://evil.example' })).status).toBe(403)
  expect((await send('POST', '/api/profile', { name: 'Ann', face: PRESETS[0] }, '', { origin: base })).status).toBe(200)
})

test('a player can save their profile 30 times in ten minutes', async () => {
  const { cookie } = await join_()
  const save = () => send('PATCH', '/api/profile', { name: 'Ann', face: PRESETS[0] }, cookie)
  for (let i = 0; i < 30; i++) expect((await save()).status).toBe(200)
  expect((await save()).status).toBe(429)
  expect((await send('POST', '/api/profile/code', {}, cookie)).status).toBe(200)
})

test('a correct player code works 20 times an hour from one address', async () => {
  const { profile } = await join_()
  const from = (ip: string) => send('POST', '/api/profile/claim', { code: profile.code }, '', { 'x-forwarded-for': ip })
  for (let i = 0; i < 20; i++) expect((await from('203.0.113.1')).status).toBe(200)
  expect((await from('203.0.113.1')).status).toBe(429)
  expect((await from('203.0.113.2')).status).toBe(200)
})

test('each device can replace the player code 10 times an hour', async () => {
  const { cookie } = await join_()
  let { code } = await (await send('POST', '/api/profile/code', {}, cookie)).json()
  for (let i = 1; i < 10; i++) ({ code } = await (await send('POST', '/api/profile/code', {}, cookie)).json())
  expect((await send('POST', '/api/profile/code', {}, cookie)).status).toBe(429)
  const other = cookieOf(await send('POST', '/api/profile/claim', { code }))
  expect((await send('POST', '/api/profile/code', {}, other)).status).toBe(200)
})

test("errors in people's browsers are logged, at most 10 in ten minutes from one address", async () => {
  const { cookie, profile } = await join_()
  const report = { message: 'x is undefined', stack: 'at Hand.tsx:1', page: '/t/ABCDE' }
  expect((await send('POST', '/api/client-error', report, cookie, { 'user-agent': 'Phone' })).status).toBe(200)
  expect(log).toHaveBeenLastCalledWith('client-error', { ...report, player: `Ann#${profile.id.slice(0, 8)}`, device: 'Phone' })
  expect((await send('POST', '/api/client-error', { message: 5 })).status).toBe(400)
  for (let i = 1; i < 10; i++) expect((await send('POST', '/api/client-error', report)).status).toBe(200)
  expect((await send('POST', '/api/client-error', report)).status).toBe(429)
})

test('the log covers profiles and refusals without codes or sign-in tokens', async () => {
  const { cookie, profile } = await join_()
  await send('POST', '/api/profile/claim', { code: profile.code })
  await send('POST', '/api/profile/claim', { code: 'WRONGXXX' })
  const { code } = await (await send('POST', '/api/profile/code', {}, cookie)).json()
  for (let i = 0; i < 21; i++) await send('POST', '/api/tables', {}, cookie)
  expect(new Set(log.mock.calls.map(c => c[0]))).toEqual(new Set(['profile-created', 'code-used', 'code-wrong', 'code-replaced', 'table-created', 'limited']))
  const text = JSON.stringify(log.mock.calls)
  for (const secret of [profile.code, 'WRONGXXX', code, cookie.split('=')[1]!]) expect(text).not.toContain(secret)
})

test('the rate limiter frees up after its window', () => {
  let now = 0
  const limit = rateLimiter(2, 1000, () => now)
  expect([limit.take('a'), limit.take('a'), limit.take('a'), limit.take('b')]).toEqual([true, true, false, true])
  expect(limit.isFull('a')).toBe(true)
  now = 1000
  expect([limit.isFull('a'), limit.take('a')]).toEqual([false, true])
})

test('the rate limiter caps the number of tracked keys', () => {
  const limit = rateLimiter(1, 10_000, () => 0, 2)
  expect([limit.take('a'), limit.take('b'), limit.take('c')]).toEqual([true, true, true])
  // 'a' was evicted when 'c' arrived, while 'b' and 'c' remain tracked.
  expect([limit.isFull('a'), limit.isFull('b'), limit.isFull('c')]).toEqual([false, true, true])
})

test('creating tables is limited per address even across profiles, and returns 503 when full', async () => {
  const first = cookieOf(await send('POST', '/api/profile', { name: 'Ann', face: PRESETS[0] }, '', { 'x-forwarded-for': '203.0.113.10' }))
  const second = cookieOf(await send('POST', '/api/profile', { name: 'Bob', face: PRESETS[0] }, '', { 'x-forwarded-for': '203.0.113.10' }))
  for (let i = 0; i < 20; i++) expect((await send('POST', '/api/tables', {}, first, { 'x-forwarded-for': '203.0.113.10' })).status).toBe(200)
  expect((await send('POST', '/api/tables', {}, second, { 'x-forwarded-for': '203.0.113.10' })).status).toBe(429)
  tables.create.mockReturnValueOnce(null)
  expect((await send('POST', '/api/tables', {}, second, { 'x-forwarded-for': '203.0.113.11' })).status).toBe(503)
})
