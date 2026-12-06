import { render, screen, within } from '@testing-library/react'
import KidSummaryTables, { OPEN_SHOWN } from './KidSummary'
import { childSummary, transaction } from '../test/summaryFixtures'
import type { ChildSummary } from '../types'

const open = (count: number): ChildSummary['missions']['open'] =>
  Array.from({ length: count }, (_, index) => ({ task_id: index, title: `Mission ${index}`, kind: 'turns', due_date: null, status: 'working' }))

const facts = (name: string) => Object.fromEntries(within(screen.getByRole('table', { name })).getAllByRole('row').slice(1).map((row) => [(row as HTMLTableRowElement).cells[0].textContent, (row as HTMLTableRowElement).cells[1].textContent]))

describe('KidSummaryTables', () => {
  it('shows the stars, the counts and the open missions with the overdue ones in red', () => {
    render(<KidSummaryTables summary={childSummary()} />)
    expect(facts('⭐ My stars')).toEqual({ '⭐ Balance': '20', Earned: '30', Spent: '10', '🔥 Streak (days)': '4', '🏅 Badges': '3 of 12' })
    const counts = screen.getByRole('table', { name: '📋 My missions' }).querySelector('tbody tr') as HTMLTableRowElement
    expect(counts.cells[5]).toHaveClass('text-red-700')
    const late = screen.getByText('Tidy room').closest('tr') as HTMLTableRowElement
    expect(late.cells[1]).toHaveTextContent('One time')
    expect(late.cells[2]).toHaveClass('text-red-700')
    expect(late.cells[3]).toHaveTextContent('Overdue')
    const cat = screen.getByText('Feed the cat').closest('tr') as HTMLTableRowElement
    expect(cat.cells[1]).toHaveTextContent('Repeating')
    expect(cat.cells[2]).toHaveTextContent('—')
    expect(cat.cells[3]).toHaveTextContent('To do')
    expect(cat.cells[3]).not.toHaveClass('text-red-700')
  })

  it('shows the first 15 open missions and how many more there are', () => {
    const { rerender } = render(<KidSummaryTables summary={childSummary({ missions: { counts: childSummary().missions.counts, open: open(20) } })} />)
    expect(screen.getByText(`Mission ${OPEN_SHOWN - 1}`)).toBeInTheDocument()
    expect(screen.queryByText(`Mission ${OPEN_SHOWN}`)).not.toBeInTheDocument()
    expect(screen.getByText('and 5 more')).toBeInTheDocument()
    rerender(<KidSummaryTables summary={childSummary({ missions: { counts: childSummary().missions.counts, open: open(50) } })} />)
    expect(screen.getByText('and 35+ more')).toBeInTheDocument()
    rerender(<KidSummaryTables summary={childSummary({ missions: { counts: { ...childSummary().missions.counts, overdue: 0 }, open: [] } })} />)
    expect(screen.getByText('No open missions. 🎉')).toBeInTheDocument()
    expect(screen.queryByText(/more$/)).not.toBeInTheDocument()
  })

  it('shows the coins and how far the allowance is', () => {
    const { rerender } = render(<KidSummaryTables summary={childSummary()} />)
    expect(facts('🪙 Gold coins')).toMatchObject({ '🪙 Coins': '6', Target: '10', Period: 'week', 'Allowance status': '4 to go' })
    expect(facts('🪙 Gold coins')['💵 Allowance']).toMatch(/^1\s000\sFt$/)
    rerender(<KidSummaryTables summary={childSummary({ allowance: { target: 5, period: 'month', coins: 8, earned: true, amount: null } })} />)
    expect(facts('🪙 Gold coins')).toMatchObject({ '💵 Allowance': '—', 'Allowance status': '✅ Earned!' })
    rerender(<KidSummaryTables summary={childSummary({ allowance: { target: 5, period: 'week', coins: 9, earned: false, amount: null } })} />)
    expect(facts('🪙 Gold coins')['Allowance status']).toBe('0 to go')
    rerender(<KidSummaryTables summary={childSummary({ allowance: { target: null, period: null, coins: 1, earned: false, amount: null } })} />)
    expect(facts('🪙 Gold coins')).toMatchObject({ Target: 'no target', Period: '—', 'Allowance status': '—' })
  })

  it('explains the money balance in a sentence and lists the recent entries', () => {
    const { rerender } = render(<KidSummaryTables summary={childSummary()} />)
    expect(facts('💰 My money')['What it means']).toMatch(/^The grown-ups owe you 2\s500\sFt\.$/)
    expect(facts('💰 My money')['Waiting for OK']).toBe('1')
    const entry = screen.getByText('Broke a cup').closest('tr') as HTMLTableRowElement
    expect(entry.cells[2]).toHaveClass('text-red-700')
    expect(entry.cells[3]).toHaveTextContent('⏳ Waiting for OK')
    expect(screen.getByText('Allowance').closest('tr')?.cells[3]).toHaveTextContent('Confirmed')
    const money = childSummary().money
    rerender(<KidSummaryTables summary={childSummary({ money: { ...money, balance: -300, recent: [transaction({ status: 'declined' })] } })} />)
    expect(facts('💰 My money')['What it means']).toMatch(/^You owe the grown-ups 300\sFt\.$/)
    expect(screen.getByText('Declined')).toBeInTheDocument()
    rerender(<KidSummaryTables summary={childSummary({ money: { ...money, balance: 0, recent: [] } })} />)
    expect(facts('💰 My money')['What it means']).toBe('All square. Nobody owes anything.')
    expect(screen.getByText('No entries yet.')).toBeInTheDocument()
  })

  it('shows investments only when there are some, and the reward requests', () => {
    const { rerender } = render(<KidSummaryTables summary={childSummary()} />)
    expect(screen.getByText('Piggy').closest('tr')?.cells[2]).toHaveTextContent('Jan 1, 2026')
    expect(screen.getByText('Movie night').closest('tr')?.cells[1]).toHaveTextContent('Dec 5, 2026')
    expect(screen.getByText('Redeemed so far').closest('tr')?.cells[1]).toHaveTextContent('3')
    rerender(<KidSummaryTables summary={childSummary({ investments: [], rewards: { waiting: [], redeemed_count: 0 } })} />)
    expect(screen.queryByRole('table', { name: '📈 My investments' })).not.toBeInTheDocument()
    expect(screen.getByText('No requests waiting.')).toBeInTheDocument()
  })
})
