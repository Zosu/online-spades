/**
 * @file One player at the table: their face, bid, cards and speech bubble.
 */

import type { Bid, Seat as SeatNumber } from '../../shared/hand.ts'
import type { TableView } from '../../shared/protocol.ts'
import { Avatar } from '../art/avatars.tsx'
import { Bubble } from './Bubble.tsx'
import { SmallHand, SuitHand } from './Hand.tsx'
import type { Place } from './layout.ts'

/** What a player says when they bid. */
const bidSpeech = (bid: Bid) => (bid.blind ? 'Blind nil!' : bid.tricks === 0 ? 'Nil' : `I bid ${bid.tricks}`)

/**
 * Draws one seat.
 *
 * @param place Where on the screen this seat is.
 * @param onSit Takes the seat, for a spectator who may.
 */
export function Seat({ view, seat, place, bubble, onOpen, onSit }: {
  view: TableView; seat: SeatNumber; place: Place
  /** A message from this player, shown instead of their bid. */
  bubble: string | null
  onOpen?: (playerId: string) => void
  onSit?: () => void
}) {
  const { hand } = view
  const { player, connected, bid, tricks, cardCount, claim } = view.seats[seat]!
  const allHands = view.you.watching === 'all'
  // When watching every hand, a bid in a bubble would cover cards. It is beside the player too.
  const bidsShowing = !allHands && hand !== null && hand.trick.plays.length === 0 && view.lastTrick === null
  const speech = bubble ?? (bid && bidsShowing ? bidSpeech(bid) : null)
  const cards = hand?.hands[seat] ?? null
  const face = (
    <>
      <span className={connected ? 'face' : 'face away'}>{player && <Avatar face={player.face} dealer={(hand?.dealer ?? view.nextDealer) === seat} />}{player?.bot && <span className="bot-tag">Bot</span>}</span>
      <span className="name">{player?.name ?? 'Open seat'}</span>
    </>
  )
  return (
    <div className={`seat at-${place}`} role="group" aria-label={player?.name ?? `Open seat ${seat + 1}`} data-turn={hand?.phase === 'trading' ? hand.choosing.includes(seat) : hand?.turn === seat}>
      <div className="who">
        {player && !player.bot && onOpen
          ? <button type="button" className="person" title={`${player.name}'s statistics`} onClick={() => onOpen(player.id)}>{face}</button>
          : <div className="person">{face}</div>}
        <p className="tally">{bid && <span>{`${tricks}/${bid.tricks}`}</span>}{bid?.blind && <span className="blind">Blind</span>}</p>
      </div>
      {place !== 'bottom' && (cards && allHands && place !== 'top' ? <SuitHand cards={cards} /> : <SmallHand cards={cards} count={cardCount} />)}
      {hand?.choosing.includes(seat) && <span className="unseen">choosing a card</span>}
      {onSit && claim === null && (
        <button type="button" className="primary sit" aria-label={player ? `Sit here instead of ${player.name}` : undefined} onClick={onSit}>Sit here</button>
      )}
      {claim === 'seen-other-cards' && <p className="sit later">Free after this hand</p>}
      <Bubble text={speech} className="bubble" />
    </div>
  )
}
