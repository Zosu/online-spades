/**
 * @file Command: photographs the main screens, and can film a whole hand, for checking by eye.
 *
 * It builds the site, runs the Playwright files in `scripts/shots`, and makes a page of the results with
 * `lib/gallery.ts`. Run it with --help for usage, or see docs/scripts.md.
 */

import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { git, packageCommand, positiveInteger, Problem, readOptions, ROOT, runMain, runNode, VERIFY_DIR } from './lib/cli.ts'
import type { ShotDiff } from './lib/gallery.ts'
import { diffShots, gallery, readShots } from './lib/gallery.ts'

const HELP = `
Photographs the main screens at every tested size, for looking at by eye.

  npm run shots                          every screen, about a minute
  node scripts/shots.ts --film           also films a whole hand at real speed, about two minutes
  node scripts/shots.ts --only-film      only the film
  node scripts/shots.ts --seed 7         repeatable deal seed for screen shots
  node scripts/shots.ts --compare DIR    flag pictures whose bytes differ from baseline folder DIR

It builds the site, plays on a temporary server, and puts everything in the screenshots folder with
a page to look through it all. It replaces what was there before. Don't run it during npm run verify:
both build the site.
Exit code: 0 if every picture was taken, 1 if not, 2 if the command was used wrongly.
`

/** Where the pictures go. Emptied at the start of every run. Not in Git. */
const OUT = join(ROOT, 'screenshots')

/** SHA-256 hash of every screenshot PNG inside a folder. */
function hashFolder(dir: string): Record<string, string> {
  return Object.fromEntries(readShots(readdirSync(dir)).map(s => [
    s.file,
    createHash('sha256').update(readFileSync(join(dir, s.file))).digest('hex'),
  ]))
}

/** Builds, photographs and writes the gallery. Returns 1 if any picture could not be taken. */
async function main(): Promise<number> {
  const { values } = readOptions(HELP, {
    film: { type: 'boolean' },
    'only-film': { type: 'boolean' },
    seed: { type: 'string' },
    compare: { type: 'string' },
  })
  const seed = values.seed === undefined ? undefined : String(positiveInteger('seed', values.seed as string))
  const compareDir = values.compare ? resolve(values.compare as string) : undefined
  if (compareDir && !existsSync(compareDir)) throw new Problem(`Baseline folder does not exist: ${compareDir}`)
  if (compareDir && resolve(compareDir) === resolve(OUT)) {
    throw new Problem('Baseline folder cannot be screenshots/ itself because each run replaces it. Copy it somewhere else first.')
  }

  const film = Boolean(values.film || values['only-film'])
  const which = values['only-film'] ? ['film.shots.ts'] : film ? [] : ['screens.shots.ts']
  rmSync(OUT, { recursive: true, force: true })
  mkdirSync(OUT, { recursive: true })
  mkdirSync(VERIFY_DIR, { recursive: true })

  const built = await runNode([packageCommand('vite', 'vite'), 'build'], join(VERIFY_DIR, 'shots-build.log'))
  if (built.code !== 0) throw new Problem(`The site did not build:\n${built.output}`)
  const log = join(VERIFY_DIR, 'shots.log')
  const { code, output } = await runNode(
    [packageCommand('@playwright/test', 'playwright'), 'test', '--config', 'scripts/shots/playwright.config.ts', ...which],
    log,
    { SHOTS_DIR: OUT, ...(seed ? { SHOTS_SEED: seed } : {}) },
  )

  const shots = readShots(readdirSync(OUT))
  let diff: ShotDiff | undefined
  if (compareDir) {
    diff = diffShots(hashFolder(OUT), hashFolder(compareDir))
    if (diff.changed.length > 0) {
      const beforeDir = join(OUT, 'baseline')
      mkdirSync(beforeDir, { recursive: true })
      for (const file of diff.changed) copyFileSync(join(compareDir, file), join(beforeDir, file))
    }
  }
  const page = join(OUT, 'index.html')
  writeFileSync(page, gallery(shots, film && code === 0, `Spades screens, ${git(ROOT, 'rev-parse', '--short', 'HEAD')}, ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`, diff))
  console.log(`${shots.length} pictures${film ? ' and a film' : ''}. Open ${pathToFileURL(page).href}`)
  if (diff) console.log(`Compared with baseline: ${diff.changed.length} changed, ${diff.added.length} added, ${diff.removed.length} removed, ${diff.unchanged.length} unchanged.`)
  if (code !== 0) console.error(`Something could not be photographed. See ${log}\n${output.slice(-1500)}`)
  return code === 0 ? 0 : 1
}

if (import.meta.main) await runMain(main)
