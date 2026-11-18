import { render, screen } from '@testing-library/react'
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
    expect(onSubmit).toHaveBeenCalledWith({ target: 35, period: 'month' })
  })

  it('clears the target when left blank', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true)
    render(<AllowanceTargetForm allowance={allowance({ target: 20 })} onSubmit={onSubmit} onCancel={vi.fn()} />)
    await userEvent.clear(screen.getByLabelText('Gold coins to reach'))
    await userEvent.click(screen.getByRole('button', { name: '💾 Save target' }))
    expect(onSubmit).toHaveBeenCalledWith({ target: null, period: 'week' })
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
