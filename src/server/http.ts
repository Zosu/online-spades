/**
 * @file The web server: the site's files, and the web API for profiles, statistics and creating tables.
 *
 * Games themselves run over WebSockets, in `hub.ts`. Players are recognised by a token in a cookie that
 * scripts can't read, and there are no passwords.
 *
 * Protections here: writes from other sites are refused, every body is checked and limited in size, and
 * anything that could be abused is rate limited. Caddy stands in front and adds HTTPS.
 */

import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { z } from 'zod'
import { faceSchema } from '../shared/face.ts'
import type { Db } from './db.ts'
import type { Log } from './log.ts'
import { deviceName, playerName } from './log.ts'
import type { Profile } from './profiles.ts'
import {
  claimProfile, cleanName, createProfile, getProfile, profileByToken, replaceCode, updateProfile,
} from './profiles.ts'
import { rateLimiter } from './rateLimit.ts'
import { getStats } from './stats.ts'

/** What the HTTP server needs to know about live tables. */
export interface TableDirectory {
  create(playerId: string): string | null
  seatedAt(playerId: string): { code: string; phase: string }[]
  sharesTable(a: string, b: string): boolean
  /** Shows everyone a changed name or face. */
  refreshPlayer(id: string): void
  /** Disconnects the player's devices, except the one holding this token. */
  signOut(id: string, exceptToken: string): void
}

const COOKIE = 'spades'
const COOKIE_SECONDS = 34_560_000 // 400 days, the most browsers allow
const MAX_BODY_BYTES = 4096
const MINUTE = 60_000

/** Security headers sent with every response. */
const HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'content-security-policy':
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
}

/** Content types by file ending. */
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
}

/** A refusal with its HTTP status. The message is sent to the browser, so keep private details out of it. */
class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** What a browser sends to create or change a profile. */
const profileBody = z.object({ name: z.string(), face: faceSchema })
/** A crash report from a browser. See `src/client/reportErrors.ts`. */
const errorBody = z.object({ message: z.string().max(500), stack: z.string().max(2000).optional(), page: z.string().max(200).optional() })
/** A player code, for signing in on another device. */
const claimBody = z.object({ code: z.string().max(40) })

/** The visitor's address. Only a proxy on this machine is trusted to report it. */
export function clientAddress(req: IncomingMessage): string {
  const direct = req.socket.remoteAddress ?? 'unknown'
  const local = direct === '::1' || direct.replace('::ffff:', '').startsWith('127.')
  const forwarded = local ? req.headers['x-forwarded-for'] : undefined
  return String(forwarded ?? '').split(',').at(-1)!.trim() || direct
}

/** Browsers always send Origin on cross-site writes and WebSockets. */
export function isForeignOrigin(req: IncomingMessage): boolean {
  const { origin, host } = req.headers
  return origin !== undefined && (!URL.canParse(origin) || new URL(origin).host !== host)
}

/** The player this device is signed in as, with its token, or null if it has no valid one. */
export function playerFromRequest(db: Db, req: IncomingMessage): { profile: Profile; token: string } | null {
  const token = req.headers.cookie?.split(';').map(c => c.trim()).find(c => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)
  const profile = token ? profileByToken(db, token) : null
  return profile ? { profile, token: token! } : null
}

/**
 * Reads a JSON body. The rest of an oversized one is read but not kept, up to a point, so that the
 * browser gets a proper answer.
 *
 * @throws {HttpError} 413 if it is too large, or 400 if it is not JSON.
 */
async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size <= MAX_BODY_BYTES) chunks.push(chunk)
    else if (size > MAX_BODY_BYTES * 100) break
  }
  if (size > MAX_BODY_BYTES) throw new HttpError(413, 'too large')
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
  } catch {
    throw new HttpError(400, 'not JSON')
  }
}

/**
 * Reads a body and checks it against a schema.
 *
 * @throws {HttpError} 400 if it does not fit.
 */
async function readBody<T>(req: IncomingMessage, schema: z.ZodType<T>): Promise<T> {
  const result = schema.safeParse(await readJson(req))
  if (!result.success) throw new HttpError(400, 'invalid request')
  return result.data
}

/**
 * Reads a name and face, tidying the name.
 *
 * @throws {HttpError} 400 if the name is blank or too long.
 */
async function readProfile(req: IncomingMessage) {
  const body = await readBody(req, profileBody)
  const name = cleanName(body.name)
  if (name === null) throw new HttpError(400, 'invalid name')
  return { name, face: body.face }
}

/**
 * Creates the web server. The caller starts it listening.
 *
 * @param distDir The folder with the built site.
 * @param secure Whether the cookie is limited to HTTPS. Off only for local use and tests.
 */
export function createHttp({ db, tables, distDir, secure, log }: {
  db: Db; tables: TableDirectory; distDir: string; secure: boolean; log: Log
}): Server {
  const root = resolve(distDir)
  const wrongCodes = rateLimiter(10, 15 * MINUTE)
  const rightCodes = rateLimiter(20, 60 * MINUTE)
  const edits = rateLimiter(30, 10 * MINUTE)
  const newCodes = rateLimiter(10, 60 * MINUTE)
  const errorReports = rateLimiter(10, 10 * MINUTE)
  const newProfiles = rateLimiter(20, 60 * MINUTE)
  const newTables = rateLimiter(20, 60 * MINUTE)
  const newTablesPerIp = rateLimiter(20, 60 * MINUTE)

  /** Answers with JSON that browsers must not store. */
  const json = (res: ServerResponse, body: unknown, status = 200) =>
    res.writeHead(status, { ...HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))

  /** Signs the device in by setting its cookie, or renews the cookie. */
  const remember = (res: ServerResponse, token: string) =>
    res.setHeader('set-cookie',
      `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${COOKIE_SECONDS}${secure ? '; Secure' : ''}`)

  /**
   * Answers one API request.
   *
   * @param route The method and path together, such as "GET /api/me".
   */
  async function api(route: string, req: IncomingMessage, res: ServerResponse) {
    if (route === 'POST /api/profile') {
      const details = await readProfile(req)
      if (!newProfiles.take(clientAddress(req))) throw new HttpError(429, 'too many profiles')
      const { profile, token } = createProfile(db, details.name, details.face)
      remember(res, token)
      log('profile-created', { player: playerName(profile), device: deviceName(req.headers['user-agent']) })
      return json(res, { profile })
    }
    if (route === 'POST /api/profile/claim') {
      const { code } = await readBody(req, claimBody)
      const address = clientAddress(req)
      if (wrongCodes.isFull(address)) throw new HttpError(429, 'too many wrong codes')
      if (rightCodes.isFull(address)) throw new HttpError(429, 'too many sign-ins')
      const claimed = claimProfile(db, code)
      if (!claimed) {
        wrongCodes.take(address)
        log('code-wrong')
        throw new HttpError(404, 'no such code')
      }
      rightCodes.take(address)
      remember(res, claimed.token)
      log('code-used', { player: playerName(claimed.profile), device: deviceName(req.headers['user-agent']) })
      return json(res, { profile: claimed.profile })
    }

    const player = playerFromRequest(db, req)
    if (route === 'POST /api/client-error') {
      const report = await readBody(req, errorBody)
      if (!errorReports.take(clientAddress(req))) throw new HttpError(429, 'too many reports')
      log('client-error', { player: player ? playerName(player.profile) : undefined, device: deviceName(req.headers['user-agent']), ...report })
      return json(res, {})
    }
    if (!player) throw new HttpError(401, 'no profile')
    const { id } = player.profile

    if (route === 'GET /api/me') {
      remember(res, player.token)
      return json(res, { profile: player.profile, stats: getStats(db, id), tables: tables.seatedAt(id) })
    }
    if (route === 'PATCH /api/profile') {
      const details = await readProfile(req)
      if (!edits.take(id)) throw new HttpError(429, 'too many changes')
      updateProfile(db, id, details)
      tables.refreshPlayer(id)
      return json(res, { profile: getProfile(db, id) })
    }
    if (route === 'POST /api/profile/code') {
      // Counted per device, so someone else using this profile can't use up its owner's allowance.
      if (!newCodes.take(player.token)) throw new HttpError(429, 'too many new codes')
      const code = replaceCode(db, id, player.token)
      tables.signOut(id, player.token)
      log('code-replaced', { player: playerName(player.profile) })
      return json(res, { code })
    }
    if (route === 'POST /api/tables') {
      const address = clientAddress(req)
      if (!newTables.take(id) || !newTablesPerIp.take(address)) throw new HttpError(429, 'too many tables')
      const code = tables.create(id)
      if (code === null) throw new HttpError(503, 'server is full')
      log('table-created', { table: code, player: playerName(player.profile) })
      return json(res, { code })
    }
    const other = /^GET \/api\/stats\/([\w-]+)$/.exec(route)?.[1]
    const person = other && tables.sharesTable(id, other) ? getProfile(db, other) : null
    if (person) return json(res, { name: person.name, face: person.face, stats: getStats(db, person.id) })
    throw new HttpError(404, 'not found')
  }

  /** Sends one of the site's files. Any other address gets the app's page, which shows the right screen. */
  async function page(pathname: string, res: ServerResponse) {
    const file = (path: string, cache: string) => readFile(path).then(
      content => {
        res.writeHead(200, {
          ...HEADERS, 'content-type': TYPES[extname(path)] ?? 'application/octet-stream', 'cache-control': cache,
        }).end(content)
        return true
      },
      () => false,
    )
    const isAsset = pathname.startsWith('/assets/')
    const wanted = safePath(root, pathname)
    if (wanted && (await file(wanted, isAsset ? 'public, max-age=31536000, immutable' : 'no-cache'))) return
    if (!isAsset && (await file(resolve(root, 'index.html'), 'no-cache'))) return
    throw new HttpError(404, 'not found')
  }

  return createServer((req, res) => {
    const handle = async () => {
      const method = req.method === 'HEAD' ? 'GET' : req.method ?? 'GET'
      const pathname = (req.url ?? '/').split('?')[0]!
      if (method !== 'GET' && isForeignOrigin(req)) throw new HttpError(403, 'wrong origin')
      if (pathname === '/healthz') return res.writeHead(200, HEADERS).end('ok')
      if (pathname.startsWith('/api/')) return api(`${method} ${pathname}`, req, res)
      if (method !== 'GET') throw new HttpError(405, 'not allowed')
      return page(pathname, res)
    }
    handle().catch((error: unknown) => {
      const known = error instanceof HttpError
      if (!known) console.error(error)
      else if (error.status === 429) log('limited', { request: `${req.method} ${req.url?.split('?')[0]}`, why: error.message })
      if (res.headersSent) return res.destroy()
      json(res, { error: known ? error.message : 'server error' }, known ? error.status : 500)
    })
  })
}

/** The file for an address, or null if it is malformed or outside the folder. */
function safePath(root: string, pathname: string): string | null {
  try {
    const path = resolve(root, `.${decodeURIComponent(pathname)}`)
    return path.startsWith(root + sep) && !path.includes('\0') ? path : null
  } catch {
    return null
  }
}
