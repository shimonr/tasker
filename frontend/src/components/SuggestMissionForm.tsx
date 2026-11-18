import { FormEvent, useState } from 'react'
import type { SuggestionInput } from '../types'
import FormField from './FormField'

interface SuggestMissionFormProps {
  onSubmit: (suggestion: SuggestionInput) => Promise<unknown>
  onCancel: () => void
}

/** A kid's idea for a mission. It goes to a grown-up, who decides. Remount to start again. */
export default function SuggestMissionForm({ onSubmit, onCancel }: SuggestMissionFormProps) {
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    await onSubmit({ title, description: description || null })
    setSaving(false)
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit} aria-label="Suggest a mission">
      <FormField id="suggest-title" label="Mission idea" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Wash the car 🚗" />
      <div>
        <label className="label" htmlFor="suggest-description">
          Details (optional)
        </label>
        <textarea id="suggest-description" maxLength={2000} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="input" />
      </div>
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
