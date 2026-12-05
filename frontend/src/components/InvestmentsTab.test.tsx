import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { formatMoney } from '../lib/currency'
import type { InvestmentsView } from '../types'
import { investment, investmentsView } from '../test/moneyFixtures'
import InvestmentsTab from './InvestmentsTab'

const m = (amount: number, currency = 'HUF') => formatMoney(amount, currency).replace(/[\u00a0\u202f]/g, ' ')

const view: InvestmentsView = investmentsView({
  items: [
    investment(),
    investment({ id: 2, name: 'Bike fund', principal: 5000, start_date: '2027-03-01', end_date: '2027-09-01', annual_rate: 3, earned: 0, current_value: 5000, final_value: 5075, status: 'upcoming' }),
    investment({ id: 3, name: 'Old savings', principal: 2000, start_date: '2025-01-01', end_date: '2025-12-31', annual_rate: 4, earned: 80, current_value: 2080, final_value: 2080, status: 'matured' }),
  ],
  totals: { principal: 17000, current_value: 17530, final_value: 17705 },
})

const setup = (viewer: 'parent' | 'kid', data = view, onSave = vi.fn().mockResolvedValue(true), onDelete = vi.fn().mockResolvedValue(true)) => {
  render(<InvestmentsTab viewer={viewer} view={data} onSave={onSave} onDelete={onDelete} />)
  return { onSave, onDelete }
}

const plain = (cell: HTMLElement) => cell.textContent!.replace(/[\u00a0\u202f]/g, ' ')
const table = () => screen.getByRole('table', { name: 'Investments' })
const cards = () => within(screen.getByRole('list', { name: 'Investment cards' })).getAllByRole('listitem')

describe('InvestmentsTab', () => {
  it('shows every investment as a table row with the computed columns and a totals row', () => {
    setup('parent')
    const headings = within(table()).getAllByRole('columnheader').map((h) => h.textContent)
    expect(headings).toEqual(expect.arrayContaining(['Name', 'Sum', 'Yearly interest', 'Status', 'Earned so far', 'Worth today', 'At the end']))
    const rows = within(table()).getAllByRole('row')
    expect(rows).toHaveLength(5) // header, three investments, totals
    const first = within(rows[1]).getAllByRole('cell').map(plain)
    expect(within(rows[1]).getByRole('rowheader')).toHaveTextContent('Piggy savings')
    expect(first.slice(0, 7)).toEqual([m(10000), expect.stringMatching(/Jan 1, 2026 → Dec 31, 2026/), '5.5%', '🌱 Running', m(450), m(10450), m(10550)])
    const upcoming = within(rows[2]).getAllByRole('cell').map(plain)
    expect(upcoming.slice(3, 7)).toEqual(['🕒 Upcoming', m(0), m(5000), m(5075)])
    const matured = within(rows[3]).getAllByRole('cell').map(plain)
    expect(matured.slice(3, 7)).toEqual(['🎉 Matured', m(80), m(2080), m(2080)])
    const totals = within(rows[4]).getAllByRole('cell').map(plain)
    expect(within(rows[4]).getByRole('rowheader')).toHaveTextContent('Total')
    expect([totals[0], totals[2], totals[3], totals[4]]).toEqual([m(17000), m(530), m(17530), m(17705)])
  })

  it('shows the same figures as cards for phones, with clear labels and a totals card', () => {
    setup('parent')
    const items = cards()
    expect(items).toHaveLength(4)
    const card = items[0]
    expect(within(card).getByRole('heading', { name: 'Piggy savings' })).toBeInTheDocument()
    expect(within(card).getByText('🌱 Running')).toBeInTheDocument()
    expect(within(card).getByText(/Jan 1, 2026 → Dec 31, 2026/)).toBeInTheDocument()
    const figure = (label: string) => within(card).getByText(label).nextElementSibling
    expect(figure('Sum')).toHaveTextContent(m(10000))
    expect(figure('Yearly interest')).toHaveTextContent('5.5%')
    expect(figure('Earned so far')).toHaveTextContent(m(450))
    expect(figure('Worth today')).toHaveTextContent(m(10450))
    expect(figure('At the end')).toHaveTextContent(m(10550))
    const total = items[3]
    expect(within(total).getByText('Sum').nextElementSibling).toHaveTextContent(m(17000))
    expect(within(total).getByText('Worth today').nextElementSibling).toHaveTextContent(m(17530))
    expect(within(total).getByText('At the end').nextElementSibling).toHaveTextContent(m(17705))
  })

  it('uses the currency of the view for every amount', () => {
    setup('kid', investmentsView({ currency: 'USD', totals: { principal: 10000, current_value: 10450, final_value: 10550 } }))
    expect(within(table()).getAllByText(formatMoney(10000, 'USD')).length).toBeGreaterThan(0)
    expect(within(table()).getAllByText('$10,450.00').length).toBeGreaterThan(0)
  })

  it('shows a kid the figures and no add, edit or delete controls', () => {
    setup('kid')
    expect(screen.getByText('Piggy savings', { selector: 'th' })).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
    expect(within(table()).queryByText('Actions')).not.toBeInTheDocument()
  })

  it('shows the empty state to a kid and a parent', () => {
    const empty = investmentsView({ items: [], totals: { principal: 0, current_value: 0, final_value: 0 } })
    const { unmount } = render(<InvestmentsTab viewer="kid" view={empty} onSave={vi.fn()} onDelete={vi.fn()} />)
    expect(screen.getByText('No investments yet.')).toBeInTheDocument()
    expect(screen.queryByText(/Add one to start growing money/)).not.toBeInTheDocument()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    unmount()
    render(<InvestmentsTab viewer="parent" view={empty} onSave={vi.fn()} onDelete={vi.fn()} />)
    expect(screen.getByText('Add one to start growing money 🌱')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '➕ Add investment' })).toBeInTheDocument()
  })

  it('adds an investment and closes the form once it is saved', async () => {
    const { onSave } = setup('parent')
    await userEvent.click(screen.getByRole('button', { name: '➕ Add investment' }))
    const dialog = screen.getByRole('dialog', { name: 'New investment' })
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Lego')
    await userEvent.type(within(dialog).getByLabelText('Sum (HUF)'), '3000')
    await userEvent.type(within(dialog).getByLabelText('Yearly interest rate (%)'), '6')
    await userEvent.click(within(dialog).getByRole('button', { name: '🌱 Add investment' }))
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ name: 'Lego', principal: 3000, annual_rate: 6 }), null)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('edits an investment from its icon button, and keeps the form open when saving failed', async () => {
    const { onSave } = setup('parent', view, vi.fn().mockResolvedValue(false))
    const edit = within(table()).getByRole('button', { name: 'Edit Bike fund' })
    expect(edit).toHaveAttribute('title', 'Edit Bike fund')
    await userEvent.click(edit)
    const dialog = screen.getByRole('dialog', { name: 'Change investment' })
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Bike fund')
    await userEvent.clear(within(dialog).getByLabelText('Name'))
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Bike')
    await userEvent.click(within(dialog).getByRole('button', { name: '💾 Save changes' }))
    expect(onSave).toHaveBeenCalledWith({ name: 'Bike', principal: 5000, start_date: '2027-03-01', end_date: '2027-09-01', annual_rate: 3 }, view.items[1])
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('asks before deleting and deletes after the confirmation', async () => {
    const { onDelete } = setup('parent')
    const del = within(cards()[0]).getByRole('button', { name: 'Delete Piggy savings' })
    expect(del).toHaveAttribute('title', 'Delete Piggy savings')
    await userEvent.click(del)
    const dialog = screen.getByRole('dialog', { name: 'Delete “Piggy savings”?' })
    expect(onDelete).not.toHaveBeenCalled()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep it' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(onDelete).not.toHaveBeenCalled()
    await userEvent.click(del)
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '🗑️ Delete' }))
    expect(onDelete).toHaveBeenCalledWith(view.items[0])
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('closes the form and the delete question with Escape', async () => {
    setup('parent')
    await userEvent.click(screen.getByRole('button', { name: '➕ Add investment' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await userEvent.click(within(table()).getByRole('button', { name: 'Delete Old savings' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the confirmation open when the delete failed', async () => {
    setup('parent', view, vi.fn(), vi.fn().mockResolvedValue(false))
    await userEvent.click(within(table()).getByRole('button', { name: 'Delete Old savings' }))
    await userEvent.click(screen.getByRole('button', { name: '🗑️ Delete' }))
    expect(screen.getByRole('dialog', { name: 'Delete “Old savings”?' })).toBeInTheDocument()
  })

  it('shows the headings and actions column to the parent', () => {
    setup('parent')
    expect(within(table()).getByText('Actions')).toBeInTheDocument()
  })
})
