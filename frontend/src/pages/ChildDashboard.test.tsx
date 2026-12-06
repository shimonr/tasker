import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { completeOccurrence, completeTask, fetchChildAllowance, fetchChildInvestments, fetchChildMoney, fetchChildRedemptions, fetchChildRewards, fetchChildStats, fetchChildTasks, fetchNotifications, fetchPushConfig, redeemReward, suggestMission, suggestReward, updateProfile, updateTaskStatus } from '../api'
import { useAutoRefresh } from '../lib/autoRefresh'
import { saveLayout } from '../lib/layout'
import { fromDateInput, shiftDate, todayInput } from '../lib/tasks'
import type { Notification } from '../types'
import ChildDashboard from './ChildDashboard'
import { investmentsView, moneyView } from '../test/moneyFixtures'
import { allowance, assignment, childStats, coinChange, leo, mia, occurrence, recurringTask, redemption, reward, rotatingTask, task } from '../test/fixtures'

vi.mock('../api', () => ({
  fetchChildTasks: vi.fn(),
  fetchChildStats: vi.fn(),
  fetchChildAllowance: vi.fn(),
  fetchChildMoney: vi.fn(),
  fetchChildInvestments: vi.fn(),
  addChildMoneyTransaction: vi.fn(),
  fetchChildRewards: vi.fn(),
  fetchChildRedemptions: vi.fn(),
  completeTask: vi.fn(),
  completeOccurrence: vi.fn(),
  updateTaskStatus: vi.fn(),
  redeemReward: vi.fn(),
  suggestMission: vi.fn(),
  suggestReward: vi.fn(),
  updateProfile: vi.fn(),
  fetchPushConfig: vi.fn(),
  fetchNotifications: vi.fn(),
  subscribePush: vi.fn(),
  unsubscribePush: vi.fn(),
  fetchHealth: vi.fn().mockRejectedValue(new Error('offline')),
}))

// The shortcut buttons repeat the section names; the shortcuts have their own tests.
vi.mock('../components/SegmentShortcuts', () => ({ default: ({ view }: { view: string }) => <p data-testid="segment-shortcuts">{view}</p> }))
vi.mock('../lib/autoRefresh', () => ({ useAutoRefresh: vi.fn() }))

const done = task({ id: 7, title: 'Done chore', assignments: [assignment(mia.id, { completed: true })] })

const renderDashboard = (user = mia, onUserChange = vi.fn()) => render(<ChildDashboard user={user} onLogout={vi.fn()} onUserChange={onUserChange} />)

const cardFor = (title: string) => screen.getByRole('heading', { name: title }).closest('article') as HTMLElement

describe('ChildDashboard', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.mocked(fetchChildTasks).mockResolvedValue([done, task(), recurringTask()])
    vi.mocked(fetchChildStats).mockResolvedValue(childStats({ stars: 12, spent: 4, balance: 8, completed_count: 5, streak_days: 3 }))
    vi.mocked(fetchChildRewards).mockResolvedValue([])
    vi.mocked(fetchChildRedemptions).mockResolvedValue([])
    vi.mocked(fetchChildAllowance).mockResolvedValue(allowance())
    vi.mocked(fetchChildMoney).mockResolvedValue(moneyView({ balance: 1200 }))
    vi.mocked(fetchChildInvestments).mockResolvedValue(investmentsView())
    vi.mocked(completeTask).mockResolvedValue({})
    vi.mocked(completeOccurrence).mockResolvedValue(occurrence(21, '2026-01-03T00:00:00Z'))
    vi.mocked(updateTaskStatus).mockResolvedValue({})
    vi.mocked(redeemReward).mockResolvedValue(redemption())
    vi.mocked(updateProfile).mockResolvedValue({ ...mia, full_name: 'Mia Star', avatar: '🦄', color: '#123456' })
    vi.mocked(fetchPushConfig).mockResolvedValue({ public_key: null })
    vi.mocked(fetchNotifications).mockResolvedValue([])
  })

  it('greets the kid with their balance, stats and open tasks first', async () => {
    renderDashboard()
    expect(await screen.findByText('Hi Mia! 👋')).toBeInTheDocument()
    expect(screen.getByText('8')).toBeInTheDocument()
    expect(screen.getByText('Stars').previousSibling).toHaveTextContent('8')
    expect(screen.getByText('Day streak').previousSibling).toHaveTextContent('3')
    expect(screen.getByText("You've earned 12 stars in all and spent 4.")).toBeInTheDocument()
    expect(screen.getByText('You have ⭐ 8 to spend.')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: "Today's progress" })).toHaveAttribute('aria-valuenow', '1')
    expect(screen.getByText('1 of 3 done')).toBeInTheDocument()
    const oneTime = screen.getByRole('region', { name: /One-time missions/ })
    expect(within(oneTime).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Tidy room', 'Done chore'])
  })

  it('celebrates completing a task and refreshes', async () => {
    renderDashboard()
    const oneTime = await screen.findByRole('region', { name: /One-time missions/ })
    await userEvent.click(within(oneTime).getByRole('button', { name: '✅ I did it!' }))
    expect(completeTask).toHaveBeenCalledWith(1)
    expect(await screen.findByRole('status')).toHaveTextContent('Awesome job!')
    expect(screen.getByTestId('confetti')).toBeInTheDocument()
    expect(fetchChildTasks).toHaveBeenCalledTimes(2)
  })

  it("completes today's occurrence and starts tasks", async () => {
    renderDashboard()
    const daily = await screen.findByRole('region', { name: /Daily chores/ })
    await userEvent.click(within(daily).getByRole('button', { name: '✅ I did it!' }))
    expect(completeOccurrence).toHaveBeenCalledWith(21)
    await userEvent.click(screen.getByRole('button', { name: "🚀 I'm on it" }))
    expect(updateTaskStatus).toHaveBeenCalledWith(1, 'in_progress')
    expect(await screen.findByText(/Go go go!/)).toBeInTheDocument()
  })

  it('shows errors without confetti', async () => {
    vi.mocked(completeTask).mockRejectedValue(new Error('This task is not active for you yet'))
    renderDashboard()
    const oneTime = await screen.findByRole('region', { name: /One-time missions/ })
    await userEvent.click(within(oneTime).getByRole('button', { name: '✅ I did it!' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('not active for you yet')
    expect(screen.queryByTestId('confetti')).not.toBeInTheDocument()
  })

  it('sends tasks that need a grown-up without celebrating, then shows them as waiting', async () => {
    const needsYes = task({ id: 10, title: 'Feed fish', requires_approval: true })
    const waiting = task({ id: 11, title: 'Wash car', requires_approval: true, assignments: [assignment(mia.id, { awaiting_approval: true })] })
    vi.mocked(fetchChildTasks).mockResolvedValueOnce([needsYes]).mockResolvedValue([waiting])
    renderDashboard()
    await userEvent.click(await screen.findByRole('button', { name: '✅ I did it!' }))
    expect(completeTask).toHaveBeenCalledWith(10)
    expect(await screen.findByRole('status')).toHaveTextContent('Sent to your parent to approve 📬')
    expect(screen.queryByTestId('confetti')).not.toBeInTheDocument()

    expect(await screen.findByText('⏳ Waiting for a grown-up to say yes')).toBeInTheDocument()
    expect(within(cardFor('Wash car')).queryByRole('button', { name: '✅ I did it!' })).not.toBeInTheDocument()
  })

  it('sends a repeating chore that needs a grown-up without celebrating', async () => {
    const chore = recurringTask({ requires_approval: true })
    vi.mocked(fetchChildTasks).mockResolvedValue([chore])
    renderDashboard()
    await userEvent.click(await screen.findByRole('button', { name: '✅ I did it!' }))
    expect(completeOccurrence).toHaveBeenCalledWith(21)
    expect(await screen.findByRole('status')).toHaveTextContent('Sent to your parent to approve')
    expect(screen.queryByTestId('confetti')).not.toBeInTheDocument()
  })

  it('shows a friendly empty state', async () => {
    vi.mocked(fetchChildTasks).mockResolvedValue([])
    renderDashboard({ ...mia, full_name: null })
    expect(await screen.findByText(/No tasks right now/)).toBeInTheDocument()
    expect(screen.getByText('Hi mia! 👋')).toBeInTheDocument()
    expect(screen.queryByRole('progressbar', { name: "Today's progress" })).not.toBeInTheDocument()
    expect(screen.getByText(/The shop is empty/)).toBeInTheDocument()
  })

  it('shows My rewards as empty until the kid has redeemed something', async () => {
    vi.mocked(fetchChildRedemptions).mockResolvedValue([])
    renderDashboard()
    expect(await screen.findByText('Nothing yet. Save up your stars and pick a treat! ⭐')).toBeInTheDocument()
  })

  it('uses the avatar and colour the kid picked', async () => {
    renderDashboard({ ...mia, avatar: '🦄', color: '#123456' })
    expect(await screen.findByText('🦄')).toHaveStyle({ backgroundColor: 'rgb(18, 52, 86)' })
  })

  it('hints when a one-time task is due soon or late, but not when it is done', async () => {
    const today = new Date().toISOString()
    vi.mocked(fetchChildTasks).mockResolvedValue([
      task({ id: 20, title: 'Due now', due_date: today }),
      task({ id: 21, title: 'Late one', due_date: '2020-01-01T12:00:00Z' }),
      task({ id: 22, title: 'Far away', due_date: '2099-01-01T12:00:00Z' }),
      task({ id: 23, title: 'Finished late', due_date: '2020-01-01T12:00:00Z', assignments: [assignment(mia.id, { completed: true })] }),
    ])
    renderDashboard()
    expect(await screen.findByText('⏰ Due today!')).toBeInTheDocument()
    expect(screen.getByText('😬 Overdue! Let’s get it done.')).toBeInTheDocument()
    expect(within(cardFor('Far away')).getByText(/📅 Due/)).toBeInTheDocument()
    expect(within(cardFor('Far away')).queryByText(/Due today|Due tomorrow|Overdue/)).not.toBeInTheDocument()
    expect(within(cardFor('Finished late')).queryByText('😬 Overdue! Let’s get it done.')).not.toBeInTheDocument()
  })

  it('redeems a reward the kid can afford', async () => {
    vi.mocked(fetchChildRewards).mockResolvedValue([reward({ id: 3, name: 'Movie pick', emoji: null, cost: 5 })])
    vi.mocked(fetchChildRedemptions).mockResolvedValueOnce([]).mockResolvedValue([redemption({ reward_name: 'Movie pick' })])
    renderDashboard()
    await userEvent.click(await screen.findByRole('button', { name: 'Redeem Movie pick' }))
    expect(redeemReward).toHaveBeenCalledWith(3)
    expect(await screen.findByRole('status')).toHaveTextContent('Movie pick requested! A grown-up will hand it over 🎁')
    expect(fetchChildRedemptions).toHaveBeenCalledTimes(2)
  })

  it('locks rewards the kid cannot afford yet and says how far away they are', async () => {
    vi.mocked(fetchChildRewards).mockResolvedValue([
      reward({ id: 4, name: 'Big trip', cost: 10 }),
      reward({ id: 5, name: 'Sticker', cost: 9 }),
      reward({ id: 7, name: 'Snack', cost: 8 }),
    ])
    renderDashboard()
    expect(await screen.findByRole('button', { name: 'Redeem Big trip' })).toBeDisabled()
    expect(screen.getByText('Save up 2 more stars for this one!')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Redeem Sticker' })).toBeDisabled()
    expect(screen.getByText('Save up 1 more star for this one!')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Redeem Snack' })).toBeEnabled()
    expect(screen.getByText('Ready to redeem! 🎉')).toBeInTheDocument()
  })

  it('shows why a redemption did not go through', async () => {
    vi.mocked(fetchChildRewards).mockResolvedValue([reward({ id: 6, name: 'Cheap', cost: 1 })])
    vi.mocked(redeemReward).mockRejectedValue(new Error('Not enough stars yet'))
    renderDashboard()
    await userEvent.click(await screen.findByRole('button', { name: 'Redeem Cheap' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Not enough stars yet')
  })

  it('My rewards lists only the rewards the kid has redeemed, not the rest of the shop', async () => {
    vi.mocked(fetchChildRewards).mockResolvedValue([reward({ id: 3, name: 'Movie pick', emoji: null, cost: 5 })])
    vi.mocked(fetchChildRedemptions).mockResolvedValue([redemption({ status: 'requested', reward_name: 'Ice cream' })])
    renderDashboard()
    const myRewards = within(await screen.findByRole('list', { name: 'My rewards' }))
    expect(myRewards.getByText('Ice cream')).toBeInTheDocument()
    expect(myRewards.queryByText('Movie pick')).not.toBeInTheDocument()
  })

  it('lists my badges, earned in colour and locked in grey', async () => {
    vi.mocked(fetchChildRedemptions).mockResolvedValue([redemption({ status: 'fulfilled', reward_name: 'Ice cream' })])
    vi.mocked(fetchChildStats).mockResolvedValue(
      childStats({
        badges: [
          { key: 'first_task', title: 'First mission', emoji: '🎯', earned: true },
          { key: 'streak_3', title: 'On a roll', emoji: '🔥', earned: false },
        ],
      }),
    )
    renderDashboard()
    expect(await screen.findByText('✅ Earned!')).toBeInTheDocument()
    expect(screen.getByText('🔒 Locked')).toBeInTheDocument()
    expect(screen.getByText('🔒 Locked').closest('li')).toHaveClass('grayscale')
    expect(screen.getByText('✅ Earned!').closest('li')).not.toHaveClass('grayscale')
    expect(within(screen.getByRole('list', { name: 'My rewards' })).getByText('Ice cream')).toBeInTheDocument()
    expect(screen.getByText('🎉 Got it!')).toBeInTheDocument()
  })

  it('lets the kid edit their look and passes the saved profile up', async () => {
    const onUserChange = vi.fn()
    renderDashboard(mia, onUserChange)
    await userEvent.click(await screen.findByRole('button', { name: '✏️ Edit my look' }))
    const dialog = screen.getByRole('dialog', { name: 'My look' })
    const form = within(dialog).getByRole('form', { name: 'My look' })
    await userEvent.clear(within(form).getByLabelText('My name'))
    await userEvent.type(within(form).getByLabelText('My name'), 'Mia Star')
    await userEvent.click(within(form).getByRole('button', { name: /Avatar/ }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Pick an avatar' })).getByRole('button', { name: '🦄' }))
    await userEvent.click(within(form).getByRole('button', { name: '💾 Save my look' }))
    expect(updateProfile).toHaveBeenCalledWith({ full_name: 'Mia Star', avatar: '🦄', color: '#ff4fa0' })
    expect(onUserChange).toHaveBeenCalledWith(expect.objectContaining({ avatar: '🦄', color: '#123456' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Looking good!')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the profile editor open when saving fails, and can be closed', async () => {
    vi.mocked(updateProfile).mockRejectedValue(new Error('Name is too long'))
    const onUserChange = vi.fn()
    renderDashboard({ ...mia, color: '#123456', avatar: '🐸' }, onUserChange)
    await userEvent.click(await screen.findByRole('button', { name: '✏️ Edit my look' }))
    await userEvent.click(screen.getByRole('button', { name: '💾 Save my look' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Name is too long')
    expect(screen.getByRole('dialog', { name: 'My look' })).toBeInTheDocument()
    expect(onUserChange).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('sends a mission idea to a grown-up and closes the form', async () => {
    vi.mocked(suggestMission).mockResolvedValue({ id: 1, title: 'Wash the car', description: null, child_id: mia.id, child_name: 'Mia', created_at: '2026-01-05T09:00:00Z' })
    renderDashboard()
    await userEvent.click(await screen.findByRole('button', { name: '💡 Suggest a mission' }))
    const dialog = screen.getByRole('dialog', { name: 'Suggest a mission' })
    await userEvent.type(within(dialog).getByLabelText('Mission idea'), 'Wash the car')
    await userEvent.click(within(dialog).getByRole('button', { name: '💌 Send to my grown-up' }))
    expect(suggestMission).toHaveBeenCalledWith({ title: 'Wash the car', description: null })
    expect(await screen.findByRole('status')).toHaveTextContent('Sent to your parent for approval 💌')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the idea open when it cannot be sent, and can be closed without sending', async () => {
    vi.mocked(suggestMission).mockRejectedValueOnce(new Error("Can't reach the server. Check your connection and try again."))
    renderDashboard()
    await userEvent.click(await screen.findByRole('button', { name: '💡 Suggest a mission' }))
    const dialog = screen.getByRole('dialog', { name: 'Suggest a mission' })
    await userEvent.type(within(dialog).getByLabelText('Mission idea'), 'Wash the car')
    await userEvent.click(within(dialog).getByRole('button', { name: '💌 Send to my grown-up' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server")
    expect(screen.getByRole('dialog', { name: 'Suggest a mission' })).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: '💡 Suggest a mission' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Suggest a mission' })).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(suggestMission).toHaveBeenCalledTimes(1)
  })

  it('offers Suggest a reward even when the shop has nothing to buy yet', async () => {
    vi.mocked(fetchChildRewards).mockResolvedValue([])
    renderDashboard()
    expect(await screen.findByRole('button', { name: '💡 Suggest a reward' })).toBeInTheDocument()
    expect(screen.getByText(/The shop is empty/)).toBeInTheDocument()
  })

  it('suggests a reward to a grown-up with an emoji and a cost, and closes the form', async () => {
    vi.mocked(suggestReward).mockResolvedValue({ id: 2, name: 'Ice cream', emoji: '🍦', cost: 2, child_id: mia.id, child_name: 'Mia', created_at: '2026-01-05T09:00:00Z' })
    renderDashboard()
    await userEvent.click(await screen.findByRole('button', { name: '💡 Suggest a reward' }))
    const dialog = screen.getByRole('dialog', { name: 'Suggest a reward' })
    await userEvent.type(within(dialog).getByLabelText('Reward idea'), 'Ice cream')
    await userEvent.click(within(dialog).getByRole('button', { name: /tap to change/ }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Pick an emoji' })).getByRole('button', { name: '🍦' }))
    await userEvent.clear(within(dialog).getByLabelText('Cost in stars'))
    await userEvent.type(within(dialog).getByLabelText('Cost in stars'), '2')
    await userEvent.click(within(dialog).getByRole('button', { name: '💌 Send to my grown-up' }))
    expect(suggestReward).toHaveBeenCalledWith({ name: 'Ice cream', emoji: '🍦', cost: 2 })
    expect(await screen.findByRole('status')).toHaveTextContent('Sent to your parent for approval 💌')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the reward idea open when it cannot be sent, and can be closed without sending', async () => {
    vi.mocked(suggestReward).mockRejectedValueOnce(new Error("Can't reach the server. Check your connection and try again."))
    renderDashboard()
    await userEvent.click(await screen.findByRole('button', { name: '💡 Suggest a reward' }))
    const dialog = screen.getByRole('dialog', { name: 'Suggest a reward' })
    await userEvent.type(within(dialog).getByLabelText('Reward idea'), 'Ice cream')
    await userEvent.click(within(dialog).getByRole('button', { name: '💌 Send to my grown-up' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server")
    expect(screen.getByRole('dialog', { name: 'Suggest a reward' })).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: '💡 Suggest a reward' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Suggest a reward' })).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(suggestReward).toHaveBeenCalledTimes(1)
  })

  it('shows the gold coin progress and the coin changes right under the greeting', async () => {
    vi.mocked(fetchChildAllowance).mockResolvedValue(
      allowance({
        coins: 12,
        changes: [
          coinChange({ id: 2, kind: 'bad', amount: 3, reason: 'Left the bike out', parent_name: 'Dad Rivera' }),
          coinChange({ id: 1, kind: 'good', amount: 5, reason: 'Helped with dinner', parent_name: null }),
        ],
      }),
    )
    renderDashboard()
    const coins = await screen.findByRole('heading', { name: '🪙 Gold coins this week' })
    expect(screen.getByText('🪙 12')).toBeInTheDocument()
    expect(screen.getByText('of 20')).toBeInTheDocument()
    expect(screen.getByText('8 more coins to earn your allowance')).toBeInTheDocument()
    expect(screen.getByRole('progressbar', { name: 'Gold coins' })).toHaveAttribute('aria-valuenow', '60')
    const changes = screen.getByRole('list', { name: 'Coin changes' })
    expect(within(changes).getAllByRole('listitem')[0]).toHaveTextContent('−3')
    expect(within(changes).getAllByRole('listitem')[0]).toHaveTextContent('Left the bike out')
    expect(within(changes).getAllByRole('listitem')[0]).toHaveTextContent('Dad Rivera')
    expect(within(changes).getAllByRole('listitem')[1]).toHaveTextContent('+5')
    expect(screen.getByRole('button', { name: /Gold coins/ })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('heading', { name: 'Hi Mia! 👋' }).compareDocumentPosition(coins) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(coins.compareDocumentPosition(screen.getByRole('button', { name: /My missions/ })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(fetchChildAllowance).toHaveBeenCalledTimes(1)
  })

  it('tells a kid when there is no target or no coin changes yet', async () => {
    vi.mocked(fetchChildAllowance).mockResolvedValue(allowance({ target: null, coins: 0, earned: false, changes: [] }))
    renderDashboard()
    expect(await screen.findByText('Your grown-up has not set an allowance target yet')).toBeInTheDocument()
    expect(screen.getByText('No coin changes yet')).toBeInTheDocument()
    expect(screen.queryByText(/of 20/)).not.toBeInTheDocument()
  })

  it('greets the kid with their photo when they have one', async () => {
    renderDashboard({ ...mia, avatar_photo: 'data:image/jpeg;base64,PHOTO' })
    expect(await screen.findByRole('heading', { name: 'Hi Mia! 👋' })).toBeInTheDocument()
    expect(document.querySelector('img')).toHaveAttribute('src', 'data:image/jpeg;base64,PHOTO')
  })

  it('lets a kid minimize each section, and remembers it, while the greeting and Suggest a reward stay put', async () => {
    vi.mocked(fetchChildStats).mockResolvedValue(childStats({ badges: [{ key: 'first_task', title: 'First mission', emoji: '🎯', earned: true }] }))
    const { unmount } = renderDashboard()
    expect(await screen.findByText('✅ Earned!')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /My badges/ }))
    expect(screen.queryByText('✅ Earned!')).not.toBeInTheDocument()
    expect(localStorage.getItem('section-open:kid-badges')).toBe('false')
    await userEvent.click(screen.getByRole('button', { name: /Reward shop/ }))
    expect(screen.queryByText(/The shop is empty/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '💡 Suggest a reward' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Hi Mia! 👋' })).toBeInTheDocument()
    unmount()

    renderDashboard()
    expect(await screen.findByRole('button', { name: /My badges/ })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('button', { name: /Reward shop/ })).toHaveAttribute('aria-expanded', 'false')
  })

  describe('new badges', () => {
    const streak = { key: 'streak_3', title: 'On a roll', emoji: '🔥', earned: false }
    const earnedStreak = { ...streak, earned: true }

    beforeEach(() => {
      vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }))
    })

    afterEach(() => vi.unstubAllGlobals())

    it('is silent on the first visit, even when badges are already earned', async () => {
      vi.mocked(fetchChildStats).mockResolvedValue(childStats({ badges: [earnedStreak] }))
      renderDashboard()
      expect(await screen.findByText('Hi Mia! 👋')).toBeInTheDocument()
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(localStorage.getItem('badges-seen:2')).toBe(JSON.stringify(['streak_3']))
    })

    it('celebrates a badge earned since the last visit, once', async () => {
      vi.mocked(fetchChildStats).mockResolvedValueOnce(childStats({ badges: [streak] })).mockResolvedValue(childStats({ badges: [earnedStreak] }))
      renderDashboard()
      const oneTime = await screen.findByRole('region', { name: /One-time missions/ })
      await userEvent.click(within(oneTime).getByRole('button', { name: '✅ I did it!' }))
      const popup = await screen.findByRole('dialog', { name: '🏅 New badge: On a roll!' })
      expect(within(popup).getByText('🔥')).toBeInTheDocument()
      expect(within(popup).getByTestId('corner-confetti')).toBeInTheDocument()
      await userEvent.click(within(popup).getByRole('button', { name: 'Yay! 🎉' }))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(localStorage.getItem('badges-seen:2')).toBe(JSON.stringify(['streak_3']))
    })

    it('shows the still version when the device asks for reduced motion', async () => {
      vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }))
      vi.mocked(fetchChildStats).mockResolvedValueOnce(childStats({ badges: [streak] })).mockResolvedValue(childStats({ badges: [earnedStreak] }))
      renderDashboard()
      const oneTime = await screen.findByRole('region', { name: /One-time missions/ })
      await userEvent.click(within(oneTime).getByRole('button', { name: '✅ I did it!' }))
      const popup = await screen.findByRole('dialog', { name: '🏅 New badge: On a roll!' })
      expect(popup.querySelector('[data-motion="static"]')).toBeInTheDocument()
      expect(within(popup).queryByTestId('confetti')).not.toBeInTheDocument()
    })
  })

  describe('allowance unlocked', () => {
    const unearned = allowance({ earned: false, coins: 12 })
    const earned = allowance({ earned: true, coins: 21 })

    beforeEach(() => {
      vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }))
    })

    afterEach(() => vi.unstubAllGlobals())

    /** Completes the one-time mission, which reloads the dashboard and so looks at the allowance again. */
    const reloadFromMission = async () => {
      const oneTime = await screen.findByRole('region', { name: /One-time missions/ })
      await userEvent.click(within(oneTime).getByRole('button', { name: '✅ I did it!' }))
      expect(await screen.findByRole('status')).toHaveTextContent('Awesome job!')
    }

    it('does not celebrate an allowance that is already earned on the first visit, and remembers it', async () => {
      vi.mocked(fetchChildAllowance).mockResolvedValue(earned)
      renderDashboard()
      expect(await screen.findByText('Hi Mia! 👋')).toBeInTheDocument()
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(localStorage.getItem('allowance-earned:2:2026-11-16')).toBe('earned')
    })

    it('celebrates the moment the allowance turns earned, once for the period', async () => {
      vi.mocked(fetchChildAllowance).mockResolvedValueOnce(unearned).mockResolvedValue(earned)
      renderDashboard()
      await reloadFromMission()
      const popup = await screen.findByRole('dialog', { name: '🎉 Allowance unlocked! 🪙' })
      expect(within(popup).getByText('🪙')).toBeInTheDocument()
      expect(within(popup).getByText('You reached your goal of 20 gold coins')).toBeInTheDocument()
      expect(within(popup).getByTestId('corner-confetti')).toBeInTheDocument()
      await userEvent.click(within(popup).getByRole('button', { name: 'Yay! 🎉' }))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

      await reloadFromMission()
      expect(fetchChildAllowance).toHaveBeenCalledTimes(3)
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    })

    it('names the money earned in the celebration', async () => {
      vi.mocked(fetchChildAllowance).mockResolvedValueOnce(unearned).mockResolvedValue(allowance({ earned: true, coins: 21, amount: 12, currency: 'USD' }))
      renderDashboard()
      await reloadFromMission()
      const popup = await screen.findByRole('dialog', { name: '🎉 Allowance unlocked! 🪙' })
      expect(within(popup).getByText('You reached your goal of 20 gold coins. You earned $12.00! 🎉')).toBeInTheDocument()
    })

    it('still celebrates, without a number, when the period has no target', async () => {
      vi.mocked(fetchChildAllowance).mockResolvedValueOnce(unearned).mockResolvedValue(allowance({ earned: true, target: null, coins: 21 }))
      renderDashboard()
      await reloadFromMission()
      const popup = await screen.findByRole('dialog', { name: '🎉 Allowance unlocked! 🪙' })
      expect(within(popup).getByText('You reached your goal!')).toBeInTheDocument()
    })

    it('waits for a badge pop-up to be closed before the allowance one', async () => {
      const streak = { key: 'streak_3', title: 'On a roll', emoji: '🔥', earned: true }
      vi.mocked(fetchChildStats).mockResolvedValueOnce(childStats({ badges: [] })).mockResolvedValue(childStats({ badges: [streak] }))
      vi.mocked(fetchChildAllowance).mockResolvedValueOnce(unearned).mockResolvedValue(earned)
      renderDashboard()
      await reloadFromMission()
      const badge = await screen.findByRole('dialog', { name: '🏅 New badge: On a roll!' })
      expect(screen.queryByRole('dialog', { name: '🎉 Allowance unlocked! 🪙' })).not.toBeInTheDocument()
      await userEvent.click(within(badge).getByRole('button', { name: 'Yay! 🎉' }))
      expect(await screen.findByRole('dialog', { name: '🎉 Allowance unlocked! 🪙' })).toBeInTheDocument()
    })

    it('stores the period without a pop-up when celebrations are switched off', async () => {
      localStorage.setItem('celebrations', 'false')
      vi.mocked(fetchChildAllowance).mockResolvedValueOnce(unearned).mockResolvedValue(earned)
      renderDashboard()
      await reloadFromMission()
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(localStorage.getItem('allowance-earned:2:2026-11-16')).toBe('earned')
    })
  })

  describe('missions, status counters and links', () => {
    const today = todayInput()
    const onDay = (day: string, time = '12:00:00') => fromDateInput(day, time)
    const note = (target: string | null, title = 'Tidy up please'): Notification => ({
      id: 9,
      kind: 'mission_assigned',
      title,
      body: 'Before tea',
      created_at: new Date().toISOString(),
      from_name: 'Mom Rivera',
      task_id: 1,
      reward_id: null,
      archived: false,
      can_reply: false,
      target,
      actions: [],
    })
    /** Records the id of each element the page scrolls to. */
    const scrolledTo = () => {
      const ids: string[] = []
      vi.mocked(Element.prototype.scrollIntoView).mockImplementation(function (this: Element) {
        ids.push(this.id)
      })
      return ids
    }
    afterEach(() => vi.mocked(Element.prototype.scrollIntoView).mockReset())
    /** Two due today (one-time and turn), one overdue, three to do, one waiting, one done today. */
    const sample = () => [
      task({ id: 1, title: 'Tidy room', due_date: onDay(today) }),
      task({ id: 2, title: 'Old job', due_date: onDay(shiftDate(today, -2)) }),
      task({ id: 3, title: 'Made bed', assignments: [assignment(mia.id, { completed: true, completed_at: onDay(today, '08:00:00') })] }),
      rotatingTask({ id: 4, title: 'Trash', due_date: onDay(today) }),
      task({ id: 5, title: 'Wash car', assignments: [assignment(mia.id, { awaiting_approval: true })] }),
    ]

    it('counts the missions for each status on a button in the greeting', async () => {
      vi.mocked(fetchChildTasks).mockResolvedValue(sample())
      renderDashboard()
      expect(await screen.findByRole('button', { name: '📅 Due today: 2' })).toBeInTheDocument()
      for (const name of ['⏰ Overdue: 1', '📌 To do: 3', '🚀 Working on it: 0', '⏳ Waiting for a grown-up: 1', '✅ Done today: 1']) {
        expect(screen.getByRole('button', { name })).toBeInTheDocument()
      }
    })

    it('a status button shows only those missions, opens them and scrolls to them', async () => {
      vi.mocked(fetchChildTasks).mockResolvedValue(sample())
      renderDashboard()
      const scrolled = scrolledTo()
      await userEvent.click(await screen.findByRole('button', { name: '⏳ Waiting for a grown-up: 1' }))
      expect(screen.getByRole('button', { name: /My missions/ })).toHaveAttribute('aria-expanded', 'true')
      expect(screen.getByRole('button', { name: '⏳ Waiting for a grown-up', pressed: true })).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'Wash car' })).toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: 'Tidy room' })).not.toBeInTheDocument()
      expect(scrolled).toEqual(['kid-missions'])
    })

    it('shows the segment shortcuts of the kid page in the top bar', async () => {
      vi.mocked(fetchChildTasks).mockResolvedValue(sample())
      renderDashboard()
      expect(within(screen.getByRole('banner')).getByTestId('segment-shortcuts')).toHaveTextContent('kid')
    })

    it('a status button opens the missions when they are minimized', async () => {
      localStorage.setItem('section-open:kid-missions', 'false')
      vi.mocked(fetchChildTasks).mockResolvedValue(sample())
      renderDashboard()
      expect(await screen.findByRole('button', { name: /My missions/ })).toHaveAttribute('aria-expanded', 'false')
      await userEvent.click(screen.getByRole('button', { name: '⏰ Overdue: 1' }))
      expect(screen.getByRole('button', { name: /My missions/ })).toHaveAttribute('aria-expanded', 'true')
      expect(localStorage.getItem('section-open:kid-missions')).toBe('true')
      expect(screen.getByRole('heading', { name: 'Old job' })).toBeInTheDocument()
    })

    it('the filter chips narrow the missions, and say so when nothing matches', async () => {
      vi.mocked(fetchChildTasks).mockResolvedValue(sample())
      renderDashboard()
      await userEvent.click(await screen.findByRole('button', { name: '⏰ Overdue' }))
      expect(screen.getByRole('heading', { name: 'Old job' })).toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: 'Tidy room' })).not.toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: '🚀 Working on it' }))
      expect(screen.getByText(/Nothing here right now/)).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'All' }))
      expect(screen.getByRole('heading', { name: 'Tidy room' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'All', pressed: true })).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: '⏰ Overdue: 1' }))
      await userEvent.click(screen.getByRole('button', { name: '⏰ Overdue: 1' }))
      expect(screen.getByRole('heading', { name: 'Old job' })).toBeInTheDocument()
      expect(screen.queryByRole('heading', { name: 'Tidy room' })).not.toBeInTheDocument()
    })

    it('remembers whether the missions are shown as cards or as a list', async () => {
      vi.mocked(fetchChildTasks).mockResolvedValue(sample())
      const { unmount } = renderDashboard()
      expect(await screen.findByRole('button', { name: '🃏 Cards', pressed: true })).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: '📋 List' }))
      expect(localStorage.getItem('kid-missions-view')).toBe('list')
      expect(screen.getByRole('button', { name: '📋 List', pressed: true })).toBeInTheDocument()
      unmount()

      renderDashboard()
      expect(await screen.findByRole('button', { name: '📋 List', pressed: true })).toBeInTheDocument()
    })

    it('a notification about one mission shows all missions, opens the section and flashes the card', async () => {
      localStorage.setItem('section-open:kid-missions', 'false')
      vi.mocked(fetchChildTasks).mockResolvedValue(sample())
      vi.mocked(fetchNotifications).mockImplementation(async (archived) => (archived ? [] : [note('task:1')]))
      renderDashboard()
      await userEvent.click(await screen.findByText('Tidy up please'))
      expect(await screen.findByRole('heading', { name: 'Tidy room' })).toBeInTheDocument()
      expect(screen.getByRole('button', { name: /My missions/ })).toHaveAttribute('aria-expanded', 'true')
      expect(screen.getByRole('button', { name: 'All', pressed: true })).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'Tidy room' }).closest('article')).toHaveClass('mission-flash')
      await userEvent.click(screen.getByText('Tidy up please'))
      expect(screen.getByRole('heading', { name: 'Tidy room' }).closest('article')).toHaveClass('mission-flash')
    })

    it('a coins notification opens the gold coins section and scrolls to it', async () => {
      localStorage.setItem('section-open:kid-gold', 'false')
      vi.mocked(fetchChildAllowance).mockResolvedValue(allowance())
      vi.mocked(fetchNotifications).mockImplementation(async (archived) => (archived ? [] : [note('coins')]))
      renderDashboard()
      expect(await screen.findByRole('button', { name: /Gold coins/ })).toHaveAttribute('aria-expanded', 'false')
      const scrolled = scrolledTo()
      await userEvent.click(await screen.findByText('Tidy up please'))
      expect(screen.getByRole('button', { name: /Gold coins/ })).toHaveAttribute('aria-expanded', 'true')
      expect(screen.getByText('8 more coins to earn your allowance')).toBeInTheDocument()
      expect(scrolled).toEqual(['kid-gold'])
    })

    it('shows the kid\'s money under the rewards, loads it again with the dashboard, and a money notification opens it', async () => {
      localStorage.setItem('section-open:kid-money', 'false')
      vi.mocked(fetchNotifications).mockImplementation(async (archived) => (archived ? [] : [note('money')]))
      renderDashboard()
      const money = await screen.findByRole('button', { name: /💰 My money/ })
      expect(money).toHaveAttribute('aria-expanded', 'false')
      expect(screen.getByRole('button', { name: /My rewards/ }).compareDocumentPosition(money) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      const scrolled = scrolledTo()
      await userEvent.click(await screen.findByText('Tidy up please'))
      expect(money).toHaveAttribute('aria-expanded', 'true')
      expect(await screen.findByText(/You are owed/)).toBeInTheDocument()
      expect(scrolled).toEqual(['kid-money'])
      expect(fetchChildMoney).toHaveBeenCalledTimes(1)
      const calls = vi.mocked(useAutoRefresh).mock.calls
      await act(async () => calls[calls.length - 1][1]())
      await waitFor(() => expect(fetchChildMoney).toHaveBeenCalledTimes(2))
    })

    it('opens one section after another when notifications are tapped in turn', async () => {
      localStorage.setItem('section-open:kid-gold', 'false')
      localStorage.setItem('section-open:kid-money', 'false')
      vi.mocked(fetchNotifications).mockImplementation(async (archived) =>
        archived ? [] : [{ ...note('coins', 'Coins news'), id: 10 }, { ...note('money', 'Money news'), id: 11 }],
      )
      renderDashboard()
      const scrolled = scrolledTo()
      await userEvent.click(await screen.findByText('Coins news'))
      await userEvent.click(screen.getByText('Money news'))
      expect(screen.getByRole('button', { name: /Gold coins/ })).toHaveAttribute('aria-expanded', 'true')
      expect(screen.getByRole('button', { name: /💰 My money/ })).toHaveAttribute('aria-expanded', 'true')
      expect(scrolled).toEqual(['kid-gold', 'kid-money'])
    })

    it('an unknown target, or a mission that is not in the list, changes nothing', async () => {
      vi.mocked(fetchChildTasks).mockResolvedValue(sample())
      vi.mocked(fetchNotifications).mockImplementation(async (archived) => (archived ? [] : [note('task:999', 'Gone job'), note('nonsense', 'Mystery')]))
      renderDashboard()
      await userEvent.click(await screen.findByText('Gone job'))
      await userEvent.click(screen.getByText('Mystery'))
      expect(screen.getByRole('button', { name: 'All', pressed: true })).toBeInTheDocument()
      expect(screen.getByRole('heading', { name: 'Tidy room' }).closest('article')).not.toHaveClass('mission-flash')
      expect(screen.getByRole('button', { name: /My missions/ })).toHaveAttribute('aria-expanded', 'true')
    })

    it('shows a turn-taking mission as your turn, and never as done once the turn has passed', async () => {
      vi.mocked(fetchChildTasks).mockResolvedValue([
        rotatingTask({ id: 6, title: 'Trash' }),
        rotatingTask({ id: 7, title: 'Dishes', assignments: [assignment(mia.id, { is_active: false, completed: true }), assignment(leo.id, { rotation_order: 1 })] }),
      ])
      renderDashboard()
      const trash = (await screen.findByRole('heading', { name: 'Trash' })).closest('article') as HTMLElement
      expect(within(trash).getByText('🔁 Your turn!')).toBeInTheDocument()
      const dishes = screen.getByRole('heading', { name: 'Dishes' }).closest('article') as HTMLElement
      expect(within(dishes).queryByText('Done!')).not.toBeInTheDocument()
      expect(within(dishes).getByText('⏳ Not your turn yet')).toBeInTheDocument()
      expect(screen.getByText('0 of 2 done')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '✅ Done today: 0' })).toBeInTheDocument()
    })

    it('shows the sections in the order and visibility the kid chose', async () => {
      saveLayout('kid', [
        { id: 'kid-rewards', visible: true, open: true },
        { id: 'kid-badges', visible: false, open: true },
      ])
      renderDashboard()
      expect(await screen.findByRole('button', { name: /My rewards/ })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: /My badges/ })).not.toBeInTheDocument()
      const names = screen.getAllByRole('button', { expanded: true }).map((button) => button.textContent?.replace(/➖ Minimize$/, ''))
      expect(names).toEqual(['🎁 My rewards', '🪙 Gold coins', '🔔 Notifications', '📋 My missions', '🛍️ Reward shop', '💡 Reward ideas', '💰 My money'])
    })

    it('checks the kid\'s data for changes and reloads when something changed', async () => {
      vi.mocked(useAutoRefresh).mockClear()
      renderDashboard()
      await screen.findByText('Hi Mia! 👋')
      expect(useAutoRefresh).toHaveBeenCalledWith(
        ['/child/tasks', '/child/rewards', '/child/redemptions', '/child/stats', '/child/allowance', '/child/money', '/child/investments', '/me/notifications'],
        expect.any(Function),
      )
      const calls = vi.mocked(useAutoRefresh).mock.calls
      const onChange = calls[calls.length - 1][1]
      vi.mocked(fetchChildTasks).mockClear()
      await act(async () => onChange())
      expect(fetchChildTasks).toHaveBeenCalledTimes(1)
    })
  })
})
