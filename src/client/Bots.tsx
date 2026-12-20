/**
 * @file Small controls for bots, used in the lobby, the table's menu and the pause notice.
 */

import { useState } from 'react'
import type { Seat } from '../shared/hand.ts'
import type { BotLevel, ClientCommand } from '../shared/protocol.ts'
import { BOT_LEVELS } from '../shared/protocol.ts'

/** Names of the levels, as people see them. */
const LEVEL_NAMES: Record<BotLevel, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' }
/** The level a new bot starts at. */
export const NEW_BOT_LEVEL: BotLevel = 'medium'

/** A bot's level as plain text, for people who can't change it. */
export const BotLabel = ({ level }: { level: BotLevel }) => <span className="bot-label">{`Bot, ${LEVEL_NAMES[level]}`}</span>

/**
 * A drop-down for a bot's level.
 *
 * @param name The bot's name, for screen readers.
 */
export function LevelSelect({ name, value, onChange }: { name: string; value: BotLevel; onChange: (level: BotLevel) => void }) {
  return (
    <select className="level" aria-label={`${name}'s strength`} value={value} onChange={e => onChange(e.target.value as BotLevel)}>
      {BOT_LEVELS.map(level => <option key={level} value={level}>{LEVEL_NAMES[level]}</option>)}
    </select>
  )
}

/** Lets the host have a bot play a seat whose player is missing. */
export function AddBot({ seat, send }: { seat: Seat; send: (cmd: ClientCommand) => void }) {
  const [level, setLevel] = useState(NEW_BOT_LEVEL)
  return (
    <div className="actions">
      <LevelSelect name="New bot" value={level} onChange={setLevel} />
      <button type="button" onClick={() => send({ t: 'bot', seat, level })}>Let a bot play</button>
    </div>
  )
}
