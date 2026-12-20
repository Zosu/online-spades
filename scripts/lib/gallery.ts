/**
 * @file Builds the page that shows the pictures taken by `scripts/shots.ts`.
 */

/** One picture: its file, the screen it shows and the window size, such as "360x640". */
export interface Shot { file: string; screen: string; size: string; status?: 'changed' | 'added' | 'unchanged' }

/** Summary of comparing a screenshot run against an earlier baseline folder. */
export interface ShotDiff {
  changed: string[]
  added: string[]
  removed: string[]
  unchanged: string[]
}

/** Reads names like "06 bidding--360x640.png". Other files are ignored. */
export function readShots(files: readonly string[]): Shot[] {
  return files.flatMap(file => {
    const [, screen, size] = /^(.+)--(\d+x\d+)\.png$/.exec(file) ?? []
    return screen && size ? [{ file, screen, size }] : []
  }).sort((a, b) => a.screen.localeCompare(b.screen) || parseInt(a.size) - parseInt(b.size))
}

/** Compares hashes of current and baseline screenshots by filename. */
export function diffShots(current: Record<string, string>, baseline: Record<string, string>): ShotDiff {
  const changed: string[] = []
  const added: string[] = []
  const unchanged: string[] = []
  for (const [file, hash] of Object.entries(current)) {
    if (!(file in baseline)) added.push(file)
    else if (baseline[file] !== hash) changed.push(file)
    else unchanged.push(file)
  }
  const removed = Object.keys(baseline).filter(file => !(file in current))
  return { changed: changed.sort(), added: added.sort(), removed: removed.sort(), unchanged: unchanged.sort() }
}

/** Makes text safe to put into HTML. */
const escape = (text: string) => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)

/** A page showing every screen in a row, one picture for each size. */
export function gallery(shots: readonly Shot[], film: boolean, title: string, diff?: ShotDiff): string {
  const screens = [...new Set(shots.map(s => s.screen))]
  const statusOf = (file: string) => !diff ? undefined : diff.added.includes(file) ? 'added' : diff.changed.includes(file) ? 'changed' : 'unchanged'
  /** One screen, with its pictures side by side. */
  const row = (screen: string) => {
    const items = shots.filter(s => s.screen === screen)
    const dirty = items.some(s => { const st = statusOf(s.file); return st === 'changed' || st === 'added' })
    const heading = dirty ? `${escape(screen)} <span class="badge">updated</span>` : escape(screen)
    return `<section><h2>${heading}</h2><div>${items.map(s => {
      const address = escape(encodeURIComponent(s.file))
      const st = statusOf(s.file)
      const label = st && st !== 'unchanged' ? `${s.size} (${st})` : s.size
      const baseline = st === 'changed' ? ` · <a href="baseline/${address}">before</a>` : ''
      return `<figure class="${st ?? ''}"><a href="${address}"><img src="${address}" alt="${escape(`${s.screen} at ${s.size}`)}" loading="lazy"></a><figcaption>${label}${baseline}</figcaption></figure>`
    }).join('')}</div></section>`
  }
  const summary = diff
    ? `<p class="summary">Compared with baseline: ${diff.changed.length} changed, ${diff.added.length} added, ${diff.removed.length} removed, ${diff.unchanged.length} unchanged.</p>`
    : ''
  const video = '<section><h2>A whole hand</h2><p>The label says who won each trick. Check that the cards go there.</p><video src="hand.webm" controls></video></section>'
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(title)}</title>
<style>
body { margin: 16px; background: #222; color: #eee; font: 16px/1.4 system-ui, sans-serif; }
div { display: flex; gap: 12px; align-items: start; overflow-x: auto; }
figure { margin: 0; text-align: center; }
figure.changed img { border-color: #f5b942; border-width: 2px; }
figure.added img { border-color: #5fd18b; border-width: 2px; }
.badge { font-size: 12px; padding: 2px 6px; border-radius: 4px; background: #f5b942; color: #111; vertical-align: middle; }
.summary { color: #ccc; }
img { height: 420px; border: 1px solid #555; }
video { max-width: 100%; }
a { color: inherit; }
</style>
<h1>${escape(title)}</h1>
${summary}
${film ? video : ''}
${screens.map(row).join('\n')}
</html>
`
}
