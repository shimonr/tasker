import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { formatMoney } from '../lib/currency'
import { formatDate } from '../lib/tasks'
import type { MoneyTransaction } from '../types'
import { transaction } from '../test/moneyFixtures'
import CashFlowTab from './CashFlowTab'

/** Money as the page prints it: the thousands separator is a plain space. */
const m = (amount: number, currency = 'HUF') => formatMoney(amount, currency).replace(/[\u00a0\u202f]/g, ' ')

const log = [
  transaction({ id: 3, amount: -300, reason: 'Broke a cup', status: 'pending', created_by_name: 'Mia', created_by_role: 'child' }),
  transaction({ id: 2, amount: 500, reason: 'Birthday money', status: 'declined', decided_by_name: 'Mom Rivera', decided_at: '2026-11-18T10:00:00Z' }),
  transaction({ id: 1, amount: 1200, reason: 'Washed the car', status: 'confirmed', decided_by_name: 'Dad' }),
]

const setup = (viewer: 'parent' | 'kid', transactions: MoneyTransaction[] = log, onAdd = vi.fn().mockResolvedValue(true)) => {
  const onDecide = vi.fn()
  render(<CashFlowTab viewer={viewer} kidName="Mia" currency="HUF" transactions={transactions} onAdd={onAdd} onDecide={onDecide} />)
  return { onAdd, onDecide }
}

const rows = () => within(screen.getByRole('list', { name: 'Cash flow log' })).getAllByRole('listitem')

describe('CashFlowTab', () => {
  it('lists the log with date, reason, signed amounts, status chips and who added it', () => {
    setup('parent')
    expect(rows()).toHaveLength(3)
    const [pending, declined, confirmed] = rows()
    expect(within(pending).getByText('Broke a cup')).toBeInTheDocument()
    expect(within(pending).getByText(m(-300))).toHaveClass('text-rose-600')
    expect(within(pending).getByText('⏳ Waiting for a grown-up')).toBeInTheDocument()
    expect(within(pending).getByText(/Added by Mia/)).toBeInTheDocument()
    expect(within(pending).getByText(new RegExp(formatDate('2026-11-17T18:00:00Z')))).toBeInTheDocument()
    expect(within(declined).getByText(`+${m(500)}`)).toHaveClass('text-leaf-600')
    expect(within(declined).getByText('❌ Declined')).toBeInTheDocument()
    expect(within(declined).getByText(/Decided by Mom Rivera/)).toBeInTheDocument()
    expect(within(confirmed).getByText('✅ Confirmed')).toBeInTheDocument()
    expect(within(confirmed).getByText(/Added by Mom Rivera · Decided by Dad/)).toBeInTheDocument()
    expect(screen.getByText('This log is kept forever.')).toBeInTheDocument()
  })

  it('shows the automatic allowance entry as green, added automatically and confirmed', () => {
    setup('parent', [
      transaction({ id: 9, amount: 500, reason: 'Weekly allowance', created_by_name: 'Allowance', created_by_role: 'system', source: 'allowance:2026-11-16', decided_by_name: 'Allowance' }),
    ])
    const [automatic] = rows()
    expect(within(automatic).getByText('+' + m(500))).toHaveClass('text-leaf-600')
    expect(within(automatic).getByText(/Added automatically/)).toBeInTheDocument()
    expect(automatic).not.toHaveTextContent('Added by')
    expect(automatic).toHaveTextContent('🪙')
    expect(within(automatic).getByText('✅ Confirmed')).toBeInTheDocument()
    expect(within(automatic).queryByRole('button')).not.toBeInTheDocument()
  })

  it('says someone added an entry whose author is gone', () => {
    setup('parent', [transaction({ created_by_name: null })])
    expect(screen.getByText(/Added by someone/)).toBeInTheDocument()
  })

  it('has no delete buttons for anyone', () => {
    setup('parent')
    expect(screen.queryByRole('button', { name: /delete|remove|undo/i })).not.toBeInTheDocument()
  })

  it('lets a parent confirm or decline a waiting entry only', async () => {
    const { onDecide } = setup('parent')
    expect(screen.getAllByRole('button', { name: '✅ Confirm' })).toHaveLength(1)
    await userEvent.click(within(rows()[0]).getByRole('button', { name: '✅ Confirm' }))
    expect(onDecide).toHaveBeenCalledWith(log[0], true)
    await userEvent.click(within(rows()[0]).getByRole('button', { name: '✖️ Decline' }))
    expect(onDecide).toHaveBeenLastCalledWith(log[0], false)
  })

  it('does not show the decide buttons to a kid', () => {
    setup('kid')
    expect(screen.queryByRole('button', { name: /Confirm|Decline/ })).not.toBeInTheDocument()
  })

  it('filters by status and says when nothing matches', async () => {
    setup('parent', log.slice(0, 1))
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'confirmed')
    expect(screen.queryByRole('list', { name: 'Cash flow log' })).not.toBeInTheDocument()
    expect(screen.getByText('Nothing here. Try another filter.')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'pending')
    expect(rows()).toHaveLength(1)
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'all')
    expect(rows()).toHaveLength(1)
  })

  it('shows every filter choice', () => {
    setup('parent')
    expect(within(screen.getByLabelText('Show')).getAllByRole('option').map((o) => o.textContent)).toEqual(['All', '⏳ Waiting', '✅ Confirmed', '❌ Declined'])
  })

  it('invites the first entry when the log is empty', () => {
    setup('kid', [])
    expect(screen.getByText('No money entries yet.')).toBeInTheDocument()
    expect(screen.getByText('This log is kept forever.')).toBeInTheDocument()
  })

  it('pages the log ten at a time and goes back to page one when the filter changes', async () => {
    const many = Array.from({ length: 23 }, (_, i) => transaction({ id: 100 - i, reason: `Entry ${i + 1}`, status: i < 2 ? 'pending' : 'confirmed' }))
    setup('parent', many)
    expect(rows()).toHaveLength(10)
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Next/ }))
    await userEvent.click(screen.getByRole('button', { name: /Next/ }))
    expect(screen.getByText('Page 3 of 3')).toBeInTheDocument()
    expect(rows()).toHaveLength(3)
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'pending')
    expect(screen.queryByText(/Page \d of/)).not.toBeInTheDocument()
    expect(rows()).toHaveLength(2)
  })

  it('adds an entry for the parent and closes the form when it was saved', async () => {
    const { onAdd } = setup('parent')
    await userEvent.click(screen.getByRole('button', { name: '➕ Add entry' }))
    const dialog = screen.getByRole('dialog', { name: 'New money entry' })
    expect(within(dialog).getByText('Mia')).toBeInTheDocument()
    await userEvent.type(within(dialog).getByLabelText('Amount (HUF)'), '700')
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Allowance top-up')
    await userEvent.click(within(dialog).getByRole('button', { name: '💾 Save entry' }))
    expect(onAdd).toHaveBeenCalledWith({ direction: 'claim', amount: 700, reason: 'Allowance top-up' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('closes the form with Escape', async () => {
    setup('parent')
    await userEvent.click(screen.getByRole('button', { name: '➕ Add entry' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the form open when saving failed, and a kid sees the confirm line', async () => {
    const { onAdd } = setup('kid', log, vi.fn().mockResolvedValue(false))
    await userEvent.click(screen.getByRole('button', { name: '➕ Add entry' }))
    const dialog = screen.getByRole('dialog', { name: 'New money entry' })
    expect(within(dialog).getByText('Cash flow')).toBeInTheDocument()
    expect(within(dialog).getByText('A grown-up will confirm it before it counts.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByLabelText('🧾 I owe the parents'))
    await userEvent.type(within(dialog).getByLabelText('Amount (HUF)'), '200')
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Borrowed')
    await userEvent.click(within(dialog).getByRole('button', { name: '📨 Send' }))
    expect(onAdd).toHaveBeenCalledWith({ direction: 'debt', amount: 200, reason: 'Borrowed' })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
