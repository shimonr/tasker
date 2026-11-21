import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createReward, deleteReward, fetchRewardBank, updateReward } from '../api'
import RewardsManager from './RewardsManager'
import { redemption, reward } from '../test/fixtures'
import type { Redemption, RewardSuggestion } from '../types'

vi.mock('../api', () => ({ createReward: vi.fn(), updateReward: vi.fn(), deleteReward: vi.fn(), fetchRewardBank: vi.fn() }))

/** Lets a rejected or resolved request finish before the test looks at the form. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

/** Opens the emoji picker inside a form and taps one emoji. */
const pickEmoji = async (form: HTMLElement, emoji: string) => {
  await userEvent.click(within(form).getByRole('button', { name: /tap to change/ }))
  await userEvent.click(within(screen.getByRole('dialog', { name: 'Pick an emoji' })).getByRole('button', { name: emoji }))
}

/** Runs the action like the page's attempt(): true on success, false on failure. */
const run = vi.fn(async (action: () => Promise<unknown>) => {
  try {
    await action()
    return true
  } catch {
    return false
  }
})

const rewards = [reward(), reward({ id: 2, name: 'Stickers', emoji: null, cost: 3, active: false })]

/** The reward ideas, requests and their actions, which the reward segment gets from the dashboard. */
const parts = { suggestions: [] as RewardSuggestion[], redemptions: [] as Redemption[], onDecideIdea: vi.fn(), onFulfill: vi.fn() }

describe('RewardsManager', () => {
  beforeEach(() => {
    vi.mocked(createReward).mockResolvedValue(reward())
    vi.mocked(updateReward).mockResolvedValue(reward())
    vi.mocked(deleteReward).mockResolvedValue({})
    vi.mocked(fetchRewardBank).mockResolvedValue([])
  })

  it('lists rewards, marks paused ones and shows a gift for rewards without an emoji', () => {
    render(<RewardsManager rewards={rewards} run={run} {...parts} />)
    const list = screen.getByRole('list', { name: 'Rewards' })
    const [pizza, stickers] = within(list).getAllByRole('listitem')
    expect(pizza).toHaveTextContent('⭐ 10 stars')
    expect(pizza).not.toHaveTextContent('Paused')
    expect(stickers).toHaveTextContent('🎁')
    expect(stickers).toHaveTextContent('⭐ 3 stars · Paused')
  })

  it('says so when there are no rewards yet', () => {
    render(<RewardsManager rewards={[]} run={run} {...parts} />)
    expect(screen.getByText(/No rewards yet/)).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Rewards' })).not.toBeInTheDocument()
  })

  it('adds a reward with an emoji picked from the grid and a cost in stars, then clears the form', async () => {
    render(<RewardsManager rewards={[]} run={run} {...parts} />)
    const form = screen.getByRole('form', { name: 'New reward' })
    expect(within(form).getByLabelText('Cost in stars')).toHaveValue(10)
    expect(within(form).getByLabelText('Cost in stars')).toHaveAttribute('min', '1')
    expect(within(form).getByLabelText('Cost in stars')).toHaveAttribute('max', '10000')
    expect(within(form).getByText('⭐ 1 to 10,000 stars')).toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText('Reward name'), 'Movie night')
    await pickEmoji(form, '🍕')
    await userEvent.clear(within(form).getByLabelText('Cost in stars'))
    await userEvent.type(within(form).getByLabelText('Cost in stars'), '15')
    await userEvent.click(within(form).getByRole('button', { name: '🎁 Add reward' }))
    expect(createReward).toHaveBeenCalledWith({ name: 'Movie night', emoji: '🍕', cost: 15 })
    expect(run).toHaveBeenCalledWith(expect.any(Function), 'Reward added! 🎁')
    expect(within(form).getByLabelText('Reward name')).toHaveValue('')
    expect(within(form).getByLabelText('Cost in stars')).toHaveValue(10)
    expect(within(form).queryByText('🍕')).not.toBeInTheDocument()
  })

  it('adds a reward without an emoji when none is picked', async () => {
    render(<RewardsManager rewards={[]} run={run} {...parts} />)
    const form = screen.getByRole('form', { name: 'New reward' })
    await userEvent.type(within(form).getByLabelText('Reward name'), 'Stickers')
    await userEvent.click(within(form).getByRole('button', { name: '🎁 Add reward' }))
    expect(createReward).toHaveBeenCalledWith({ name: 'Stickers', emoji: undefined, cost: 10 })
  })

  it('offers reward ideas as chips that fill the name, emoji and cost', async () => {
    vi.mocked(fetchRewardBank).mockResolvedValue([
      { name: 'Pizza night', emoji: '🍕', cost: 5 },
      { name: 'Ice cream', emoji: '🍦', cost: 2 },
    ])
    render(<RewardsManager rewards={[]} run={run} {...parts} />)
    const form = screen.getByRole('form', { name: 'New reward' })
    const ideas = await within(form).findByRole('group', { name: 'Reward ideas' })
    expect(ideas).toHaveTextContent('💡 Ideas')
    await userEvent.click(within(ideas).getByRole('button', { name: '🍕 Pizza night · ⭐ 5' }))
    expect(within(form).getByLabelText('Reward name')).toHaveValue('Pizza night')
    expect(within(form).getByLabelText('Cost in stars')).toHaveValue(5)
    expect(within(form).getByRole('button', { name: 'Emoji 🍕, tap to change' })).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: '🎁 Add reward' }))
    expect(createReward).toHaveBeenCalledWith({ name: 'Pizza night', emoji: '🍕', cost: 5 })
    expect(fetchRewardBank).toHaveBeenCalledTimes(1)
  })

  it('hides the reward ideas when the bank is empty or cannot be loaded', async () => {
    vi.mocked(fetchRewardBank).mockResolvedValueOnce([])
    const { unmount } = render(<RewardsManager rewards={[]} run={run} {...parts} />)
    await settle()
    expect(screen.queryByRole('group', { name: 'Reward ideas' })).not.toBeInTheDocument()
    unmount()

    vi.mocked(fetchRewardBank).mockRejectedValueOnce(new Error('Server down'))
    render(<RewardsManager rewards={[]} run={run} {...parts} />)
    await settle()
    expect(screen.queryByRole('group', { name: 'Reward ideas' })).not.toBeInTheDocument()
    expect(screen.getByRole('form', { name: 'New reward' })).toBeInTheDocument()
  })

  it('keeps what was typed when adding a reward fails', async () => {
    vi.mocked(createReward).mockRejectedValue(new Error('Name is too long'))
    render(<RewardsManager rewards={[]} run={run} {...parts} />)
    const form = screen.getByRole('form', { name: 'New reward' })
    await userEvent.type(within(form).getByLabelText('Reward name'), 'Trip')
    await userEvent.click(within(form).getByRole('button', { name: '🎁 Add reward' }))
    expect(createReward).toHaveBeenCalledWith({ name: 'Trip', emoji: undefined, cost: 10 })
    expect(within(form).getByLabelText('Reward name')).toHaveValue('Trip')
  })

  it('edits a reward inline and saves the changes', async () => {
    render(<RewardsManager rewards={rewards} run={run} {...parts} />)
    await userEvent.click(screen.getByRole('button', { name: 'Edit Pizza night' }))
    const form = screen.getByRole('form', { name: 'Edit Pizza night' })
    expect(within(form).getByLabelText('Edit name')).toHaveValue('Pizza night')
    expect(within(form).getByRole('button', { name: 'Emoji 🍕, tap to change' })).toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText('Edit name'), ' party')
    await pickEmoji(form, '🥳')
    await userEvent.clear(within(form).getByLabelText('Edit cost'))
    await userEvent.type(within(form).getByLabelText('Edit cost'), '12')
    await userEvent.click(within(form).getByRole('button', { name: '💾 Save' }))
    expect(updateReward).toHaveBeenCalledWith(1, { name: 'Pizza night party', emoji: '🥳', cost: 12 })
    expect(run).toHaveBeenCalledWith(expect.any(Function), 'Reward saved!')
    expect(screen.queryByRole('form', { name: 'Edit Pizza night' })).not.toBeInTheDocument()
  })

  it('edits a reward that has no emoji yet, and can cancel without saving', async () => {
    render(<RewardsManager rewards={rewards} run={run} {...parts} />)
    await userEvent.click(screen.getByRole('button', { name: 'Edit Stickers' }))
    expect(within(screen.getByRole('form', { name: 'Edit Stickers' })).getByRole('button', { name: 'Emoji , tap to change' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(updateReward).not.toHaveBeenCalled()
    expect(screen.getByRole('list', { name: 'Rewards' })).toHaveTextContent('Stickers')
  })

  it('pauses and reactivates a reward', async () => {
    render(<RewardsManager rewards={rewards} run={run} {...parts} />)
    await userEvent.click(screen.getByRole('button', { name: '⏸️ Pause' }))
    expect(updateReward).toHaveBeenLastCalledWith(1, { active: false })
    expect(run).toHaveBeenLastCalledWith(expect.any(Function), 'Paused. Kids can’t see it for now.')
    await userEvent.click(screen.getByRole('button', { name: '▶️ Activate' }))
    expect(updateReward).toHaveBeenLastCalledWith(2, { active: true })
    expect(run).toHaveBeenLastCalledWith(expect.any(Function), 'Back on the shop! 🛍️')
  })

  it('asks before removing a reward', async () => {
    render(<RewardsManager rewards={rewards} run={run} {...parts} />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete Pizza night' }))
    await userEvent.click(screen.getByRole('button', { name: 'Keep it' }))
    expect(deleteReward).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Delete Pizza night' }))
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Delete Pizza night' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Remove “Pizza night”?' })).getByRole('button', { name: '🗑️ Remove' }))
    expect(deleteReward).toHaveBeenCalledWith(1)
    expect(run).toHaveBeenLastCalledWith(expect.any(Function), 'Reward removed')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows the reward ideas kids sent in, and passes the add or decline choice up', async () => {
    const ideas: RewardSuggestion[] = [{ id: 11, name: 'Ice cream', emoji: '🍦', cost: 2, child_id: 2, child_name: 'Mia', created_at: '2026-01-05T09:00:00Z' }]
    const onDecideIdea = vi.fn()
    render(<RewardsManager rewards={rewards} run={run} {...parts} suggestions={ideas} onDecideIdea={onDecideIdea} />)
    const inbox = screen.getByRole('region', { name: '💡 Reward ideas from kids 1' })
    expect(within(inbox).getByRole('listitem')).toHaveTextContent('Ice creamMia suggests it · ⭐ 2 stars')
    await userEvent.click(within(inbox).getByRole('button', { name: '✅ Add to shop' }))
    expect(onDecideIdea).toHaveBeenCalledWith(ideas[0], true)
  })

  it('hides the reward ideas section when no kid has sent one', () => {
    render(<RewardsManager rewards={rewards} run={run} {...parts} />)
    expect(screen.queryByRole('region', { name: /Reward ideas from kids/ })).not.toBeInTheDocument()
  })

  it('lists the requests waiting for a grown-up, and hands a reward over', async () => {
    const onFulfill = vi.fn()
    const redemptions = [redemption({ id: 4, child_name: 'Mia' })]
    render(<RewardsManager rewards={rewards} run={run} {...parts} redemptions={redemptions} onFulfill={onFulfill} />)
    const requests = screen.getByRole('region', { name: '🙋 Requests' })
    expect(within(requests).getByRole('list', { name: 'Reward requests' })).toHaveTextContent('Mia')
    await userEvent.click(within(requests).getByRole('button', { name: '✅ Fulfill' }))
    expect(onFulfill).toHaveBeenCalledWith(4)
  })

  it('says when no requests have come in yet', () => {
    render(<RewardsManager rewards={rewards} run={run} {...parts} />)
    expect(screen.getByRole('region', { name: '🙋 Requests' })).toHaveTextContent('No requests yet.')
  })
})
