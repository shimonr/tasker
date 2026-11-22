import { act, render, screen, waitFor, within } from '@testing-library/react'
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
    expect(stickers).toHaveTextContent('⭐ 3 stars')
    expect(stickers).toHaveTextContent('⏸️ Paused')
    expect(pizza).toHaveAttribute('id', 'reward-1')
    expect(stickers).toHaveAttribute('id', 'reward-2')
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
    const inbox = screen.getByRole('region', { name: /Ideas from kids/ })
    expect(within(inbox).getByRole('listitem')).toHaveTextContent('Ice creamMia suggests it · ⭐ 2 stars')
    await userEvent.click(within(inbox).getByRole('button', { name: '✅ Add to shop' }))
    expect(onDecideIdea).toHaveBeenCalledWith(ideas[0], true)
  })

  it('says so in the ideas segment when no kid has sent one', () => {
    render(<RewardsManager rewards={rewards} run={run} {...parts} />)
    expect(screen.getByRole('region', { name: /Ideas from kids/ })).toHaveTextContent('No ideas from kids right now.')
  })

  it('lists the requests waiting for a grown-up, and hands a reward over', async () => {
    const onFulfill = vi.fn()
    const redemptions = [redemption({ id: 4, child_name: 'Mia' })]
    render(<RewardsManager rewards={rewards} run={run} {...parts} redemptions={redemptions} onFulfill={onFulfill} />)
    const requests = screen.getByRole('region', { name: /Kids' reward requests/ })
    expect(within(requests).getByRole('list', { name: 'Reward requests' })).toHaveTextContent('Mia')
    await userEvent.click(within(requests).getByRole('button', { name: '✅ Fulfill' }))
    expect(onFulfill).toHaveBeenCalledWith(4)
  })

  it('says when no requests have come in yet', () => {
    render(<RewardsManager rewards={rewards} run={run} {...parts} />)
    expect(screen.getByRole('region', { name: /Kids' reward requests/ })).toHaveTextContent('Nobody has asked for a reward yet.')
  })

  const shopNames = () =>
    within(screen.getByRole('list', { name: 'Rewards' }))
      .getAllByRole('listitem')
      .map((row) => row.querySelector('p')?.textContent)

  it('sorts the shop by name or cost, filters it to active or paused rewards, and gives the buttons tooltips', async () => {
    const shop = [reward({ id: 1, name: 'Pizza night', cost: 10 }), reward({ id: 2, name: 'Stickers', cost: 3, active: false }), reward({ id: 3, name: 'Art kit', cost: 7 })]
    render(<RewardsManager rewards={shop} run={run} {...parts} />)
    expect(shopNames()).toEqual(['Art kit', 'Pizza night', 'Stickers'])
    expect(screen.getByRole('button', { name: 'Delete Pizza night' })).toHaveAttribute('title', 'Delete')
    expect(screen.getAllByRole('button', { name: '⏸️ Pause' })[0]).toHaveAttribute('title', 'Pause this reward')
    expect(screen.getByRole('button', { name: '▶️ Activate' })).toHaveAttribute('title', 'Put it back in the shop')

    await userEvent.selectOptions(screen.getByLabelText('Sort by'), 'cost-low')
    expect(shopNames()).toEqual(['Stickers', 'Art kit', 'Pizza night'])
    await userEvent.selectOptions(screen.getByLabelText('Sort by'), 'cost-high')
    expect(shopNames()).toEqual(['Pizza night', 'Art kit', 'Stickers'])
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'paused')
    expect(shopNames()).toEqual(['Stickers'])
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'active')
    expect(shopNames()).toEqual(['Pizza night', 'Art kit'])
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'all')
    expect(shopNames()).toHaveLength(3)
  })

  it('says when the shop filter hides every reward', async () => {
    render(<RewardsManager rewards={[reward()]} run={run} {...parts} />)
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'paused')
    expect(screen.getByText('No rewards match this filter.')).toBeInTheDocument()
  })

  it('pages a long shop five rows at a time, and goes back to the first page when the filter changes', async () => {
    const many = Array.from({ length: 7 }, (_, i) => reward({ id: i + 1, name: `Treat ${String(i + 1).padStart(2, '0')}` }))
    render(<RewardsManager rewards={many} run={run} {...parts} />)
    expect(shopNames()).toHaveLength(5)
    const pages = screen.getByRole('navigation', { name: 'Pages' })
    expect(pages).toHaveTextContent('Page 1 of 2')
    await userEvent.click(within(pages).getByRole('button', { name: /Next/ }))
    expect(shopNames()).toEqual(['Treat 06', 'Treat 07'])
    expect(screen.getByRole('navigation', { name: 'Pages' })).toHaveTextContent('Page 2 of 2')
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'active')
    expect(shopNames()).toHaveLength(5)
    await userEvent.click(screen.getByRole('button', { name: /Next/ }))
    await userEvent.click(screen.getByRole('button', { name: /Previous/ }))
    expect(shopNames()[0]).toBe('Treat 01')
  })

  it('filters requests by kid and status, sorts them, and pages them', async () => {
    const asks = [
      redemption({ id: 1, child_id: 2, child_name: 'Mia', status: 'requested', created_at: '2026-01-05T10:00:00Z' }),
      redemption({ id: 2, child_id: 3, child_name: 'Leo', status: 'fulfilled', created_at: '2026-01-03T10:00:00Z' }),
      redemption({ id: 3, child_id: 2, child_name: 'Mia', status: 'fulfilled', created_at: '2026-01-04T10:00:00Z' }),
    ]
    render(<RewardsManager rewards={rewards} run={run} {...parts} redemptions={asks} />)
    const requestIds = () => within(screen.getByRole('list', { name: 'Reward requests' })).getAllByRole('listitem').map((row) => row.id)
    expect(requestIds()).toEqual(['redemption-1', 'redemption-3', 'redemption-2'])

    const kids = screen.getByLabelText('Kid')
    expect(within(kids).getAllByRole('option').map((option) => option.textContent)).toEqual(['🌈 All kids', 'Mia', 'Leo'])
    await userEvent.selectOptions(kids, '3')
    expect(requestIds()).toEqual(['redemption-2'])
    await userEvent.selectOptions(kids, 'all')

    await userEvent.selectOptions(screen.getByLabelText('Status'), 'waiting')
    expect(requestIds()).toEqual(['redemption-1'])
    await userEvent.selectOptions(screen.getByLabelText('Status'), 'fulfilled')
    expect(requestIds()).toEqual(['redemption-3', 'redemption-2'])
    await userEvent.selectOptions(screen.getByLabelText('Order'), 'oldest')
    expect(requestIds()).toEqual(['redemption-2', 'redemption-3'])

    await userEvent.selectOptions(screen.getByLabelText('Status'), 'waiting')
    await userEvent.selectOptions(kids, '3')
    expect(screen.getByText('No requests match these filters.')).toBeInTheDocument()
  })

  it('pages the requests five at a time', async () => {
    const asks = Array.from({ length: 6 }, (_, i) => redemption({ id: i + 1, reward_name: `Ask ${i + 1}`, created_at: `2026-01-0${i + 1}T10:00:00Z` }))
    render(<RewardsManager rewards={rewards} run={run} {...parts} redemptions={asks} />)
    const segment = screen.getByRole('region', { name: /Kids' reward requests/ })
    expect(within(segment).getAllByRole('listitem')).toHaveLength(5)
    await userEvent.click(within(segment).getByRole('button', { name: /Next/ }))
    expect(within(segment).getAllByRole('listitem').map((row) => row.id)).toEqual(['redemption-1'])
  })

  it('pages the reward ideas kids sent in, five at a time', async () => {
    const ideas: RewardSuggestion[] = Array.from({ length: 6 }, (_, i) => ({
      id: 20 + i,
      name: `Idea ${i + 1}`,
      emoji: null,
      cost: 2,
      child_id: 2,
      child_name: 'Mia',
      created_at: '2026-01-05T09:00:00Z',
    }))
    render(<RewardsManager rewards={rewards} run={run} {...parts} suggestions={ideas} />)
    const segment = screen.getByRole('region', { name: /Ideas from kids/ })
    expect(within(segment).getAllByRole('listitem')).toHaveLength(5)
    await userEvent.click(within(segment).getByRole('button', { name: /Next/ }))
    expect(within(segment).getByRole('listitem')).toHaveTextContent('Idea 6')
  })

  it('shows a reward a notification points at, on whichever page it is, and flashes its row', async () => {
    const many = Array.from({ length: 7 }, (_, i) => reward({ id: i + 1, name: `Treat ${String(i + 1).padStart(2, '0')}` }))
    const { rerender } = render(<RewardsManager rewards={many} run={run} {...parts} />)
    rerender(<RewardsManager rewards={many} run={run} {...parts} focus={{ anchor: 'reward-7', n: 1 }} />)
    await waitFor(() => expect(document.getElementById('reward-7')).toHaveClass('mission-flash'))
    expect(screen.getByRole('navigation', { name: 'Pages' })).toHaveTextContent('Page 2 of 2')
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
    expect(document.getElementById('reward-1')).toBeNull()
  })

  it('clears a shop filter that hides a reward a notification points at', async () => {
    const { rerender } = render(<RewardsManager rewards={rewards} run={run} {...parts} />)
    await userEvent.selectOptions(screen.getByLabelText('Show'), 'paused')
    expect(document.getElementById('reward-1')).not.toBeInTheDocument()
    rerender(<RewardsManager rewards={rewards} run={run} {...parts} focus={{ anchor: 'reward-1', n: 1 }} />)
    await waitFor(() => expect(screen.getByLabelText('Show')).toHaveValue('all'))
    await waitFor(() => expect(document.getElementById('reward-1')).toHaveClass('mission-flash'))
  })

  it('flashes a whole segment a notification points at, and ignores a reward that is not there', async () => {
    const { rerender } = render(<RewardsManager rewards={rewards} run={run} {...parts} />)
    rerender(<RewardsManager rewards={rewards} run={run} {...parts} focus={{ anchor: 'reward-99', n: 1 }} />)
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(0))
    rerender(<RewardsManager rewards={rewards} run={run} {...parts} focus={{ anchor: 'rewards-requests', n: 2 }} />)
    await waitFor(() => expect(document.getElementById('rewards-requests')).toHaveClass('mission-flash'))
    expect(document.getElementById('rewards-add')).not.toHaveClass('mission-flash')
  })
})
