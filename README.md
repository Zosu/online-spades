# Spades Online

A private, self-hosted site for playing four-player Spades with friends, on computers and phones. It plays much like the game on cardgames.io, and adds choosing your seat, rejoining after a lost connection, spectators, handing your seat to someone else, blind nil with a card trade between partners, and optional bots.

- [Setting up the server](docs/deploy.md)
- [Testing](docs/testing.md)
- [Scripts for checking, releasing and auditing](docs/scripts.md)
- [Releases](docs/releases.md)
- [What it does, in full](docs/superpowers/specs/2026-12-18-spades-online-design.md)
- [Current state and working notes](docs/HANDOFF.md)

## Working on it

Needs Node 24 or later.

```bash
npm install
npm run build
COOKIE_SECURE=false npm run server   # the game server, on port 3000
npm run dev                          # in a second terminal: the site, with live reloading
```

In PowerShell, set the variable first: `$env:COOKIE_SECURE = 'false'; npm run server`

| Command | What it does |
|---|---|
| `npm run verify` | Everything below that checks the game, in the right order. `npm run verify:quick` skips the slow parts |
| `npm test` | Rules, server and screen tests |
| `npm run typecheck` | Type checking |
| `npm run e2e` | Full games in real browsers. First time: `npx playwright install` |
| `npm run simulate -- --games 1000 --mixed` | Games between bots with random settings, looking for broken rules |
| `npm run simulate -- --a hard --b medium` | Compares two bot strengths |

The code is in `src/shared` (the rules), `src/server` and `src/client`.

This project was created using AI tools