# Spades Online: Project Requirements

Date: 2026-12-18
Status: approved 2026-12-18

Items marked **[call]** are details filled in while writing this document, and were approved with it. Everything else was either requested or shown as a proposal during the requirements conversation.

## 1. Intent

A private, self-hosted, four-player Spades site for a group of friends. It should look and play much like the Spades game on cardgames.io, and add what that version lacks: choosing your seat, rejoining after a disconnect, spectators, handing a seat to someone else, and blind nil.

### Goals

- Four people can go from opening a link to playing in the seats they want without creating accounts.
- A dropped connection, locked phone, dead battery or server restart never costs anyone their seat or the table its game.
- People can watch a game without a screen share, and can take over a seat fairly.
- Rules default to cardgames.io's, and each game can change them.
- Optional bots can fill seats, so a game doesn't need four free people. (Added 2026-12-18. The [bots design](2026-12-18-bots-design.md) has the full rules and takes precedence where bots are involved.)
- It works well on desktop and phones, and can be installed to a phone's home screen.

### Non-goals

- Expert-level bots, or tables of only bots
- Public matchmaking, a public list of tables, or ranked play
- Free-text or voice chat
- Usernames, passwords or email addresses
- Sound effects (the reference recording is silent) **[call]**
- Push notifications and offline play **[call]**
- Other card games, or Spades variants with jokers, card passing (apart from the blind nil trade in section 7) or other than four players

### It has failed if

- Someone loses their seat or the game's progress because their connection dropped.
- Anyone can see cards they should not, including through browser developer tools.
- A hand gets stuck with no way for the people present to continue.

## 2. Terms

- **Table**: a room with a code. It holds people, settings and at most one current game.
- **Seat**: one of four fixed positions. Opposite seats are partners. Score, bid, cards and tricks belong to the seat or team, not the person.
- **Game**: hands played until a team wins. **Hand**: one deal of 13 tricks.
- **Profile**: a person's name, avatar, statistics and player code.
- **Spectator**: anyone at the table without a seat.
- **Open seat**: a seat with no one assigned. A disconnected player's seat is *not* open until the host opens it.

## 3. Profiles and player codes

1. On first visit, a person enters a name (1 to 16 characters) and picks an avatar, or chooses "I have a player code".
2. The device remembers the profile. Names need not be unique.
3. Each profile has a private player code of 8 characters, omitting look-alikes such as 0/O and 1/I. **[call]** It is visible only to its owner, on their profile screen.
4. Entering the code on another device brings over the name, avatar, statistics and any seats held.
5. The owner can replace the code, which signs out their other devices. **[call]**
6. A lost code cannot be recovered unless a device still has the profile. The profile screen says so.
7. A profile is controlled from one device at a time. The newest takes over and the older one shows "You're playing on another device" with a button to take back control. **[call]**
8. Wrong-code attempts are rate limited.

On iPhone, the home-screen app does not share saved data with Safari, so its first launch must make "I have a player code" prominent. Links also open in Safari, so joining by typing a table code must be easy in the app.

## 4. Tables, seats and the host

### Creating and joining

1. Anyone with a profile can create a table and gets a 5-letter code and a shareable link.
2. Tables are unlisted. Anyone with the code can join.
3. Everyone arrives as a spectator, except a person who already holds a seat there, who returns straight to it.
4. The home screen lists tables where the person holds a seat, for quick return. **[call]**
5. A table accepts up to 20 spectators. **[call]**

### Lobby

1. Anyone can sit in an empty seat, move to another empty seat, or stand up. One person can hold only one seat per table.
2. The first person to sit is the host, and stays host if they move seats.
3. If the host stands up or gives up their seat, hosting passes to the next connected seated player clockwise. If nobody is seated, the next person to sit becomes host.
4. The host chooses the settings. Everyone can see them.
5. The host can start when all four seats are filled and connected. A bot always counts as connected.
6. The host can add a bot to an empty seat, set its strength, or remove it. Anyone can sit in a bot's seat. A bot is never host.

### Host powers

- Change settings before the first deal
- Start the game, offer a rematch, or return to the lobby after a game
- Open a *disconnected* player's seat (never a connected player's), or have a bot play it
- Cancel the current hand and redeal while the game is paused (section 6)
- End the game early, after a confirmation **[call]**

## 5. Game settings

Settings lock at the first deal and stay visible during play. They unlock when the table returns to the lobby.

| Setting | Default | Allowed |
|---|---|---|
| Winning score | 500 | 100 to 1000, in steps of 50 |
| Losing score | none | none, or -100 to -1000 in steps of 50 |
| Bags per penalty | 10 | 1 to 20, or penalty off |
| Bag penalty | 100 | 10 to 500, in steps of 10 |
| Nil value | 100 | 0 to 500, in steps of 10 |
| Failed nil's tricks | bags only | bags only, or also count towards partner's bid |
| Team bid limit | 13 combined | 13 combined, or no limit |
| Blind nil | on | on or off |
| Blind nil value | 200 | 0 to 1000, in steps of 10 |
| Who can go blind nil | a team trailing by 200 or more | anyone, or only a team trailing by at least 100 or 200 |
| Blind nil card trade | on | on or off |
| Spectators see | one player's hand | one player's hand, or all four hands |

The exact ranges are **[call]**. cardgames.io has no blind nil and no spectators, so those defaults are ours.

## 6. Disconnects, pausing and changing players

### Pausing

1. The server detects lost connections. After a 5-second grace period the game pauses for everyone and names who is missing. **[call]** This avoids a pause for every brief signal drop.
2. The game is paused whenever any seat is disconnected or open. Nobody can bid, play or deal while it is paused.
3. The game resumes by itself when all four seats are filled and connected.
4. There is no turn timer and no automatic removal.

### Returning

1. Reopening the site on the same device, re-entering the table code, or using the player code elsewhere returns the player to the same seat, cards and point in the hand.
2. If the host opened their seat but nobody has claimed it, or a bot is playing it, returning gives it back. If it was claimed, they join as a spectator.

### When the host disconnects

1. After 30 seconds, hosting passes to the next connected seated player clockwise.
2. The original host gets hosting back on return if they still hold their seat.
3. If no seated player is connected, hosting passes to the first one to return, under the same rule.

### Giving up and taking over a seat

1. A player can give up their seat at any time, after a confirmation. The seat becomes open.
2. The first eligible person to claim an open seat gets it, with its cards, bid, tricks and turn. Scores stay with the team.
3. During a hand, a person is eligible only if they have seen **no hand other than that seat's** during this hand. This includes cards they saw while playing in another seat.
4. Between hands, everyone is eligible.
5. Anyone joining mid-hand sees the table only. If a seat is open they are offered it *before* any option to view hands. **[call]**
6. The claim button explains why when a person is not eligible.
7. Eligibility is tracked per profile. Deliberately using a second profile to get round it is accepted as a risk among friends.

### Avoiding a stuck hand [call]

If nobody eligible can take an open seat, waiting for the next deal would never end. While the game is paused, the host can therefore cancel the hand. No score or statistics are recorded for it, everyone becomes eligible to claim open seats, and the same dealer redeals once all four seats are filled.

If every player gives up their seat during a hand, there is no host left to do this, so the hand is cancelled automatically. The same happens if only bots are left.

## 7. Rules of play

### Deal

1. Standard 52 cards, ace high, 13 each. The server shuffles using a cryptographically secure random source.
2. The first dealer of each game is random. The deal then moves clockwise.
3. The host's Start button deals the first hand. Later hands are dealt when the dealer presses Deal; the host can press it too. **[call]**

### Looking at cards and blind nil

1. Cards arrive face down, and turn over in place when the player looks at them. If blind nil is available to a player, they choose **Look at my cards** or **Go blind nil**. They can choose as soon as the deal ends, without waiting for their turn.
2. Going blind nil asks for confirmation and cannot be undone. The bid is announced on the player's normal turn, and their cards turn over then. **[call]**
3. A player who looks cannot go blind nil that hand.
4. If blind nil is off, or the player is not eligible, their cards turn over immediately.
5. "Trailing by 100 or more" and "by 200 or more" compare team scores at the start of the hand.
6. The server does not send a hand to anyone, including spectators, until that player has looked.

### Bidding

1. Bidding starts at the dealer's left and goes clockwise, once round. Bids are public and final.
2. A bid is 0 to 13. A bid of 0 is nil.
3. With the 13 combined limit, the second partner can bid at most 13 minus their partner's bid. Nil is always allowed.
4. Both partners may bid nil or blind nil.

### Trading a card after a blind nil

Added 2026-12-18. The [table polish and trade design](2026-12-18-table-polish-and-trade-design.md) has the details.

1. After all four bids, a blind nil player and their partner each choose one card and confirm it. Neither sees the other's choice until both have confirmed. Then the cards swap.
2. Both teams can trade at once. The first card is led when every trade is finished.
3. Only the two partners ever know which cards moved. The log leaves them out.
4. The trade always happens unless the table's setting is off.

### Play

1. The player to the dealer's left leads first and cannot lead a spade unless they hold only spades.
2. Players must follow suit if they can. Otherwise they can play any card.
3. Spades cannot be led until a spade has been played on another suit, unless the leader holds only spades.
4. The highest spade wins the trick, or the highest card of the suit led if there are no spades. The winner leads next.
5. All 13 tricks are always played.

### Scoring

For each team after each hand:

- **Contract** = the sum of its non-nil bids.
- **Own tricks** = tricks taken by its non-nil bidders. **Nil tricks** = tricks taken by its failed nil and blind nil bidders.
- **Counted tricks** = own tricks, or own tricks plus nil tricks if the setting says they also count towards the partner's bid.

| Situation | Points |
|---|---|
| Counted tricks at least equal the contract | +10 × contract |
| Counted tricks fall short | -10 × contract |
| Each nil or blind nil made | + its value |
| Each nil or blind nil failed | - its value |
| Each bag | +1 |

**Bags**
- "Bags only": tricks above the contract, plus all nil tricks. Nil tricks are bags even when the contract fails.
- "Also count towards partner's bid": counted tricks above the contract, and none when the contract fails.

Bags accumulate across hands. Each time the count reaches the penalty number, the team loses the penalty and that many bags are removed from the count. Extra bags carry over. With the penalty off, bags still score +1.

**Worked examples, using the defaults**

| Bids | Tricks | Score | Bags |
|---|---|---|---|
| 4 and 3 | 9 together | 70 + 2 = 72 | 2 |
| 4 and 3 | 6 together | -70 | 0 |
| nil and 4 | nil takes 0, partner 5 | 100 + 40 + 1 = 141 | 1 |
| nil and 4 | nil takes 1, partner 4 | -100 + 40 + 1 = -59 | 1 |
| nil and 4 | nil takes 1, partner 3 | -100 - 40 + 1 = -139 | 1 |
| blind nil and 4 | nil takes 0, partner 4 | 200 + 40 = 240 | 0 |
| 4 and 3, with 9 bags already | 9 together | 72 - 100 = -28 | 1 carried |

### Ending the game

After scoring a hand, including penalties, the game ends if either team is at or above the winning score, or at or below the losing score. The higher score wins. If the scores are level, another hand is played.

## 8. Spectators

1. Spectators always see the table: bids, played cards, trick counts, scores, whose turn it is and who is connected.
2. **One player's hand:** a spectator can choose one player to watch. The choice locks for that hand, and can change between hands. Until they choose, they see the table only.
3. **All four hands:** a spectator sees all hands after pressing Watch hands. Until then they see the table only and remain eligible for an open seat. **[call]**
4. In both modes, a player's cards stay hidden until that player has looked.
5. Someone who gives up a seat mid-hand can keep watching only that seat in one-hand mode. **[call]**
6. Players can see the list of spectators and whom each is watching. **[call]**

## 9. Social features and extras

- **Messages:** emoji (the same 26 as cardgames.io) and preset phrases appear as a speech bubble at the sender's seat. Bubbles, bids included, appear at once and fade away. (Fade added 2026-12-19.) Spectators can send emoji only, shown beside the spectator list. Anyone can mute any person for themselves. Sending is rate limited.
- **Preset phrases:** the 27 on cardgames.io, then Hello! / Good luck! / Nice! / Sorry, partner! / Take your time. The list is in `src/shared/phrases.ts`. (Extended 2026-12-18.)
- **Faces:** people build their own from original parts, or pick a ready-made one. The dealer wears a dealer hat. See the [custom faces design](2026-12-18-custom-faces-design.md).
- **Rematch:** after a game, the host can start again with the same seats and settings, or return to the lobby.
- **Game speed:** a personal slow-to-fast slider for animations. It never delays other players.

### Statistics

| Statistic | Meaning |
|---|---|
| Games played, won, win rate | Finished games, credited to whoever holds the seat at the end |
| Contracts made | Share of hands where the team made its contract, credited to each non-nil bidder |
| Nil and blind nil | Attempts and successes, separately, credited to whoever made the bid |
| Average bags | The team's bags per hand, credited to whoever holds the seat at the end of the hand |
| Best and worst score | The team's final score in finished games |

Once a bot has played in a game, nothing more from that game counts. Cancelled hands count for nothing. If a game is ended early, its completed hands count but the game does not. People at the same table can view each other's statistics. **[call]**

## 10. Screens and look

The references in `References/` set the look: dark green table, white cards with large corner values, red patterned card backs, yellow prompts, speech-bubble bids and a small score table. The cardgames.io logo and faces must **not** be copied. Use original or openly licensed art. The court cards and suit shapes are the public-domain drawings that cardgames.io also uses, taken from their original source rather than from that site (added 2026-12-18, see `src/client/art/cards/LICENSE.md`).

**Table, on a phone**

```
[menu]     SPADES     [code]
          (Bill) 0/2
        [ card backs ]
(Mike)                 (Lisa)
 0/4      trick         0/3
 [backs]   area       [backs]
   +-----------------------+
   |   What's your bid?    |
   | 0 1 2 3 4 5 6 7 8 9.. |
   +-----------------------+
   [ your 13 cards, sorted ]
 [emoji]   (You)   Team Score Bags
```

**Blind nil choice**

```
   [ 13 face-down cards ]
 [Look at my cards] [Go blind nil +/-200]
```

- **Steady layout:** nothing moves because something else appears or disappears, at the table or in the lobby. Choices, such as the bid numbers, float just above your hand, and one line above your hand says what is happening. (Added 2026-12-18.)
- **Open seats:** a seat you can take has a Sit here button on the seat itself. (Added 2026-12-18.)
- **Viewpoint:** you are always at the bottom and your partner at the top. A spectator watching one player sees the table from that player's side.
- **Trick counts:** tricks taken and bid show beside each player, such as 0/4. Blind nil is marked distinctly.
- **Your hand:** sorted low to high in suit order hearts, spades, diamonds, clubs, as in the references. One tap or click plays a card. Cards that cannot be played are dimmed and do nothing.
- **Finished trick:** stays visible briefly, then travels to the winner. If you play again sooner, it leaves at once but still travels, while your new card appears.
- **Breaking spades:** a big spade appears and fades away within a second, as on cardgames.io. (Added 2026-12-18.)
- **Watching all four hands:** every card can be read, also on a phone. Side hands have a row for each suit and the top hand spreads out. (Added 2026-12-18.)
- **End of hand:** a summary shows each team's bids, tricks, bags, penalties and new score.
- **Other screens:** home (create, join, return to a table), lobby, settings, profile and statistics, rules, and end of game.

### Devices

- Current Chrome, Edge, Firefox and Safari on desktop; Safari on iOS 16.4 or later; current Chrome on Android. **[call]**
- Usable without zooming or sideways scrolling from 360 px wide upwards, in portrait and landscape.
- Suits are distinguishable without relying on colour, and reduced-motion preferences are respected.
- Installable to the home screen on iOS and Android, with its own icon, opening full screen. Without a connection it shows a clear "reconnecting" message.

## 11. Approaches considered

1. **One TypeScript app built for this game. Chosen.** A single Node program serves the site, holds live connections and saves to SQLite. Rules are written once for server and browser. The seat, rejoin and spectator logic must be written by hand.
2. **TypeScript on a multiplayer framework, such as Colyseus.** Provides rooms and basic reconnecting, but saved tables, per-hand spectator views, seat takeovers and player codes would remain custom work fitted around the framework.
3. **A Go or Python server with a separate browser app.** Light on the VM, but uses two languages and duplicates some rules.

The first was chosen because the features that matter most here are the ones a framework would not supply, and one program is easiest to run and back up.

## 12. Technical requirements

### Decided

- TypeScript throughout, one Node process, WebSockets for live play, SQLite for storage.
- The server is the only authority. It validates every action, and sends each person only what they may see. Hidden hands are never sent, not even in a disguised form.
- The rules engine is shared, has no dependence on network or storage, and is tested on its own.
- Every accepted action is saved before it is announced, so a restart resumes at the same point.
- Repeated or late actions, such as a double tap or resend after reconnecting, must be harmless.
- The server logs joins, drops, pauses, host changes, actions, refusals, results and crashes in people's browsers, so problems in a game can be traced. The log never contains player codes, sign-in tokens or unplayed cards. (Added 2026-12-18.)
- Table messages, connecting, and every request that changes something are rate limited, and each address can hold a limited number of connections. (Added 2026-12-18.)
- Tables are deleted 7 days after their last activity. Profiles and statistics are kept.

### Testing

- Automated tests for every rule, every setting and the worked examples in section 7.
- Automated checks of exactly what data each kind of viewer receives, at every stage of a hand.
- Automated full games with four clients, covering disconnects, seat takeover, host change, cancelled hands and a server restart mid-hand.
- A manual pass on a real iPhone and Android phone, including installing to the home screen.

### Left to the builder

The interface library, animation method, WebSocket library, database layout, project structure, art sources, and whether to run under systemd or Docker.

## 13. Hosting

Target: the existing Ubuntu VM on Oracle Cloud, using its DuckDNS hostname. The software, certificate and hostname are all free.

1. **HTTPS:** Caddy sits in front of the app, obtains a free certificate (Let's Encrypt by default) and renews it automatically.
2. **Ports:** 80 and 443 must be open in both the Oracle network rules and the VM's own firewall. The app's own port stays private.
3. **Address:** the DuckDNS name must point at the VM's current public IP.
4. **Processor:** builds must work on both ARM and x86, since the VM's type is not recorded here.
5. **Operation:** the app starts on boot and restarts after a crash. Updating is one documented command. Connected players reconnect by themselves and load the new version.
6. **Backups:** a nightly database copy on the VM, keeping the last 7. **[call]** The guide explains how to copy one elsewhere.
7. **Guide:** a setup document covers everything from a fresh VM to a working site.

### Check before deploying

- Whether anything else on the VM already uses ports 80 or 443.
- Whether the VM is an Oracle "Always Free" instance. Oracle may reclaim those it considers idle: over 7 days, 95th-percentile CPU use below 20%, network use below 20% and, on A1 (ARM) machines, memory use below 20%. This game is light enough to fall below those limits, so an off-VM backup matters.

References: [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https), [Oracle Always Free resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/resourceref.htm), [cardgames.io Spades rules](https://cardgames.io/spades/)
