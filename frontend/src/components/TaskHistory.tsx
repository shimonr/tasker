import type { StatusLog } from '../types'
import { dayLabel, historyLine } from '../lib/tasks'

interface TaskHistoryProps {
  /** Newest first, as the server sends them. */
  entries: StatusLog[]
}

const DAY = { weekday: 'short', month: 'short', day: 'numeric' } as const

/** A mission's history as a timeline: one line per thing that happened, with the time and, for a repeat, its day. */
export default function TaskHistory({ entries }: TaskHistoryProps) {
  if (entries.length === 0) return <p className="rounded-2xl bg-grape-50 px-4 py-3 text-grape-700">No history yet.</p>
  return (
    <ol aria-label="Mission history" className="space-y-2">
      {entries.map((entry) => (
        <li key={entry.id} className="rounded-2xl bg-grape-50 px-4 py-3">
          <p className="text-sm text-grape-400">
            {new Date(entry.at).toLocaleString()}
            {entry.occurrence_date && ` · for ${dayLabel(entry.occurrence_date, DAY)}`}
          </p>
          <p className="mt-1 break-words font-bold text-grape-900">{historyLine(entry)}</p>
          {entry.note && <p className="mt-1 break-words text-sm text-grape-700">{entry.note}</p>}
        </li>
      ))}
    </ol>
  )
}
