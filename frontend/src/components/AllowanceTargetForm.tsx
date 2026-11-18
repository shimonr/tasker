import { FormEvent, useState } from 'react'
import type { Allowance, AllowancePeriod, AllowanceTargetInput } from '../types'
import FormField from './FormField'

const PERIODS: { value: AllowancePeriod; label: string }[] = [
  { value: 'week', label: '📅 Week' },
  { value: 'month', label: '🗓️ Month' },
]

interface AllowanceTargetFormProps {
  /** The kid's current allowance, so the form starts with today's target and period. */
  allowance: Allowance
  onSubmit: (input: AllowanceTargetInput) => Promise<unknown>
  onCancel: () => void
}

/** A parent sets how many gold coins a kid should reach each week or month. Blank clears the target. Remount to start again. */
export default function AllowanceTargetForm({ allowance, onSubmit, onCancel }: AllowanceTargetFormProps) {
  const [target, setTarget] = useState(allowance.target === null ? '' : String(allowance.target))
  const [period, setPeriod] = useState<AllowancePeriod>(allowance.period)
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    await onSubmit({ target: target.trim() === '' ? null : Number(target), period })
    setSaving(false)
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit} aria-label="Allowance target">
      <FormField
        id="allowance-target"
        label="Gold coins to reach"
        hint="🪙 0 to 1,000 coins. Leave it blank to clear the target."
        type="number"
        min={0}
        max={1000}
        inputMode="numeric"
        value={target}
        onChange={(e) => setTarget(e.target.value)}
        placeholder="e.g. 20"
      />
      <fieldset>
        <legend className="label">How often does it reset?</legend>
        <div className="grid grid-cols-2 gap-2">
          {PERIODS.map((option) => (
            <label key={option.value} className="choice">
              <input type="radio" name="allowance-period" className="sr-only" checked={period === option.value} onChange={() => setPeriod(option.value)} />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="submit" disabled={saving} className="btn-sunny flex-1">
          💾 Save target
        </button>
        <button type="button" className="btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
