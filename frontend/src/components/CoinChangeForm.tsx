import { FormEvent, useState } from 'react'
import type { CoinChangeInput } from '../types'
import FormField from './FormField'

const KINDS: { value: CoinChangeInput['kind']; label: string }[] = [
  { value: 'good', label: '🎁 Good' },
  { value: 'bad', label: '⚠️ Bad' },
]

interface CoinChangeFormProps {
  onSubmit: (change: CoinChangeInput) => Promise<unknown>
  onCancel: () => void
}

/** A bonus (good) or penalty (bad) in gold coins, with the reason the kid will see. Remount to start again. */
export default function CoinChangeForm({ onSubmit, onCancel }: CoinChangeFormProps) {
  const [kind, setKind] = useState<CoinChangeInput['kind']>('good')
  const [amount, setAmount] = useState('5')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    await onSubmit({ kind, amount: Number(amount), reason: reason.trim() })
    setSaving(false)
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit} aria-label="Coin change">
      <fieldset>
        <legend className="label">What kind of change?</legend>
        <div className="grid grid-cols-2 gap-2">
          {KINDS.map((option) => (
            <label key={option.value} className="choice">
              <input type="radio" name="coin-kind" className="sr-only" checked={kind === option.value} onChange={() => setKind(option.value)} />
              {option.label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-[8rem_1fr] sm:items-end">
        <FormField
          id="coin-amount"
          label="Coins"
          hint="🪙 1 to 100"
          type="number"
          min={1}
          max={100}
          required
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <FormField
          id="coin-reason"
          label="Reason"
          required
          maxLength={200}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={kind === 'good' ? 'e.g. Helped with the dishes' : 'e.g. Left the bike in the rain'}
        />
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="submit" disabled={saving} className="btn-success flex-1">
          🪙 Save coins
        </button>
        <button type="button" className="btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
