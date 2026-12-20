/**
 * @file Builds the page that shows the pictures taken by `scripts/shots.ts`.
 */

/** One picture: its file, the screen it shows and the window size, such as "360x640". */
export interface Shot { file: string; screen: string; size: string }

/** Reads names like "06 bidding--360x640.png". Other files are ignored. */
export function readShots(files: readonly string[]): Shot[] {
  return files.flatMap(file => {
    const [, screen, size] = /^(.+)--(\d+x\d+)\.png$/.exec(file) ?? []
    return screen && size ? [{ file, screen, size }] : []
  }).sort((a, b) => a.screen.localeCompare(b.screen) || parseInt(a.size) - parseInt(b.size))
}

/** Makes text safe to put into HTML. */
const escape = (text: string) => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)

/** A page showing every screen in a row, one picture for each size. */
export function gallery(shots: readonly Shot[], film: boolean, title: string): string {
  const screens = [...new Set(shots.map(s => s.screen))]
  /** One screen, with its pictures side by side. */
  const row = (screen: string) => `<section><h2>${escape(screen)}</h2><div>${shots.filter(s => s.screen === screen).map(s => {
    const address = escape(encodeURIComponent(s.file))
    return `<figure><a href="${address}"><img src="${address}" alt="${escape(`${s.screen} at ${s.size}`)}" loading="lazy"></a><figcaption>${s.size}</figcaption></figure>`
  }).join('')}</div></section>`
  const video = '<section><h2>A whole hand</h2><p>The label says who won each trick. Check that the cards go there.</p><video src="hand.webm" controls></video></section>'
  return `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escape(title)}</title>
<style>
body { margin: 16px; background: #222; color: #eee; font: 16px/1.4 system-ui, sans-serif; }
div { display: flex; gap: 12px; align-items: start; overflow-x: auto; }
figure { margin: 0; text-align: center; }
img { height: 420px; border: 1px solid #555; }
video { max-width: 100%; }
a { color: inherit; }
</style>
<h1>${escape(title)}</h1>
${film ? video : ''}
${screens.map(row).join('\n')}
</html>
`
}
