/**
 * @file Plays whole games between bots, checking the rules at every step.
 *
 * Used by `run.ts` and, for a few games, by the unit tests.
 */

import { performance } from 'node:perf_hooks'
import type { HandSummary } from '../../src/shared/game.ts'
import type { Team } from '../../src/shared/hand.ts'
import { SEATS } from '../../src/shared/hand.ts'
import type { BotLevel, TableCommand } from '../../src/shared/protocol.ts'
import { BOT_LEVELS } from '../../src/shared/protocol.ts'
import type { Settings } from '../../src/shared/settings.ts'
import { decide } from '../../src/server/bot.ts'
import { botAction, botToAct } from '../../src/server/botTurn.ts'
import { botTable, runBots } from '../server/botHelpers.ts'
import { seeded } from '../server/playthrough.ts'

/** How one game went. */
export interface GameResult {
  /** Null if nobody had won after `maxHands`. */
  winner: Team | null
  scores: [number, number]
  hands: HandSummary[]
  decisionMs: { mean: number; max: number }
}

/** 4 looks, 4 bids, 4 trades and 52 plays. */
const ACTIONS_PER_HAND = 64

/** Plays one game between four bots, and throws if anything breaks a rule. Deals depend only on the seed and hand. */
export function simulateGame({ seed, levels, settings = {}, maxHands = 200, choose = decide, someGoBlind = false }: {
  seed: number; levels: readonly BotLevel[]; settings?: Partial<Settings>; maxHands?: number; choose?: typeof decide
  /** Bots never go blind nil themselves. This makes random seats do so, to test trading. */
  someGoBlind?: boolean
}): GameResult {
  let table = botTable(levels, settings)
  let decisions = 0
  let total = 0
  let max = 0
  /** Stops with a message that says how to repeat this game. */
  const fail = (why: string): never => {
    throw new Error(`${why} (seed ${seed}, hand ${(table.game?.handNumber ?? 0) + 1}, levels ${levels.join(' ')})`)
  }
  /** Runs one command. Being refused counts as a broken rule. */
  const step = (playerId: string, cmd: TableCommand) => {
    const random = seeded(seed * 1000 + (table.game?.handNumber ?? 0))
    try {
      table = runBots(table, playerId, cmd, random)
    } catch (error) {
      fail(`Refused ${JSON.stringify(cmd)}: ${(error as Error).message}`)
    }
  }

  step('sim', { t: 'start' })
  while (table.phase === 'playing' && table.game!.handNumber < maxHands) {
    const { handNumber } = table.game!
    if (!table.game!.hand) step('sim', { t: 'deal', handNumber })
    if (someGoBlind) {
      const random = seeded(seed * 1000 + handNumber + 1)
      const { handId, game } = table
      for (const s of SEATS) {
        if (game!.hand!.blindEligible[s] && random(3) === 0) step(table.seats[s]!.occupant!, { t: 'act', handId: handId!, action: { type: 'blind' } })
      }
    }
    for (let actions = 0; table.game!.hand; actions++) {
      if (actions === ACTIONS_PER_HAND) fail('The hand did not end')
      const seat = botToAct(table) ?? fail('Nobody can act')
      const before = performance.now()
      const { action, fellBack } = botAction(table, seat, choose)
      const took = performance.now() - before
      total += took
      max = Math.max(max, took)
      decisions++
      if (fellBack) fail(`Seat ${seat}'s strategy failed: ${fellBack}`)
      step(table.seats[seat]!.occupant!, { t: 'act', handId: table.handId!, action })
    }
    const tricks = table.game!.history.at(-1)!.tricksTaken.reduce((a, b) => a + b, 0)
    if (tricks !== 13) fail(`${tricks} tricks were taken`)
  }

  const { history, scores, winner } = table.game!
  for (const team of [0, 1] as const) {
    const sum = history.reduce((s, h) => s + h.teams[team].points, 0)
    if (sum !== scores[team]) fail(`Team ${team} has ${scores[team]} points, but its hands add up to ${sum}`)
  }
  return { winner, scores, hands: history, decisionMs: { mean: total / decisions, max } }
}

/** Any settings a host could choose. */
export function randomSettings(seed: number): Settings {
  const random = seeded(seed + 500_000)
  /** A number within limits, in steps. */
  const points = (min: number, max: number, step: number) => min + step * random((max - min) / step + 1)
  /** Yes or no, evenly. */
  const yes = () => random(2) === 1
  return {
    target: points(100, 1000, 50),
    floor: yes() ? points(-1000, -100, 50) : null,
    bagLimit: random(4) === 0 ? null : points(1, 20, 1),
    bagPenalty: points(10, 500, 10),
    nilValue: points(0, 500, 10),
    failedNilCounts: yes(),
    teamBidCap: yes(),
    blindNil: yes(),
    blindNilValue: points(0, 1000, 10),
    blindNilDeficit: yes() ? null : yes() ? 100 : 200,
    spectatorView: yes() ? 'one' : 'all',
    blindNilTrade: yes(),
  }
}

/** A random level for each seat. */
export function mixedLevels(seed: number): BotLevel[] {
  const random = seeded(seed + 900_000)
  return SEATS.map(() => BOT_LEVELS[random(BOT_LEVELS.length)]!)
}
