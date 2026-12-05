import { render, screen } from '@testing-library/react'
import CoinProgress, { progressPercent } from './CoinProgress'
import { allowance } from '../test/fixtures'

describe('progressPercent', () => {
  it('shows how far toward the target, clamped between 0 and 100 percent', () => {
    expect(progressPercent(5, 20)).toBe(25)
    expect(progressPercent(30, 20)).toBe(100)
    expect(progressPercent(-3, 20)).toBe(0)
  })

  it('has no progress without a target, and a target of 0 is already reached', () => {
    expect(progressPercent(7, null)).toBe(0)
    expect(progressPercent(0, 0)).toBe(100)
  })
})

describe('CoinProgress', () => {
  it('shows a kid the coins, the target, the progress and when the week resets', () => {
    render(<CoinProgress allowance={allowance({ coins: 12 })} viewer="kid" />)
    expect(screen.getByRole('heading', { name: '🪙 Gold coins this week' })).toBeInTheDocument()
    expect(screen.getByText('🪙 12')).toBeInTheDocument()
    expect(screen.getByText('of 20')).toBeInTheDocument()
    const bar = screen.getByRole('progressbar', { name: 'Gold coins' })
    expect(bar).toHaveAttribute('aria-valuenow', '60')
    expect(bar.firstChild).toHaveStyle({ width: '60%' })
    expect(screen.getByText('8 more coins to earn your allowance')).toBeInTheDocument()
    expect(screen.getByText('Weekly · Resets on Sun, Nov 22')).toBeInTheDocument()
  })

  it('says so when one coin is left', () => {
    render(<CoinProgress allowance={allowance({ coins: 19 })} viewer="kid" />)
    expect(screen.getByText('1 more coin to earn your allowance')).toBeInTheDocument()
  })

  it('celebrates an earned allowance and keeps the bar full', () => {
    render(<CoinProgress allowance={allowance({ coins: 25, earned: true })} viewer="kid" />)
    expect(screen.getByText('🎉 Allowance earned!')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Gold coins' })).toHaveAttribute('aria-valuenow', '100')
  })

  it('counts a negative balance after a penalty as no progress, and how far it is to go', () => {
    render(<CoinProgress allowance={allowance({ coins: -3 })} viewer="kid" />)
    expect(screen.getByText('🪙 -3')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Gold coins' })).toHaveAttribute('aria-valuenow', '0')
    expect(screen.getByText('23 more coins to earn your allowance')).toBeInTheDocument()
  })

  it('shows the percentage of the target next to the coins, clamped to 0 to 100 in the text', () => {
    const { rerender } = render(<CoinProgress allowance={allowance({ coins: 6 })} viewer="kid" />)
    expect(screen.getByText('30%')).toBeInTheDocument()
    expect(screen.getByText('🪙 6').parentElement).toHaveTextContent('🪙 630%')
    rerender(<CoinProgress allowance={allowance({ coins: 26 })} viewer="kid" />)
    expect(screen.getByText('100%')).toBeInTheDocument()
    rerender(<CoinProgress allowance={allowance({ coins: -3 })} viewer="kid" />)
    expect(screen.getByText('0%')).toBeInTheDocument()
  })

  it('leaves out the percentage when there is no target to measure against', () => {
    render(<CoinProgress allowance={allowance({ target: null, coins: 4 })} viewer="parent" />)
    expect(screen.getByText('🪙 4')).toBeInTheDocument()
    expect(screen.queryByText(/%/)).not.toBeInTheDocument()
  })

  it('asks a kid to wait for a grown-up when there is no target', () => {
    render(<CoinProgress allowance={allowance({ target: null, coins: 4 })} viewer="kid" />)
    expect(screen.getByText('Your grown-up has not set an allowance target yet')).toBeInTheDocument()
    expect(screen.queryByText(/of /)).not.toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Gold coins' })).toHaveAttribute('aria-valuenow', '0')
  })

  it('treats a target of 0 as reached', () => {
    render(<CoinProgress allowance={allowance({ target: 0, coins: 0, earned: true })} viewer="kid" />)
    expect(screen.getByText('of 0')).toBeInTheDocument()
    expect(screen.getByText('🎉 Allowance earned!')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Gold coins' })).toHaveAttribute('aria-valuenow', '100')
  })

  it('names the month for a monthly allowance', () => {
    render(<CoinProgress allowance={allowance({ period: 'month', period_end: '2026-11-30' })} viewer="kid" />)
    expect(screen.getByRole('heading', { name: '🪙 Gold coins this month' })).toBeInTheDocument()
    expect(screen.getByText('Monthly · Resets on Mon, Nov 30')).toBeInTheDocument()
  })

  it('shows a parent the same numbers without a card heading, and its own wording for no target', () => {
    const { container } = render(<CoinProgress allowance={allowance({ target: null, coins: 2 })} viewer="parent" />)
    expect(screen.queryByRole('heading')).not.toBeInTheDocument()
    expect(container.querySelector('section')).not.toBeInTheDocument()
    expect(screen.getByText('No allowance target yet')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Gold coins' })).toBeInTheDocument()
  })

  it('shows a parent the target and the remaining coins', () => {
    render(<CoinProgress allowance={allowance({ coins: 18 })} viewer="parent" />)
    expect(screen.getByText('of 20')).toBeInTheDocument()
    expect(screen.getByText('2 more coins to earn your allowance')).toBeInTheDocument()
  })

  describe('the money', () => {
    const plain = (text: string) => text.replace(/\u00a0|\u202f/g, ' ')

    it('tells a kid what the goal is worth', () => {
      render(<CoinProgress allowance={allowance({ target: 10, amount: 5000, currency: 'HUF' })} viewer="kid" />)
      expect(plain(screen.getByText(/Earn .* when you reach/).textContent ?? '')).toBe('💵 Earn 5 000 Ft when you reach 10 coins')
    })

    it('uses the singular for a one coin goal and the currency of the family', () => {
      render(<CoinProgress allowance={allowance({ target: 1, amount: 2.5, currency: 'USD' })} viewer="parent" />)
      expect(screen.getByText('💵 Earn $2.50 when you reach 1 coin')).toBeInTheDocument()
    })

    it('says what a kid earned once the goal is reached', () => {
      render(<CoinProgress allowance={allowance({ earned: true, coins: 21, amount: 5000, currency: 'HUF' })} viewer="kid" />)
      expect(plain(screen.getByText(/You earned/).textContent ?? '')).toBe('You earned 5 000 Ft! 🎉')
      expect(screen.queryByText(/when you reach/)).not.toBeInTheDocument()
    })

    it('says what was earned in a parent’s block', () => {
      render(<CoinProgress allowance={allowance({ earned: true, amount: 12, currency: 'ILS' })} viewer="parent" />)
      expect(screen.getByText('Earned ₪12.00! 🎉')).toBeInTheDocument()
    })

    it('shows no money line without an amount, with an amount of 0, or without a target', () => {
      const { rerender } = render(<CoinProgress allowance={allowance({ amount: null })} viewer="kid" />)
      expect(screen.queryByText(/💵|earned/i)).not.toBeInTheDocument()
      rerender(<CoinProgress allowance={allowance({ amount: 0 })} viewer="kid" />)
      expect(screen.queryByText(/💵|You earned/)).not.toBeInTheDocument()
      rerender(<CoinProgress allowance={allowance({ target: null, amount: 500 })} viewer="kid" />)
      expect(screen.queryByText(/💵/)).not.toBeInTheDocument()
    })
  })
})
