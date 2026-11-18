import { useState } from 'react'
import type { CoinChange } from '../types'
import { formatDate } from '../lib/tasks'

interface CoinChangeListProps {
  changes: CoinChange[]
  /** Parents can undo a change. Tapping Undo once asks for a second tap. */
  onDelete?: (change: CoinChange) => void
}

/** This period's coin changes, newest first, with the reason and who made it. */
export default function CoinChangeList({ changes, onDelete }: CoinChangeListProps) {
  const [armed, setArmed] = useState<number | null>(null)

  if (changes.length === 0) return <p className="rounded-2xl bg-grape-50 px-4 py-3 text-grape-700">No coin changes yet</p>
  return (
    <ul aria-label="Coin changes" className="space-y-2">
      {changes.map((change) => {
        const good = change.kind === 'good'
        const confirming = armed === change.id
        return (
          <li key={change.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-white px-4 py-3 shadow-chunky">
            <span className="text-2xl" aria-hidden="true">
              {good ? '🎁' : '⚠️'}
            </span>
            <div className="min-w-0 flex-1">
              <p className="break-words font-bold text-grape-900">{change.reason}</p>
              <p className="text-sm text-grape-700">
                {change.parent_name && `${change.parent_name} · `}
                {formatDate(change.created_at)}
              </p>
            </div>
            <span className={`chip font-bold ${good ? 'bg-leaf-100 text-leaf-600' : 'bg-rose-100 text-rose-600'}`}>
              {good ? '+' : '−'}
              {change.amount}
            </span>
            {onDelete && (
              <button
                type="button"
                aria-label={`Undo ${change.reason}`}
                className={`${confirming ? 'btn-danger' : 'btn-ghost'} btn-sm`}
                onClick={() => {
                  if (!confirming) {
                    setArmed(change.id)
                    return
                  }
                  setArmed(null)
                  onDelete(change)
                }}
              >
                {confirming ? 'Tap again to undo' : '↩️ Undo'}
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}
