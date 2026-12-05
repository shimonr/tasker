import type { Allowance } from '../types'
import { formatMoney } from './currency'

const keyFor = (kidId: number, periodStart: string) => `allowance-earned:${kidId}:${periodStart}`

/**
 * Whether a kid's dashboard should celebrate their allowance for the current period, and what it remembers for next time.
 * Each period is celebrated once. An unearned period is noted, so when it turns earned the kid is celebrated.
 * The first time a dashboard sees a period that is already earned, it is stored without a celebration (as with badges).
 * With celebrations switched off, the period is stored and no celebration is shown.
 */
export function takeAllowanceCelebration(kidId: number, allowance: Allowance, enabled: boolean, storage: Storage = localStorage): boolean {
  const key = keyFor(kidId, allowance.period_start)
  const stored = storage.getItem(key)
  if (stored === 'earned') return false
  if (!allowance.earned) {
    storage.setItem(key, 'open')
    return false
  }
  storage.setItem(key, 'earned')
  return enabled && stored === 'open'
}

/** What the kid's allowance celebration says: the goal reached, and the money earned when there is any. */
export function celebrationCaption({ target, amount, currency }: Allowance): string {
  const earned = amount ? ` You earned ${formatMoney(amount, currency)}! 🎉` : ''
  if (target === null) return `You reached your goal!${earned}`
  return `You reached your goal of ${target} gold coins${earned && `.${earned}`}`
}
