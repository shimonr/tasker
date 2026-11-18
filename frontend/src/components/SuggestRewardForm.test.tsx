import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SuggestRewardForm from './SuggestRewardForm'

/** Opens the emoji picker and taps one emoji. */
const pickEmoji = async (emoji: string) => {
  await userEvent.click(screen.getByRole('button', { name: /tap to change/ }))
  await userEvent.click(within(screen.getByRole('dialog', { name: 'Pick an emoji' })).getByRole('button', { name: emoji }))
}

describe('SuggestRewardForm', () => {
  it('sends the idea with its emoji and cost', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true)
    render(<SuggestRewardForm onSubmit={onSubmit} onCancel={vi.fn()} />)
    await userEvent.type(screen.getByLabelText('Reward idea'), 'Ice cream')
    await pickEmoji('🍦')
    await userEvent.clear(screen.getByLabelText('Cost in stars'))
    await userEvent.type(screen.getByLabelText('Cost in stars'), '2')
    await userEvent.click(screen.getByRole('button', { name: '💌 Send to my grown-up' }))
    expect(onSubmit).toHaveBeenCalledWith({ name: 'Ice cream', emoji: '🍦', cost: 2 })
  })

  it('starts at 3 stars, sends no emoji when none is picked, and cannot be sent twice while saving', async () => {
    let finish: (value: unknown) => void = () => {}
    const onSubmit = vi.fn(() => new Promise((resolve) => (finish = resolve)))
    render(<SuggestRewardForm onSubmit={onSubmit} onCancel={vi.fn()} />)
    expect(screen.getByLabelText('Cost in stars')).toHaveValue(3)
    expect(screen.getByLabelText('Cost in stars')).toHaveAttribute('min', '1')
    expect(screen.getByLabelText('Cost in stars')).toHaveAttribute('max', '10')
    expect(screen.getByLabelText('Reward idea')).toBeRequired()
    await userEvent.type(screen.getByLabelText('Reward idea'), 'Movie night')
    await userEvent.click(screen.getByRole('button', { name: '💌 Send to my grown-up' }))
    expect(onSubmit).toHaveBeenCalledWith({ name: 'Movie night', emoji: null, cost: 3 })
    expect(screen.getByRole('button', { name: '💌 Send to my grown-up' })).toBeDisabled()
    finish(true)
  })

  it('can be cancelled', async () => {
    const onCancel = vi.fn()
    render(<SuggestRewardForm onSubmit={vi.fn()} onCancel={onCancel} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
  })
})
