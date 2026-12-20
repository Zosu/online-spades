# Table Polish and Blind Nil Trade

Date: 2026-12-18
Status: approved 2026-12-18 in conversation

Items marked **[call]** were filled in while writing this down and were not discussed. Where this differs from the [main requirements](2026-12-18-spades-online-design.md), this document takes precedence.

## Intent

Notes from the user's first play sessions. The table should be as steady and readable as cardgames.io, with the group's blind nil rules on top.

Goals:

- Nothing on the table or in the lobby moves because something else appeared or disappeared.
- Every played card can be identified at a glance.
- Taking a seat mid-game is as obvious as in the lobby.
- A blind nil player and their partner trade a card.

Non-goals: a full dealing animation (still undecided), bots going blind nil, and changes to bidding or scoring.

It has failed if anyone outside the pair can learn which cards were traded, including through browser developer tools, or if a trade can leave a hand stuck.

## Part 1: table polish

1. **Fixed places.** Every player, hand, trick area and score table keeps its place from the deal to the summary. The bid box and the choice to look or go blind nil float just above your hand. (Changed 2026-12-18 at the user's request. They first floated over the empty middle.) Short messages use a strip that is always there.
2. **Lobby.** Seats, status text and buttons keep their space whether or not they are in use.
3. **Tricks.** Collected cards travel to the winner's actual position and stop there, at any window size.
4. **Open seats.** A **Sit here** button appears on the seat itself, for open seats and for bots. If the viewer cannot take it yet, the seat says why. The pause notice still says who is missing and keeps the host's controls. The separate "Take over from" row goes away.
5. **Cards.** The value and suit appear in the top left and, upside down, in the bottom right. Better jacks, queens and kings come from a deck that is free to use, if a good one is found. The user sees a picture before it is used. Otherwise the present figures stay. *Outcome: the user asked for cards that look like cardgames.io's, whose court cards turned out to be the CC0 "White deck" by Nicu Buculei. Its figures and suits are used, and the number cards follow the same layout.*
6. **Emoji.** Replace ours with the 22 on cardgames.io, in its order: 😀 😂 🙁 😭 🤔 😠 😮 😜 😎 😵 🤩 😍 🤯 👑 🍀 👋 👏 👍 👎 🤘 👌 🖖

Messages are sent by position in the list, so a page left open across the update could briefly show the wrong emoji. Pages reload for a new version anyway. **[call]**

## Part 2: blind nil trade

1. After all four bids and before the first lead, each team with a blind nil bid trades. Both teams may trade at the same time.
2. The blind nil player and their partner each choose one of their own 13 cards and confirm. A confirmed choice cannot be changed. **[call]**
3. Nobody sees the other's choice until both have confirmed. Then the cards swap. A card received cannot be the one given back, because both are chosen first.
4. It works the same when both partners went blind nil. Both partners going blind nil stays allowed.
5. It is one card each, and it always happens when the setting is on. Play starts when every trading team has swapped.
6. Both partners are told which card they received. **[call]**
7. Everyone else sees that the pair is trading, and who is still choosing, but never which cards.
8. Spectators see only the hands they are already allowed to see. They are not shown a choice before the swap. **[call]**
9. Bots trade as the partner of a blind nil player. A bot gives a card that makes the nil safer to play, and keeps the cards it needs to cover it. **[call]**
10. Pausing, disconnecting, taking over a seat, bots filling in, and cancelling a hand work as at any other point. A confirmed choice belongs to the seat, so whoever takes over keeps it.
11. A new table setting, **Blind nil card trade**, is on by default and is shown only when blind nil is on. **[call]** for when it shows. Tables saved before this update play on without trading until their settings are next saved, so no hand in progress changes its rules. **[call]**

## Approaches

For choosing cards:

1. **Both pick at once. Chosen by the user.** Quicker, and the same when both partners went blind nil.
2. **The blind nil player gives first.** Their partner could answer the card they receive, which helps the nil more, but it takes two turns and needs a special order for a double blind nil.

For steady layout:

1. **Fixed places, with temporary boxes floating above the middle. Chosen.** This is what cardgames.io does, and no cards are in the middle while bidding.
2. **Reserve space for the largest box.** Simple, but wastes much of a phone's screen all the time.

## Testing

- Unit tests for every trading rule, including both teams at once, both partners blind, and the setting off.
- The hidden-card leak check covers the trade for every kind of viewer.
- Browser tests compare the position of every fixed element through a whole hand and in the lobby, at all the tested screen sizes.
- A browser test plays a blind nil with a trade, including a server restart halfway through one.
- Existing tests keep passing in Chromium, WebKit and Firefox.
