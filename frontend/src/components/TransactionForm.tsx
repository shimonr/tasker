import { FormEvent, useState } from 'react'
import { currencyLabel } from '../lib/currency'
import FormField from './FormField'

/** `claim`: the parents owe the kid. `debt`: the kid owes the parents. */
export type Direction = 'claim' | 'debt'

export interface TransactionValue {
  direction: Direction
  /** Always positive: the direction gives it its sign. */
  amount: number
  reason: string
}

interface TransactionFormProps {
  viewer: 'parent' | 'kid'
  kidName: string
  currency: string
  onSubmit: (value: TransactionValue) => Promise<unknown>
  onCancel: () => void
}

/** One cash flow entry: who owes whom, how much, and why. Remount to start again. */
export default function TransactionForm({ viewer, kidName, currency, onSubmit, onCancel }: TransactionFormProps) {
  const [direction, setDirection] = useState<Direction>('claim')
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const kid = viewer === 'kid'
  const choices: { value: Direction; label: string }[] = [
    { value: 'claim', label: kid ? '💰 Parents owe me' : `💰 Parents owe ${kidName}` },
    { value: 'debt', label: kid ? '🧾 I owe the parents' : `🧾 ${kidName} owes parents` },
  ]

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const value = Number(amount)
    if (!(value > 0)) return setError('The amount must be more than zero.')
    if (!reason.trim()) return setError('Say what it is for.')
    setError('')
    setSaving(true)
    await onSubmit({ direction, amount: value, reason: reason.trim() })
    setSaving(false)
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit} noValidate aria-label="Cash flow entry">
      <fieldset>
        <legend className="label">Who owes whom?</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {choices.map((choice) => (
            <label key={choice.value} className="choice">
              <input type="radio" name="money-direction" className="sr-only" checked={direction === choice.value} onChange={() => setDirection(choice.value)} />
              {choice.label}
            </label>
          ))}
        </div>
      </fieldset>
      <FormField
        id="money-amount"
        label={`Amount (${currencyLabel(currency)})`}
        type="number"
        inputMode="decimal"
        min={0}
        step={currency === 'HUF' ? 1 : 0.01}
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />
      <FormField
        id="money-reason"
        label="Reason"
        maxLength={200}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="e.g. Pocket money for the cinema"
      />
      {kid && <p className="rounded-2xl bg-sunny-50 px-4 py-3 text-sm font-semibold text-grape-700">A grown-up will confirm it before it counts.</p>}
      {error && (
        <p role="alert" className="rounded-2xl bg-rose-100 px-4 py-3 text-sm font-semibold text-rose-600">
          {error}
        </p>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="submit" disabled={saving} className="btn-success flex-1">
          {kid ? '📨 Send' : '💾 Save entry'}
        </button>
        <button type="button" className="btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
