import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Investment } from '../types'
import { investment } from '../test/moneyFixtures'
import InvestmentForm from './InvestmentForm'

const setup = (editing: Investment | null = null) => {
  const onSubmit = vi.fn().mockResolvedValue(undefined)
  const onCancel = vi.fn()
  render(<InvestmentForm editing={editing} currency="EUR" onSubmit={onSubmit} onCancel={onCancel} />)
  return { onSubmit, onCancel }
}

const save = () => userEvent.click(screen.getByRole('button', { name: /Add investment|Save changes/ }))
const setDate = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('InvestmentForm', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-06-10T12:00:00Z'))
  })
  afterEach(() => vi.useRealTimers())

  it('starts today, ends in a year, and names the currency', () => {
    setup()
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-06-10')
    expect(screen.getByLabelText('End date')).toHaveValue('2027-06-10')
    expect(screen.getByLabelText('Sum (EUR)')).toBeInTheDocument()
    expect(screen.getByLabelText('Yearly interest rate (%)')).toHaveAttribute('step', '0.01')
  })

  it('saves a new investment with the numbers converted', async () => {
    const { onSubmit } = setup()
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: '  Bike fund ' } })
    fireEvent.change(screen.getByLabelText('Sum (EUR)'), { target: { value: '250.5' } })
    fireEvent.change(screen.getByLabelText('Yearly interest rate (%)'), { target: { value: '4.25' } })
    setDate('End date', '2026-12-31')
    await save()
    expect(onSubmit).toHaveBeenCalledWith({ name: 'Bike fund', principal: 250.5, start_date: '2026-06-10', end_date: '2026-12-31', annual_rate: 4.25 })
  })

  it('fills the form from the investment being changed', async () => {
    const { onSubmit } = setup(investment({ annual_rate: 0 }))
    expect(screen.getByLabelText('Name')).toHaveValue('Piggy savings')
    expect(screen.getByLabelText('Sum (EUR)')).toHaveValue(10000)
    expect(screen.getByLabelText('Start date')).toHaveValue('2026-01-01')
    expect(screen.getByLabelText('End date')).toHaveValue('2026-12-31')
    expect(screen.getByLabelText('Yearly interest rate (%)')).toHaveValue(0)
    await save()
    expect(onSubmit).toHaveBeenCalledWith({ name: 'Piggy savings', principal: 10000, start_date: '2026-01-01', end_date: '2026-12-31', annual_rate: 0 })
  })

  it('checks each field in turn and shows what is wrong', async () => {
    const { onSubmit } = setup()
    await save()
    expect(screen.getByRole('alert')).toHaveTextContent('Give the investment a name.')
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Fund' } })
    await save()
    expect(screen.getByRole('alert')).toHaveTextContent('The sum must be more than zero.')
    fireEvent.change(screen.getByLabelText('Sum (EUR)'), { target: { value: '-5' } })
    await save()
    expect(screen.getByRole('alert')).toHaveTextContent('The sum must be more than zero.')
    fireEvent.change(screen.getByLabelText('Sum (EUR)'), { target: { value: '100' } })

    setDate('End date', '2026-06-10')
    await save()
    expect(screen.getByRole('alert')).toHaveTextContent('The end date must be after the start date.')
    setDate('End date', '2026-06-09')
    await save()
    expect(screen.getByRole('alert')).toHaveTextContent('The end date must be after the start date.')
    setDate('End date', '')
    await save()
    expect(screen.getByRole('alert')).toHaveTextContent('The end date must be after the start date.')
    setDate('End date', '2026-09-01')
    setDate('Start date', '')
    await save()
    expect(screen.getByRole('alert')).toHaveTextContent('The end date must be after the start date.')
    setDate('Start date', '2026-06-10')

    await save()
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the yearly interest rate')
    fireEvent.change(screen.getByLabelText('Yearly interest rate (%)'), { target: { value: '-1' } })
    await save()
    expect(screen.getByRole('alert')).toHaveTextContent('Enter the yearly interest rate')
    expect(onSubmit).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('Yearly interest rate (%)'), { target: { value: '3' } })
    await save()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('cancels', async () => {
    const { onCancel } = setup()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
  })
})
