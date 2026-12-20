# Scripts

Jobs that should go the same way every time. Run them in the project folder, in PowerShell or any other terminal. Each one explains itself with `--help`.

| I want to | Run | Takes |
|---|---|---|
| Check my changes quickly | `npm run verify:quick` | under a minute |
| Check everything, before a release | `npm run verify` | about 15 minutes |
| Look at every screen | `npm run shots` | about a minute |
| See whether a branch can be released | `npm run release my-branch` | under a minute |
| Release it | `node scripts/release.ts my-branch --yes` | about 2 minutes |
| Check games people have played | `npm run audit-game` | seconds |
| Look for private details in the project | `npm run check-private` | seconds |

Options are easiest to give by running the script directly, such as `node scripts/verify.ts --games 1000`. With `npm run`, they go after `--`.

Every script ends with exit code 0 if all was well, 1 if a check failed, and 2 if it was used wrongly.

## Setting up

Once on each computer:

```powershell
npm install
```

```powershell
npx playwright install
```

```powershell
npm run hooks
```

The last one turns on the check for private details before every commit. `release` and `audit-game` also need SSH access to the VM. Set `SPADES_SSH_HOST` (or pass `--host`) to the alias in `~/.ssh/config`. The VM's address stays in that file and out of the project.

## verify

Runs every check, in an order that keeps them dependable:

1. The type check, unit tests and build, together. If one fails, it stops.
2. The browser tests in Chromium and WebKit, then in Firefox. They never run together, because load makes some of them fail for no reason.
3. 5,000 simulated games, split across processes.

Full output goes to the `.verify` folder, one file per step. The result is saved there too, with the commit it was for. `release` needs a full pass on committed code.

- Don't change files while it runs. If the code changes, the result does not count.
- Only one can run at a time. It also builds the site, so don't run `npm run build` or `npm run shots` beside it.
- Inside the Claude app the normal Firefox can't start, so it uses the copy in `.superpowers/browsers` if there is one.

## shots

Plays on a temporary server and photographs the main screens at six sizes, for looking at by eye. Open `screenshots/index.html` to look through them. Each run replaces the last.

`node scripts/shots.ts --film` also films a whole hand at real speed, with a label saying who won each trick. Use it after any change to the animations. A page can report the right positions while the browser draws something else, and only the film shows that.

To add a screen, add a `shoot(page, '16 name')` to `scripts/shots/screens.shots.ts`.

## release

Without `--yes` it only checks, and changes nothing. It refuses unless:

- everything is committed, and `main` matches GitHub
- the branch goes straight onto `main`
- `npm run verify` passed in full for this code. Later changes to documents are fine
- the new commits contain no private details
- the live site is healthy and nobody is connected

With `--yes` it then merges the branch, pushes `main`, updates the site with `deploy/update.sh`, and checks the result: the version, the services, the database, the backup, and the site from outside. It appends an entry to your local `docs/releases.md` (ignored by Git).

| If | Then |
|---|---|
| Someone connects at the last moment | The branch is merged but the site is not updated. Run the same command again later |
| The connection to the VM breaks partway | Run it again. It looks at what is really there and carries on |
| The new version does not start | The VM goes back to the old one by itself. `main` still has the new code, so fix it on a new branch |
| A check fails afterwards | It says which, and records it. See [Setting up the server](deploy.md), "When something is wrong" |

Three things stay with a person: playing a hand on the live site, updating the [working notes](HANDOFF.md), and copying changed service files to the VM, which it points out.

## audit-game

Reads the live site's log, replays every card and checks the rules, the winners and the scores. It also counts drops, pauses and errors. It does not use the game's own rules for the cards, so it would notice a fault in them. It only reads.

```powershell
node scripts/audit-game.ts --since "2 days ago" --table ABCDE
```

A hand is marked as not fully checked if the log starts partway through it. The output holds people's names, so don't commit it.

## check-private

Looks for public IP addresses, IPv6 addresses, email addresses, real hostnames (including `.duckdns.org` and `.ts.net`), private keys and access tokens. It names the file and line without repeating what it found. The Git hook checks what is being committed, `release` checks every new commit, and `npm run check-private` checks every file.

To look for anything else, such as a person's name, put it in a file called `.private-terms`, one per line. Git ignores that file. It cannot recognise a player code, because those look like ordinary letters.

In tests and examples, use addresses starting `203.0.113.` and the hostname `your-name.duckdns.org`, which are allowed.

## When to write a script

Prefer a script for any job that has one right way to do it. People and AI sessions both forget steps, change the order, or misread output, and a script doesn't.

| Make it a script if | Leave it to a person or Claude if |
|---|---|
| The steps are the same every time | It depends on what was found along the way |
| The result is plainly right or wrong | It needs an opinion, such as whether a screen looks good |
| The order matters, or a missed step would hurt | It is a decision, or the reason for one |
| It has been done by hand twice | It will never be needed again |

Many jobs are part of each. `npm run shots` takes the pictures, and someone still has to look at them.

## Changing the scripts

- They are TypeScript, run directly by Node, with no packages of their own. Each command is a file in `scripts`, and what it decides is in `scripts/lib`, where it can be tested without a server.
- Their tests are in `test/scripts` and run with `npm test`. The release tests use real Git repositories and a stand-in for the VM.
- Use `readOptions` and `runMain` from `scripts/lib/cli.ts`, so that every script has `--help` and the same exit codes. Throw a `Problem` for anything that can be expected to go wrong, so people see a sentence instead of a stack trace.
- Anything that changes something outside this computer should only check unless it is given `--yes`.
