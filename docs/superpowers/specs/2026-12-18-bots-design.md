# Optional Bots: Design

Date: 2026-12-18
Status: approved 2026-12-18

Items marked **[call]** are details filled in while writing this, and were approved with it. Everything else was requested or agreed in conversation.

## Intent

A game should not need exactly four free people. Bots fill empty seats, keep a game going when someone leaves, and allow practice alone. They are always optional: a table without bots works exactly as it does today.

**Goals**
- The host can add a bot to any empty seat and choose its strength.
- A game can continue when someone leaves.
- Bots are sensible partners at the default strength.
- Automated games can test the rules, the server and the bots themselves.

**Non-goals**
- Expert play, or bots that learn
- Bots that chat, go blind nil, or explain their moves
- Tables of only bots on the site (automated tests can run them)

**It has failed if**
- A bot uses cards it should not know.
- A bot stops a hand from continuing.
- A disconnected person loses their seat for good because a bot filled in.

## What people see

### Lobby

```
        [robot face]
        Chip   Bot
   [Easy | Medium | Hard]
         [Remove]
 (Ann)               [Sit here]
  host               [Add bot]
         (Cat)
```

1. Each empty seat has an **Add bot** button, shown only to the host. New bots are Medium. **[call]**
2. The host can change each bot's strength separately, or remove it. Everyone sees the strength.
3. Anyone can sit in a bot's seat, which replaces the bot. **[call]**
4. The first person to sit is still the host, so a game always starts with at least one person seated.
5. Bots use the existing robot face, a short name (Chip, Dot, Gizmo or Rusty) and a "Bot" label. **[call]**

### During a game

1. When a seat is open or its player is disconnected, the pause screen gives the host **Let a bot play** with a choice of strength. The bot continues with the same cards, bid, tricks and turn.
2. A disconnected player whose seat went to a bot gets it back automatically on return, even mid-hand. **[call]**
3. Anyone else watching can press **Take over from Chip**, under the existing rule: mid-hand, they must have seen no other hand. This is offered before any option to view cards.
4. The host can change a bot's strength from the table menu at any time. It applies from its next decision. **[call]**
5. Bots take about 1 second per action, and about 2 seconds to lead after a finished trick, so people can follow. **[call]**
6. When a bot is the dealer, the host presses Deal. This leaves time to read the hand summary. **[call]**
7. Bots stay in their seats for a rematch or a return to the lobby. **[call]**

### Hosting

- A bot is never the host.
- If the last seated person gives up their seat during a hand, the hand is cancelled, as already happens when all four leave. Otherwise spectators who had seen cards could be stuck. **[call]**
- If every seated person disconnects, the game pauses. Bots do not play on alone.

### Statistics

Once a bot holds a seat during a game, nothing more from that game counts, even if a person later replaces it. Hands finished before the bot joined still count. The table menu says "Statistics are off for this game". Bots have no statistics page. **[call]** for the mid-game details.

## Strength

| | Easy | Medium (default) | Hard |
|---|---|---|---|
| Bidding | Counts high cards and long spades | Also short suits, its position and partner's bid | Also the score, bags and how close the game is to ending |
| Nil | Never bids it | Bids it with a safe hand | Also weighs the score and partner's bid |
| Play | Wins cheaply until its own bid is made, then plays low | Works with partner, protects partner's nil, attacks opponents' nils, avoids bags | Also remembers every card played and who has run out of a suit |

Easy is weaker because it considers less, not because it makes random blunders. **[call]** Hard should be a good casual player, not an expert.

The levels must differ in practice. Over at least 1,000 automated games with default settings, a pair at each level must win at least 60% against a pair at the level below. Each set of deals is played twice with the pairs swapped, so luck of the cards cancels out. **[call]** If Hard cannot reach that, report it and decide with the user whether to accept the result or try simulation.

## Approaches

1. **Written rules, with each level considering more. Chosen.** Fast, repeatable, easy to test, and light on the VM. Its ceiling is a good casual player, and the rules need tuning.
2. **Simulation.** Deal the unseen cards many ways, play each out, and choose the best average. Strength would be the number of simulations. It can play better, but uses far more of a small VM's processor, is harder to test, and makes strange mistakes at low settings. It also needs approach 1's rules to play out the hands.
3. **An AI model service.** Little strategy code, but slow, costs money per move and sends games to an outside service. This breaks the "everything must be free" requirement.

Approach 1 does not rule out adding simulation to Hard later.

## How

### Deciding

- A new `src/server/bot.ts` has one function that takes what the bot may know and its level, and returns an action. It has no access to storage, the network or the full table.
- Its input is built from `viewFor` for the bot's own seat, plus the finished tricks of this hand. Those tricks are public, but the game currently keeps only the last one, so the hand must start recording them. They are not sent to browsers.
- The same input always gives the same action.
- If the function fails or returns an illegal move, the server logs it and plays a simple legal one: the lowest legal card, or a bid of 1 (or the highest bid allowed, if that is 0). **[call]**

### Seats and commands

- A seat can hold a bot, recorded with its ID, name and level. `reservedFor` keeps working underneath it, so a returning player can be recognised.
- One new host-only command adds a bot to a seat or changes its level. It is refused for a connected person's seat. Removing a bot is allowed only in the lobby.
- Bots act through `applyCommand` like everyone else, so every existing check applies.

### Places that currently assume a person

| Place | Change |
|---|---|
| Connected players | Seated bots always count as connected |
| Choosing a host | Skip bots everywhere, including when a host stands up |
| Claiming, returning, home-screen table list | Treat a bot's seat as available, and as still reserved where it is |
| Cancelling when every seat is empty | Cancel when no *people* are seated |
| Names and faces | Bots have no profile, so take theirs from the seat |
| Statistics | Skip the game once a bot has played. Saving a result for a bot would fail, because it has no profile, and block the hand. |

### Timing and restarts

- Each table has at most one pending bot action. It is set after every change, and checks the current state again before acting.
- Nothing is pending while the game is paused. Bots carry on once everyone is back, including after a server restart.
- If a bot's action cannot be saved, it is tried again after a few seconds.

### Existing data

No database upgrade is needed, because tables are stored as JSON. Tables saved before this version have none of the new fields and must still load. If an update has to be undone, the previous version will show a bot's seat as a disconnected player, which the host can open.

## Testing

### Automated play testing

1. **Rules simulation.** A command plays thousands of bot games without a browser, across varied settings. It fails on an illegal move, a fallback move, a hand that stops, or totals that don't add up, and prints the seed to replay it.
2. **Strength.** The same command compares levels as described above, and reports win rate, contracts made, nils made and bags.
3. **Fairness.** Rearranging the cards a bot cannot see must never change its decision.
4. **Whole site.** Browser tests play full games with one person and three bots on the real server, including a disconnect with a bot filling in, the player's return, a takeover by a spectator, and a restart mid-hand. Bot delays are shortened in test mode only.
5. **Exploratory.** Claude plays games in a browser and looks at each stage, checking for confusing prompts, poor pacing and layout faults.

This cannot show whether the game is fun, whether a bot feels like a good partner, or how it behaves on real phones. Bots also share the rules code, so a misunderstood rule would look correct to them. The existing worked scoring examples cover part of that gap.

### Unit tests

Hosting, claiming, returning, pausing, statistics and old saved tables each get tests with bots seated. Each strategy rule gets a small example hand. A bot decision should take under 10 ms on the development PC. **[call]**

## Left to the builder

Exact bidding weights and strategy rules, tuned using the simulation; the layout of the strength control; and the shape of the stored data.
