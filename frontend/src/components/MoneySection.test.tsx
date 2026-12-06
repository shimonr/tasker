import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  addChildMoneyTransaction,
  addMoneyTransaction,
  createInvestment,
  decideMoneyTransaction,
  deleteInvestment,
  fetchChildInvestments,
  fetchChildMoney,
  fetchKidInvestments,
  fetchKidMoney,
  setKidCurrency,
  updateInvestment,
} from '../api'
import { formatMoney } from '../lib/currency'
import type { InvestmentsView, MoneyView } from '../types'
import { leo, mia } from '../test/fixtures'
import { investment, investmentsView, moneyView, transaction } from '../test/moneyFixtures'
import MoneySection from './MoneySection'

vi.mock('../api', () => ({
  fetchKidMoney: vi.fn(),
  fetchKidInvestments: vi.fn(),
  fetchChildMoney: vi.fn(),
  fetchChildInvestments: vi.fn(),
  addMoneyTransaction: vi.fn(),
  addChildMoneyTransaction: vi.fn(),
  decideMoneyTransaction: vi.fn(),
  createInvestment: vi.fn(),
  updateInvestment: vi.fn(),
  deleteInvestment: vi.fn(),
  setKidCurrency: vi.fn(),
}))

const m = (amount: number, currency = 'HUF') => formatMoney(amount, currency).replace(/[\u00a0\u202f]/g, ' ')

const kids = [mia, leo]
const pending = transaction({ id: 5, amount: -300, reason: 'Broke a cup', status: 'pending', created_by_name: 'Mia', created_by_role: 'child' })

const renderParent = (props: { kids?: typeof kids; version?: number } = {}) =>
  render(<MoneySection id="parent-money" viewer="parent" kids={props.kids ?? [mia]} version={props.version} />)
const renderKid = (version?: number) => render(<MoneySection id="kid-money" viewer="kid" version={version} />)

const balance = () => screen.getByLabelText('Balance')
const deferred = <T,>() => {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('MoneySection', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.mocked(fetchKidMoney).mockResolvedValue(moneyView({ transactions: [pending, transaction()] }))
    vi.mocked(fetchKidInvestments).mockResolvedValue(investmentsView())
    vi.mocked(fetchChildMoney).mockResolvedValue(moneyView({ balance: 1200 }))
    vi.mocked(fetchChildInvestments).mockResolvedValue(investmentsView())
    vi.mocked(addMoneyTransaction).mockResolvedValue(transaction())
    vi.mocked(addChildMoneyTransaction).mockResolvedValue(pending)
    vi.mocked(decideMoneyTransaction).mockResolvedValue(transaction())
    vi.mocked(createInvestment).mockResolvedValue(investment())
    vi.mocked(updateInvestment).mockResolvedValue(investment())
    vi.mocked(deleteInvestment).mockResolvedValue({})
    vi.mocked(setKidCurrency).mockResolvedValue({ currency: 'EUR' })
  })

  it('asks a parent without kids to add one, and loads nothing', () => {
    renderParent({ kids: [] })
    expect(screen.getByRole('button', { name: /💰 Money/ })).toBeInTheDocument()
    expect(screen.getByText('Add a kid to start tracking money.')).toBeInTheDocument()
    expect(fetchKidMoney).not.toHaveBeenCalled()
  })

  it('shows a parent the first kid with the big balance and the sentence', async () => {
    renderParent()
    expect(screen.getByText(/Counting the coins/)).toBeInTheDocument()
    expect(await screen.findByText(`Parents owe Mia ${m(1200)}`)).toBeInTheDocument()
    expect(balance()).toHaveTextContent(m(1200))
    expect(balance()).toHaveClass('text-4xl', 'text-leaf-600')
    expect(screen.getByText("Mia's balance")).toBeInTheDocument()
    expect(fetchKidMoney).toHaveBeenCalledWith(mia.id)
    expect(fetchKidInvestments).toHaveBeenCalledWith(mia.id)
    expect(screen.queryByRole('group', { name: 'Whose money' })).not.toBeInTheDocument()
    expect(screen.getByRole('tab', { name: '💸 Cash flow' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: '📈 Investments' })).toHaveAttribute('aria-selected', 'false')
  })

  it('says who owes whom for a negative and a zero balance', async () => {
    vi.mocked(fetchKidMoney).mockResolvedValue(moneyView({ balance: -300 }))
    const { unmount } = renderParent()
    expect(await screen.findByText(`Mia owes the parents ${m(300)}`)).toBeInTheDocument()
    expect(balance()).toHaveClass('text-rose-600')
    unmount()
    vi.mocked(fetchKidMoney).mockResolvedValue(moneyView({ balance: 0 }))
    renderParent()
    expect(await screen.findByText('All square! 🤝')).toBeInTheDocument()
    expect(balance()).toHaveClass('text-grape-900')
  })

  it('words the balance for the kid', async () => {
    const { unmount } = renderKid()
    expect(await screen.findByText(`You are owed ${m(1200)}`)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /💰 My money/ })).toBeInTheDocument()
    expect(screen.getByText('My balance')).toBeInTheDocument()
    expect(fetchChildMoney).toHaveBeenCalled()
    expect(fetchKidMoney).not.toHaveBeenCalled()
    unmount()
    vi.mocked(fetchChildMoney).mockResolvedValue(moneyView({ balance: -300 }))
    const second = renderKid()
    expect(await screen.findByText(`You owe ${m(300)}`)).toBeInTheDocument()
    second.unmount()
    vi.mocked(fetchChildMoney).mockResolvedValue(moneyView({ balance: 0 }))
    renderKid()
    expect(await screen.findByText(/All square/)).toBeInTheDocument()
  })

  it('gives the kid no currency select and no decide buttons', async () => {
    vi.mocked(fetchChildMoney).mockResolvedValue(moneyView({ transactions: [pending] }))
    renderKid()
    await screen.findByText('Broke a cup')
    expect(screen.queryByLabelText('Currency')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Confirm|Decline/ })).not.toBeInTheDocument()
  })

  it('shows kid chips when there are several kids and loads the one that is picked', async () => {
    vi.mocked(fetchKidMoney).mockImplementation(async (id) => moneyView({ child_id: id, balance: id === mia.id ? 1200 : -50 }))
    renderParent({ kids })
    const group = screen.getByRole('group', { name: 'Whose money' })
    expect(within(group).getByRole('button', { name: /Mia/ })).toHaveAttribute('aria-pressed', 'true')
    expect(within(group).getByRole('button', { name: /leo/ })).toHaveAttribute('aria-pressed', 'false')
    await screen.findByText(`Parents owe Mia ${m(1200)}`)
    await userEvent.click(within(group).getByRole('button', { name: /leo/ }))
    expect(await screen.findByText(`leo owes the parents ${m(50)}`)).toBeInTheDocument()
    expect(within(group).getByRole('button', { name: /leo/ })).toHaveAttribute('aria-pressed', 'true')
    expect(fetchKidInvestments).toHaveBeenLastCalledWith(leo.id)
  })

  it('falls back to the first kid when the picked one is gone', async () => {
    const { rerender } = renderParent({ kids })
    await userEvent.click(within(screen.getByRole('group', { name: 'Whose money' })).getByRole('button', { name: /leo/ }))
    rerender(<MoneySection id="parent-money" viewer="parent" kids={[mia]} />)
    await waitFor(() => expect(fetchKidMoney).toHaveBeenLastCalledWith(mia.id))
  })

  it('ignores a late answer for the kid that was picked before', async () => {
    const slow = deferred<MoneyView>()
    vi.mocked(fetchKidMoney).mockImplementation((id) => (id === mia.id ? slow.promise : Promise.resolve(moneyView({ child_id: id, balance: -50 }))))
    renderParent({ kids })
    await userEvent.click(within(screen.getByRole('group', { name: 'Whose money' })).getByRole('button', { name: /leo/ }))
    await screen.findByText(`leo owes the parents ${m(50)}`)
    await act(async () => slow.resolve(moneyView({ child_id: mia.id, balance: 999 })))
    expect(screen.getByText(`leo owes the parents ${m(50)}`)).toBeInTheDocument()
    expect(screen.queryByText(/Parents owe Mia/)).not.toBeInTheDocument()
  })

  it('ignores a late failure for the kid that was picked before', async () => {
    const slow = deferred<MoneyView>()
    vi.mocked(fetchKidMoney).mockImplementation((id) => (id === mia.id ? slow.promise : Promise.resolve(moneyView({ child_id: id, balance: -50 }))))
    renderParent({ kids })
    await userEvent.click(within(screen.getByRole('group', { name: 'Whose money' })).getByRole('button', { name: /leo/ }))
    await screen.findByText(`leo owes the parents ${m(50)}`)
    await act(async () => slow.reject(new Error('Too late')))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText(/could not load/)).not.toBeInTheDocument()
  })

  it('loads again when the dashboard raises the version', async () => {
    const { rerender } = renderParent({ version: 1 })
    await screen.findByText('Washed the car')
    expect(fetchKidMoney).toHaveBeenCalledTimes(1)
    vi.mocked(fetchKidMoney).mockResolvedValue(moneyView({ balance: 77 }))
    rerender(<MoneySection id="parent-money" viewer="parent" kids={[mia]} version={2} />)
    expect(await screen.findByText(`Parents owe Mia ${m(77)}`)).toBeInTheDocument()
    expect(fetchKidMoney).toHaveBeenCalledTimes(2)
  })

  it('tells a friendly story when loading fails, and tries again on request', async () => {
    vi.mocked(fetchKidMoney).mockRejectedValueOnce(new Error("Can't reach the server."))
    renderParent()
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server.")
    expect(screen.getByText(/The money could not load right now/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '🔄 Try again' }))
    expect(await screen.findByText(`Parents owe Mia ${m(1200)}`)).toBeInTheDocument()
    expect(screen.queryByText(/could not load/)).not.toBeInTheDocument()
  })

  it('remembers the tab, and opens on the remembered one', async () => {
    renderParent()
    await userEvent.click(await screen.findByRole('tab', { name: '📈 Investments' }))
    expect(localStorage.getItem('money-tab')).toBe('investments')
    expect(screen.getByRole('tab', { name: '📈 Investments' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('button', { name: '➕ Add investment' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '➕ Add entry' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('tab', { name: '💸 Cash flow' }))
    expect(localStorage.getItem('money-tab')).toBe('cash')
    expect(screen.getByRole('button', { name: '➕ Add entry' })).toBeInTheDocument()
  })

  it('opens a kid on the remembered investments tab, read only', async () => {
    localStorage.setItem('money-tab', 'investments')
    renderKid()
    expect(await screen.findByRole('table', { name: 'Investments' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Add|Edit|Delete/ })).not.toBeInTheDocument()
    expect(fetchChildInvestments).toHaveBeenCalled()
  })

  it('lets the parent change the currency and says it only changes the label', async () => {
    renderParent()
    const select = await screen.findByLabelText('Currency')
    expect(select).toHaveValue('HUF')
    expect(within(select).getAllByRole('option').map((o) => o.textContent)).toEqual(['HUF (Ft)', 'USD ($)', 'NIS (₪)', 'EUR (€)'])
    expect(screen.getByText('Changing the currency only changes the label.')).toBeInTheDocument()
    vi.mocked(fetchKidMoney).mockResolvedValue(moneyView({ currency: 'EUR', balance: 1200 }))
    await userEvent.selectOptions(select, 'EUR')
    expect(setKidCurrency).toHaveBeenCalledWith(mia.id, 'EUR')
    expect(await screen.findByText('Parents owe Mia €1,200.00')).toBeInTheDocument()
    expect(await screen.findByRole('status')).toHaveTextContent('Currency changed')
  })

  it('adds a claim for a parent as a positive amount and a debt as a negative one', async () => {
    renderParent()
    await userEvent.click(await screen.findByRole('button', { name: '➕ Add entry' }))
    await userEvent.type(screen.getByLabelText('Amount (HUF)'), '700')
    await userEvent.type(screen.getByLabelText('Reason'), 'Top-up')
    await userEvent.click(screen.getByRole('button', { name: '💾 Save entry' }))
    expect(addMoneyTransaction).toHaveBeenCalledWith(mia.id, { amount: 700, reason: 'Top-up' })
    expect(await screen.findByRole('status')).toHaveTextContent('Entry saved')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(fetchKidMoney).toHaveBeenCalledTimes(2)

    await userEvent.click(screen.getByRole('button', { name: '➕ Add entry' }))
    await userEvent.click(screen.getByLabelText('🧾 Mia owes parents'))
    await userEvent.type(screen.getByLabelText('Amount (HUF)'), '200')
    await userEvent.type(screen.getByLabelText('Reason'), 'Broke a plate')
    await userEvent.click(screen.getByRole('button', { name: '💾 Save entry' }))
    expect(addMoneyTransaction).toHaveBeenLastCalledWith(mia.id, { amount: -200, reason: 'Broke a plate' })
  })

  it('sends a kid’s claim and debt to the kid endpoint', async () => {
    renderKid()
    await userEvent.click(await screen.findByRole('button', { name: '➕ Add entry' }))
    await userEvent.type(screen.getByLabelText('Amount (HUF)'), '400')
    await userEvent.type(screen.getByLabelText('Reason'), 'Lent my pen')
    await userEvent.click(screen.getByRole('button', { name: '📨 Send' }))
    expect(addChildMoneyTransaction).toHaveBeenCalledWith({ direction: 'claim', amount: 400, reason: 'Lent my pen' })
    expect(await screen.findByRole('status')).toHaveTextContent('A grown-up will confirm it')

    await userEvent.click(screen.getByRole('button', { name: '➕ Add entry' }))
    await userEvent.click(screen.getByLabelText('🧾 I owe the parents'))
    await userEvent.type(screen.getByLabelText('Amount (HUF)'), '150')
    await userEvent.type(screen.getByLabelText('Reason'), 'Borrowed a ball')
    await userEvent.click(screen.getByRole('button', { name: '📨 Send' }))
    expect(addChildMoneyTransaction).toHaveBeenLastCalledWith({ direction: 'debt', amount: 150, reason: 'Borrowed a ball' })
  })

  it('shows the server’s message and keeps the form when an entry fails', async () => {
    vi.mocked(addMoneyTransaction).mockRejectedValueOnce(new Error('Amount too big'))
    renderParent()
    await userEvent.click(await screen.findByRole('button', { name: '➕ Add entry' }))
    await userEvent.type(screen.getByLabelText('Amount (HUF)'), '700')
    await userEvent.type(screen.getByLabelText('Reason'), 'Top-up')
    await userEvent.click(screen.getByRole('button', { name: '💾 Save entry' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Amount too big')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('confirms and declines a waiting entry, then loads again', async () => {
    renderParent()
    await userEvent.click(await screen.findByRole('button', { name: '✅ Confirm' }))
    expect(decideMoneyTransaction).toHaveBeenCalledWith(5, true)
    expect(await screen.findByRole('status')).toHaveTextContent('Confirmed!')
    expect(fetchKidMoney).toHaveBeenCalledTimes(2)
    await userEvent.click(screen.getByRole('button', { name: '✖️ Decline' }))
    expect(decideMoneyTransaction).toHaveBeenLastCalledWith(5, false)
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Declined'))
    expect(fetchKidMoney).toHaveBeenCalledTimes(3)
  })

  it('says someone already handled it on a 409, and loads again', async () => {
    vi.mocked(decideMoneyTransaction).mockRejectedValueOnce(Object.assign(new Error('Already handled.'), { status: 409 }))
    renderParent()
    await userEvent.click(await screen.findByRole('button', { name: '✅ Confirm' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Someone already handled this.')
    expect(fetchKidMoney).toHaveBeenCalledTimes(2)
  })

  it('shows any other deciding failure as it is', async () => {
    vi.mocked(decideMoneyTransaction).mockRejectedValueOnce(new Error('Server says no'))
    renderParent()
    await userEvent.click(await screen.findByRole('button', { name: '✅ Confirm' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Server says no')
  })

  it('adds, edits and deletes investments through the server and loads again', async () => {
    localStorage.setItem('money-tab', 'investments')
    renderParent()
    await userEvent.click(await screen.findByRole('button', { name: '➕ Add investment' }))
    await userEvent.type(screen.getByLabelText('Name'), 'Lego')
    await userEvent.type(screen.getByLabelText('Sum (HUF)'), '3000')
    await userEvent.type(screen.getByLabelText('Yearly interest rate (%)'), '6')
    await userEvent.click(screen.getByRole('button', { name: '🌱 Add investment' }))
    expect(createInvestment).toHaveBeenCalledWith(mia.id, expect.objectContaining({ name: 'Lego', principal: 3000, annual_rate: 6 }))
    expect(await screen.findByRole('status')).toHaveTextContent('Investment added')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    const table = screen.getByRole('table', { name: 'Investments' })
    await userEvent.click(within(table).getByRole('button', { name: 'Edit Piggy savings' }))
    await userEvent.clear(screen.getByLabelText('Name'))
    await userEvent.type(screen.getByLabelText('Name'), 'Piggy bank')
    await userEvent.click(screen.getByRole('button', { name: '💾 Save changes' }))
    expect(updateInvestment).toHaveBeenCalledWith(1, expect.objectContaining({ name: 'Piggy bank', principal: 10000 }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await userEvent.click(within(table).getByRole('button', { name: 'Delete Piggy savings' }))
    await userEvent.click(screen.getByRole('button', { name: '🗑️ Delete' }))
    expect(deleteInvestment).toHaveBeenCalledWith(1)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(fetchKidInvestments).toHaveBeenCalledTimes(4)
  })

  it('shows the investments of the picked currency', async () => {
    localStorage.setItem('money-tab', 'investments')
    const view: InvestmentsView = investmentsView({ currency: 'USD' })
    vi.mocked(fetchKidInvestments).mockResolvedValue(view)
    renderParent()
    const table = await screen.findByRole('table', { name: 'Investments' })
    expect(within(table).getAllByText('$10,450.00').length).toBeGreaterThan(0)
  })
})
