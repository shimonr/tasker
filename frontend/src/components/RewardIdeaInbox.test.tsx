import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import RewardIdeaInbox from './RewardIdeaInbox'
import type { RewardSuggestion } from '../types'

const ideas: RewardSuggestion[] = [
  { id: 11, name: 'Ice cream', emoji: '🍦', cost: 2, child_id: 2, child_name: 'Mia', created_at: '2026-01-05T09:00:00Z' },
  { id: 12, name: 'Movie night', emoji: null, cost: 1, child_id: 3, child_name: null, created_at: '2026-01-04T09:00:00Z' },
]

describe('RewardIdeaInbox', () => {
  it('renders nothing when no reward ideas are waiting', () => {
    const { container } = render(<RewardIdeaInbox suggestions={[]} onDecide={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('lists each idea with the kid, emoji, name and cost, and lets a parent add it to the shop or decline it', async () => {
    const onDecide = vi.fn()
    render(<RewardIdeaInbox suggestions={ideas} onDecide={onDecide} />)
    expect(screen.getByRole('button', { name: /🎁 Reward ideas from your kids \(2\)/ })).toBeInTheDocument()
    const [first, second] = screen.getAllByRole('listitem')
    expect(first).toHaveTextContent('🍦Ice creamMia suggests it · ⭐ 2 stars')
    expect(second).toHaveTextContent('🎁Movie nightA kid suggests it · ⭐ 1 star')

    await userEvent.click(within(first).getByRole('button', { name: '✅ Add to shop' }))
    expect(onDecide).toHaveBeenLastCalledWith(ideas[0], true)
    await userEvent.click(within(second).getByRole('button', { name: '✖️ Decline' }))
    expect(onDecide).toHaveBeenLastCalledWith(ideas[1], false)
  })
})
