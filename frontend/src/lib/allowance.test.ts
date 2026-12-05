import { allowance } from '../test/fixtures'
import { celebrationCaption, takeAllowanceCelebration } from './allowance'

const key = (kidId: number, periodStart: string) => `allowance-earned:${kidId}:${periodStart}`

describe('takeAllowanceCelebration', () => {
  beforeEach(() => localStorage.clear())

  it('does not celebrate on the first visit when the allowance is already earned, and remembers the period', () => {
    expect(takeAllowanceCelebration(2, allowance({ earned: true }), true)).toBe(false)
    expect(localStorage.getItem(key(2, '2026-11-16'))).toBe('earned')
  })

  it('celebrates the moment an unearned allowance turns earned', () => {
    expect(takeAllowanceCelebration(2, allowance({ earned: false }), true)).toBe(false)
    expect(localStorage.getItem(key(2, '2026-11-16'))).toBe('open')
    expect(takeAllowanceCelebration(2, allowance({ earned: true }), true)).toBe(true)
  })

  it('celebrates a period once, even when the kid goes back to earned after a penalty and earns it again', () => {
    takeAllowanceCelebration(2, allowance({ earned: false }), true)
    expect(takeAllowanceCelebration(2, allowance({ earned: true }), true)).toBe(true)
    expect(takeAllowanceCelebration(2, allowance({ earned: true }), true)).toBe(false)
    expect(takeAllowanceCelebration(2, allowance({ earned: false }), true)).toBe(false)
    expect(takeAllowanceCelebration(2, allowance({ earned: true }), true)).toBe(false)
  })

  it('celebrates again in a new period, once it is earned there', () => {
    takeAllowanceCelebration(2, allowance({ earned: true }), true)
    const nextWeek = allowance({ earned: false, period_start: '2026-11-23' })
    expect(takeAllowanceCelebration(2, nextWeek, true)).toBe(false)
    expect(takeAllowanceCelebration(2, { ...nextWeek, earned: true }, true)).toBe(true)
  })

  it('keeps each kid’s periods apart', () => {
    takeAllowanceCelebration(2, allowance({ earned: false }), true)
    expect(takeAllowanceCelebration(3, allowance({ earned: true }), true)).toBe(false)
    expect(takeAllowanceCelebration(2, allowance({ earned: true }), true)).toBe(true)
  })

  it('stores the period without a celebration when celebrations are switched off', () => {
    takeAllowanceCelebration(2, allowance({ earned: false }), false)
    expect(takeAllowanceCelebration(2, allowance({ earned: true }), false)).toBe(false)
    expect(localStorage.getItem(key(2, '2026-11-16'))).toBe('earned')
    expect(takeAllowanceCelebration(2, allowance({ earned: true }), true)).toBe(false)
  })

  it('uses the storage it is given', () => {
    const storage = { getItem: vi.fn(() => 'open'), setItem: vi.fn() } as unknown as Storage
    expect(takeAllowanceCelebration(4, allowance({ earned: true }), true, storage)).toBe(true)
    expect(storage.setItem).toHaveBeenCalledWith(key(4, '2026-11-16'), 'earned')
    expect(localStorage.getItem(key(4, '2026-11-16'))).toBeNull()
  })
})

describe('celebrationCaption', () => {
  it('names the goal the kid reached', () => {
    expect(celebrationCaption(allowance({ target: 20, amount: null }))).toBe('You reached your goal of 20 gold coins')
    expect(celebrationCaption(allowance({ target: null, amount: null }))).toBe('You reached your goal!')
  })

  it('adds the money the kid earned', () => {
    expect(celebrationCaption(allowance({ target: 20, amount: 12, currency: 'USD' }))).toBe('You reached your goal of 20 gold coins. You earned $12.00! 🎉')
    expect(celebrationCaption(allowance({ target: null, amount: 12, currency: 'USD' }))).toBe('You reached your goal! You earned $12.00! 🎉')
  })

  it('leaves out an amount of 0', () => {
    expect(celebrationCaption(allowance({ target: 5, amount: 0 }))).toBe('You reached your goal of 5 gold coins')
  })
})
