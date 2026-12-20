/**
 * @file What the table tells you and asks you: the message strip, the box for choices, and the Deal button.
 */

import type { Card } from '../../shared/cards.ts'
import { partnerOf } from '../../shared/hand.ts'
import type { ClientCommand, TableView } from '../../shared/protocol.ts'
import { ConfirmButton } from '../ui.tsx'
import { cardName } from './cardName.ts'

/** Sends a command to the server. */
type Send = (cmd: ClientCommand) => void

/** Whether this person may deal the next hand: the next dealer, or the host. */
const canDeal = ({ hand, phase, nextDealer, you }: TableView) =>
  !hand && phase === 'playing' && nextDealer !== null && (you.seat === nextDealer || you.isHost)

/** One short message: what is happening, or who everyone is waiting for. Always there, so nothing moves when it changes. */
export function Strip({ view }: { view: TableView }) {
  return <p className="strip" role="status">{[view.hand?.phase === 'trading' ? '' : watchingNote(view), tradeNote(view), statusOf(view)].filter(Boolean).join(' ')}</p>
}

/** Whose cards a spectator is watching. */
function watchingNote({ you, seats }: TableView): string {
  if (you.seat !== null || you.watching === null) return ''
  return you.watching === 'all' ? 'Watching all hands.' : `Watching ${seats[you.watching]!.player?.name ?? 'the open seat'}’s hand.`
}

/** The card a player got in a trade, shown until the first trick is finished. */
function tradeNote({ hand, lastTrick, missing }: TableView): string {
  return hand?.received && !lastTrick && missing.length === 0 ? `You got the ${cardName(hand.received)}.` : ''
}

/** Who a trade is waiting for, from this person's point of view. */
function tradingStatus({ hand, you, seats }: TableView): string {
  const { choosing } = hand!
  if (you.seat !== null) {
    const partner = partnerOf(you.seat)
    const name = seats[partner]!.player?.name ?? 'your partner'
    if (choosing.includes(you.seat)) return `Choose a card to trade with ${name}.`
    if (choosing.includes(partner)) return `Waiting for ${name} to choose a card.`
    if (hand!.received) return 'The other team is still trading.'
  }
  if (new Set(choosing.map(s => s % 2)).size === 2) return 'Both teams are trading a card.'
  const [first, second] = [choosing[0]! % 2, choosing[0]! % 2 + 2].map(s => seats[s]!.player?.name ?? 'a player')
  return `${first} and ${second} are trading a card.`
}

/** What the game is waiting for. Empty when a box or notice already says it. */
function statusOf(view: TableView): string {
  const { hand, you, seats } = view
  /** The name of whoever is in a seat. */
  const nameOf = (seat: number) => seats[seat]!.player?.name ?? 'a player'
  if (view.phase !== 'playing' || view.missing.length > 0) return ''
  if (!hand) {
    if (view.nextDealer === null || canDeal(view)) return ''
    // The host deals for a bot, so that there is time to read the summary.
    const dealer = seats[view.nextDealer]!.player?.bot ? seats.findIndex(s => s.isHost) : view.nextDealer
    return `Waiting for ${dealer === -1 ? 'the host' : nameOf(dealer)} to deal.`
  }
  if (hand.phase === 'trading') return tradingStatus(view)
  if (hand.mustChoose) return 'Your cards are face down.'
  if (hand.maxBid !== null) return ''
  if (hand.phase === 'playing' && hand.turn === you.seat) return 'Your turn. Choose a card to play.'
  if (hand.blindCommitted && seats[you.seat!]!.bid === null) return "You're going blind nil. It will be announced on your turn."
  return `Waiting for ${nameOf(hand.turn)} to ${hand.phase === 'bidding' ? 'bid' : 'play'}.`
}

/** What the box and the Deal button need. */
interface ActionProps {
  view: TableView
  send: Send
  /** True just after an action, when taps are ignored. */
  busy: boolean
}

/** The yellow box for choices. It floats just above your hand. */
export function ActionBox({ view: { hand, settings, you }, send, busy, picked }: ActionProps & {
  /** The card tapped so far, while choosing one to trade. */
  picked: Card | null
}) {
  if (!hand) return null
  /** Sends an action in this hand. */
  const act = (action: Extract<ClientCommand, { t: 'act' }>['action']) => send({ t: 'act', handId: hand.handId, action })
  if (hand.mustChoose) {
    const value = settings.blindNilValue
    return (
      <div className="prompt">
        <div className="actions">
          <button type="button" disabled={busy} onClick={() => act({ type: 'look' })}>Look at my cards</button>
          <ConfirmButton disabled={busy} label={`Go blind nil (±${value})`} question="Go blind nil?"
            detail={`You bid 0 without seeing your cards. Take no tricks to win ${value} points; take any and you lose ${value}. You can't change your mind.`}
            confirm="Yes, go blind nil" onConfirm={() => act({ type: 'blind' })} />
        </div>
      </div>
    )
  }
  if (you.seat !== null && hand.choosing.includes(you.seat)) {
    return (
      <div className="prompt">
        <button type="button" className="primary" disabled={busy || !picked} onClick={() => act({ type: 'trade', card: picked! })}>Trade this card</button>
      </div>
    )
  }
  if (hand.maxBid === null) return null
  return (
    <div className="prompt">
      <p>What's your bid?</p>
      <div className="bids">
        {Array.from({ length: hand.maxBid + 1 }, (_, n) => (
          <button key={n} type="button" aria-label={`Bid ${n}`} disabled={busy} onClick={() => act({ type: 'bid', tricks: n })}>{n}</button>
        ))}
      </div>
    </div>
  )
}

/** Shown under the summary of the last hand to anyone who may deal the next one. */
export function DealButton({ view, send, busy }: ActionProps) {
  if (!canDeal(view)) return null
  return <button type="button" className="primary deal" disabled={busy} onClick={() => send({ t: 'deal', handNumber: view.handNumber })}>Deal</button>
}
