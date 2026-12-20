/**
 * @file Another player's statistics, opened from the table.
 */

import { useEffect, useState } from 'react'
import type { PersonStats as Person } from '../api.ts'
import { getStats, problemText } from '../api.ts'
import { StatsTable } from '../StatsTable.tsx'
import { Dialog, Problem } from '../ui.tsx'

/** Fetches and shows one person's statistics. */
export function PersonStats({ id, name, onClose }: { id: string; name: string; onClose: () => void }) {
  const [person, setPerson] = useState<Person | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    let current = true
    getStats(id).then(p => { if (current) setPerson(p) }, e => { if (current) setProblem(problemText(e)) })
    return () => { current = false }
  }, [id])
  return (
    <Dialog title={name} onClose={onClose}>
      {person ? <StatsTable stats={person.stats} /> : problem ? <Problem text={problem} /> : <p>Loading…</p>}
      <button type="button" onClick={onClose}>Close</button>
    </Dialog>
  )
}
