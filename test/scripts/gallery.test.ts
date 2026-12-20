/**
 * @file The page that shows the pictures of the screens.
 */

import { expect, test } from 'vitest'
import { diffShots, gallery, readShots } from '../../scripts/lib/gallery.ts'

test('pictures are grouped by screen and ordered by width', () =>
  expect(readShots(['02 home--844x390.png', 'index.html', '01 a--360x640.png', '02 home--1440x900.png', '02 home--360x640.png']).map(s => s.file))
    .toEqual(['01 a--360x640.png', '02 home--360x640.png', '02 home--844x390.png', '02 home--1440x900.png']))

test('the page shows every picture, and the film only if there is one', () => {
  const shots = readShots(['01 a & b--360x640.png'])
  expect(gallery(shots, false, 'T')).toContain('src="01%20a%20%26%20b--360x640.png"')
  expect(gallery(shots, false, 'T')).toContain('01 a &#38; b at 360x640')
  expect(gallery(shots, false, 'T')).not.toContain('<video')
  expect(gallery(shots, true, 'T')).toContain('<video')
})

test('compares screenshot hashes and highlights changed and added images', () => {
  const diff = diffShots(
    { '01 a--360x640.png': 'h1', '02 b--360x640.png': 'new', '03 c--360x640.png': 'h3' },
    { '01 a--360x640.png': 'h1', '02 b--360x640.png': 'old', '04 d--360x640.png': 'h4' },
  )
  expect(diff).toEqual({
    changed: ['02 b--360x640.png'],
    added: ['03 c--360x640.png'],
    removed: ['04 d--360x640.png'],
    unchanged: ['01 a--360x640.png'],
  })
  const html = gallery(readShots(['01 a--360x640.png', '02 b--360x640.png', '03 c--360x640.png']), false, 'T', diff)
  expect(html).toContain('1 changed, 1 added, 1 removed, 1 unchanged')
  expect(html).toContain('href="baseline/02%20b--360x640.png"')
  expect(html).toContain('class="added"')
})
