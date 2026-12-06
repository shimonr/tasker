import type { ChildSummary, MoneyTransaction, ParentSummary, ParentSummaryKid } from '../types'

export const GENERATED_AT = '2026-12-06T10:30:00Z'

export const kidRow = (extra: Partial<ParentSummaryKid> = {}): ParentSummaryKid => ({
  child_id: 2,
  name: 'Mia',
  avatar: '🦊',
  currency: 'HUF',
  stars_earned: 30,
  stars_spent: 10,
  stars_balance: 20,
  streak_days: 4,
  badges_earned: 3,
  missions: { todo: 2, working: 1, waiting: 1, done: 8, overdue: 1, due_today: 1 },
  allowance: { target: 10, period: 'week', coins: 6, earned: false, amount: 1000 },
  money_balance: 2500,
  investments_current_value: 1050,
  investments_final_value: 1100,
  ...extra,
})

export const parentSummary = (extra: Partial<ParentSummary> = {}): ParentSummary => ({
  generated_at: GENERATED_AT,
  family_name: 'The Riveras',
  kids: [
    kidRow(),
    kidRow({
      child_id: 3,
      name: 'Leo',
      avatar: null,
      stars_balance: 5,
      stars_earned: 5,
      stars_spent: 0,
      streak_days: 0,
      badges_earned: 0,
      missions: { todo: 0, working: 0, waiting: 0, done: 2, overdue: 0, due_today: 0 },
      allowance: { target: null, period: null, coins: 0, earned: true, amount: null },
      money_balance: -300,
      investments_current_value: 0,
    }),
  ],
  attention: {
    approvals: [{ child_name: 'Mia', mission_title: 'Tidy room', task_id: 7 }],
    reward_requests: [{ child_name: 'Leo', reward_name: 'Movie night', created_at: '2026-12-05T12:00:00Z' }],
    money_requests: [{ child_name: 'Mia', amount: 500, reason: 'Lent "cash", thanks', created_at: '2026-12-04T12:00:00Z' }],
    mission_ideas: 2,
    reward_ideas: 1,
  },
  completed_last_7_days: [
    { child_name: 'Mia', count: 5 },
    { child_name: 'Leo', count: 2 },
  ],
  investments: [
    {
      child_name: 'Mia',
      name: 'Piggy',
      principal: 1000,
      start_date: '2026-01-01',
      end_date: '2026-12-31',
      annual_rate: 5,
      earned: 50,
      current_value: 1050,
      final_value: 1100,
      status: 'running',
      currency: 'HUF',
    },
  ],
  ...extra,
})

export const transaction = (extra: Partial<MoneyTransaction> = {}): MoneyTransaction => ({
  id: 1,
  amount: 500,
  reason: 'Allowance',
  status: 'confirmed',
  created_by_name: 'Mom',
  created_by_role: 'parent',
  source: null,
  created_at: '2026-12-01T12:00:00Z',
  decided_by_name: null,
  decided_at: null,
  ...extra,
})

export const childSummary = (extra: Partial<ChildSummary> = {}): ChildSummary => ({
  generated_at: GENERATED_AT,
  name: 'Mia',
  currency: 'HUF',
  stars: { earned: 30, spent: 10, balance: 20, streak_days: 4, badges_earned: 3, badges_total: 12 },
  missions: {
    counts: { todo: 2, working: 1, waiting: 1, done: 8, overdue: 1, due_today: 1 },
    open: [
      { task_id: 1, title: 'Tidy room', kind: 'one_time', due_date: '2026-12-01T12:00:00Z', status: 'overdue' },
      { task_id: 2, title: 'Feed the cat', kind: 'repeating', due_date: null, status: 'todo' },
    ],
  },
  allowance: { target: 10, period: 'week', coins: 6, earned: false, amount: 1000 },
  money: { balance: 2500, pending_count: 1, recent: [transaction(), transaction({ id: 2, amount: -300, reason: 'Broke a cup', status: 'pending' })] },
  investments: [
    {
      name: 'Piggy',
      principal: 1000,
      start_date: '2026-01-01',
      end_date: '2026-12-31',
      annual_rate: 5,
      earned: 50,
      current_value: 1050,
      final_value: 1100,
      status: 'running',
      currency: 'HUF',
    },
  ],
  rewards: { waiting: [{ reward_name: 'Movie night', created_at: '2026-12-05T12:00:00Z' }], redeemed_count: 3 },
  ...extra,
})
