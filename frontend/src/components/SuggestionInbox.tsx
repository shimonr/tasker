import type { Suggestion } from '../types'
import CollapsibleSection from './CollapsibleSection'

interface SuggestionInboxProps {
  suggestions: Suggestion[]
  onDecide: (suggestion: Suggestion, approve: boolean) => void
  /** Passed to the section: a new value opens it. */
  reveal?: number
  /** Passed to the section: whether it starts open. */
  defaultOpen?: boolean
}

/** Missions that kids asked for and a grown-up still has to approve or decline. Renders nothing when there are none. */
export default function SuggestionInbox({ suggestions, onDecide, reveal, defaultOpen }: SuggestionInboxProps) {
  if (suggestions.length === 0) return null
  return (
    <CollapsibleSection id="parent-ideas" title={`💡 Ideas from your kids (${suggestions.length})`} className="card mb-6 border-bubble-200 bg-bubble-50" reveal={reveal} defaultOpen={defaultOpen}>
      <ul className="space-y-3">
        {suggestions.map((suggestion) => (
          <li key={suggestion.id} className="flex flex-col gap-3 rounded-2xl bg-white px-4 py-3 sm:flex-row sm:items-center">
            <div className="min-w-0 sm:flex-1">
              <p className="break-words font-bold text-grape-900">
                {suggestion.child_name} suggests “{suggestion.title}”
              </p>
              {suggestion.description && <p className="break-words text-sm text-grape-700">{suggestion.description}</p>}
            </div>
            <div className="flex shrink-0 gap-2">
              <button type="button" className="btn-success btn-sm" onClick={() => onDecide(suggestion, true)}>
                ✅ Approve
              </button>
              <button type="button" className="btn-ghost btn-sm" onClick={() => onDecide(suggestion, false)}>
                ✖️ Decline
              </button>
            </div>
          </li>
        ))}
      </ul>
    </CollapsibleSection>
  )
}
