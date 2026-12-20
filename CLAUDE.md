# Spades Online

A private, self-hosted four-player Spades site. Start here:

1. `docs/HANDOFF.md`: current state, what to do next, and lessons so far. **Read this first.**
2. `docs/LOCAL.md` (if present — ignored by Git): private machine-specific connection details, live VM state, and ops notes.
3. `docs/superpowers/specs/2026-12-18-spades-online-design.md`: approved requirements. This decides what the game does.
4. `docs/superpowers/plans/2026-12-18-spades-online.md`: the build plan, with a checkbox for each step.

## Prefer scripts for deterministic work

If a job has one right way to do it and needs no judgement, a script should do it, not you by hand. The user asked for this.

- Before doing such a job, look in `docs/scripts.md` for a script that already does it.
- If there is none and the job is likely to come up again, write one, with tests, `--help` and an entry in `docs/scripts.md`.
- If a script gets something wrong, fix the script. Don't work around it by hand.
- Keep judgement for yourself: whether a screen looks right, why something broke, what to build, and what to write in the notes.

The scripts so far:

- `npm run verify:quick` while working, and `npm run verify` before calling a branch ready to release.
- `npm run shots` to look at screens, with `--film` after changing an animation.
- `npm run release` to merge, push and update the live site, only in a session the user has asked to do releases.
- `npm run audit-game` to check games from the live log.

## Check the branch before committing

Another session may have switched branches in this folder. Run `git branch --show-current` first, and never commit to `main` unless you are doing a release.

## Keep the handoff notes current

`docs/HANDOFF.md` must always let a new session continue without the earlier conversation.

- Update it at the end of every task, in the same commit as the work, and before stopping partway through a task.
- Tick the plan's checkboxes as steps are finished.
- Record: what is done and how it was checked, the exact next step, anything half-finished or failing, differences from the plan and why, decisions the user made, and surprises that cost time.
- Rewrite "Current state" and "Next step" each time. Add to the logs below them; don't erase entries.
- Never claim something works unless it was checked. Say what was not checked.
- Never put secrets or private details in any tracked file or commit message: no player codes, keys, access tokens, real hostnames, IP addresses, personal email addresses, SSH aliases, server specs/versions, live user/table counts, deploy timestamps, or real player names. Keep machine-specific ops notes in `docs/LOCAL.md` (ignored by Git).
- Never stage or commit `References/`, `.env*`, database files (`*.db`, `*.sqlite*`), keys (`*.pem`, `*.key`), or `docs/releases.md`.
- Always commit with GitHub's noreply email (verify with `git config user.email`) and keep the pre-commit hook enabled (`npm run hooks`, plus a local `.private-terms` file for sensitive names/aliases).

## Security & privacy when changing code

- Treat the public source code as visible to attackers who may also discover the live URL through Certificate Transparency logs.
- Never trust client input: validate with Zod schemas on the server, keep SQLite queries parameterized, and route card visibility through `visibleSeats`.
- Bound all in-memory caches, maps, queues, and rate limiters; add per-IP and global caps for unauthenticated or account-creating endpoints.
- Keep `HttpOnly`, `SameSite`, `Secure` cookies, CSP headers, origin checks, log escaping, and non-root build isolation intact.
- Run `npm run check-private` before finishing a branch that adds docs, scripts, or config.

If the user changes a requirement, update the requirements document too, and log the decision.
