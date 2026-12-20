/**
 * Plays many games between bots.
 *   npm run simulate -- --games 1000 --a hard --b medium --seed 1   compares two levels
 *   npm run simulate -- --games 5000 --mixed                        looks for broken rules
 */
import { parseArgs } from 'node:util'
import type { Team } from '../../src/shared/hand.ts'
import { teamOf } from '../../src/shared/hand.ts'
import type { BotLevel } from '../../src/shared/protocol.ts'
import { BOT_LEVELS } from '../../src/shared/protocol.ts'
import type { GameResult } from './simulate.ts'
import { mixedLevels, randomSettings, simulateGame } from './simulate.ts'

const { values } = parseArgs({
  options: {
    games: { type: 'string', default: '1000' }, seed: { type: 'string', default: '1' },
    a: { type: 'string', default: 'hard' }, b: { type: 'string', default: 'medium' },
    mixed: { type: 'boolean', default: false },
  },
})
const games = Number(values.games)
/** Some random settings can never produce a winner. */
const MIXED_MAX_HANDS = 60
const firstSeed = Number(values.seed)
/** A level by name. */
const level = (name: string): BotLevel => {
  const found = BOT_LEVELS.find(l => l === name)
  if (!found) throw new Error(`Unknown level "${name}". Use ${BOT_LEVELS.join(', ')}.`)
  return found
}
/** A percentage, or "none" when there is nothing to count. */
const percent = (part: number, whole: number) => (whole === 0 ? 'none' : `${((100 * part) / whole).toFixed(1)}%`)

let decisionTotal = 0
let slowest = 0
/** Adds a game's thinking time to the totals. */
function timed(result: GameResult): GameResult {
  decisionTotal += result.decisionMs.mean
  slowest = Math.max(slowest, result.decisionMs.max)
  return result
}

/** Adds up one side's results over many games. */
class Tally {
  wins = 0; hands = 0; contracts = 0; made = 0; nils = 0; nilsMade = 0; bags = 0
  add({ winner, hands }: GameResult, team: Team) {
    if (winner === team) this.wins++
    for (const { teams } of hands) {
      const r = teams[team]
      this.hands++
      this.bags += r.bags
      if (r.contractMade !== null) this.contracts++
      if (r.contractMade) this.made++
      this.nils += r.nils.length
      this.nilsMade += r.nils.filter(n => n.made).length
    }
  }
  print(name: string) {
    console.log(`${name.padEnd(7)} won ${percent(this.wins, games)}, contracts made ${percent(this.made, this.contracts)}, ` +
      `nils ${this.nils} (made ${percent(this.nilsMade, this.nils)}), bags per hand ${(this.bags / this.hands).toFixed(2)}`)
  }
}

if (values.mixed) {
  let unfinished = 0
  let hands = 0
  for (let seed = firstSeed; seed < firstSeed + games; seed++) {
    const result = timed(simulateGame({ seed, levels: mixedLevels(seed), settings: randomSettings(seed), maxHands: MIXED_MAX_HANDS, someGoBlind: true }))
    hands += result.hands.length
    if (result.winner === null) unfinished++
  }
  console.log(`${games} games, ${hands} hands, no rule broken. ${unfinished} had no winner after ${MIXED_MAX_HANDS} hands.`)
} else {
  const a = level(values.a)
  const b = level(values.b)
  const tallies = [new Tally(), new Tally()] as const
  for (let i = 0; i < games; i++) {
    // Each deal is played twice with the pairs swapped, so the luck of the cards cancels out.
    const teamOfA: Team = i % 2 === 0 ? 0 : 1
    const seed = firstSeed + Math.floor(i / 2)
    const result = timed(simulateGame({ seed, levels: [0, 1, 2, 3].map(s => (teamOf(s as 0) === teamOfA ? a : b)) }))
    if (result.winner === null) throw new Error(`No winner after 200 hands (seed ${seed})`)
    tallies[0].add(result, teamOfA)
    tallies[1].add(result, teamOfA === 0 ? 1 : 0)
  }
  tallies[0].print(a)
  tallies[1].print(b)
}
console.log(`Decisions took ${(decisionTotal / games).toFixed(3)} ms on average, ${slowest.toFixed(1)} ms at most.`)
