/**
 * @file Starts the server: reads its settings, opens the database, and connects the web server to the tables.
 *
 * Environment variables:
 * - PORT            the port to listen on, normally 3000
 * - HOST            the address to listen on, normally 127.0.0.1, so that only this machine can connect
 * - DATA_DIR        the folder for the database, normally ./data
 * - COOKIE_SECURE   "false" to allow signing in over plain HTTP, for local use only
 * - NODE_ENV        "test" turns on quick bots and, with TEST_SEED, repeatable deals
 *
 * On the VM they are set in deploy/spades.service.
 */

import { mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { openDb } from './db.ts'
import { createHttp } from './http.ts'
import { dealCards } from '../shared/cards.ts'
import { createHub } from './hub.ts'
import type { Hub } from './hub.ts'
import { createLog } from './log.ts'

const { PORT = '3000', HOST = '127.0.0.1', DATA_DIR = './data', COOKIE_SECURE = 'true' } = process.env
const distDir = resolve(import.meta.dirname, '../../dist')

/** The version of the built site, or 'dev' if it has not been built. */
function readBuildId(): string {
  try {
    return readFileSync(join(distDir, 'build-id.txt'), 'utf8').trim()
  } catch {
    return 'dev'
  }
}

/** Repeatable deals for the browser tests. Ignored unless NODE_ENV is "test". */
function testDeal() {
  if (process.env.NODE_ENV !== 'test' || !process.env.TEST_SEED) return {}
  let state = Number(process.env.TEST_SEED)
  /** A simple repeatable random number, good enough for tests only. */
  const next = (max: number) => (state = (state * 48271) % 2147483647) % max
  return { deal: () => dealCards(next) }
}

/** Quick bots for the browser tests. */
const testPace = process.env.NODE_ENV === 'test' ? { botPace: { act: 50, lead: 50 } } : {}

const log = createLog()
const buildId = readBuildId()
mkdirSync(DATA_DIR, { recursive: true })
const db = openDb(join(DATA_DIR, 'spades.db'))
const hub: Hub = createHub({ db, buildId, log, ...testDeal(), ...testPace })
const server = createHttp({ db, tables: hub, distDir, log, secure: COOKIE_SECURE !== 'false' })
hub.attach(server)
server.listen(Number(PORT), HOST, () => log('started', { url: `http://${HOST}:${PORT}`, build: buildId, node: process.version }))

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    log('stopped', { signal })
    hub.close()
    server.close()
    server.closeAllConnections()
    db.close()
    process.exit(0)
  })
}
