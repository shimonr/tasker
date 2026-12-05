import { FormEvent, useState } from 'react'
import type { Investment, InvestmentInput } from '../types'
import { currencyLabel } from '../lib/currency'
import { shiftDate, todayInput } from '../lib/tasks'
import FormField from './FormField'

interface InvestmentFormProps {
  /** The investment being edited, or null to start a new one. */
  editing: Investment | null
  currency: string
  onSubmit: (input: InvestmentInput) => Promise<unknown>
  onCancel: () => void
}

/** The first thing wrong with the form, or an empty string when it is fine. */
function validate(name: string, sum: number, start: string, end: string, rate: string, percent: number): string {
  if (!name.trim()) return 'Give the investment a name.'
  if (!(sum > 0)) return 'The sum must be more than zero.'
  if (!start || !end || end <= start) return 'The end date must be after the start date.'
  if (rate.trim() === '' || !(percent >= 0)) return 'Enter the yearly interest rate, 0 or more.'
  return ''
}

/** The name, sum, dates and yearly interest of an investment. A new one starts today and ends in a year. Remount to start again. */
export default function InvestmentForm({ editing, currency, onSubmit, onCancel }: InvestmentFormProps) {
  const [name, setName] = useState(editing?.name ?? '')
  const [principal, setPrincipal] = useState(editing ? String(editing.principal) : '')
  const [start, setStart] = useState(editing?.start_date ?? todayInput())
  const [end, setEnd] = useState(editing?.end_date ?? shiftDate(todayInput(), 365))
  const [rate, setRate] = useState(editing ? String(editing.annual_rate) : '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const sum = Number(principal)
    const percent = Number(rate)
    const problem = validate(name, sum, start, end, rate, percent)
    setError(problem)
    if (problem) return
    setSaving(true)
    await onSubmit({ name: name.trim(), principal: sum, start_date: start, end_date: end, annual_rate: percent })
    setSaving(false)
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit} noValidate aria-label="Investment">
      <FormField id="inv-name" label="Name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Piggy bank savings" />
      <FormField
        id="inv-principal"
        label={`Sum (${currencyLabel(currency)})`}
        type="number"
        inputMode="decimal"
        min={0}
        step="any"
        value={principal}
        onChange={(e) => setPrincipal(e.target.value)}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id="inv-start" label="Start date" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
        <FormField id="inv-end" label="End date" type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
      </div>
      <FormField
        id="inv-rate"
        label="Yearly interest rate (%)"
        hint="Simple interest: it is not added on top of itself."
        type="number"
        inputMode="decimal"
        min={0}
        step={0.01}
        value={rate}
        onChange={(e) => setRate(e.target.value)}
      />
      {error && (
        <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-3 text-sm font-semibold text-rose-600">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="submit" disabled={saving} className="btn-success flex-1">
          {editing ? '💾 Save changes' : '🌱 Add investment'}
        </button>
        <button type="button" className="btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
