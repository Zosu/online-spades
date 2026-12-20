# Table Polish and Blind Nil Trade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the table and lobby hold still and read clearly, then let a blind nil player and their partner trade a card.

**Architecture:** Part 1 changes only the client, apart from the emoji list. The table grid gets fixed row sizes, and anything temporary floats over it. Part 2 adds a `trading` phase between bidding and playing to the shared rules engine, so saving, pausing, takeovers and restarts work through the existing code.

**Tech Stack:** Existing only: TypeScript, Node 24+, `ws`, `zod`, React, Vitest, Playwright. No new packages.

**Spec:** [docs/superpowers/specs/2026-12-18-table-polish-and-trade-design.md](../specs/2026-12-18-table-polish-and-trade-design.md), which adds to [the main requirements](../specs/2026-12-18-spades-online-design.md).

## Global Constraints

- Server TypeScript uses erasable syntax only and `.ts` import extensions. `src/shared` imports nothing from server, client, Node or the browser.
- A card chosen for a trade is never sent to anyone but its chooser before the swap, and never written to the log, whether the action is accepted or refused.
- Tables saved by the current version, including mid-hand, must still load and play on without trading. No database migration.
- Usable from 360 px wide, portrait and landscape. Buttons are at least 44 px tall (36 px for bids). Reduced motion is respected.
- cardgames.io's art must not be copied. Any card art added needs a licence that allows it, recorded in the repository.
- Unit tests first. Browser tests run with `--trace off`, and Firefox runs on its own as the handoff notes describe.
- Work on the `table-polish-and-trade` branch. Update `docs/HANDOFF.md` and tick this plan in every task's commit. Merging, pushing and updating the live site need the user's approval.

## Review Focus

1. A player confirms their trade card, then drops out, and someone else or a bot takes the seat: the choice stands, the newcomer does not see the partner's choice, and the hand continues. (Task 6)
2. The trade button is tapped twice, or the same player has two tabs open: the second request is refused and nothing changes. (Task 5)
3. A page left open across the update sends settings without the new option: they are accepted, and trading is on. (Task 5)
4. Four 16-character names, every seat a bot, and two blind nils at once: nothing moves or overlaps at 360 px. (Tasks 1 and 7)
5. The window is resized or a phone is turned while a trick is being collected: the cards still end on the winner. (Task 3)

## File Structure

```
src/client/styles.css              fixed grid rows, floating boxes, lobby rows, card corners
src/client/table/GameTable.tsx     places the strip, floating box and hand; holds the chosen trade card
src/client/table/Prompt.tsx        split into Strip (one short message) and ActionBox (bid, look, trade)
src/client/table/Seat.tsx          the Sit here button, and space kept for the tally
src/client/table/Spectators.tsx    loses the "Take over from" row
src/client/table/PauseOverlay.tsx  loses "Take this seat"
src/client/table/Trick.tsx         measures the way to the winner
src/client/table/CardFace.tsx      second corner, court figures
src/client/screens/Lobby.tsx       rows that keep their space
src/shared/hand.ts                 the trading phase
src/shared/{settings,protocol,phrases}.ts   setting, action, view fields, emoji
src/server/{view,bot,botTurn,hub}.ts        what each person is sent, bots, timing and logging
test/e2e/steady.spec.ts            new: positions compared through a hand and in the lobby
test/e2e/trade.spec.ts             new: trades in a browser
```

---

## Part 1: table polish

### Task 1: A table that holds still

**Files:**
- Create: `test/e2e/steady.spec.ts`
- Modify: `src/client/table/GameTable.tsx`, `Prompt.tsx`, `Seat.tsx`, `Spectators.tsx`, `HandSummary.tsx`, `src/client/styles.css`
- Test: `test/client/table.test.tsx`, `tableExtras.test.tsx`, `tapGuard.test.tsx`, `test/e2e/layout.spec.ts`

**Interfaces:**
- Produces, in `Prompt.tsx`:
  - `Strip({ view })`: one short message in a `role="status"` element of class `strip`. It is always rendered during a game, empty when there is nothing to say.
  - `ActionBox({ view, send, busy })`: the look or blind nil choice, the bid buttons, or the Deal button; otherwise null.
- Produces, in `steady.spec.ts`: `places(page): Promise<Record<string, [x: number, y: number]>>`, the centres of every `.seat .face`, `.trick`, `.hand`, `.scores`, `.talk` and `.table header`.

**Decisions:**
- Grid rows have fixed sizes set by variables at each of the three layouts. Only the trick row flexes. The `.hand` element is always rendered, even with no cards.
- `ActionBox` and the pause notice sit in a floating layer over the trick area, outside the grid's flow. Deal sits under the hand summary in the same box.
- A spectator's watch choices float over the empty hand row, since a spectator who has not chosen has no hand of their own. While watching, the strip starts with `Watching Ann.`
- Every player always has a tally and bot-tag space, hidden with `visibility` when unused.

- [x] **Step 1: Write the failing browser test** `nothing moves from the deal to the next deal`. At each size in `SIZES`, with names `Ann`, `Bob`, `Christopher Lee` and `WWWWWWWWWWWWWWWW`, record `places` for a player and a spectator at: blind nil choice, waiting to bid, bidding, own turn, waiting to play, mid-trick, last card, hand summary, paused, and the next deal. Every centre must stay within 0.5 px of the first reading.
- [x] **Step 2: Run it.** `npm run e2e -- --trace off --project=chromium steady.spec`. Expected: FAIL, listing the elements that moved.
- [x] **Step 3: Write the failing unit tests:** `the strip is there even with nothing to say`; `the hand's place is kept between hands`; `Deal appears with the summary`.
- [x] **Step 4: Implement** the decisions above.
- [x] **Step 5: Update `findProblems`** in `layout.spec.ts`: the bid box must not cover the hand, the strip or any face; a floating box must be inside the screen; every visible button must be the element at its own centre.
- [x] **Step 6: Run** `npm test`, `npm run typecheck` and the `steady`, `layout` and `animation` browser tests in Chromium and WebKit. Expected: PASS. Look at a screenshot of each stage at 360x640, 844x390 and 1440x900.
- [x] **Step 7: Commit** `keep everything on the table in a fixed place`

### Task 2: A lobby that holds still

**Files:**
- Modify: `src/client/screens/Lobby.tsx`, `src/client/styles.css`
- Test: `test/client/lobby.test.tsx`, `test/e2e/steady.spec.ts`

**Decisions:** each seat row has a fixed height that fits its fullest state, with one height for the host (who has bot controls) and one for everyone else. The status line, share note and "Watching" line always take their space. Nothing is removed from the lobby.

- [x] **Step 1: Write the failing browser test** `nothing moves in the lobby`: at each size, as host and as spectator, compare the centres of all four seats, the status line, the Start button, the settings heading and the table code while people sit, bots are added and removed, a player drops and returns, a spectator joins, and the link is copied.
- [x] **Step 2: Run it.** Expected: FAIL.
- [x] **Step 3: Implement, then run** the same test, `npm test` and `layout.spec`. Expected: PASS.
- [x] **Step 4: Commit** `keep everything in the lobby in a fixed place`

### Task 3: Tricks that stop at the winner

**Files:**
- Modify: `src/client/table/Trick.tsx`, `src/client/styles.css`
- Test: `test/e2e/animation.spec.ts`

**Decisions:** when a trick is held, a layout effect measures from the centre of `.trick` to the centre of the winner's `.seat.at-<place> .face`, and sets `--to-x` and `--to-y` in pixels on the trick. It measures again on window resize. The `to-*` classes and their fixed distances go.

- [x] **Step 1: Write the failing browser test** `a collected trick ends on the winner`: at 390x844, 844x390, 1440x900 and 2560x1080, finish the `collect` animation early through `getAnimations()` and check that the trick's centre is within 3 px of the winner's face. Cover all four winning places. Repeat once with a resize from 1440x900 to 1000x900 during the hold.
- [x] **Step 2: Run it.** Expected: FAIL at 1440 and 2560 wide, for left and right.
- [x] **Step 3: Implement, then run** `animation.spec` in Chromium and WebKit. Expected: PASS, including the two existing tests.
- [x] **Step 4: Commit** `collect tricks at the winner's real position`

### Task 4: Open seats, card corners and emoji

**Files:**
- Modify: `src/client/table/Seat.tsx`, `PauseOverlay.tsx`, `Spectators.tsx`, `CardFace.tsx`, `src/shared/phrases.ts`, `src/client/styles.css`
- Test: `test/client/tableExtras.test.tsx`, `bots.test.tsx`, `test/shared/protocol.test.ts`, `test/e2e/game.spec.ts`, `bots.spec.ts`, `layout.spec.ts`

**Decisions:**
- `Seat` gains `onSit?: () => void`. A viewer without a seat sees a **Sit here** button on any seat with `claim === null`. For a bot its accessible name is `Sit here instead of Chip`. It is positioned over that seat's cards, so nothing moves.
- With `claim === 'seen-other-cards'` the seat shows `Free after this hand` instead, and the pause notice keeps its existing full explanation.
- `Take this seat` and the `Take over from` row are removed.
- `CardFace` draws the same value and suit a second time, turned 180 degrees about the card's centre. Pips and figures move only as far as needed to clear it.
- `EMOJI` becomes the 22 in the spec, in that order.

- [x] **Step 1: Write the failing unit tests:** `an open seat offers itself`, `a bot's seat offers itself by name`, `a seat you can't take yet says when it will be free`, `seated players are offered nothing`, `both corners show the card`, and change the count in `there are 11 phrases and 22 emoji`.
- [x] **Step 2: Run them.** Expected: FAIL. **Implement.** Expected: PASS.
- [x] **Step 3: Write the browser check** `every card in a trick can be read`: for each of the four leaders and each size, play a full trick, hold it, and check with `elementFromPoint` that at least one corner value of every card is uncovered.
- [x] **Step 4: Update the existing browser tests** that use the old buttons, and run every browser test in Chromium and WebKit. Expected: PASS.
- [x] **Step 5: Commit** `sit from the seat itself, number both card corners, match the emoji`
- [x] **Step 6: Court figures.** Look for a deck whose licence allows use here. Tell the user the source, licence and size, and get a yes before downloading anything. Show the user one picture comparing it with the present figures at phone and desktop size. Use it only if they choose it, recording the licence beside the files, then commit `use new court cards`. Other tasks do not wait for the answer, and without a yes the present figures stay.

---

## Part 2: blind nil trade

### Task 5: Trading rules and setting

**Files:**
- Modify: `src/shared/hand.ts`, `settings.ts`, `protocol.ts`, `src/client/screens/SettingsForm.tsx`
- Test: `test/shared/hand.test.ts`, `settings.test.ts`, `protocol.test.ts`, `game.test.ts`

**Interfaces:**
- Produces:
  - `Settings.blindNilTrade: boolean`, in the schema as `z.boolean().default(true)`, and `true` in `DEFAULT_SETTINGS`. Saved tables may lack it, which counts as off.
  - `HandState.phase` gains `'trading'`. `HandState` gains `picks?: (Card | null)[]` (each seat's confirmed card) and `received?: (Card | null)[]`.
  - `GameAction` gains `{ type: 'trade'; card: Card }`.
  - `stillChoosing(hand: HandState): Seat[]`: seats that must still confirm, in seat order; empty outside `trading`.

**Decisions:**
- When the last bid is in, the phase becomes `trading` if the setting is on and either team has a blind nil bid. `turn` already names the first leader and stays so.
- Both seats of such a team trade. A team's cards swap, and both hands are sorted again, as soon as both have confirmed. The phase becomes `playing` when nobody is still choosing.
- Refusals: `wrong-phase` outside trading, for a seat whose team is not trading, and for a second confirmation; `card-not-held` for a card not in the hand.
- The form shows **Blind nil card trade**, On or Off, only when blind nil is on. A missing value shows as Off.

- [x] **Step 1: Write the failing tests,** using `SUITED` hands and dealer 3:
  - `partners swap one card after a blind nil, then the usual player leads`: hands stay at 13 sorted cards, each holds the other's card, `received` names them
  - `nothing changes hands until both have chosen`
  - `both partners blind trade the same way`
  - `two teams trade independently`, and play starts only after the second swap
  - `no trade after an ordinary nil, or with the setting off or missing`
  - `a second choice, an outsider's choice and a card not held are refused`, with the hand unchanged
  - `bidding, looking and playing are refused while trading`
  - `settings without the trade option are accepted, with it on`
- [x] **Step 2: Run** `npx vitest run test/shared`. Expected: FAIL.
- [x] **Step 3: Implement.** Expected: PASS. Existing tests that go blind and then play must either trade first or switch the setting off, whichever keeps their purpose.
- [x] **Step 4: Commit** `add blind nil card trade rules`

### Task 6: Trading at live tables

**Files:**
- Modify: `src/shared/protocol.ts`, `src/server/view.ts`, `bot.ts`, `botTurn.ts`, `hub.ts`, `log.ts`
- Test: `test/server/view.test.ts`, `playthrough.ts`, `bot.test.ts`, `botTurn.test.ts`, `table.test.ts`, `hub.test.ts`, `hubBots.test.ts`, `test/sim/simulate.test.ts`

**Interfaces:**
- Consumes: everything Task 5 produces.
- Produces, in `HandView`: `phase` gains `'trading'`; `choosing: Seat[]`, sent to everyone; `gave: Card | null` and `received: Card | null`, the viewer's own seat only, and null for spectators.

**Decisions:**
- `decide` returns a `trade` action when its seat is in `choosing`. A bot holding the blind nil gives the card whose removal lowers `nilRisk` most. Any other bot gives its lowest card that is not a spade, from its shortest suit when tied, or its lowest spade if it holds nothing else.
- `botToAct` returns a choosing bot while trading, and never the bot on turn. The timer's key gains the phase and the number of confirmed cards.
- `safeAction` trades the lowest card.
- The log records `action=trade` without the card, accepted or refused.

- [x] **Step 1: Extend the leak check.** `playthrough` sometimes goes blind and trades. The check runs at every step for every viewer, and allows a viewer only the card they gave. Add `a confirmed choice is known only to its owner until the swap`: everyone else's view differs only in `choosing`.
- [x] **Step 2: Write the other failing tests:**
  - bots: `gives up the ace of spades when holding the blind nil`, `gives a partner's blind nil a low side card`, `bots finish a trade at every level`, `hidden cards never change a trade`
  - table: `whoever takes over a seat keeps its confirmed card`, as a person and as a bot, and `a hand can be cancelled during a trade`
  - hub: `a restart halfway through a trade carries on`, `a double tap trades once`, `trades are logged without the card`, `a table saved mid-hand before this version plays on without trading`
- [x] **Step 3: Run them.** Expected: FAIL. **Implement.** Expected: PASS.
- [x] **Step 4: Simulate.** Let the simulator make random seats go blind, then run `npm run simulate -- --games 5000 --mixed`. Expected: no rule broken and no game stuck.
- [x] **Step 5: Commit** `trade cards at live tables`

### Task 7: Trading on screen

**Files:**
- Create: `test/e2e/trade.spec.ts`
- Modify: `src/client/table/GameTable.tsx`, `Hand.tsx`, `Prompt.tsx`, `Seat.tsx`, `src/client/styles.css`, `src/client/screens/RulesText.tsx`
- Test: `test/client/table.test.tsx`, `tableExtras.test.tsx`, `test/e2e/steady.spec.ts`, `layout.spec.ts`, `support.ts`

**Interfaces:**
- Consumes: `choosing`, `gave`, `received` and the `trade` action. `Strip` and `ActionBox` from Task 1.
- Produces: `Hand` gains `selected: Card | null`. A selected card is raised and has `aria-pressed="true"`.

**Decisions:**
- While choosing, all 13 cards can be tapped. Tapping selects, and tapping another changes the selection. The box reads `Choose a card to trade with Cat.`, with a button `Trade this card`, disabled until one is selected.
- The strip says, as it applies: `Waiting for Cat to choose a card.`; to others, `Ann and Cat are trading a card.`; and after the swap, until the first trick is finished, `Cat gave you the 2 of hearts.` before the usual message.
- While trading, the gold ring marks everyone still choosing, not the player who will lead.
- The rules page gains: `After a blind nil, that player and their partner each choose a card, then swap them. Neither sees the other's choice first. The host can turn this off.`

- [x] **Step 1: Write the failing unit tests:** `choosing a card takes a tap and a confirmation`, `changing your mind before confirming`, `after confirming you wait for your partner`, `others see who is trading but no cards`, `you are told what you received`, `the first player can't play during a trade`.
- [x] **Step 2: Run them.** Expected: FAIL. **Implement.** Expected: PASS.
- [x] **Step 3: Write the browser tests:** `a blind nil trade with a server crash halfway`, `both teams trade at once`, `a bot trades with its blind nil partner`. Add the trading stage, with two blind nils and long names, to `steady.spec` and `layout.spec`.
- [x] **Step 4: Run every browser test** in Chromium and WebKit, then Firefox. Expected: PASS.
- [x] **Step 5: Commit** `add the trade screen`

### Task 8: Play testing and release checks

**Files:**
- Modify: `docs/HANDOFF.md`, `README.md`, the main requirements, plus fixes

- [x] **Step 1: Update the main requirements:** section 5 gains the setting, section 7 the trade, section 9 the emoji, and the non-goal about card passing excludes this trade.
- [x] **Step 2: Play at real speed** in a browser, at phone and desktop size: a hand with a blind nil trade with a bot, and one without. Look at every stage. Fix clear faults test-first, and list matters of taste for the user.
- [x] **Step 3: Check going back a version.** With a copied database holding one hand mid-play and one mid-trade, start commit `d82bdec` from a temporary worktree. Record what happens to each. A hand stuck mid-trade is acceptable only if the host can end the game.
- [x] **Step 4: Final run:** `npm test`, `npm run typecheck`, `npm run build`, and all browser tests in the three browsers. Expected: PASS.
- [x] **Step 5: Commit** `record table polish and trade testing`
- [x] **Step 6: Independent review** of the whole branch, then ask the user before merging, pushing or updating the live site.
