/**
 * @file The text of the rules, shared by the rules page and the table's menu.
 *
 * When a rule or a default setting changes, update the words here too.
 */

/** The rules in plain language. Values that can change are in the table's settings. */
export function RulesText() {
  return (
    <div className="rules">
      <h3>The basics</h3>
      <p>Four people play in two teams, with partners sitting opposite. Everyone gets 13 cards. Aces are high, and spades beat every other suit.</p>
      <h3>Bidding</h3>
      <p>Starting left of the dealer, each player says how many tricks they expect to take. Your team needs to take at least both bids added together. Partners can normally bid at most 13 between them.</p>
      <h3>Nil and blind nil</h3>
      <p>A bid of 0 is nil: you are promising to take no tricks at all. Blind nil is the same promise made before seeing your cards, for more points. If you look at your cards, you can no longer go blind nil that hand. Normally only a team trailing by 200 or more can go blind nil, but the host can make it 100, or allow it for anyone.</p>
      <p>After a blind nil, that player and their partner each choose a card, then swap them. Neither sees the other’s choice first. The host can turn this off.</p>
      <h3>Playing</h3>
      <p>The player left of the dealer leads first, with any card except a spade. Follow the suit that was led if you can; otherwise play anything. The highest spade wins the trick, or the highest card of the suit led if there are no spades. The winner leads next.</p>
      <p>Spades can’t be led until one has been played on another suit, unless you have nothing else.</p>
      <h3>Scoring</h3>
      <ul>
        <li>Make your team’s bid: 10 points for each trick bid.</li>
        <li>Miss it: lose 10 points for each trick bid.</li>
        <li>Each extra trick is a bag, worth 1 point. Every 10 bags normally costs 100 points.</li>
        <li>Nil normally wins or loses 100, and blind nil 200, separately from your partner’s bid.</li>
        <li>Tricks taken by a failed nil normally count as bags, and don’t help your partner.</li>
      </ul>
      <p>The first team to the winning score, normally 500, wins. If both get there together, the higher score wins. If they are level, another hand is played.</p>
      <h3>Watching and swapping</h3>
      <p>Anyone with the code can watch. During a hand, you can take over an open seat only if you haven’t seen any other player’s cards. Between hands, anyone can.</p>
      <h3>Bots</h3>
      <p>The host can have bots play in empty seats, or for someone who has left, and choose how strong they are. Once a bot has played in a game, the rest of that game doesn’t count in anyone’s statistics.</p>
    </div>
  )
}
