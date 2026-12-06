import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import TransactionForm from './TransactionForm'

const setup = (viewer: 'parent' | 'kid', currency = 'USD') => {
  const onSubmit = vi.fn().mockResolvedValue(undefined)
  const onCancel = vi.fn()
  render(<TransactionForm viewer={viewer} kidName="Mia" currency={currency} onSubmit={onSubmit} onCancel={onCancel} />)
  return { onSubmit, onCancel }
}

describe('TransactionForm', () => {
  it('offers the parent the two directions with the kid name, and sends a claim by default', async () => {
    const { onSubmit } = setup('parent')
    expect(screen.getByLabelText('💰 Parents owe Mia')).toBeChecked()
    expect(screen.getByLabelText('🧾 Mia owes parents')).not.toBeChecked()
    expect(screen.queryByText('A grown-up will confirm it before it counts.')).not.toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Amount (USD)'), '12.5')
    await userEvent.type(screen.getByLabelText('Reason'), '  Washed the car ')
    await userEvent.click(screen.getByRole('button', { name: '💾 Save entry' }))
    expect(onSubmit).toHaveBeenCalledWith({ direction: 'claim', amount: 12.5, reason: 'Washed the car' })
  })

  it('sends a debt when the kid owes the parents', async () => {
    const { onSubmit } = setup('parent')
    await userEvent.click(screen.getByLabelText('🧾 Mia owes parents'))
    await userEvent.type(screen.getByLabelText('Amount (USD)'), '3')
    await userEvent.type(screen.getByLabelText('Reason'), 'Broke a cup')
    await userEvent.click(screen.getByRole('button', { name: '💾 Save entry' }))
    expect(onSubmit).toHaveBeenCalledWith({ direction: 'debt', amount: 3, reason: 'Broke a cup' })
  })

  it('words the choices for the kid and says a grown-up will confirm', async () => {
    const { onSubmit } = setup('kid')
    expect(screen.getByLabelText('💰 Parents owe me')).toBeChecked()
    await userEvent.click(screen.getByLabelText('🧾 I owe the parents'))
    expect(screen.getByText('A grown-up will confirm it before it counts.')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Amount (USD)'), '4')
    await userEvent.type(screen.getByLabelText('Reason'), 'Borrowed a toy')
    await userEvent.click(screen.getByRole('button', { name: '📨 Send' }))
    expect(onSubmit).toHaveBeenCalledWith({ direction: 'debt', amount: 4, reason: 'Borrowed a toy' })
  })

  it('names the currency in the label and counts forints in whole numbers', () => {
    setup('parent', 'ILS')
    expect(screen.getByLabelText('Amount (NIS)')).toHaveAttribute('step', '0.01')
  })

  it('uses whole steps for forints', () => {
    setup('parent', 'HUF')
    expect(screen.getByLabelText('Amount (HUF)')).toHaveAttribute('step', '1')
  })

  it('rejects an empty or zero amount and a missing reason, then clears the message', async () => {
    const { onSubmit } = setup('parent')
    await userEvent.click(screen.getByRole('button', { name: '💾 Save entry' }))
    expect(screen.getByRole('alert')).toHaveTextContent('The amount must be more than zero.')
    await userEvent.type(screen.getByLabelText('Amount (USD)'), '0')
    await userEvent.click(screen.getByRole('button', { name: '💾 Save entry' }))
    expect(screen.getByRole('alert')).toHaveTextContent('The amount must be more than zero.')
    await userEvent.clear(screen.getByLabelText('Amount (USD)'))
    await userEvent.type(screen.getByLabelText('Amount (USD)'), '5')
    await userEvent.type(screen.getByLabelText('Reason'), '   ')
    await userEvent.click(screen.getByRole('button', { name: '💾 Save entry' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Say what it is for.')
    expect(onSubmit).not.toHaveBeenCalled()
    await userEvent.type(screen.getByLabelText('Reason'), 'ok')
    await userEvent.click(screen.getByRole('button', { name: '💾 Save entry' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('cancels', async () => {
    const { onCancel } = setup('kid')
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
  })
})
