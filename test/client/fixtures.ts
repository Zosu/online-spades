/**
 * @file Views for component tests, made by the real server code so that they can't drift from what it sends.
 */

import { PRESETS } from '../../src/shared/face.ts'
import { EVERYONE } from '../server/driver.ts'
import type { TableState } from '../../src/server/table.ts'
import { viewFor } from '../../src/server/view.ts'
import type { TableView } from '../../src/shared/protocol.ts'

const people = new Map(EVERYONE.map((id, i) => [id, { id, name: id[0]!.toUpperCase() + id.slice(1), face: PRESETS[i]! }]))

/** What the real server would send this person. */
export const seenBy = (viewer: string, table: TableState, connected: string[] = EVERYONE): TableView =>
  viewFor(table, viewer, people, connected, new Set(connected))
