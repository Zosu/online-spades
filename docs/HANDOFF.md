# Handoff Notes

Last updated: 2026-12-25. The rules for keeping this file current are in `CLAUDE.md`.

Machine-specific connection details, live VM state, and release logs live in `docs/LOCAL.md` and `docs/releases.md` (both ignored by Git, so they stay private).

## Current state

- All the code in the plan is written and reviewed, and merged into `main`.
- An independent reviewer read the initial build branch. Every important finding is fixed, each with a test that failed first where one was possible. Remaining design notes are under "Known problems".
- **Custom faces** are merged into `main`. 350 unit tests pass, and all 13 browser tests pass in Chromium, WebKit and Firefox. Backwards compatibility with the previous database schema was verified. This branch has had no independent review.
- **Security audit & logging** (`src/server/log.ts`, `src/client/reportErrors.ts`): no critical or high-severity problems found. Sign-out, rate limiting, and non-root builds are fixed and merged. Two design choices remain under "Known problems".
- **Optional bots** are built, reviewed, and merged into `main`. 474 unit tests, typecheck, build, 18 browser tests across Chromium/WebKit/Firefox, and 5,000 simulated games passed. No database upgrade is needed.
- **Animation fixes** (flip cards in place on look, stop finished tricks replaying) are merged into `main`. 475 unit tests, typecheck, and 20 browser tests across Chromium/WebKit/Firefox passed.
- **Table polish and blind nil trade** are built, reviewed, and merged into `main`. [Design](superpowers/specs/2026-12-18-table-polish-and-trade-design.md), [plan](superpowers/plans/2026-12-18-table-polish-and-trade.md). 520 unit tests, typecheck, build, 29 browser tests across Chromium/WebKit/Firefox, and 5,000 simulated games passed.
- **Bid box above the hand** is merged into `main`. 520 unit tests, typecheck, build, and 29 browser tests across Chromium, Firefox, and WebKit passed (one flaky WebKit timing failure passed 6 repeats alone).
- **Second round of play notes** (tricks fly to the right winner, more messages/emoji, blind nil 200-point deficit default, breaking-spades graphic, larger messages, spectator card legibility) is merged into `main`. 533 unit tests, typecheck, build, 32 browser tests across Chromium/WebKit/Firefox, and 5,000 simulated games passed.
- **Testing guide:** `docs/testing.md`.
- **Scripts** for checking, releasing, photographing and auditing are merged into `main` (`docs/scripts.md`). Tested on real Git repositories with a stand-in VM. The Git pre-commit hook against private details is configured via `npm run hooks`.
- **Compact message menu** and **dialog focus** and **bubble fade** fixes are merged into `main`.
- **Code comments** branch (`code-comments`) added file headers and function descriptions with no behavioural change.
- **Public repository release:** private ops notes live in gitignored `docs/LOCAL.md`, release logs in gitignored `docs/releases.md`, hardened `.gitignore`, `deploy/spades-auto-updates`, no hardcoded SSH host aliases, expanded `CLAUDE.md` privacy/security rules, strengthened `scripts/lib/private.ts`, bounded `rateLimiter`, per-IP and global table-creation caps, and `MemorySwapMax=100M` in `deploy/spades.service`.
- **Scripts & deterministic checks** (`deterministic-scripts` branch): added `scripts/doctor.ts`, `scripts/pull-backup.ts`, `test/deploy/update.test.ts` (including rollback verification), and `.github/workflows/ci.yml`; separated `nightly` and `deploy` backup retention in `deploy/backup.ts` and `deploy/update.sh`; extended `.githooks/pre-commit` (branch and noreply-email guards) and added `.githooks/commit-msg`; extended `check-private` (commit messages + staged filenames), `verify` (private check, shell syntax, failing Playwright test names), `release` (deploy-file hash drift, DB change warning, backup freshness, timers, public `build-id.txt`), `audit-game` (trade-count checks, restart tracking, warning breakdown, `--redact`), `shots` (`--seed`, `--compare`), and `test/sim/run.ts` (`cli.ts` validation, `--help`, `--min-win-rate`).
- **Numeric table rule inputs** (`numeric-rule-inputs` branch, released as `c619f5f`): replaced numeric rule dropdowns with `inputMode="numeric"` text inputs committing on blur or Enter, added hybrid controls for Losing score (fixed `-` prefix), Bag penalty (`Off` / `Every [field] bags`), and Who can go blind nil (`Anyone` / `A team trailing by [field] or more`, default `200`), and relaxed `settingsSchema` step checks to allow any whole number within shared `SETTING_LIMITS` (widening `blindNilDeficit` to `1`–`1000` or `null`).
- **Backup glob fix** (`fix-backup-glob` branch): fixed `scripts/release.ts` and `scripts/pull-backup.ts` so they list `/var/lib/spades/backups` with `sudo ls -1t` and filter via `grep -E` instead of expanding `*.db` in the non-root shell (which silently returned empty on the `0700` directory).
- **Default spectator view** (`default-spectator-all-hands` branch): changed `DEFAULT_SETTINGS.spectatorView` from `'one'` to `'all'` (`All four hands`); updated the design spec and tests (tests covering one-hand watching now opt in explicitly). Existing saved tables keep their saved setting.
- `References/` is deliberately ignored and never committed (contains cardgames.io reference artwork).

## Next step

1. On real phones (iPhone and Android): play a full game, add to home screen, and verify layout, animations, and trade flow. Then tick plan step 15.7 if everything in it is done.

## How the build is being run

- Keep the working branch separate from `main`; check `git branch --show-current` before committing.
- One session builds a branch in order, then a fresh reviewer checks the whole branch.
- Real-device checks and server state changes require user approval.

## Task progress

| Task | Status | Commit message | How it was checked |
|---|---|---|---|
| 1. Setup, cards, settings | done | add project setup, cards and settings | unit tests and type check |
| 2. Hand engine | done | add hand engine | unit tests for every bidding and play rule |
| 3. Scoring and game flow | done | add scoring and game flow | unit tests, including the worked examples in the requirements |
| 4. Table rules | done | add table rules | unit tests for seats, hosting, pausing, claiming and watching |
| 5. Messages and views | done | add messages and per-person views | unit tests, plus a hidden-card leak check on 40 random games for every kind of viewer |
| 6. Storage, profiles, statistics | done | add storage, profiles and statistics | unit tests, including reopening a database file mid-hand |
| 7. HTTP server | done | add HTTP server | unit tests against a real server on a local port |
| 8. Live connections | done | add live table connections | unit tests with real WebSocket clients: drops, host change, double taps, two tabs, restart mid-hand, failed saves; server start checked |
| 9. Client shell | done | add client shell, connection and profile | unit tests, production build, and a look at the real welcome, home and profile pages at phone size |
| 10. Lobby and settings | done | add lobby and settings | unit tests using states built by the real server rules |
| 11. Playing a hand | done | add playable table | unit tests, and a real 52-card hand played by four browsers and photographed at four screen sizes |
| 12. Pausing, spectators, messages, end | done | add pausing, spectators, messages and game end | unit tests using states built by the real server rules |
| 13. Phones and installing | done | add installable, responsive layout | layout at five screen sizes, accessibility and install checks in Chromium, WebKit and Firefox; offline page checked in Chromium only |
| 14. Full-game tests | done | add full-game tests | 8 full-game tests pass in Chromium, WebKit (twice over) and Firefox |
| 15. Deployment | **live**, phone checks left | add deployment files and guide | deployment guide verified; `update.sh` verified |

Bots:

| Task | Status | Commit message | How it was checked |
|---|---|---|---|
| B1. Seats that hold bots | done | add seats that hold bots | unit tests for adding, removing, returning, takeovers, hosting, pausing, statistics and old saved tables |
| B2. Easy and Medium bots | done | add easy and medium bots | unit tests with example hands; a check on 40 random hands that hidden cards never change a decision; every action legal under unusual settings |
| B3. Simulator and Hard bot | done | add hard bot and game simulator | 5,000 games with random settings and levels broke no rule; on seeds not used for tuning, 2,000 games each, Hard beat Medium 65.0% and Medium beat Easy 87.3% |
| B4. Bots at live tables | done | play bots at live tables | unit tests with real WebSocket clients: pacing, takeovers and returns while a bot is thinking, pauses, restarts, failed saves, hands saved by the previous version, a week with nobody there, logging |
| B5. Screens | done | add bot controls | unit tests of every control as host, player and spectator, using states built by the real server rules |
| B6. Full games in a browser | done | add full-game tests with bots | one person with three bots, a bot filling in and the player returning, a takeover and a crash, plus layout checks, in Chromium, WebKit and Firefox |
| B7. Play testing and review | done | record bot play testing; fix bot nil bids and tricks under unusual settings | play test and version check. One fresh reviewer found no critical problems. Two strategy faults under unusual settings were fixed, each with a test that failed first |

## Decisions log

Made by the user on 2026-12-18 / 2026-12-19:

- Spectator view is a per-game setting: one player's hand, or all four. Scoring and the bid limit are also per-game settings, defaulting to cardgames.io's rules.
- When someone disconnects, the host decides whether to give their seat away. No votes or timers.
- Include emoji and preset messages, avatars, statistics, rematch and game speed.
- Identity uses a private player code. No accounts or passwords.
- One TypeScript app, self-hosted behind Caddy with automatic HTTPS. Everything must be free.
- Approved custom face builder with original art (`docs/superpowers/specs/2026-12-18-custom-faces-design.md`).
- Optional bots with adjustable strength; host can fill seats in the lobby or mid-game; bots never go blind nil; games with bots don't count in statistics.
- Looking at cards turns dealt cards over in place rather than re-dealing.
- Blind nil player and partner trade one card, both choosing at once; both partners may go blind nil; blind nil defaults to trailing by 200 (100 and anyone as choices).
- Prefer scripts for deterministic work (`CLAUDE.md`, `docs/scripts.md`).
- Message menu fits without scrolling on phones and computers.
- Use cardgames.io's 22 emoji and preset phrases (plus five extras); omit the timer prompt.
- Bid box sits above the hand; nothing on screen may shift; sit from the seat itself; values in both card corners.
- Court cards and suits use Nicu Buculei's CC0 "White deck" from OpenClipart (`src/client/art/cards/LICENSE.md`).
- Preparing repo for public visibility: keep private ops notes in gitignored `docs/LOCAL.md` and `docs/releases.md`, no LICENSE file for now, per-IP and global caps for table creation (no invite code).
- Numeric table rules use typed numeric-keypad inputs committing on blur/Enter (Option B), any whole number within sensible bounds (`SETTING_LIMITS`), and a fixed `-` prefix for Losing score.
- Default **Spectators see** setting changed from one player's hand to all four hands (2026-12-25).

## Findings worth keeping

- cardgames.io limits a bid so that partners total at most 13.
- In the references the player to your left is next clockwise, and hands sort hearts, spades, diamonds, clubs, low to high.
- Player identity must be in a server-set `HttpOnly` cookie (Safari clears script-written storage after a week without visits; iOS home-screen apps don't share storage with Safari).
- Cards animate when their element is created, so anything that removes and re-adds a card replays its animation. `test/e2e/animation.spec.ts` counts real animations.
- Table layout rule: nothing in the grid may change size during a game (`test/e2e/steady.spec.ts`).
- CSS `repeat()` is not allowed in the `grid-template` shorthand with named areas.
- The hub's first dealer is random, so server tests must bid by whose turn it is.
- A hand card's accessible name comes from its picture, not from the button.
- A hand has a `trading` phase between bidding and playing; during it `turn` already names the first leader.
- Tricks animate via explicit numeric targets in `Trick.tsx` (CSS variables set after start lag on Chromium's compositor). Check animations with `recordVideo`.
- `npm run simulate -- --games 5000 --mixed` is deterministic per seed and can be split across processes.
- In browser tests, wait for a changed setting to be accepted before changing another.
- `Object.groupBy` needs iOS 17.4; the site targets 16.4.
- `Dialog` in `ui.tsx` moves focus to the dialog itself so the gold focus ring doesn't highlight the first button.
- Each card slot has its own stacking layer so a dimmed `filter` doesn't paint over a playable card.
- `TEST_SEED` works only when `NODE_ENV=test`.
- Taps are guarded for 0.4s (`tapGuard.ts`); unit tests disable it in `test/setup.ts`.
- `ws` drops connections sending >60 pings at once; rate-limit tests send small groups.
- Refused plays omit the card from logs because it is still in someone's hand.
- Raw sockets passed to `upgrade` need an `error` listener so broken connections don't crash the server.
- Faces are saved as named parts (`src/shared/face.ts`); never rename or remove saved names, only add.
- Bot pacing is `BOT_PACE` in `src/server/hub.ts`.
- Some valid settings never end between bots; the simulator caps games at 60 hands.

## Differences from the plan

- A few small shared files were added beyond the planned list (`store.ts`, `router.tsx`, `ui.tsx`, `GameTable.tsx` and similar). Behaviour is unchanged.

## Known problems and things not checked

- Left from review: a page opened during the second or two of a restart shows a bare error; two settings changed within one round trip to the server can undo the first.
- From the security audit, left as design choices:
  - A seated player can watch an opponent's hand with a second profile.
  - Nobody can remove a connected person from a table.
- Occasional timing flakiness observed once in Firefox ("every stage fits every screen") and once in WebKit ("blind nil scores correctly") when running suites concurrently; run suites sequentially when results matter.
- Limits count each IPv6 address separately (matters if IPv6 is enabled; `docs/deploy.md` sets up IPv4 only).
- Trading rollback: a hand caught mid-trade can only be ended by the host (End game); tables saved before trading show it Off until a setting changes.
- Bots: if the only person playing leaves for good and the only spectator has seen cards, the table waits until return or 7-day cleanup.
- Bots: no live-connection test of "Let a bot play" arriving just after reconnect.
- Not checked: real phones, installing to a home screen, updating or restarting during a live game, and `deploy/update.sh` rollback on the real VM (stubbed rollback test added in `test/deploy/update.test.ts`).
