import type { RewardSuggestion } from '../types'

interface RewardIdeaInboxProps {
  suggestions: RewardSuggestion[]
  onDecide: (suggestion: RewardSuggestion, approve: boolean) => void
}

/** Treats that kids asked for and a grown-up still has to add to the shop or decline. Renders nothing when there are none. */
export default function RewardIdeaInbox({ suggestions, onDecide }: RewardIdeaInboxProps) {
  if (suggestions.length === 0) return null
  return (
    <section aria-labelledby="reward-ideas-heading" className="rounded-3xl bg-sunny-50 p-4">
      <h3 id="reward-ideas-heading" className="mb-3 text-xl text-grape-900">
        💡 Reward ideas from kids <span className="chip ml-1 bg-white text-grape-700 shadow-chunky">{suggestions.length}</span>
      </h3>
      <ul className="space-y-3">
        {suggestions.map((suggestion) => (
          <li key={suggestion.id} className="flex flex-col gap-3 rounded-2xl bg-white px-4 py-3 sm:flex-row sm:items-center">
            <div className="flex min-w-0 items-center gap-3 sm:flex-1">
              <span className="text-3xl" aria-hidden="true">
                {suggestion.emoji || '🎁'}
              </span>
              <div className="min-w-0">
                <p className="break-words font-bold text-grape-900">{suggestion.name}</p>
                <p className="text-sm text-grape-700">
                  {suggestion.child_name ?? 'A kid'} suggests it · ⭐ {suggestion.cost} {suggestion.cost === 1 ? 'star' : 'stars'}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <button type="button" className="btn-success btn-sm" onClick={() => onDecide(suggestion, true)}>
                ✅ Add to shop
              </button>
              <button type="button" className="btn-ghost btn-sm" onClick={() => onDecide(suggestion, false)}>
                ✖️ Decline
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
