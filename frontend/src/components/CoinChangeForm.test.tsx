import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CoinChangeForm from './CoinChangeForm'

describe('CoinChangeForm', () => {
  it('starts as a good change of 5 coins', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true)
    render(<CoinChangeForm onSubmit={onSubmit} onCancel={vi.fn()} />)
    expect(screen.getByLabelText('🎁 Good')).toBeChecked()
    expect(screen.getByLabelText('Coins')).toHaveValue(5)
    expect(screen.getByLabelText('Coins')).toHaveAttribute('min', '1')
    expect(screen.getByLabelText('Coins')).toHaveAttribute('max', '100')
    expect(screen.getByLabelText('Reason')).toBeRequired()
    expect(screen.getByLabelText('Reason')).toHaveAttribute('maxLength', '200')
    await userEvent.type(screen.getByLabelText('Reason'), '  Helped with dinner  ')
    await userEvent.click(screen.getByRole('button', { name: '🪙 Save coins' }))
    expect(onSubmit).toHaveBeenCalledWith({ kind: 'good', amount: 5, reason: 'Helped with dinner' })
  })

  it('takes coins away as a bad change with its own example reason', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true)
    render(<CoinChangeForm onSubmit={onSubmit} onCancel={vi.fn()} />)
    expect(screen.getByLabelText('Reason')).toHaveAttribute('placeholder', 'e.g. Helped with the dishes')
    await userEvent.click(screen.getByLabelText('⚠️ Bad'))
    expect(screen.getByLabelText('Reason')).toHaveAttribute('placeholder', 'e.g. Left the bike in the rain')
    await userEvent.clear(screen.getByLabelText('Coins'))
    await userEvent.type(screen.getByLabelText('Coins'), '12')
    await userEvent.type(screen.getByLabelText('Reason'), 'Muddy shoes on the carpet')
    await userEvent.click(screen.getByRole('button', { name: '🪙 Save coins' }))
    expect(onSubmit).toHaveBeenCalledWith({ kind: 'bad', amount: 12, reason: 'Muddy shoes on the carpet' })
  })

  it('cannot be saved twice while saving', async () => {
    let finish: (value: unknown) => void = () => {}
    const onSubmit = vi.fn(() => new Promise((resolve) => (finish = resolve)))
    render(<CoinChangeForm onSubmit={onSubmit} onCancel={vi.fn()} />)
    await userEvent.type(screen.getByLabelText('Reason'), 'Tidied the garage')
    await userEvent.click(screen.getByRole('button', { name: '🪙 Save coins' }))
    expect(screen.getByRole('button', { name: '🪙 Save coins' })).toBeDisabled()
    finish(true)
  })

  it('can be cancelled', async () => {
    const onCancel = vi.fn()
    render(<CoinChangeForm onSubmit={vi.fn()} onCancel={onCancel} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
  })
})
