import { FormEvent, useState } from 'react'
import type { RewardSuggestionInput } from '../types'
import EmojiPicker from './EmojiPicker'
import FormField from './FormField'

interface SuggestRewardFormProps {
  onSubmit: (suggestion: RewardSuggestionInput) => Promise<unknown>
  onCancel: () => void
}

/** A kid's idea for a treat in the shop. It goes to a grown-up, who decides. Remount to start again. */
export default function SuggestRewardForm({ onSubmit, onCancel }: SuggestRewardFormProps) {
  const [name, setName] = useState('')
  const [emoji, setEmoji] = useState('')
  const [cost, setCost] = useState('3')
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    await onSubmit({ name, emoji: emoji || null, cost: Number(cost) })
    setSaving(false)
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit} aria-label="Suggest a reward">
      <FormField id="suggest-reward-name" label="Reward idea" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Pizza night 🍕" />
      <FormField
        id="suggest-reward-cost"
        label="Cost in stars"
        hint="⭐ 1 to 10 stars"
        type="number"
        min={1}
        max={10}
        required
        value={cost}
        onChange={(e) => setCost(e.target.value)}
      />
      <EmojiPicker value={emoji} onChange={setEmoji} label="Emoji" />
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="submit" disabled={saving} className="btn-sunny flex-1">
          💌 Send to my grown-up
        </button>
        <button type="button" className="btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
