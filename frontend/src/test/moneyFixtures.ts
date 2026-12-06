import type { Investment, InvestmentsView, MoneyTransaction, MoneyView } from '../types'

export const transaction = (extra: Partial<MoneyTransaction> = {}): MoneyTransaction => ({
  id: 1,
  amount: 1200,
  reason: 'Washed the car',
  status: 'confirmed',
  created_by_name: 'Mom Rivera',
  created_by_role: 'parent',
  source: null,
  created_at: '2026-11-17T18:00:00Z',
  decided_by_name: null,
  decided_at: null,
  ...extra,
})

export const moneyView = (extra: Partial<MoneyView> = {}): MoneyView => ({
  child_id: 2,
  currency: 'HUF',
  balance: 1200,
  transactions: [transaction()],
  ...extra,
})

export const investment = (extra: Partial<Investment> = {}): Investment => ({
  id: 1,
  child_id: 2,
  name: 'Piggy savings',
  principal: 10000,
  start_date: '2026-01-01',
  end_date: '2026-12-31',
  annual_rate: 5.5,
  created_at: '2026-01-01T08:00:00Z',
  earned: 450,
  current_value: 10450,
  final_value: 10550,
  status: 'running',
  ...extra,
})

export const investmentsView = (extra: Partial<InvestmentsView> = {}): InvestmentsView => ({
  child_id: 2,
  currency: 'HUF',
  items: [investment()],
  totals: { principal: 10000, current_value: 10450, final_value: 10550 },
  ...extra,
})
