# Testing

How to check that the game works, from quick checks to playing it yourself. Everything runs on your own computer with temporary data. Nothing here touches the live site or its profiles.

The commands are for PowerShell, in the project folder. You need Node 24 or later, and `npm install` once.

## The short way

One command runs everything in the right order and says whether it all passed. It takes about 15 minutes:

```powershell
npm run verify
```

This one skips the slow parts and takes under a minute:

```powershell
npm run verify:quick
```

[Scripts](scripts.md) explains both. The rest of this page is for running one kind of test, or finding out why one failed.

## Which tests to run

| You changed | Run |
|---|---|
| Anything | Unit tests and the type check |
| Screens, layout or animations | Also the browser tests, and look at it yourself |
| Rules, scoring, settings or bots | Also the simulated games |
| Anything going to the live site | All of them, with `npm run verify`. A release needs it |

## Quick checks

```powershell
npm test
```

```powershell
npm run typecheck
```

The unit tests cover the rules, scoring, settings, server, bots and screens, and take about 15 seconds. To run one file, or only tests whose name contains some text:

```powershell
npx vitest run test/shared/hand.test.ts
```

```powershell
npx vitest run -t "blind nil"
```

## Browser tests

These start a real server for each test and play in real browsers. They test the **built** site, so build first, every time the code has changed:

```powershell
npm run build
```

The first time, install the browsers. It downloads several hundred MB:

```powershell
npx playwright install
```

Do this in your own terminal even if Claude has already run these tests on the same computer. The Claude app keeps its downloads in a private folder that other programs can't see. Without your own copy, every browser test fails with "Executable doesn't exist".

Run Chromium (the engine in Chrome and Edge) and WebKit (Safari's engine). This takes about 6 minutes:

```powershell
npx playwright test --trace off --project=chromium --project=webkit
```

Then Firefox, about 4 minutes:

```powershell
npx playwright test --trace off --project=firefox
```

Inside the Claude app on the main development PC, Firefox and visible browser windows don't start ("side-by-side configuration is incorrect", or "spawn UNKNOWN"). For Firefox there, use the copy in `.superpowers/browsers`:

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH="$PWD\.superpowers\browsers"; npx playwright test --trace off --project=firefox; Remove-Item Env:PLAYWRIGHT_BROWSERS_PATH
```

`npm run e2e` builds and runs all three in one go, where Firefox starts normally.

| File in `test/e2e` | What it checks |
|---|---|
| `game.spec.ts` | Full games, drops, changing players, spectators, a server crash |
| `bots.spec.ts` | Games with bots, filling in and taking over |
| `trade.spec.ts` | Trading a card after a blind nil |
| `layout.spec.ts` | Everything fits and can be read at six screen sizes, accessibility, installing |
| `steady.spec.ts` | Nothing moves at the table or in the lobby |
| `animation.spec.ts` | Cards are dealt, turned, played and collected correctly |

### One test at a time

By file, or by words in the test's name. Add `--headed` to watch it in a browser window. Tests with four players open four windows:

```powershell
npx playwright test --project=chromium --headed -g "a bot trades with its blind nil partner"
```

### When one fails

1. Read the message. Layout tests name the stage, the screen size and what is wrong.
2. Run that test again by itself. A few depend on timing and can fail on a busy computer.
3. If it passes alone, repeat it before trusting it: add `--repeat-each=5`.
4. If it still fails, record it and step through what happened. The trace is saved under `test-results`, and the failure message gives the exact `show-trace` command to open it:

```powershell
npx playwright test --project=chromium --trace on -g "part of the test name"
```

### For dependable results

- Don't build while browser tests run. It replaces the files they are testing.
- Don't run two browser runs at once, or other heavy work beside them.

## Simulated games

Bots play each other with random settings, and the run stops if any rule is broken:

```powershell
node test/sim/run.ts --games 500 --mixed
```

500 games take about 2 minutes, and 5,000 about 20. `npm run verify` plays 5,000 in a few minutes by splitting them between processes. Some games have no winner after 60 hands, because some random settings make winning very hard. That is not a fault.

To compare two bot strengths:

```powershell
node test/sim/run.ts --games 1000 --a hard --b medium
```

## Looking at the screens

`npm run shots` photographs every main screen at six sizes, and can film a hand. [Scripts](scripts.md) explains how.

## Playing it yourself

Build, then start the game on your own computer:

```powershell
npm run build; $env:COOKIE_SECURE='false'; npm run start
```

Open <http://localhost:3000>, create a table, sit down and add three bots. Press Ctrl+C in the terminal to stop. Profiles and tables made this way are kept in the `data` folder on your computer.

For a second player, open a private window or another browser, because each browser keeps its own profile. Worth looking at by hand, since tests can miss them:

- **Movement:** deal, look at your cards, play, win a trick, break spades. Watch where each trick goes.
- **Phone sizes:** press F12, then Ctrl+Shift+M in Chrome or Edge. Try upright and sideways.
- **Feel:** pace, wording, and whether it is clear what to do next.

The tests cannot replace a real phone. Check one after a change to the screens goes live.

## After updating the live site

[Setting up the server](deploy.md) explains updating, and "The log" there explains how to read what happened in a game. Afterwards, open the site, check that a table can be created, and play a hand with bots. `npm run audit-game` then checks every card of it.

## Adding tests

- Write the test first and watch it fail, so you know it can catch the problem.
- Put rules in `test/shared`, server behaviour in `test/server` and screens in `test/client`. Use `test/e2e` only for what needs a real browser.
- To check something that moves, record a video. Positions read from the page can be right while the browser draws something else. This has happened: see "Findings worth keeping" in the [working notes](HANDOFF.md).
