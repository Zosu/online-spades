# Spades Online Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a private, self-hosted four-player Spades site with seat choice, rejoining, spectators, seat takeover and blind nil.

**Architecture:** One Node process serves the site, a small JSON API and WebSockets. Pure functions in `src/shared` (rules) and `src/server/table.ts` (seats, host, pausing) compute every state change; a hub around them handles connections, timers and saving. Each viewer receives a projection of the table containing only what they may see.

**Tech Stack:** TypeScript, Node 24+ (runs `.ts` directly), `ws`, `zod`, built-in `node:sqlite`, React, Vite, Vitest, Playwright, Caddy.

**Spec:** [docs/superpowers/specs/2026-12-18-spades-online-design.md](../specs/2026-12-18-spades-online-design.md). "Spec 6" below means section 6 of it.

## Global Constraints

- Node 24 or later. No native npm modules at runtime, so the same install works on ARM and x86.
- Server TypeScript uses erasable syntax only (no enums, namespaces or parameter properties) and `.ts` import extensions.
- `src/shared` imports nothing from `src/server`, `src/client`, Node or the browser.
- The server is the only authority. A hidden hand is never sent in any form; the client only sees `null` and a card count.
- Every accepted action is saved before it is announced.
- No cardgames.io logo, faces or card art. Art is original or openly licensed.
- No accounts, emails, passwords, bots, free-text chat, sound, push notifications or offline play.
- Usable from 360 px wide, portrait and landscape, without zooming or sideways scrolling.
- Browsers: current Chrome, Edge, Firefox, Safari; iOS Safari 16.4+; current Chrome on Android.
- Timings: 5 s disconnect grace, 30 s host absence, 7 days table retention. Limits: 20 spectators, 1 to 16 character names, 5-letter table codes, 8-character player codes.
- Work on a feature branch, not `main`. End commit messages with the attribution line the session specifies.

## Review Focus

1. A phone wakes with a socket that looks open but is dead: the table must be current again within a few seconds, without a manual reload. (Task 9)
2. A double tap on a card, Deal or Start: exactly one action happens and no error is shown. (Task 8)
3. Two people claim the same open seat at once: one gets it, the other is told it was taken and stays a spectator. (Task 8)
4. The same person opens the table in two tabs: the newer wins, and the older does not reconnect and fight for control. (Tasks 8 and 9)
5. Names containing emoji, HTML, only spaces or invisible characters: length counts visible characters, blank names are refused, and text is never treated as markup. (Task 6)

## File Structure

```
src/shared/   cards.ts settings.ts hand.ts scoring.ts game.ts protocol.ts phrases.ts
src/server/   table.ts view.ts db.ts profiles.ts stats.ts rateLimit.ts http.ts hub.ts main.ts
src/client/   main.tsx App.tsx api.ts connection.ts prefs.ts styles.css
  screens/    Home.tsx Profile.tsx Lobby.tsx Table.tsx Rules.tsx
  table/      CardFace.tsx Hand.tsx Seat.tsx Trick.tsx Prompt.tsx Scores.tsx
              HandSummary.tsx GameOver.tsx PauseOverlay.tsx Spectators.tsx Messages.tsx
  art/        avatars.tsx Logo.tsx
public/       manifest.webmanifest sw.js icons/
test/         helpers.ts, unit tests beside the area they cover, e2e/
deploy/       Caddyfile spades.service backup.ts spades-backup.service spades-backup.timer update.sh
docs/deploy.md
```

---

### Task 1: Project setup, cards and settings

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `.gitignore`, `src/shared/cards.ts`, `src/shared/settings.ts`
- Test: `test/shared/cards.test.ts`, `test/shared/settings.test.ts`

**Interfaces:**
- Produces:
  - `type Suit = 'H'|'S'|'D'|'C'`; `type Card` = rank character `23456789TJQKA` + suit, e.g. `'TD'`, `'AS'`
  - `FULL_DECK: readonly Card[]`, `suitOf(c): Suit`, `rankOf(c): number` (2 to 14), `sortHand(cards): Card[]`
  - `type RandomInt = (maxExclusive: number) => number`; `dealCards(random: RandomInt): Card[][]` (four hands of 13)
  - `interface Settings { target: number; floor: number|null; bagLimit: number|null; bagPenalty: number; nilValue: number; failedNilCounts: boolean; teamBidCap: boolean; blindNil: boolean; blindNilValue: number; blindNilTrailingOnly: boolean; spectatorView: 'one'|'all' }`
  - `DEFAULT_SETTINGS: Settings`, `settingsSchema` (zod, strict)

- [x] **Step 1: Set up the project**

Node was not found on this PC's PATH during planning. Confirm `node --version` prints v24 or later; if not, ask the user to install Node LTS.
Scripts: `dev` (Vite with `/api` and `/ws` proxied to port 3000), `server` (`node --watch src/server/main.ts`), `build` (Vite to `dist/`), `start` (`node src/server/main.ts`), `test` (`vitest run`), `typecheck` (`tsc --noEmit`), `e2e` (`playwright test`).
`tsconfig`: `strict`, `noUncheckedIndexedAccess`, `erasableSyntaxOnly`, `allowImportingTsExtensions`, `noEmit`. Ignore `node_modules`, `dist`, `data`, `test-results`.

- [x] **Step 2: Write the failing tests**

```ts
test('deck has 52 distinct cards', () => expect(new Set(FULL_DECK).size).toBe(52))
test('sorts hearts, spades, diamonds, clubs, low to high', () =>
  expect(sortHand(['AC','2D','KS','TH','3H','2S'])).toEqual(['3H','TH','2S','KS','2D','AC']))
test('deals four hands of 13 using every card', () => {
  const hands = dealCards(n => Math.floor(Math.random() * n))
  expect(hands.map(h => h.length)).toEqual([13,13,13,13])
  expect(new Set(hands.flat()).size).toBe(52)
})
test('defaults match the spec', () => expect(DEFAULT_SETTINGS).toEqual({
  target: 500, floor: null, bagLimit: 10, bagPenalty: 100, nilValue: 100,
  failedNilCounts: false, teamBidCap: true, blindNil: true, blindNilValue: 200,
  blindNilTrailingOnly: false, spectatorView: 'one' }))
test.each([
  { target: 525 }, { target: 50 }, { target: 1050 }, { floor: -50 }, { floor: -125 },
  { bagLimit: 0 }, { bagLimit: 21 }, { bagPenalty: 0 }, { nilValue: 505 },
  { blindNilValue: 1010 }, { spectatorView: 'none' }, { extra: 1 },
])('rejects %o', bad => expect(settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...bad }).success).toBe(false))
test.each([{ target: 100 }, { target: 1000 }, { floor: -1000 }, { bagLimit: null }, { nilValue: 0 }, { blindNilValue: 1000 }])(
  'accepts %o', ok => expect(settingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...ok }).success).toBe(true))
```

- [x] **Step 3: Run `npm test`.** Expected: FAIL, modules not found.
- [x] **Step 4: Implement both files.** `dealCards` uses a Fisher-Yates shuffle drawing only from `random`. Ranges and steps come from the table in Spec 5.
- [x] **Step 5: Run `npm test` and `npm run typecheck`.** Expected: PASS, no type errors.
- [x] **Step 6: Commit** `add project setup, cards and settings`

---

### Task 2: Hand engine

**Files:**
- Create: `src/shared/hand.ts`, `test/helpers.ts`
- Test: `test/shared/hand.test.ts`

**Interfaces:**
- Consumes: Task 1
- Produces:
  - `type Seat = 0|1|2|3` (clockwise), `type Team = 0|1`, `teamOf(seat)` = `seat % 2`, `nextSeat`, `partnerOf`
  - `interface Bid { tricks: number; blind: boolean }`
  - `interface Play { seat: Seat; card: Card }`, `interface Trick { leader: Seat; plays: Play[] }`
  - `interface HandState { dealer: Seat; hands: Card[][]; looked: boolean[]; blindEligible: boolean[]; blindCommitted: boolean[]; bids: (Bid|null)[]; turn: Seat; phase: 'bidding'|'playing'|'done'; trick: Trick; lastTrick: (Trick & { winner: Seat })|null; tricksTaken: number[]; spadesBroken: boolean }`
  - `type GameAction = {type:'look'}|{type:'blind'}|{type:'bid';tricks:number}|{type:'play';card:Card}`
  - `startHand(hands: Card[][], dealer: Seat, blindEligible: boolean[]): HandState`
  - `applyToHand(hand, seat, action: GameAction, settings): HandState` (new object; throws `RuleError`)
  - `maxBid(hand, seat, settings): number`, `legalCards(hand, seat): Card[]` (empty when not their turn)
  - `class RuleError extends Error { code: RuleCode }` (its message is the code), `RuleCode = 'not-your-turn'|'wrong-phase'|'must-look-first'|'blind-unavailable'|'bid-too-high'|'illegal-card'|'card-not-held'`
  - Test helper `SUITED: Card[][]`: seat 0 all hearts, 1 all spades, 2 all diamonds, 3 all clubs. With any dealer, seat 1 takes all 13 tricks.

- [x] **Step 1: Write the failing tests**

Use `const D = DEFAULT_SETTINGS`, `NONE = [false,false,false,false]`, `ANY = [true,true,true,true]`, and a helper `bidAll(hand, [b0,b1,b2,b3])` that bids in turn order.

```ts
test('ineligible players see their cards at once', () =>
  expect(startHand(SUITED, 3, NONE).looked).toEqual([true,true,true,true]))
test('eligible players start face down and must choose before bidding', () => {
  const h = startHand(SUITED, 3, ANY)
  expect(h.looked).toEqual([false,false,false,false])
  expect(() => applyToHand(h, 0, { type:'bid', tricks:3 }, D)).toThrow(/must-look-first/)
})
test('looking rules out blind nil', () => {
  const h = applyToHand(startHand(SUITED, 3, ANY), 0, { type:'look' }, D)
  expect(() => applyToHand(h, 0, { type:'blind' }, D)).toThrow(/blind-unavailable/)
})
test('an early blind nil stays hidden until its turn, then is announced and revealed', () => {
  let h = applyToHand(startHand(SUITED, 3, ANY), 1, { type:'blind' }, D)
  expect([h.bids[1], h.looked[1], h.turn]).toEqual([null, false, 0])
  h = applyToHand(applyToHand(h, 0, { type:'look' }, D), 0, { type:'bid', tricks:4 }, D)
  expect([h.bids[1], h.looked[1], h.turn]).toEqual([{ tricks:0, blind:true }, true, 2])
})
test('blind nil on your own turn is announced immediately', () =>
  expect(applyToHand(startHand(SUITED, 3, ANY), 0, { type:'blind' }, D).turn).toBe(1))
test('consecutive early blind nils are all announced', () => {
  let h = startHand(SUITED, 3, ANY)
  for (const s of [1,2,3,0] as Seat[]) h = applyToHand(h, s, { type:'blind' }, D)
  expect([h.phase, h.turn]).toEqual(['playing', 0])
})
test('bidding starts left of the dealer', () => expect(startHand(SUITED, 1, NONE).turn).toBe(2))
test('partner bid of 2 caps at 11', () => {
  let h = startHand(SUITED, 3, NONE)
  h = applyToHand(applyToHand(h, 0, { type:'bid', tricks:2 }, D), 1, { type:'bid', tricks:3 }, D)
  expect(maxBid(h, 2, D)).toBe(11)
  expect(maxBid(h, 2, { ...D, teamBidCap:false })).toBe(13)
  expect(() => applyToHand(h, 2, { type:'bid', tricks:12 }, D)).toThrow(/bid-too-high/)
})
```

Add these tests, each with its own hand literals:
- `the opening lead cannot be a spade unless only spades are held`
- `must follow suit when able, any card when void`
- `spades cannot be led until one is played on another suit`
- `a hand of only spades may lead one while unbroken`
- `highest spade beats the led suit; otherwise highest of the led suit wins`
- `the winner leads and lastTrick records the winner`
- `playing SUITED out gives tricksTaken [0,13,0,0] and phase done`
- `rejects a card not held, a play out of turn, and a play during bidding`
- `input state is never mutated` (deep-freeze the input)

- [x] **Step 2: Run `npx vitest run test/shared/hand.test.ts`.** Expected: FAIL, module not found.
- [x] **Step 3: Implement `src/shared/hand.ts`.** Bids must be integers 0 to 13. After every bid, loop: while the player on turn has `blindCommitted`, record `{tricks:0, blind:true}`, set `looked`, and move on.
- [x] **Step 4: Run the same command.** Expected: PASS.
- [x] **Step 5: Commit** `add hand engine`

---

### Task 3: Scoring and game flow

**Files:**
- Create: `src/shared/scoring.ts`, `src/shared/game.ts`
- Test: `test/shared/scoring.test.ts`, `test/shared/game.test.ts`

**Interfaces:**
- Consumes: Tasks 1 and 2
- Produces:
  - `interface NilResult { seat: Seat; blind: boolean; made: boolean; points: number }`
  - `interface TeamResult { contract: number; countedTricks: number; contractMade: boolean|null; contractPoints: number; nils: NilResult[]; bags: number; penalty: number; points: number; bagsCarried: number }` (`contractMade` is null when the contract is 0; `penalty` is 0 or positive; `points` includes everything)
  - `scoreHand(bids: Bid[], tricksTaken: number[], priorBags: [number,number], settings): [TeamResult, TeamResult]`
  - `winnerOf(scores: [number,number], settings): Team|null`
  - `interface HandSummary { handNumber: number; bids: Bid[]; tricksTaken: number[]; teams: [TeamResult, TeamResult]; scoresAfter: [number,number] }`
  - `interface GameState { settings: Settings; scores: [number,number]; bags: [number,number]; handNumber: number; nextDealer: Seat; hand: HandState|null; history: HandSummary[]; winner: Team|null }`
  - `newGame(settings, firstDealer): GameState`, `dealHand(game, hands: Card[][]): GameState`, `applyToGame(game, seat, action): GameState`, `cancelHand(game): GameState`

- [x] **Step 1: Write the failing scoring tests**

Team 0 is seats 0 and 2. `n` is nil, `b` is blind nil.

```ts
const n = { tricks:0, blind:false }, b = { tricks:0, blind:true }, t = (tricks:number) => ({ tricks, blind:false })
test.each([
  // bid0, bid2, took0, took2, prior bags, points, bags carried
  [t(4), t(3), 5, 4, 0,   72, 2],
  [t(4), t(3), 3, 3, 0,  -70, 0],
  [n,    t(4), 0, 5, 0,  141, 1],
  [n,    t(4), 1, 4, 0,  -59, 1],
  [n,    t(4), 1, 3, 0, -139, 1],
  [b,    t(4), 0, 4, 0,  240, 0],
  [t(4), t(3), 5, 4, 9,  -28, 1],
  [n,    n,    0, 0, 0,  200, 0],
  [n,    n,    2, 0, 0,    2, 2],
])('%o + %o', (b0, b2, t0, t2, prior, points, carried) => {
  const [r] = scoreHand([b0, t(1), b2, t(1)], [t0, 13-t0-t2, t2, 0], [prior, 0], D)
  expect([r.points, r.bagsCarried]).toEqual([points, carried])
})
test('failed nil tricks can help the partner', () => {
  const [r] = scoreHand([n, t(1), t(4), t(1)], [1,9,3,0], [0,0], { ...D, failedNilCounts:true })
  expect([r.points, r.bags, r.contractMade]).toEqual([-60, 0, true])
})
test('one hand can trigger two penalties', () => {
  const [r] = scoreHand([t(1), t(1), t(1), t(1)], [6,3,4,0], [3,0], { ...D, bagLimit:5 })
  expect([r.bags, r.penalty, r.bagsCarried]).toEqual([8, 200, 1])
})
test('penalty off still scores bags', () => {
  const [r] = scoreHand([t(4), t(1), t(3), t(1)], [5,4,4,0], [9,0], { ...D, bagLimit:null })
  expect([r.points, r.penalty, r.bagsCarried]).toEqual([72, 0, 11])
})
test.each([
  [[500,490], null, 0], [[510,520], null, 1], [[500,500], null, null], [[499,300], null, null],
  [[-200,100], -200, 1], [[-250,-210], -200, 1], [[-210,-210], -200, null], [[-200,100], null, null],
])('winner of %o with floor %s is %s', (s, floor, w) => expect(winnerOf(s, { ...D, floor })).toBe(w))
```

- [x] **Step 2: Write the failing game tests**

```ts
// Order 0,1,2,3 with dealer 3: nil, 13, nil, nil -> team 0 +200, team 1 +230 per hand
test('three SUITED hands end 600 to 690 for team 1', () => {
  let g = newGame(D, 3)
  for (let i = 0; i < 3; i++) g = playSuited(dealHand(g, SUITED))
  expect([g.scores, g.winner, g.hand, g.history.length]).toEqual([[600,690], 1, null, 3])
})
test('the deal moves clockwise', () => expect(playSuited(dealHand(newGame(D, 3), SUITED)).nextDealer).toBe(0))
test('cancelling keeps scores, hand number and dealer', () => {
  const g = newGame(D, 2); const c = cancelHand(dealHand(g, SUITED))
  expect([c.scores, c.handNumber, c.nextDealer, c.hand]).toEqual([g.scores, g.handNumber, 2, null])
})
test('trailing-only blind nil needs a deficit of 100 at the deal', () => {
  const g = { ...newGame({ ...D, blindNilTrailingOnly:true }, 3), scores: [0,100] as [number,number] }
  expect(dealHand(g, SUITED).hand!.blindEligible).toEqual([true,false,true,false])
  expect(dealHand({ ...g, scores:[1,100] }, SUITED).hand!.blindEligible).toEqual([false,false,false,false])
})
test('blind nil off makes nobody eligible', () =>
  expect(dealHand(newGame({ ...D, blindNil:false }, 3), SUITED).hand!.blindEligible).toEqual([false,false,false,false]))
```

`playSuited(game)` goes in `test/helpers.ts`: everyone looks, seat 1 bids 13, the others nil, then each player plays their first legal card until the hand ends.

- [x] **Step 3: Run `npx vitest run test/shared`.** Expected: the new tests FAIL.
- [x] **Step 4: Implement both files** using the formulas in Spec 7, Scoring. `handNumber` starts at 0 and increases when a hand is scored. `dealHand` throws `RuleError('wrong-phase')` if a hand is in progress or there is a winner.
- [x] **Step 5: Run `npx vitest run test/shared`.** Expected: PASS.
- [x] **Step 6: Commit** `add scoring and game flow`

---

### Task 4: Table rules: seats, host, pausing and eligibility

**Files:**
- Create: `src/server/table.ts`
- Test: `test/server/table.test.ts`

**Interfaces:**
- Consumes: Tasks 1 to 3
- Produces:
  - `interface SeatState { occupant: string|null; reservedFor: string|null }`
  - `interface TableState { code: string; phase: 'lobby'|'playing'|'gameOver'; settings: Settings; seats: SeatState[]; hostId: string|null; ownerId: string|null; game: GameState|null; handId: string|null; bidders: (string|null)[]; watching: Record<string, Seat|'all'>; seen: Record<string, Seat[]>; lastActivity: number }`
  - `interface Ctx { playerId: string; connected: ReadonlySet<string>; now: number; deal: () => Card[][]; randomInt: RandomInt; newId: () => string }`
  - `type TableCommand = {t:'sit';seat:Seat}|{t:'stand'}|{t:'settings';settings:Settings}|{t:'start'}|{t:'deal';handNumber:number}|{t:'act';handId:string;action:GameAction}|{t:'watch';target:Seat|'all'|null}|{t:'openSeat';seat:Seat}|{t:'cancelHand';handId:string}|{t:'endGame'}|{t:'rematch'}|{t:'toLobby'}`
  - `type TableEvent = {t:'handScored';summary:HandSummary;occupants:string[];bidders:string[]}|{t:'gameFinished';winner:Team;scores:[number,number];occupants:string[]}`
  - `newTable(code: string, now: number): TableState`
  - `applyCommand(table, cmd: TableCommand, ctx: Ctx): { table: TableState; events: TableEvent[] }`
  - `playerReturned(table, playerId): TableState` (restores a reserved seat and an owner's hosting)
  - `passHost(table, connected): TableState` (called once the host has been absent for 30 s)
  - `visibleSeats(table, viewerId): Seat[]`: the **only** definition of whose cards a viewer sees
  - `claimBlock(table, viewerId, seat): 'seen-other-cards'|'already-seated'|'taken'|null`
  - `missingSeats(table, connected): { seat: Seat; why: 'open'|'disconnected' }[]`
  - `class TableError extends Error { code: TableCode }` (its message is the code), `TableCode = 'stale'|'not-host'|'not-seated'|'paused'|'not-ready'|'locked'|'not-disconnected'|Exclude<ReturnType<typeof claimBlock>, null>`

Rules not fixed by the types:
- `hostId` acts as host now. `ownerId` is the person who gets hosting back. If the owner gives up their seat or it is claimed by someone else, the acting host becomes owner.
- `sit` covers sitting in the lobby, moving seats in the lobby, and claiming an open seat later.
- `reservedFor` is set only by `openSeat`. A voluntary `stand` does not reserve.
- After every transition, add `visibleSeats` for each seated or watching person to `seen`. Clear `seen` whenever no hand is in progress.
- In one-hand mode, mid-hand `watch` is allowed only if `seen` contains no other seat. Giving up a seat mid-hand sets `watching` to that seat if its cards were visible.
- `watching` persists between hands. Taking a seat removes it.
- `bidders[seat]` is the person who committed the bid, including an early blind nil later announced for a new occupant.
- Any command naming an old `handId` or `handNumber`, or arriving in the wrong phase, throws `stale`.

- [x] **Step 1: Write the failing tests**

Use a small driver in the test file: `run(table, 'ann', cmd)` with players `ann, bob, cat, dan` seated 0 to 3, spectators `eve, fay`, and `connected` overridable.

```ts
test('the first to sit hosts and keeps it when moving seats', () => {
  let t = run(newTable('ABCDE', 0), 'ann', { t:'sit', seat:2 })
  t = run(run(t, 'bob', { t:'sit', seat:0 }), 'ann', { t:'sit', seat:1 })
  expect([t.hostId, t.seats.map(s => s.occupant)]).toEqual(['ann', ['bob','ann',null,null]])
})
test('only the host starts, and only with four connected players', () => {
  expect(() => run(lobby4(), 'bob', { t:'start' })).toThrow(/not-host/)
  expect(() => run(lobby4(), 'ann', { t:'start' }, { connected:['ann','bob','cat'] })).toThrow(/not-ready/)
})
test('a missing player pauses play', () =>
  expect(() => run(playing(), onTurn, look, { connected:['ann','bob','cat'] })).toThrow(/paused/))
test('a connected player cannot be removed', () =>
  expect(() => run(playing(), 'ann', { t:'openSeat', seat:3 })).toThrow(/not-disconnected/))
test('a returning player gets an unclaimed opened seat back', () => {
  const t = run(playing(), 'ann', { t:'openSeat', seat:3 }, { connected:['ann','bob','cat'] })
  expect(playerReturned(t, 'dan').seats[3]!.occupant).toBe('dan')
})
test('a returning player watches if the seat was claimed', () => {
  let t = run(playing(), 'ann', { t:'openSeat', seat:3 }, { connected:['ann','bob','cat'] })
  t = run(t, 'eve', { t:'sit', seat:3 })
  expect(playerReturned(t, 'dan').seats[3]!.occupant).toBe('eve')
})
test('a spectator who saw another hand cannot step in, one who saw this hand can', () => {
  let t = allLooked(run(run(playing(), 'eve', { t:'watch', target:1 }), 'fay', { t:'watch', target:3 }))
  t = run(t, 'dan', { t:'stand' })
  expect([claimBlock(t, 'eve', 3), claimBlock(t, 'fay', 3), claimBlock(t, 'new', 3)]).toEqual(['seen-other-cards', null, null])
})
test('cancelling a hand frees everyone to claim and records nothing', () => {
  let t = run(allLooked(run(playing(), 'eve', { t:'watch', target:1 })), 'dan', { t:'stand' })
  const r = runFull(t, 'ann', { t:'cancelHand', handId: t.handId! })
  expect([claimBlock(r.table, 'eve', 3), r.events, r.table.game!.hand]).toEqual([null, [], null])
})
test('cards nobody has looked at are visible to nobody', () => {
  const t = run(playing(), 'eve', { t:'watch', target:1 })
  expect(['ann','bob','eve'].map(p => visibleSeats(t, p))).toEqual([[],[],[]])
})
test('hosting passes clockwise to a connected player and returns to the owner', () => {
  const t = passHost(playing(), new Set(['cat','dan']))
  expect(t.hostId).toBe('cat')
  expect(playerReturned(t, 'ann').hostId).toBe('ann')
})
```

Add these tests, following the spec sections named:
- Spec 4: `standing host passes hosting clockwise`; `next to sit hosts when nobody is seated`; `one person cannot hold two seats`
- Spec 5: `settings lock at the first deal and unlock in the lobby`; `only the host changes settings`
- Spec 6: `an owner whose seat is claimed does not regain hosting`; `giving up a seat keeps cards, bid, tricks and turn for the claimer`; `a player who gave up a looked-at seat can reclaim only that seat this hand`; `between hands everyone is eligible`; `cancelHand needs the host and a paused game`; `the same dealer deals after a cancelled hand`; `passHost does nothing when no seated player is connected`
- Spec 7: `start deals hand one with a random dealer`; `only the dealer or host deals later hands`; `repeating deal with an old handNumber is stale`
- Spec 8: `a watched seat locks for the hand and can change between hands`; `all-hands mode shows every looked-at hand only after watching "all"`; `watch "all" is refused in one-hand mode`
- Spec 9: `rematch keeps seats and settings with a new game`; `ending early returns to the lobby with no gameFinished event`; `handScored credits a blind nil to whoever committed it after a seat change`; `gameFinished lists the final occupants`

- [x] **Step 2: Run `npx vitest run test/server/table.test.ts`.** Expected: FAIL, module not found.
- [x] **Step 3: Implement `src/server/table.ts`** as pure functions. Pausing applies to `deal` and `act`.
- [x] **Step 4: Run the same command.** Expected: PASS.
- [x] **Step 5: Commit** `add table rules`

---

### Task 5: Messages and per-person views

**Files:**
- Create: `src/shared/protocol.ts`, `src/shared/phrases.ts`, `src/server/view.ts`
- Test: `test/server/view.test.ts`, `test/shared/protocol.test.ts`

**Interfaces:**
- Consumes: Task 4. `TableCommand`, `TableCode` and `ClaimBlock` move to `protocol.ts`; `table.ts` imports them.
- Produces:
  - `interface PublicPlayer { id: string; name: string; avatar: number }`
  - `interface SeatView { player: PublicPlayer|null; connected: boolean; isHost: boolean; bid: Bid|null; tricks: number; cardCount: number; claim: ClaimBlock|null }`
  - `interface HandView { handId: string; dealer: Seat; turn: Seat; phase: 'bidding'|'playing'; trick: Trick; spadesBroken: boolean; hands: (Card[]|null)[]; mustChoose: boolean; blindCommitted: boolean; legal: Card[]; maxBid: number|null }` (the last four describe only the viewer)
  - `interface TableView { code; phase; settings; you: { id: string; seat: Seat|null; isHost: boolean; watching: Seat|'all'|null }; seats: SeatView[]; spectators: (PublicPlayer & { watching: Seat|'all'|null })[]; missing: ReturnType<typeof missingSeats>; scores: [number,number]; bags: [number,number]; handNumber: number; nextDealer: Seat|null; hand: HandView|null; lastSummary: HandSummary|null; lastTrick: HandState['lastTrick']; winner: Team|null }`
  - `type ClientMsg = { id: number; cmd: TableCommand | {t:'say';kind:'emoji'|'phrase';index:number} }`, `clientMsgSchema`
  - `type ServerMsg = {t:'hello';buildId:string}|{t:'view';view:TableView}|{t:'said';from:string;kind:'emoji'|'phrase';index:number}|{t:'refused';id:number;code:string}|{t:'replaced'}|{t:'pong'}`; clients may also send `{t:'ping'}`
  - `PHRASES: readonly string[]` (the 11 phrases in Spec 9, in order), `EMOJI: readonly string[]` (👍 👏 😂 😮 😢 😡 🎉 🤔 ♠️ 🔥 🙏 👋)
  - `viewFor(table, viewerId, people: ReadonlyMap<string, PublicPlayer>, present: string[], connected: ReadonlySet<string>): TableView`

- [x] **Step 1: Write the failing tests**

```ts
// Finds cards the viewer should not have, wherever they appear in the message
const leaked = (view: TableView, t: TableState, viewer: string) => {
  const json = JSON.stringify(view), ok = visibleSeats(t, viewer)
  return t.game!.hand!.hands.flatMap((h, s) => ok.includes(s as Seat) ? [] : h.filter(c => json.includes(`"${c}"`)))
}
test('no viewer ever receives a hidden card', () => {
  // Play 20 seeded random games. After every command, check all four players, a table-only
  // spectator, a one-seat watcher and, in a second run, an all-hands watcher.
  for (const { table, viewers } of randomPlaythrough(20)) for (const v of viewers)
    expect(leaked(view(table, v), table, v)).toEqual([])
})
test('a committed blind nil is visible only to its owner', () => {
  const t = run(playing(), notOnTurn, { t:'act', handId, action:{ type:'blind' } })
  expect(view(t, notOnTurn).hand!.blindCommitted).toBe(true)
  expect(view(t, 'eve')).toEqual(view(beforeBlind, 'eve'))
})
test('rejects malformed messages', () => {
  for (const bad of [null, {}, { id:1, cmd:{ t:'sit', seat:4 } }, { id:1, cmd:{ t:'say', kind:'phrase', index:99 } }])
    expect(clientMsgSchema.safeParse(bad).success).toBe(false)
})
```

Also: `looking is not revealed to others`; `card counts are right while hands are null`; `legal and maxBid are empty for spectators`; `claim gives the reason a seat cannot be taken`. Put `randomPlaythrough` in `test/helpers.ts` with a seeded generator so failures repeat.

- [x] **Step 2: Run `npx vitest run test/server/view.test.ts test/shared/protocol.test.ts`.** Expected: FAIL.
- [x] **Step 3: Implement the files.** `viewFor` fills `hands` only from `visibleSeats`. Top-level `lastTrick` keeps trick 13 available after the hand has been scored, so store it on `TableState` as `finalTrick` and clear it at the next deal.
- [x] **Step 4: Run the same command.** Expected: PASS.
- [x] **Step 5: Commit** `add messages and per-person views`

---

### Task 6: Storage, profiles and statistics

**Files:**
- Create: `src/server/db.ts`, `src/server/profiles.ts`, `src/server/stats.ts`
- Test: `test/server/profiles.test.ts`, `test/server/stats.test.ts`, `test/server/db.test.ts`

**Interfaces:**
- Consumes: Tasks 4 and 5
- Produces:
  - `openDb(path: string): Db` (`node:sqlite`, WAL mode, creates tables, numbered migrations through `PRAGMA user_version`)
  - `saveTable(db, table)`, `loadTables(db): TableState[]`, `deleteTablesBefore(db, time): number`, `transaction(db, fn)`
  - `interface Profile { id: string; name: string; avatar: number; code: string }`
  - `cleanName(raw: string): string|null`
  - `createProfile(db, name, avatar): { profile: Profile; token: string }`, `claimProfile(db, code): { profile; token }|null`, `profileByToken(db, token): Profile|null`, `updateProfile(db, id, { name, avatar })`, `replaceCode(db, id, keepToken): string`
  - `interface Stats { games: number; wins: number; contracts: number; contractsMade: number; nils: number; nilsMade: number; blindNils: number; blindNilsMade: number; hands: number; bags: number; best: number|null; worst: number|null }`
  - `recordEvents(db, events: TableEvent[])`, `getStats(db, id): Stats`

- [x] **Step 1: Write the failing tests** (database path `':memory:'`)

```ts
test.each([
  ['  Ann  ', 'Ann'], ['', null], ['   ', null], ['\u200b\u200b', null], ['a'.repeat(17), null],
  ['👨‍👩‍👧‍👦'.repeat(16), '👨‍👩‍👧‍👦'.repeat(16)], ['<b>Bo</b>', '<b>Bo</b>'], ['A\nB', 'A B'], ['\u202eevil', 'evil'],
])('cleanName(%j)', (raw, want) => expect(cleanName(raw)).toBe(want))
test('a player code works on a second device, ignoring case, spaces and dashes', () => {
  const a = createProfile(db, 'Ann', 0)
  const c = a.profile.code
  const b2 = claimProfile(db, ` ${c.slice(0,4).toLowerCase()}-${c.slice(4)} `)!
  expect([b2.profile.id, b2.token === a.token]).toEqual([a.profile.id, false])
})
test('codes are 8 unambiguous characters', () =>
  expect(createProfile(db, 'Ann', 0).profile.code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$/))
test('replacing the code signs out other devices and kills the old code', () => {
  const a = createProfile(db, 'Ann', 0); const other = claimProfile(db, a.profile.code)!
  replaceCode(db, a.profile.id, a.token)
  expect(profileByToken(db, other.token)).toBeNull()
  expect(profileByToken(db, a.token)).not.toBeNull()
  expect(claimProfile(db, a.profile.code)).toBeNull()
})
test('a table survives closing and reopening the file', () => { /* temp file: save, close, reopen */
  expect(loadTables(reopened)).toEqual([midHandTable]) })
```

Statistics tests: `nil and blind nil are credited to the bidder, not the seat holder`; `contracts are credited to non-nil bidders only`; `bags and hands go to the occupants at the end of the hand`; `best and worst use final team scores`; `games and wins go to the final occupants`.

- [x] **Step 2: Run `npx vitest run test/server`.** Expected: the new tests FAIL.
- [x] **Step 3: Implement the files.** `cleanName` strips control, zero-width and direction characters (keeping joiners inside emoji), collapses whitespace, and counts with `Intl.Segmenter`. Also refuse names over 400 bytes. Tokens are 32 random bytes and only their SHA-256 is stored. Tables are stored as one JSON row each.
- [x] **Step 4: Run `npx vitest run test/server`.** Expected: PASS.
- [x] **Step 5: Commit** `add storage, profiles and statistics`

---

### Task 7: HTTP server

**Files:**
- Create: `src/server/rateLimit.ts`, `src/server/http.ts`
- Test: `test/server/http.test.ts`

**Interfaces:**
- Consumes: Task 6
- Produces:
  - `rateLimiter(max: number, windowMs: number, now?: () => number): (key: string) => boolean`
  - `interface TableDirectory { create(playerId: string): string; seatedAt(playerId: string): { code: string; phase: string }[]; sharesTable(a: string, b: string): boolean; refreshPlayer(id: string): void; signOut(id: string, exceptToken: string): void }` (implemented by the hub in Task 8)
  - `createHttp(opts: { db; tables: TableDirectory; distDir: string; secure: boolean }): http.Server`
  - `playerFromRequest(db, req): { profile: Profile; token: string }|null`

| Route | Result |
|---|---|
| `GET /api/me` | `{ profile, stats, tables }`, or 401 |
| `POST /api/profile` `{name, avatar}` | creates, sets cookie |
| `POST /api/profile/claim` `{code}` | sets cookie, or 404 |
| `PATCH /api/profile` `{name, avatar}` | updated profile |
| `POST /api/profile/code` | `{ code }`, signs out other devices |
| `GET /api/stats/:id` | `{ name, avatar, stats }`, only if both people are at the same table, else 404 |
| `POST /api/tables` | `{ code }` |
| `GET /healthz` | `ok` |
| other GET | file from `distDir`, else `index.html` |

- [x] **Step 1: Write the failing tests** against a server on port 0: every row above; `the cookie is HttpOnly, SameSite=Lax, Path=/, Max-Age 34560000, and Secure when secure is true`; `the 11th wrong player code within 15 minutes from one address gets 429`; `paths cannot escape distDir` (`/..%2f..%2fpackage.json` returns `index.html`); `bodies over 4 KB get 413`; `a POST with a foreign Origin gets 403`.
- [x] **Step 2: Run `npx vitest run test/server/http.test.ts`.** Expected: FAIL.
- [x] **Step 3: Implement with `node:http`.** The identity lives in a server-set cookie because Safari can clear script-written storage after a week without visits. Refresh it on each `GET /api/me`. The client address is the last `X-Forwarded-For` entry, trusted only from loopback. Limits: 10 wrong codes per 15 minutes per address; 20 new profiles per hour per address; 20 new tables per hour per player. Hashed assets are cached forever; `index.html` and `sw.js` use `no-cache`.
- [x] **Step 4: Run the same command.** Expected: PASS.
- [x] **Step 5: Commit** `add HTTP server`

---

### Task 8: Live connections

**Files:**
- Create: `src/server/hub.ts`, `src/server/main.ts`
- Test: `test/server/hub.test.ts`

**Interfaces:**
- Consumes: Tasks 4 to 7
- Produces:
  - `createHub(opts: { db; buildId: string; clock?: Clock; deal?: () => Card[][] }): Hub`, where `Hub` implements `TableDirectory` and has `attach(server: http.Server)` and `close()`
  - `interface Clock { now(): number; setTimeout(fn, ms): unknown; clearTimeout(id): void }`
  - WebSocket address `/ws?table=CODE`. Close codes: 4401 no profile, 4404 no such table, 4429 too many attempts, 4430 table full
  - `main.ts` reads `PORT` (3000), `HOST` (127.0.0.1), `DATA_DIR` (`./data`), `COOKIE_SECURE` (`true`; `false` for local development)

- [x] **Step 1: Write the failing tests** with real `ws` clients, a fake clock and SUITED deals

```ts
test('a short drop does not pause, a longer one does', async () => {
  dan.drop(); clock.advance(4_000); expect((await ann.latest()).missing).toEqual([])
  clock.advance(1_000); expect((await ann.latest()).missing).toEqual([{ seat:3, why:'disconnected' }])
})
test('hosting passes after 30 seconds and returns', async () => {
  ann.drop(); clock.advance(30_000); expect((await bob.latest()).seats[1]!.isHost).toBe(true)
  await ann.reconnect(); expect((await bob.latest()).seats[0]!.isHost).toBe(true)
})
test('sending the same play twice plays once, and the repeat is refused as stale or not-your-turn', ...)
test('sending deal twice deals once', ...)
test('two claims for one seat: one wins, the other is refused with taken', ...)
test('a second tab replaces the first, which gets "replaced" and is closed', ...)
test('a restart mid-hand resumes the same cards, turn and seats', async () => {
  const before = await ann.latest(); await restart(); await all.reconnect()
  expect((await ann.latest()).hand).toEqual(before.hand)
})
test('if saving fails, nobody is told of the change and the state is unchanged', ...)
```

Write the elided bodies to the assertion in each title. Also: `spectators cannot send phrases`; `the sixth message in 5 seconds is refused as too-fast`; `the 21st spectator is closed with 4430`; `a foreign Origin is refused`; `invalid JSON and messages over 4 KB do not crash the server`; `tables idle for 7 days are deleted, newer ones kept`; `renaming updates everyone's view`; `replacing the player code disconnects other devices`.

- [x] **Step 2: Run `npx vitest run test/server/hub.test.ts`.** Expected: FAIL.
- [x] **Step 3: Implement.** For each command: check rate (30 per second per socket), validate, `applyCommand`, then `saveTable` and `recordEvents` in one transaction, then swap the in-memory table and send each person their view. Server pings every 4 s and drops sockets silent for 8 s. A person in the 5 s grace still counts as connected. Seats held by people at startup begin as disconnected. Unknown table codes are limited to 30 per 15 minutes per address. Table codes use `ABCDEFGHJKLMNPQRSTUVWXYZ` and must be unused. Deal with `crypto.randomInt`. Sweep old tables at startup and hourly. `buildId` comes from `dist/build-id.txt`, or `dev`. Exit cleanly on SIGTERM.
- [x] **Step 4: Run `npm test` and `npm run typecheck`.** Expected: PASS.
- [x] **Step 5: Commit** `add live table connections`

---

### Task 9: Client shell, connection and profile

**Files:**
- Create: `index.html`, `src/client/main.tsx`, `App.tsx`, `api.ts`, `connection.ts`, `prefs.ts`, `styles.css`, `screens/Home.tsx`, `screens/Profile.tsx`, `art/avatars.tsx`, `art/Logo.tsx`
- Modify: `vite.config.ts` (write `dist/build-id.txt` and define `__BUILD_ID__`)
- Test: `test/client/connection.test.ts`, `test/client/home.test.tsx`

**Interfaces:**
- Consumes: Tasks 5 and 7
- Produces:
  - `class TableConnection { constructor(code: string, opts?: { socket?: SocketFactory; clock?: Clock }); state: { status: 'connecting'|'live'|'reconnecting'|'replaced'|'gone'|'full'; view: TableView|null }; subscribe(fn): () => void; onSaid(fn): () => void; onRefused(fn): () => void; send(cmd: ClientMsg['cmd']): void; takeBack(): void; close(): void }`
  - `usePrefs(): { speed: 1|2|3|4|5; muted: string[]; set(...) }`, saved in `localStorage`
  - `<Avatar index={0..11} dealer?: boolean />`, `AVATAR_COUNT = 12`, `<Logo />`
  - Routes: `/`, `/profile`, `/rules`, `/t/:code`

- [x] **Step 1: Write the failing connection tests** with a fake socket and clock

`retries after 0.5, 1, 2, 4 then every 5 seconds`; `when the page becomes visible and no pong arrives within 2 seconds, opens a new socket`; `after "replaced" it never reconnects until takeBack()`; `commands sent while not live are dropped, not queued`; `a different buildId reloads the page once, not repeatedly`; `close codes 4404 and 4430 set gone and full without retrying`.

Home tests: `a new visitor sees name, avatar and "I have a player code"`; `table codes are accepted in lower case with spaces`; `tables where I hold a seat are listed`; `opening /t/ABCDE without a profile asks for one, then continues to the table`.

- [x] **Step 2: Run `npx vitest run test/client`.** Expected: FAIL.
- [x] **Step 3: Implement.** Ping every 4 s while visible. Draw the 12 avatars as original SVGs sharing one head shape, with varied skin, hair, glasses and facial hair, plus a dealer hat overlay. The Profile screen shows the player code, a copy button, the replace-code action with a confirmation, the lost-code warning from Spec 3, and statistics. `stale`, `not-your-turn` and `wrong-phase` refusals are silent; others show a plain-language message.
- [x] **Step 4: Run the same command and `npm run build`.** Expected: PASS, and `dist/build-id.txt` exists.
- [x] **Step 5: Commit** `add client shell, connection and profile`

---

### Task 10: Lobby and settings

**Files:**
- Create: `src/client/screens/Lobby.tsx`, `src/client/screens/SettingsForm.tsx`
- Test: `test/client/lobby.test.tsx`

**Interfaces:**
- Consumes: `TableView`, `TableConnection.send`
- Produces: `<Lobby view send />`, `<SettingsForm settings editable onChange />` (also used read-only during play)

- [x] **Step 1: Write the failing tests:** `empty seats show Sit here and send sit with that seat`; `my seat shows Stand up`; `Start is shown only to the host and disabled, with the reason, until four are connected`; `non-hosts see settings as text`; `changing a setting sends the full settings object`; `blind nil value and eligibility are hidden when blind nil is off`; `bag penalty is hidden when the penalty is off`; `the host can open a disconnected player's seat`; `Share uses navigator.share when present, otherwise copies the link`.
- [x] **Step 2: Run `npx vitest run test/client/lobby.test.tsx`.** Expected: FAIL.
- [x] **Step 3: Implement.** Arrange seats around a table with partners opposite and teams labelled. Show the code in large type.
- [x] **Step 4: Run the same command.** Expected: PASS.
- [x] **Step 5: Commit** `add lobby and settings`

---

### Task 11: Playing a hand

**Files:**
- Create: `src/client/screens/Table.tsx`, and in `src/client/table/`: `CardFace.tsx`, `Hand.tsx`, `Seat.tsx`, `Trick.tsx`, `Prompt.tsx`, `Scores.tsx`, `HandSummary.tsx`, `layout.ts`, `trickHold.ts`
- Test: `test/client/table.test.tsx`, `test/client/layout.test.ts`

**Interfaces:**
- Consumes: Tasks 5, 9 and 10
- Produces:
  - `type Place = 'bottom'|'left'|'top'|'right'`; `placeOf(seat: Seat, viewpoint: Seat): Place` (the next seat clockwise is on the left)
  - `viewpointOf(view: TableView): Seat` (my seat, else the watched seat, else 0)
  - `heldTrick(prev: TableView|null, next: TableView): TableView['lastTrick']`: returns a just-finished trick to show before clearing

- [x] **Step 1: Write the failing tests**

```ts
test('next clockwise sits on the left, partner on top', () =>
  expect([0,1,2,3].map(s => placeOf(s as Seat, 0))).toEqual(['bottom','left','top','right']))
test('bid buttons stop at maxBid', () => { render(bidding({ maxBid: 11 }))
  expect(screen.getAllByRole('button', { name: /^Bid \d+$/ })).toHaveLength(12) })
```

Also: `face-down cards show Look at my cards and Go blind nil, with the point value`; `blind nil asks for confirmation before sending`; `after committing early it says blind nil will be announced on your turn`; `one tap on a legal card sends play; dimmed cards send nothing`; `trick counts read tricks/bid, and blind nil is marked Blind`; `the dealer and host see Deal between hands, others see who is dealing`; `the summary shows bids, tricks, bags, penalty and new score per team`; `heldTrick returns the 13th trick after the hand is scored`; `cards have labels such as "Queen of spades"`.

- [x] **Step 2: Run `npx vitest run test/client`.** Expected: FAIL.
- [x] **Step 3: Implement to Spec 10.** `CardFace` is original SVG: a large rank and suit in the corner, pips, and simple original court figures; the back is an original red pattern. Animations are dealing, playing a card and collecting a trick, timed by a CSS variable from the speed preference, with the trick hold between 0.5 s (fast) and 2 s (slow). Incoming views always apply at once; only the display lags, and the player on turn can act during a hold. Reduced motion removes movement but keeps the hold.
- [x] **Step 4: Run the same command.** Expected: PASS.
- [x] **Step 5: Play one full hand** with four browser profiles on `npm run dev`, and compare with the images in `References/`.
- [x] **Step 6: Commit** `add playable table`

---

### Task 12: Pausing, spectators, messages and game end

**Files:**
- Create: in `src/client/table/`: `PauseOverlay.tsx`, `Spectators.tsx`, `Messages.tsx`, `GameOver.tsx`, `TableMenu.tsx`; `src/client/screens/Rules.tsx`
- Modify: `src/client/screens/Table.tsx`
- Test: `test/client/tableExtras.test.tsx`

**Interfaces:**
- Consumes: Tasks 9 to 11
- Produces: nothing used later except visible labels, which Task 14 selects by

- [x] **Step 1: Write the failing tests**

- Pause: `names who is missing and whether the seat is open`; `the host sees Open seat for a disconnected player and Cancel hand and redeal, both confirmed`; `eligible people see Take this seat`; `ineligible people see "You've seen another player's cards this hand"`; `an open seat is offered before the watch choices`
- Spectators: `one-hand mode lists four players to watch and shows the lock after choosing`; `all-hands mode shows Watch hands`; `the list shows who each spectator is watching`
- Messages: `players get emoji and phrases, spectators emoji only`; `a message appears in a bubble at the sender's place for 4 seconds`; `muted people's messages are not shown`
- Menu: `Give up my seat is confirmed`; `End game is host-only and confirmed`; `settings are shown read-only`; `the speed slider changes the preference`; `tapping an avatar opens that person's statistics`
- End: `shows the winning team and final scores`; `the host sees Rematch and Back to lobby, others see that they are waiting for the host`

- [x] **Step 2: Run `npx vitest run test/client`.** Expected: FAIL.
- [x] **Step 3: Implement.** Render names and messages only as React text. The Rules screen restates Spec 7 in plain language and, at a table, shows that table's settings.
- [x] **Step 4: Run the same command.** Expected: PASS.
- [x] **Step 5: Commit** `add pausing, spectators, messages and game end`

---

### Task 13: Phones, installing and accessibility

**Files:**
- Create: `public/manifest.webmanifest`, `public/sw.js`, `public/icons/` (192, 512, 512 maskable, 180 Apple touch), `playwright.config.ts`
- Modify: `index.html`, `src/client/main.tsx`, `src/client/styles.css`
- Test: `test/e2e/layout.spec.ts`

**Interfaces:**
- Produces: Playwright projects `chromium`, `firefox`, `webkit`; `test/e2e/support.ts` with `openPlayers(browser, names: string[]): Promise<Page[]>`, starting the built server on a free port with a temporary `DATA_DIR`

- [x] **Step 1: Write the failing layout tests.** At 360x640, 390x844, 844x390, 768x1024 and 1440x900, in the bidding, playing, summary and pause states: `document.scrollingElement.scrollWidth <= innerWidth`; all 13 cards are inside the viewport and at least 24 px of each is tappable; buttons are at least 44 px tall, except bid buttons at 36 px; the prompt does not cover the hand.
- [x] **Step 2: Run `npm run build && npx playwright test layout`.** Expected: FAIL.
- [x] **Step 3: Implement.** Use `viewport-fit=cover`, safe-area insets and `100dvh`. The manifest is `standalone`, starts at `/`, and is named "Spades". The service worker caches only a small offline page for failed navigations, never API responses or hands.
- [x] **Step 4: Run the same command.** Expected: PASS in all three browsers.
- [x] **Step 5: Run an automated accessibility check** (`@axe-core/playwright`) on home, lobby and table. Expected: no serious or critical findings.
- [x] **Step 6: Commit** `add installable, responsive layout`

---

### Task 14: Full-game tests

**Files:**
- Test: `test/e2e/game.spec.ts`

**Interfaces:**
- Consumes: `openPlayers` from Task 13
- Produces: server option `TEST_SEED`, honoured only when `NODE_ENV=test`, which makes deals repeatable

- [x] **Step 1: Write the tests**

1. `four people choose seats, play to a low target of 100, see a winner and rematch`
2. `a player closes their browser mid-hand, reopens it and has the same cards`
3. `a player moves to a new device with their player code mid-hand without the host`
4. `the host drops, hosting passes, the new host opens the seat, a newcomer claims it and the hand finishes`
5. `an ineligible spectator cannot claim; the host cancels the hand; then they can`
6. `blind nil made and failed both score correctly`
7. `the server is killed mid-hand and restarted; all four pages recover without a reload by hand`
8. `WebSocket traffic recorded on a spectator's page contains no card from a hand they are not watching`

- [x] **Step 2: Run `npm run e2e`.** Expected: PASS. Fix any defect with a failing unit test first, in the task's area that owns the code.
- [x] **Step 3: Commit** `add full-game tests`

---

### Task 15: Deployment

**Files:**
- Create: `deploy/Caddyfile`, `deploy/spades.service`, `deploy/backup.ts`, `deploy/spades-backup.service`, `deploy/spades-backup.timer`, `deploy/update.sh`, `docs/deploy.md`
- Modify: `README.md`
- Test: `test/server/backup.test.ts`

**Interfaces:**
- Produces: `backup(dbPath: string, dir: string, keep: number, now: Date): string` (path of the new copy)

- [x] **Step 1: Write the failing test:** `backing up a database that is in use gives a readable copy, and only the newest 7 remain`.
- [x] **Step 2: Run `npx vitest run test/server/backup.test.ts`.** Expected: FAIL.
- [x] **Step 3: Implement the backup** with `VACUUM INTO`. Run the test again. Expected: PASS.
- [x] **Step 4: Write the deployment files.**
  - `Caddyfile`: the hostname from `{$SITE_HOST}`, `encode`, and `reverse_proxy 127.0.0.1:3000`
  - `spades.service`: unprivileged `spades` user, `Restart=always`, `DATA_DIR=/var/lib/spades`, starts on boot
  - Timer: nightly, keeping 7 copies in `/var/lib/spades/backups`
  - `update.sh`: pull, `npm ci`, build, back up, restart, then check `/healthz`; if any step before the restart fails, the running version is left alone
- [x] **Step 5: Write `docs/deploy.md`** from fresh VM to working site: check whether ports 80 and 443 are in use (`sudo ss -ltnp`); check the DuckDNS name resolves to the VM's public IP; open both ports in the Oracle network rules and in the VM's iptables, saved across reboots; install Node 24+ and Caddy; create the user; install, start and verify; update; restore a backup; copy backups off the VM with `scp`; Oracle's idle-machine rule; installing on iPhone and Android. Use `your-name.duckdns.org` as the placeholder, never the real name.
- [x] **Step 6: Commit** `add deployment files and guide`
- [ ] **Step 7: With the user, deploy and check on real devices.** The user runs or approves each command on the VM. Confirm: HTTPS is valid; the app installs on an iPhone and an Android phone; a player code works in the iPhone home-screen app; locking a phone for a minute and unlocking returns to the live table; a reboot brings the site back.
