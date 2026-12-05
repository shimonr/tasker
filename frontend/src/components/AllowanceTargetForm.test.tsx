import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AllowanceTargetForm from './AllowanceTargetForm'
import { allowance } from '../test/fixtures'

describe('AllowanceTargetForm', () => {
  it('starts from the current target and period', () => {
    render(<AllowanceTargetForm allowance={allowance({ target: 20, period: 'week' })} onSubmit={vi.fn()} onCancel={vi.fn()} />)
    expect(screen.getByLabelText('Gold coins to reach')).toHaveValue(20)
    expect(screen.getByLabelText('📅 Week')).toBeChecked()
    expect(screen.getByLabelText('🗓️ Month')).not.toBeChecked()
  })

  it('starts blank when there is no target yet', () => {
    render(<AllowanceTargetForm allowance={allowance({ target: null, period: 'month' })} onSubmit={vi.fn()} onCancel={vi.fn()} />)
    expect(screen.getByLabelText('Gold coins to reach')).toHaveValue(null)
    expect(screen.getByLabelText('🗓️ Month')).toBeChecked()
  })

  it('saves a new target with the chosen period', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true)
    render(<AllowanceTargetForm allowance={allowance({ target: 20 })} onSubmit={onSubmit} onCancel={vi.fn()} />)
    expect(screen.getByLabelText('Gold coins to reach')).toHaveAttribute('min', '0')
    expect(screen.getByLabelText('Gold coins to reach')).toHaveAttribute('max', '1000')
    await userEvent.clear(screen.getByLabelText('Gold coins to reach'))
    await userEvent.type(screen.getByLabelText('Gold coins to reach'), '35')
    await userEvent.click(screen.getByLabelText('🗓️ Month'))
    await userEvent.click(screen.getByRole('button', { name: '💾 Save target' }))
    expect(onSubmit).toHaveBeenCalledWith({ target: 35, period: 'month', amount: null, currency: 'HUF' })
  })

  it('clears the target when left blank', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true)
    render(<AllowanceTargetForm allowance={allowance({ target: 20 })} onSubmit={onSubmit} onCancel={vi.fn()} />)
    await userEvent.clear(screen.getByLabelText('Gold coins to reach'))
    await userEvent.click(screen.getByRole('button', { name: '💾 Save target' }))
    expect(onSubmit).toHaveBeenCalledWith({ target: null, period: 'week', amount: null, currency: 'HUF' })
  })

  it('starts from the current amount and currency', () => {
    render(<AllowanceTargetForm allowance={allowance({ amount: 12.5, currency: 'ILS' })} onSubmit={vi.fn()} onCancel={vi.fn()} />)
    expect(screen.getByLabelText('💵 Allowance amount')).toHaveValue(12.5)
    expect(screen.getByLabelText('💵 Allowance amount')).toHaveAttribute('min', '0')
    expect(screen.getByLabelText('Currency')).toHaveValue('ILS')
  })

  it('offers the four currencies, with ILS shown as NIS', () => {
    render(<AllowanceTargetForm allowance={allowance()} onSubmit={vi.fn()} onCancel={vi.fn()} />)
    const options = within(screen.getByLabelText('Currency')).getAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual(['HUF (Ft)', 'USD ($)', 'NIS (₪)', 'EUR (€)'])
  })

  it('sends the amount and currency with the target and period', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true)
    render(<AllowanceTargetForm allowance={allowance({ target: 10 })} onSubmit={onSubmit} onCancel={vi.fn()} />)
    await userEvent.type(screen.getByLabelText('💵 Allowance amount'), '5000')
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'EUR')
    await userEvent.click(screen.getByRole('button', { name: '💾 Save target' }))
    expect(onSubmit).toHaveBeenCalledWith({ target: 10, period: 'week', amount: 5000, currency: 'EUR' })
  })

  it('clears the amount when it is emptied', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true)
    render(<AllowanceTargetForm allowance={allowance({ amount: 5000 })} onSubmit={onSubmit} onCancel={vi.fn()} />)
    await userEvent.clear(screen.getByLabelText('💵 Allowance amount'))
    await userEvent.click(screen.getByRole('button', { name: '💾 Save target' }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ amount: null }))
  })

  it('cannot be saved twice while saving', async () => {
    let finish: (value: unknown) => void = () => {}
    const onSubmit = vi.fn(() => new Promise((resolve) => (finish = resolve)))
    render(<AllowanceTargetForm allowance={allowance()} onSubmit={onSubmit} onCancel={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: '💾 Save target' }))
    expect(screen.getByRole('button', { name: '💾 Save target' })).toBeDisabled()
    finish(true)
  })

  it('can be cancelled', async () => {
    const onCancel = vi.fn()
    render(<AllowanceTargetForm allowance={allowance()} onSubmit={vi.fn()} onCancel={onCancel} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
  })
})
