/**
 * @file Live tables: everyone's connection, and everything that depends on time.
 *
 * A `Room` is a table with the people connected to it. Each command goes through the same steps:
 *   check the message -> apply the rules (`table.ts`) -> save to the database -> send everyone their view
 *
 * Saving comes before sending, so nobody sees something that a restart could undo. Each person's view is
 * built separately by `view.ts`, which leaves out cards they may not see.
 *
 * This file also handles dropped connections, passing on the host's role, the pace of bots, rate limits,
 * and removing old tables. Time comes from a `Clock`, so tests don't have to wait.
 */

import { randomInt, randomUUID } from 'node:crypto'
import type { IncomingMessage, Server } from 'node:http'
import type { Duplex } from 'node:stream'
import type { RawData, ServerOptions } from 'ws'
import { WebSocket, WebSocketServer } from 'ws'
import type { Card } from '../shared/cards.ts'
import { dealCards } from '../shared/cards.ts'
import type { GameState } from '../shared/game.ts'
import type { Seat } from '../shared/hand.ts'
import { RuleError, stillChoosing } from '../shared/hand.ts'
import type { ClientCommand, PublicPlayer, RefusalCode, SayCommand, ServerMsg, TableCommand } from '../shared/protocol.ts'
import { clientMsgSchema } from '../shared/protocol.ts'
import { botAction, botToAct } from './botTurn.ts'
import type { Db } from './db.ts'
import { deleteTablesBefore, loadTables, saveTable, transaction } from './db.ts'
import type { TableDirectory } from './http.ts'
import { clientAddress, isForeignOrigin, playerFromRequest } from './http.ts'
import type { Log } from './log.ts'
import { deviceName, playerName } from './log.ts'
import { getProfile, randomCode } from './profiles.ts'
import { rateLimiter } from './rateLimit.ts'
import { recordEvents } from './stats.ts'
import type { TableEvent, TableState } from './table.ts'
import { applyCommand, isFree, missingSeats, newTable, passHost, playerReturned, seatOf, TableError } from './table.ts'
import { viewFor } from './view.ts'

/** Time and timers. Tests use one they can move forward. */
export interface Clock {
  now(): number
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(id: unknown): void
}

/** The live tables, as the rest of the server uses them. */
export interface Hub extends TableDirectory {
  attach(server: Server): void
  close(): void
}

/** The app gives up after the 4000s, and tries again after any other code. */
const CLOSE = { tryLater: 1013, replaced: 4000, noProfile: 4401, noTable: 4404, tooMany: 4429, full: 4430 } as const

/** How long someone who drops still counts as connected, so that a brief loss doesn't pause the game. */
const GRACE_MS = 5_000
/** How long a host can be away before someone else takes over. */
const HOST_ABSENCE_MS = 30_000
const PING_EVERY_MS = 4_000
/** A connection that has been silent this long is dropped. */
const SILENCE_LIMIT_MS = 8_000
/** How long bots take, so that people can follow. `lead` is for starting the next trick. */
const BOT_PACE = { act: 1_000, lead: 2_000 }
const BOT_RETRY_MS = 3_000
const SWEEP_EVERY_MS = 3_600_000
const KEEP_TABLES_MS = 7 * 86_400_000
const MAX_SPECTATORS = 20
const MAX_TABLES = 200
const MAX_MESSAGE_BYTES = 4096
const MAX_FRAMES_PER_SECOND = 100
const MAX_OPEN_PER_ADDRESS = 60
/** How long a device gets to close its connection when asked, before being cut off. */
const CLOSE_WITHIN_MS = 1000
const TABLE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const TABLE_CODE_LENGTH = 5

/** One person's open page. `token` identifies the device, and `lastHeard` shows whether it still answers. */
interface Connection { ws: WebSocket; playerId: string; token: string; since: number; lastHeard: number }

/** A table and everything about it that is not saved: connections, timers and what was last logged. */
interface Room {
  table: TableState
  connections: Map<string, Connection>
  /** People who dropped moments ago and still count as connected, with their timers. */
  grace: Map<string, unknown>
  /** The host who is away, and since when. */
  hostAway: { id: string; since: number } | null
  hostTimer: unknown
  /** The bot about to act, and the point in the hand it is acting on. */
  bot: { key: string; timer: unknown } | null
  /** What the log last said about who is missing and who hosts. */
  logged: { missing: string; hostId: string | null }
}

/** The real time. */
const systemClock: Clock = {
  now: Date.now,
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: id => clearTimeout(id as NodeJS.Timeout),
}

/** A command as log details. */
function describe(cmd: ClientCommand): Record<string, unknown> {
  if (cmd.t === 'act') {
    const { type, ...rest } = cmd.action
    // A traded card stays hidden in someone's hand, so it is never logged.
    return type === 'trade' ? { cmd: 'act', type } : { cmd: 'act', type, ...rest }
  }
  const { t, ...rest } = cmd
  return { cmd: t, ...rest, ...('settings' in rest && { settings: JSON.stringify(rest.settings) }) }
}

/**
 * Creates the live tables, loading saved ones from the database. Call `attach` to accept connections.
 *
 * @param buildId The installed version. Pages from another version reload when they hear it.
 * @param deal Deals the cards. Tests replace it with known hands.
 * @param botPace How long bots take to act. The browser tests make it short.
 */
export function createHub({ db, buildId, log, clock = systemClock, deal = () => dealCards(n => randomInt(n)), botPace = BOT_PACE }: {
  db: Db; buildId: string; log: Log; clock?: Clock; deal?: () => Card[][]; botPace?: typeof BOT_PACE
}): Hub {
  // The published types don't list closeTimeout yet.
  const options: ServerOptions & { closeTimeout: number } = { noServer: true, maxPayload: MAX_MESSAGE_BYTES, closeTimeout: CLOSE_WITHIN_MS }
  const wss = new WebSocketServer(options)
  const rooms = new Map<string, Room>()
  const unknownCodes = rateLimiter(30, 15 * 60_000, clock.now)
  const connects = rateLimiter(300, 60_000, clock.now)
  const joins = rateLimiter(20, 10_000, clock.now)
  const frames = rateLimiter(MAX_FRAMES_PER_SECOND, 1_000, clock.now)
  const openFrom = new Map<string, number>()
  const commandRate = rateLimiter(30, 1_000, clock.now)
  const messageRate = rateLimiter(5, 5_000, clock.now)
  let closed = false
  let pingTimer: unknown
  let sweepTimer: unknown

  /** Opens a room for a table that nobody is connected to yet. */
  const addRoom = (table: TableState) => {
    const hostAway = table.hostId === null ? null : { id: table.hostId, since: clock.now() }
    rooms.set(table.code, { table, connections: new Map(), grace: new Map(), hostAway, hostTimer: null, bot: null, logged: { missing: '', hostId: table.hostId } })
  }

  /** A player's name for the log. */
  const nameOf = (id: string) => {
    const profile = getProfile(db, id)
    return profile ? playerName(profile) : id
  }
  /** Who did something and where, as log details. */
  const about = (room: Room, playerId: string) => {
    const seat = seatOf(room.table, playerId)
    const bot = seat === null ? null : room.table.seats[seat]!.bot
    return { table: room.table.code, player: bot ? `${bot.name}#bot` : nameOf(playerId), seat: seat ?? 'none', ...(bot && { level: bot.level }) }
  }

  /** Logs pauses and new hosts, whatever caused them. */
  function logChanges(room: Room, connected: ReadonlySet<string>) {
    const { code, phase, hostId } = room.table
    const missing = phase === 'playing' ? missingSeats(room.table, connected).map(m => `${m.seat}:${m.why}`).join(' ') : ''
    if (missing !== room.logged.missing) log(missing ? 'paused' : 'resumed', { table: code, missing: missing || undefined })
    if (hostId !== room.logged.hostId) log('host', hostId === null ? { table: code, player: 'none' } : about(room, hostId))
    room.logged = { missing, hostId }
  }

  /** Sends a message, unless the connection is not open. */
  const send = (c: Connection, msg: ServerMsg) => {
    if (c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify(msg))
  }
  /** Everyone who counts as connected, including those who dropped moments ago. */
  const connectedTo = (room: Room): ReadonlySet<string> => new Set([...room.connections.keys(), ...room.grace.keys()])

  /** Sends everyone at the table their own view, then makes sure the right bot is due to act. */
  function broadcast(room: Room) {
    const connected = connectedTo(room)
    logChanges(room, connected)
    const present = [...connected]
    const people = new Map<string, PublicPlayer>()
    for (const id of new Set([...present, ...room.table.seats.flatMap(s => s.occupant ?? [])])) {
      const profile = getProfile(db, id)
      if (profile) people.set(id, { id, name: profile.name, face: profile.face })
    }
    for (const c of room.connections.values()) {
      send(c, { t: 'view', view: viewFor(room.table, c.playerId, people, present, connected) })
    }
    scheduleBot(room)
  }

  /** The bot that should act now, or null if none should or the game is paused. */
  const dueBot = (room: Room): Seat | null =>
    missingSeats(room.table, connectedTo(room)).length > 0 ? null : botToAct(room.table)

  /** Stops a bot that is waiting to act. */
  function cancelBot(room: Room) {
    clock.clearTimeout(room.bot?.timer)
    room.bot = null
  }

  /** Makes sure the right bot is waiting to act. Leaves a wait that is already under way alone. */
  function scheduleBot(room: Room) {
    const seat = dueBot(room)
    if (seat === null) return cancelBot(room)
    const hand = room.table.game!.hand!
    const bids = hand.bids.filter(b => b !== null).length
    const cards = hand.hands.reduce((n, h) => n + h.length, 0)
    const key = [room.table.handId, seat, hand.looked[seat], bids, hand.phase, stillChoosing(hand).length, cards].join(':')
    if (room.bot?.key === key) return
    const leading = hand.phase === 'playing' && hand.trick.plays.length === 0 && hand.lastTrick !== null
    waitForBot(room, key, leading ? botPace.lead : botPace.act)
  }

  /** Waits, then lets the bot act. `key` is the point in the hand that the wait belongs to. */
  function waitForBot(room: Room, key: string, ms: number) {
    cancelBot(room)
    room.bot = { key, timer: clock.setTimeout(() => runBot(room, key), ms) }
  }

  /** Acts for whichever bot is due now, which may have changed while waiting. */
  function runBot(room: Room, key: string) {
    room.bot = null
    const seat = dueBot(room)
    if (seat === null) return
    const id = room.table.seats[seat]!.occupant!
    let problem: RefusalCode | null
    try {
      const { action, fellBack } = botAction(room.table, seat)
      if (fellBack) log('bot-fallback', { ...about(room, id), why: fellBack })
      problem = command(room, id, { t: 'act', handId: room.table.handId!, action })
    } catch (error) {
      console.error('Bot failed', error)
      problem = 'server-error'
    }
    if (!problem) return
    log('bot-retry', { ...about(room, id), why: problem })
    waitForBot(room, key, BOT_RETRY_MS)
  }

  /** Saves a new state and only then adopts it. Returns false if it could not be saved. */
  function commit(room: Room, table: TableState, events: TableEvent[] = []): boolean {
    try {
      transaction(db, () => {
        saveTable(db, table)
        recordEvents(db, events)
      })
    } catch (error) {
      console.error('Could not save table', error)
      return false
    }
    room.table = table
    return true
  }

  /** Passes hosting on once the host has been away long enough and someone can take over. */
  function checkHost(room: Room) {
    clock.clearTimeout(room.hostTimer)
    room.hostTimer = null
    const { hostId } = room.table
    if (hostId === null || room.connections.has(hostId)) {
      room.hostAway = null
      return
    }
    if (room.hostAway?.id !== hostId) room.hostAway = { id: hostId, since: clock.now() }
    const left = room.hostAway.since + HOST_ABSENCE_MS - clock.now()
    if (left > 0) {
      room.hostTimer = clock.setTimeout(() => { checkHost(room); broadcast(room) }, left)
      return
    }
    const passed = passHost(room.table, new Set(room.connections.keys()))
    if (passed !== room.table && commit(room, passed)) room.hostAway = null
  }

  /**
   * Handles a new WebSocket request: checks it, finds the player and table, and joins them or turns them
   * away.
   */
  function onUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
    // Without a listener, a connection that breaks here would stop the whole server.
    socket.on('error', () => socket.destroy())
    const reject = (status: string) => { socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`) }
    const url = URL.parse(req.url ?? '/', 'http://local')
    if (url?.pathname !== '/ws' || isForeignOrigin(req)) return reject('403 Forbidden')
    const address = clientAddress(req)
    const open = openFrom.get(address) ?? 0
    if (open >= MAX_OPEN_PER_ADDRESS || !connects.take(address)) {
      log('limited', { request: 'connect', why: open >= MAX_OPEN_PER_ADDRESS ? 'too many open' : 'too many attempts' })
      return reject('429 Too Many Requests')
    }
    openFrom.set(address, open + 1)
    socket.once('close', () => {
      const left = openFrom.get(address)! - 1
      if (left > 0) openFrom.set(address, left)
      else openFrom.delete(address)
    })
    wss.handleUpgrade(req, socket, head, ws => {
      ws.on('error', () => ws.terminate())
      const player = playerFromRequest(db, req)
      const refuse = (why: keyof typeof CLOSE) => {
        log('turned-away', { why, player: player ? playerName(player.profile) : undefined })
        ws.close(CLOSE[why])
      }
      if (!player) return refuse('noProfile')
      if (unknownCodes.isFull(address)) return refuse('tooMany')
      const room = rooms.get((url.searchParams.get('table') ?? '').toUpperCase())
      if (!room) {
        unknownCodes.take(address)
        return refuse('noTable')
      }
      if (!joins.take(player.profile.id)) return refuse('tryLater')
      const now = clock.now()
      join(room, { ws, playerId: player.profile.id, token: player.token, since: now, lastHeard: now }, deviceName(req.headers['user-agent']))
    })
  }

  /** Connects a person to a table, replacing any page they already had open there. */
  function join(room: Room, c: Connection, device: string) {
    const { playerId } = c
    const returned = playerReturned(room.table, playerId)
    const existing = room.connections.get(playerId)
    if (seatOf(returned, playerId) === null && !existing) {
      const spectators = [...room.connections.keys()].filter(id => seatOf(room.table, id) === null)
      if (spectators.length >= MAX_SPECTATORS) {
        log('turned-away', { why: 'full', ...about(room, playerId) })
        return c.ws.close(CLOSE.full)
      }
    }

    room.connections.set(playerId, c)
    clock.clearTimeout(room.grace.get(playerId))
    room.grace.delete(playerId)
    if (existing) {
      log('replaced', about(room, playerId))
      send(existing, { t: 'replaced' })
      existing.ws.close(CLOSE.replaced)
    }
    /** False once this connection is closing, has been replaced, or sends far more than the app ever would. */
    const accept = () => {
      if (room.connections.get(playerId) !== c || c.ws.readyState !== WebSocket.OPEN) return false
      if (frames.take(playerId)) return true
      log('flood', about(room, playerId))
      c.ws.terminate()
      return false
    }
    c.ws.on('ping', accept)
    c.ws.on('pong', () => { if (accept()) c.lastHeard = clock.now() })
    c.ws.on('message', data => { if (accept()) onMessage(room, c, data) })
    c.ws.on('close', code => leave(room, c, code))

    commit(room, { ...returned, lastActivity: clock.now() })
    log('joined', { ...about(room, playerId), device })
    checkHost(room)
    send(c, { t: 'hello', buildId })
    broadcast(room)
  }

  /** Handles a closed connection. The person still counts as connected for a few seconds. */
  function leave(room: Room, c: Connection, code: number) {
    if (closed || room.connections.get(c.playerId) !== c) return
    room.connections.delete(c.playerId)
    log('left', { ...about(room, c.playerId), code, seconds: Math.round((clock.now() - c.since) / 1000) })
    room.grace.set(c.playerId, clock.setTimeout(() => {
      room.grace.delete(c.playerId)
      broadcast(room)
    }, GRACE_MS))
    checkHost(room)
  }

  /** Reads one message: answers a ping, or checks a command, carries it out, and says why if it is refused. */
  function onMessage(room: Room, c: Connection, data: RawData) {
    c.lastHeard = clock.now()
    let raw: unknown
    try {
      raw = JSON.parse(String(data))
    } catch {
      raw = null
    }
    const fields = (raw && typeof raw === 'object' ? raw : {}) as { t?: unknown; id?: unknown }
    if (fields.t === 'ping') return send(c, { t: 'pong' })

    const refuse = (code: RefusalCode, cmd?: ClientCommand) => {
      // A refused card is still in someone's hand, so it stays out of the log.
      log('refused', { ...about(room, c.playerId), ...(cmd && describe(cmd)), card: undefined, why: code })
      send(c, { t: 'refused', id: typeof fields.id === 'number' ? fields.id : -1, code })
    }
    if (!commandRate.take(c.playerId)) return refuse('too-fast')
    const parsed = clientMsgSchema.safeParse(raw)
    if (!parsed.success) return refuse('bad-message')
    const { cmd } = parsed.data
    const problem = cmd.t === 'say' ? say(room, c.playerId, cmd) : command(room, c.playerId, cmd)
    if (problem) refuse(problem, cmd)
  }

  /** Sends an emoji or phrase to everyone at the table. Returns why not, or null if it was sent. */
  function say(room: Room, playerId: string, { kind, index }: SayCommand): RefusalCode | null {
    if (kind === 'phrase' && seatOf(room.table, playerId) === null) return 'not-allowed'
    if (!messageRate.take(playerId)) return 'too-fast'
    for (const c of room.connections.values()) send(c, { t: 'said', from: playerId, kind, index })
    return null
  }

  /**
   * Carries out one command: applies the rules, saves, logs, and shows everyone.
   *
   * @returns Why it was refused, or null if it worked.
   */
  function command(room: Room, playerId: string, cmd: TableCommand): RefusalCode | null {
    const who = about(room, playerId)
    const before = room.table.game
    let result
    try {
      result = applyCommand(room.table, cmd, {
        playerId, connected: connectedTo(room), now: clock.now(), deal, randomInt: n => randomInt(n), newId: randomUUID,
      })
    } catch (error) {
      if (error instanceof TableError || error instanceof RuleError) return error.code
      console.error('Command failed', cmd.t, error)
      return 'server-error'
    }
    if (!commit(room, result.table, result.events)) return 'server-error'
    log('command', { ...who, ...describe(cmd) })
    logResults(room.table.code, before, result.table.game)
    checkHost(room)
    broadcast(room)
    return null
  }

  /** Logs a hand or game that has just ended, including those that don't count in statistics. */
  function logResults(table: string, before: GameState | null, after: GameState | null) {
    if (!before || !after || after.history.length <= before.history.length) return
    const { handNumber, bids, tricksTaken, scoresAfter } = after.history.at(-1)!
    log('hand-scored', {
      table, hand: handNumber, bids: bids.map(b => (b.blind ? 'blind' : b.tricks)).join(' '), tricks: tricksTaken.join(' '), scores: scoresAfter.join(' '),
    })
    if (after.winner !== null) log('game-finished', { table, winner: after.winner, scores: after.scores.join(' ') })
  }

  /** Pings every connection and drops those that have stopped answering. Repeats itself. */
  function pingAll() {
    for (const room of rooms.values()) {
      for (const c of room.connections.values()) {
        if (clock.now() - c.lastHeard >= SILENCE_LIMIT_MS) {
          log('silent', about(room, c.playerId))
          c.ws.terminate()
        }
        else if (c.ws.readyState === WebSocket.OPEN) c.ws.ping()
      }
    }
    pingTimer = clock.setTimeout(pingAll, PING_EVERY_MS)
  }

  /** Forgets tables nobody has used for a week. */
  function sweep() {
    const cutoff = clock.now() - KEEP_TABLES_MS
    for (const [code, room] of rooms) {
      if (room.connections.size > 0) commit(room, { ...room.table, lastActivity: clock.now() })
      else if (room.table.lastActivity < cutoff) {
        clock.clearTimeout(room.hostTimer)
        cancelBot(room)
        rooms.delete(code)
      }
    }
    deleteTablesBefore(db, cutoff)
    sweepTimer = clock.setTimeout(sweep, SWEEP_EVERY_MS)
  }

  loadTables(db).forEach(addRoom)
  sweep()
  pingAll()

  /** Whether someone is connected to a table or holds a seat there. */
  const isAt = (room: Room, id: string) => room.connections.has(id) || seatOf(room.table, id) !== null
  /** Whether someone holds a seat at a table, or has one waiting for them. */
  const holdsSeat = (room: Room, id: string) => room.table.seats.some(s => s.occupant === id || (isFree(s) && s.reservedFor === id))

  return {
    attach(server) { server.on('upgrade', onUpgrade) },
    close() {
      closed = true
      clock.clearTimeout(pingTimer)
      clock.clearTimeout(sweepTimer)
      for (const room of rooms.values()) {
        clock.clearTimeout(room.hostTimer)
        cancelBot(room)
        for (const timer of room.grace.values()) clock.clearTimeout(timer)
        for (const c of room.connections.values()) c.ws.terminate()
      }
      wss.close()
    },
    create() {
      if (rooms.size >= MAX_TABLES) {
        log('limited', { request: 'table-create', why: 'max tables' })
        return null
      }
      let code
      do code = randomCode(TABLE_CODE_ALPHABET, TABLE_CODE_LENGTH)
      while (rooms.has(code))
      const table = newTable(code, clock.now())
      saveTable(db, table)
      addRoom(table)
      return code
    },
    seatedAt: id => [...rooms.values()].filter(r => holdsSeat(r, id)).map(r => ({ code: r.table.code, phase: r.table.phase })),
    sharesTable: (a, b) => a === b || [...rooms.values()].some(r => isAt(r, a) && isAt(r, b)),
    refreshPlayer(id) {
      for (const room of rooms.values()) if (isAt(room, id)) broadcast(room)
    },
    signOut(id, exceptToken) {
      for (const room of rooms.values()) {
        const c = room.connections.get(id)
        if (c && c.token !== exceptToken) c.ws.close(CLOSE.noProfile)
      }
    },
  }
}
