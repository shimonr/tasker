import { render, screen, within } from '@testing-library/react'
import ParentSummaryTables from './ParentSummary'
import { kidRow, parentSummary } from '../test/summaryFixtures'

const cellsOf = (name: string, text: string) => Array.from((within(screen.getByRole('table', { name })).getByText(text).closest('tr') as HTMLTableRowElement).cells).map((cell) => cell.textContent)

describe('ParentSummaryTables', () => {
  it('shows allowance amounts and a tick when earned, a dash when there is neither', () => {
    const kids = [
      kidRow({ child_id: 11, name: 'Amount', allowance: { target: 5, period: 'month', coins: 5, earned: true, amount: 1000 } }),
      kidRow({ child_id: 12, name: 'Tick', allowance: { target: 5, period: null, coins: 5, earned: true, amount: null } }),
      kidRow({ child_id: 13, name: 'Plain', allowance: { target: 5, period: 'week', coins: 1, earned: false, amount: 800 } }),
      kidRow({ child_id: 14, name: 'Dash', allowance: { target: 5, period: 'week', coins: 1, earned: false, amount: null } }),
      kidRow({ child_id: 15, name: 'Even', money_balance: 0, allowance: { target: 5, period: null, coins: 2, earned: false, amount: null } }),
    ]
    render(<ParentSummaryTables summary={parentSummary({ kids })} />)
    expect(cellsOf('👧🧒 Kids at a glance', 'Amount')[7]).toMatch(/^1\s000\sFt\s✅$/)
    expect(screen.getByTitle('Earned this month')).toBeInTheDocument()
    expect(cellsOf('👧🧒 Kids at a glance', 'Tick')[7]).toBe(' ✅')
    expect(screen.getByTitle('Earned this period')).toBeInTheDocument()
    expect(cellsOf('👧🧒 Kids at a glance', 'Plain')[7]).toMatch(/^800\sFt$/)
    expect(cellsOf('👧🧒 Kids at a glance', 'Dash')[7]).toBe('—')
    expect(cellsOf('👧🧒 Kids at a glance', 'Even')[6]).toBe('2/5')
    expect(screen.getByTitle('All square')).toBeInTheDocument()
  })

  it('leaves the money totals out when the kids use different currencies', () => {
    render(<ParentSummaryTables summary={parentSummary({ kids: [kidRow(), kidRow({ child_id: 3, name: 'Leo', currency: 'EUR' })] })} />)
    const total = cellsOf('👧🧒 Kids at a glance', 'Total')
    expect(total.slice(1, 6)).toEqual(['40', '60', '20', '—', '6'])
    expect(total.slice(8)).toEqual(['—', '—'])
  })

  it('shows an empty family, plain ideas wording and the currency of the kid for a money request', () => {
    render(
      <ParentSummaryTables
        summary={parentSummary({
          kids: [],
          attention: {
            approvals: [],
            reward_requests: [],
            money_requests: [{ child_name: 'Ghost', amount: -5, reason: 'x', created_at: '2026-12-04T12:00:00Z' }],
            mission_ideas: 1,
            reward_ideas: 0,
          },
        })}
      />,
    )
    expect(screen.getAllByText('No kids in the family yet.')).toHaveLength(2)
    expect(screen.getByText('💡 Ideas to look at: 1 mission idea, 0 reward ideas')).toBeInTheDocument()
    expect(within(screen.getByRole('table', { name: '⏳ Needs your attention' })).getByText(/-5 Ft/)).toHaveClass('text-red-700')
  })

  it('formats a money request in the currency of the kid who made it', () => {
    const kids = [kidRow({ currency: 'HUF' }), kidRow({ child_id: 3, name: 'Leo', currency: 'USD' })]
    const request = { child_name: 'Leo', amount: 5, reason: 'x', created_at: '2026-12-04T12:00:00Z' }
    const attention = { approvals: [], reward_requests: [], money_requests: [request, { ...request, child_name: 'Other' }], mission_ideas: 0, reward_ideas: 0 }
    render(<ParentSummaryTables summary={parentSummary({ kids, attention })} />)
    expect(screen.getByText('$5.00')).toBeInTheDocument()
    expect(screen.getByText('5 Ft')).toBeInTheDocument()
  })

  it('shows the investment dates as calendar days and the status', () => {
    render(<ParentSummaryTables summary={parentSummary()} />)
    const cells = cellsOf('📈 Investments', 'Piggy')
    expect(cells[0]).toBe('Mia')
    expect(cells.slice(3, 5)).toEqual(['Jan 1, 2026', 'Dec 31, 2026'])
    expect(cells[5]).toBe('5%')
    expect(cells[9]).toBe('Running')
  })
})
