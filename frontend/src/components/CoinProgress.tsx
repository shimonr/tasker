import type { Allowance } from '../types'
import { formatMoney } from '../lib/currency'
import { dayLabel } from '../lib/tasks'

/** How far toward the target, from 0 to 100. No target means no progress; a target of 0 is already reached. */
export const progressPercent = (coins: number, target: Allowance['target']) => {
  if (target === null) return 0
  if (target === 0) return 100
  return Math.min(100, Math.max(0, (coins / target) * 100))
}

const coinsWord = (count: number) => (count === 1 ? 'coin' : 'coins')

interface CoinProgressProps {
  allowance: Allowance
  /** Kids get a full card with a heading; a parent sees the same numbers inside a kid's block. */
  viewer: 'kid' | 'parent'
}

/** The gold coin allowance: coins against the target, a progress bar, and when the period resets. */
export default function CoinProgress({ allowance, viewer }: CoinProgressProps) {
  const { target, coins, period, period_end, earned, amount, currency } = allowance
  const percent = progressPercent(coins, target)
  const status =
    target === null
      ? viewer === 'kid'
        ? 'Your grown-up has not set an allowance target yet'
        : 'No allowance target yet'
      : earned
        ? '🎉 Allowance earned!'
        : `${target - coins} more ${coinsWord(target - coins)} to earn your allowance`

  const body = (
    <>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="flex flex-wrap items-baseline gap-3 text-4xl font-bold text-grape-900">
          <span>{`🪙 ${coins}`}</span>
          {target !== null && <span className="chip bg-sunny-100 text-base text-grape-900">{`${Math.round(percent)}%`}</span>}
        </p>
        {target !== null && <p className="text-lg font-semibold text-grape-700">of {target}</p>}
      </div>
      <div
        className="mt-3 h-5 overflow-hidden rounded-full bg-white ring-2 ring-sunny-100"
        role="progressbar"
        aria-label="Gold coins"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent)}
      >
        <div className="h-full rounded-full bg-gradient-to-r from-sunny-300 via-tangy-400 to-leaf-400 transition-all duration-700" style={{ width: `${percent}%` }} />
      </div>
      <p className="mt-2 font-semibold text-grape-900">{status}</p>
      {target !== null && amount !== null && amount > 0 && (
        <p className="font-semibold text-leaf-600">
          {earned
            ? `${viewer === 'kid' ? 'You earned' : 'Earned'} ${formatMoney(amount, currency)}! 🎉`
            : `💵 Earn ${formatMoney(amount, currency)} when you reach ${target} ${coinsWord(target)}`}
        </p>
      )}
      <p className="text-sm text-grape-700">
        {period === 'month' ? 'Monthly' : 'Weekly'} · Resets on {dayLabel(period_end, { weekday: 'short', month: 'short', day: 'numeric' })}
      </p>
    </>
  )

  if (viewer === 'parent') return <div>{body}</div>
  return (
    <section className="card mb-8 border-sunny-200 bg-gradient-to-br from-sunny-50 via-white to-leaf-50" aria-labelledby="coins-heading">
      <h2 id="coins-heading" className="text-2xl text-grape-900">
        🪙 Gold coins {period === 'month' ? 'this month' : 'this week'}
      </h2>
      <div className="mt-3">{body}</div>
    </section>
  )
}
