import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useAutoRefresh } from '../lib/autoRefresh'
import {
  addCoinChange,
  advanceTask,
  approveOccurrence,
  approveRewardSuggestion,
  approveSuggestion,
  approveTask,
  createChild,
  createReward,
  createTask,
  declineRewardSuggestion,
  declineSuggestion,
  deleteReward,
  deleteTask,
  fetchChildren,
  fetchFamily,
  fetchKidAllowance,
  fetchKidInvestments,
  fetchKidMoney,
  fetchNotifications,
  fetchParentTasks,
  fetchPushConfig,
  fetchRedemptions,
  fetchRewardBank,
  fetchRewards,
  fetchRewardSuggestions,
  fetchStats,
  fetchSuggestions,
  fetchTaskBank,
  fetchTaskLogs,
  fetchWeek,
  fulfillRedemption,
  rejectOccurrence,
  rejectTask,
  updateOccurrenceStatus,
  updateReward,
  updateTask,
  updateTaskStatus,
} from '../api'
import ParentDashboard from './ParentDashboard'
import type { FamilyView, ParentStats, RewardSuggestion, Suggestion, User, WeekView } from '../types'
import { investmentsView, moneyView } from '../test/moneyFixtures'
import { allowance, assignment, coinChange, leo, mia, occurrence, parent, recurringTask, redemption, reward, rotatingTask, task } from '../test/fixtures'

/** The props the dashboard gives the notification centre and the family panel, so a test can tap a target or change the user. */
const seen = vi.hoisted(() => ({
  notification: null as null | { onOpen?: (target: string) => void },
  family: null as null | { onUserChange?: (user: User) => void; champions?: unknown[] },
}))

vi.mock('../components/NotificationCenter', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/NotificationCenter')>()
  return {
    default: (props: Parameters<typeof actual.default>[0]) => {
      seen.notification = props
      return <actual.default {...props} />
    },
  }
})

vi.mock('../components/FamilyPanel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/FamilyPanel')>()
  return {
    default: (props: Parameters<typeof actual.default>[0]) => {
      seen.family = props
      return <actual.default {...props} />
    },
  }
})

// The shortcut buttons repeat the section names; the shortcuts have their own tests.
vi.mock('../components/SegmentShortcuts', () => ({ default: ({ view }: { view: string }) => <p data-testid="segment-shortcuts">{view}</p> }))
vi.mock('../lib/autoRefresh', () => ({ useAutoRefresh: vi.fn() }))

vi.mock('../api', () => ({
  addCoinChange: vi.fn(),
  deleteCoinChange: vi.fn(),
  fetchKidAllowance: vi.fn(),
  fetchKidMoney: vi.fn(),
  fetchKidInvestments: vi.fn(),
  setAllowanceTarget: vi.fn(),
  advanceTask: vi.fn(),
  approveOccurrence: vi.fn(),
  approveTask: vi.fn(),
  createChild: vi.fn(),
  deleteMember: vi.fn(),
  updateMember: vi.fn(),
  createReward: vi.fn(),
  createTask: vi.fn(),
  deleteReward: vi.fn(),
  deleteTask: vi.fn(),
  fetchChildren: vi.fn(),
  fetchFamily: vi.fn(),
  fetchParentTasks: vi.fn(),
  fetchPushConfig: vi.fn(),
  fetchNotifications: vi.fn(),
  subscribePush: vi.fn(),
  unsubscribePush: vi.fn(),
  fetchRedemptions: vi.fn(),
  fetchRewards: vi.fn(),
  fetchStats: vi.fn(),
  fetchSuggestions: vi.fn(),
  fetchTaskBank: vi.fn(),
  approveSuggestion: vi.fn(),
  declineSuggestion: vi.fn(),
  fetchRewardBank: vi.fn(),
  fetchRewardSuggestions: vi.fn(),
  approveRewardSuggestion: vi.fn(),
  declineRewardSuggestion: vi.fn(),
  fetchTaskLogs: vi.fn(),
  fetchWeek: vi.fn(),
  fulfillRedemption: vi.fn(),
  rejectOccurrence: vi.fn(),
  rejectTask: vi.fn(),
  updateOccurrenceStatus: vi.fn(),
  updateReward: vi.fn(),
  updateTask: vi.fn(),
  updateTaskStatus: vi.fn(),
}))

const stats: ParentStats = {
  total_tasks: 3,
  completed_tasks: 1,
  pending_tasks: 2,
  in_progress_tasks: 0,
  failed_tasks: 0,
  children: [
    { child_id: mia.id, name: 'Mia', stars: 9, spent: 0, balance: 9, completed_count: 4, streak_days: 2, badges: [] },
    { child_id: leo.id, name: 'leo', stars: 3, spent: 2, balance: 1, completed_count: 1, streak_days: 0, badges: [] },
    { child_id: 4, name: 'Zoe', stars: 2, spent: 0, balance: 2, completed_count: 1, streak_days: 0, badges: [] },
    { child_id: 5, name: 'Max', stars: 0, spent: 0, balance: 0, completed_count: 0, streak_days: 0, badges: [], avatar: '🦖', color: '#00ff00' },
  ],
}

const family: FamilyView = { id: 1, name: 'The Riveras', invite_code: 'ABC123', members: [parent, { ...mia, color: '#123456' }, leo] }

const week = (start = '2026-11-16'): WeekView => ({
  start,
  days: Array.from({ length: 7 }, (_, i) => ({ date: new Date(Date.parse(`${start}T00:00:00Z`) + i * 86400000).toISOString().slice(0, 10), items: [] })),
})

const renderDashboard = async () => {
  render(<ParentDashboard user={parent} onLogout={vi.fn()} />)
  await screen.findByRole('heading', { name: 'Tidy room' })
}

/** A section's card, found from its title button (the title is the button's name). */
const sectionOf = (title: RegExp) => screen.getByRole('button', { name: title }).closest('section')!

describe('ParentDashboard', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.mocked(fetchParentTasks).mockResolvedValue([task(), recurringTask(), rotatingTask({ assignments: [assignment(leo.id, { rotation_order: 0 }), assignment(4, { rotation_order: 1, is_active: false })] })])
    vi.mocked(fetchStats).mockResolvedValue(stats)
    vi.mocked(fetchChildren).mockResolvedValue([mia, leo])
    vi.mocked(fetchFamily).mockResolvedValue(family)
    vi.mocked(fetchRewards).mockResolvedValue([reward()])
    vi.mocked(fetchRedemptions).mockResolvedValue([])
    vi.mocked(fetchWeek).mockResolvedValue(week())
    vi.mocked(fetchPushConfig).mockResolvedValue({ public_key: null })
    vi.mocked(fetchNotifications).mockResolvedValue([])
    vi.mocked(fetchSuggestions).mockResolvedValue([])
    vi.mocked(fetchTaskBank).mockResolvedValue([])
    vi.mocked(fetchRewardBank).mockResolvedValue([])
    vi.mocked(fetchRewardSuggestions).mockResolvedValue([])
    for (const fn of [
      advanceTask,
      approveOccurrence,
      approveRewardSuggestion,
      approveSuggestion,
      approveTask,
      createChild,
      createReward,
      createTask,
      declineRewardSuggestion,
      declineSuggestion,
      deleteReward,
      deleteTask,
      fulfillRedemption,
      rejectOccurrence,
      rejectTask,
      updateOccurrenceStatus,
      updateReward,
      updateTask,
      updateTaskStatus,
    ])
      vi.mocked(fn).mockResolvedValue({} as never)
    vi.mocked(fetchKidAllowance).mockImplementation(async (childId) => allowance({ coins: childId === mia.id ? 12 : 0, changes: childId === mia.id ? [coinChange()] : [] }))
    vi.mocked(addCoinChange).mockResolvedValue(coinChange())
    vi.mocked(fetchKidMoney).mockImplementation(async (childId) => moneyView({ child_id: childId, balance: childId === mia.id ? 1200 : -50 }))
    vi.mocked(fetchKidInvestments).mockImplementation(async (childId) => investmentsView({ child_id: childId }))
  })

  it('shows summary tiles and the star leaderboard', async () => {
    await renderDashboard()
    expect(screen.getByText('Hello, Mom! 🌈')).toBeInTheDocument()
    expect(screen.getByText('All tasks').previousSibling).toHaveTextContent('3')
    const board = screen.getByRole('list', { name: 'Star champions' })
    expect(screen.queryByRole('button', { name: /⭐ Star champions/ })).not.toBeInTheDocument()
    expect(board.closest('[aria-labelledby="family-champions-heading"]')).toBe(screen.getByRole('heading', { name: '⭐ Star champions' }).parentElement)
    expect(seen.family?.champions).toHaveLength(4)
    expect(within(board).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '🥇Miaearned 9 · spent 0⭐ 9🔥 2',
      '🥈leoearned 3 · spent 2⭐ 1🔥 0',
      '🥉Zoeearned 2 · spent 0⭐ 2🔥 0',
      expect.stringMatching(/Maxearned 0 · spent 0⭐ 0🔥 0$/),
    ])
    expect(within(board).getByText('🦖')).toBeInTheDocument()
  })

  it('shows placeholders before stats arrive and with no kids', async () => {
    vi.mocked(fetchStats).mockResolvedValue({ ...stats, children: [] })
    vi.mocked(fetchParentTasks).mockResolvedValue([])
    render(<ParentDashboard user={parent} onLogout={vi.fn()} />)
    expect(screen.getByText('All tasks').previousSibling).toHaveTextContent('0')
    expect(await screen.findByText(/Stars appear here/)).toBeInTheDocument()
    expect(await screen.findByText(/No tasks here yet/)).toBeInTheDocument()
  })

  it('filters missions by kid', async () => {
    await renderDashboard()
    await userEvent.click(screen.getByRole('button', { name: '🦁 leo' }))
    expect(screen.getByRole('button', { name: '🦁 leo' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('heading', { name: 'Tidy room' })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Trash' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '🌈 All kids' }))
    expect(screen.getByRole('heading', { name: 'Tidy room' })).toBeInTheDocument()
  })

  it('filters missions by status, kind and kid together, and says when nothing matches', async () => {
    vi.mocked(fetchParentTasks).mockResolvedValue([
      task({ assignments: [assignment(mia.id, { awaiting_approval: true })] }),
      recurringTask({ assignments: [assignment(mia.id), assignment(leo.id)] }),
      rotatingTask({ assignments: [assignment(leo.id, { rotation_order: 0 }), assignment(mia.id, { rotation_order: 1, is_active: false })] }),
    ])
    await renderDashboard()
    const status = within(screen.getByRole('group', { name: 'Status' }))
    const kind = within(screen.getByRole('group', { name: 'Kind' }))
    const kid = within(screen.getByRole('group', { name: 'Kid' }))

    await userEvent.click(status.getByRole('button', { name: '⏳ Waiting for your OK' }))
    expect(status.getByRole('button', { name: '⏳ Waiting for your OK' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('heading', { name: 'Tidy room' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Brush teeth' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Trash' })).not.toBeInTheDocument()

    await userEvent.click(status.getByRole('button', { name: 'All' }))
    await userEvent.click(kind.getByRole('button', { name: '🔁 Repeating' }))
    expect(screen.getByRole('heading', { name: 'Brush teeth' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Tidy room' })).not.toBeInTheDocument()

    await userEvent.click(kind.getByRole('button', { name: 'All kinds' }))
    await userEvent.click(kid.getByRole('button', { name: '🦁 leo' }))
    await userEvent.click(status.getByRole('button', { name: '📌 To do' }))
    expect(screen.getByRole('heading', { name: 'Trash' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Brush teeth' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Tidy room' })).not.toBeInTheDocument()

    await userEvent.click(status.getByRole('button', { name: '😕 Missed' }))
    expect(screen.queryByRole('heading', { name: 'Trash' })).not.toBeInTheDocument()
    expect(screen.getByText(/No tasks here yet/)).toBeInTheDocument()
  })

  it('shows each kid’s own ticket in a mission, so a status filter shows only the kid who is waiting', async () => {
    vi.mocked(fetchParentTasks).mockResolvedValue([
      task({ assignments: [assignment(mia.id, { awaiting_approval: true }), assignment(leo.id)] }),
    ])
    await renderDashboard()
    const card = sectionOf(/🎯 Missions/).querySelector('article')!
    const tickets = within(within(card).getByRole('list', { name: "Each kid's progress" })).getAllByRole('listitem')
    expect(tickets.map((li) => li.textContent)).toEqual(['Mia⏳ Waiting for your OK✅ Approve✖️ Decline', 'leo📌 To do'])

    await userEvent.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: '⏳ Waiting for your OK' }))
    expect(within(sectionOf(/🎯 Missions/)).getAllByRole('listitem')).toHaveLength(1)
    expect(screen.queryByText('leo📌 To do')).not.toBeInTheDocument()
  })

  it('creates a task and closes the form', async () => {
    await renderDashboard()
    await userEvent.click(screen.getByRole('button', { name: '➕ New task' }))
    const form = screen.getByRole('form', { name: 'New task' })
    await userEvent.type(within(form).getByLabelText('Task name'), 'Walk dog')
    await userEvent.type(within(form).getByLabelText('Due date'), '2099-01-01')
    await userEvent.click(within(form).getByLabelText(/Mia/))
    await userEvent.click(within(form).getByRole('button', { name: '✨ Create task' }))
    expect(createTask).toHaveBeenCalledWith(expect.objectContaining({ title: 'Walk dog', assignee_ids: [mia.id], stars: 2 }))
    expect(await screen.findByRole('status')).toHaveTextContent('Task created!')
    expect(screen.queryByRole('form', { name: 'New task' })).not.toBeInTheDocument()
  })

  it('edits a task, and keeps the form open when saving fails', async () => {
    vi.mocked(updateTask).mockRejectedValueOnce(new Error('Server says no'))
    await renderDashboard()
    await userEvent.click(screen.getAllByRole('button', { name: '✏️ Edit' })[0])
    const form = screen.getByRole('form', { name: 'Edit task' })
    expect(within(form).getByLabelText('Task name')).toHaveValue('Tidy room')
    await userEvent.click(within(form).getByRole('button', { name: '💾 Save changes' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Server says no')
    expect(screen.getByRole('form', { name: 'Edit task' })).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: '💾 Save changes' }))
    expect(updateTask).toHaveBeenLastCalledWith(1, expect.objectContaining({ title: 'Tidy room' }))
    expect(await screen.findByText(/Task updated!/)).toBeInTheDocument()
  })

  it('cancels the form', async () => {
    await renderDashboard()
    await userEvent.click(screen.getByRole('button', { name: '➕ New task' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('form', { name: 'New task' })).not.toBeInTheDocument()
  })

  it('changes statuses and passes rotating tasks on', async () => {
    vi.mocked(advanceTask).mockResolvedValueOnce(rotatingTask({ assignments: [assignment(mia.id, { rotation_order: 0, is_active: false }), assignment(leo.id, { rotation_order: 1 })] }))
    await renderDashboard()
    await userEvent.selectOptions(screen.getAllByLabelText('Task status')[0], 'completed')
    expect(updateTaskStatus).toHaveBeenCalledWith(1, 'completed')
    await userEvent.selectOptions(screen.getByLabelText('Today status'), 'failed')
    expect(updateOccurrenceStatus).toHaveBeenCalledWith(21, 'failed')
    await userEvent.click(screen.getByRole('button', { name: '⏭️ Next kid' }))
    expect(advanceTask).toHaveBeenCalledWith(3)
    expect(await screen.findByText(/Passed to leo 🔁/)).toBeInTheDocument()
  })

  it('shows the mission history as a timeline, newest first, from the history button next to the title', async () => {
    vi.mocked(fetchTaskLogs).mockResolvedValue([
      { id: 3, at: '2026-01-03T10:00:00Z', kind: 'turn_passed', child_name: 'leo', occurrence_date: null, note: null },
      { id: 2, at: '2026-01-02T10:00:00Z', kind: 'completed', child_name: 'Mia', occurrence_date: '2026-01-02', note: null },
      { id: 1, at: '2026-01-01T10:00:00Z', kind: 'created', child_name: null, occurrence_date: null, note: null },
    ])
    await renderDashboard()
    await userEvent.click(screen.getByRole('button', { name: 'Show history of Tidy room' }))
    expect(fetchTaskLogs).toHaveBeenCalledWith(1)
    const dialog = await screen.findByRole('dialog', { name: 'Tidy room' })
    const items = within(within(dialog).getByRole('list', { name: 'Mission history' })).getAllByRole('listitem')
    expect(items.map((li) => li.querySelector('p.font-bold')?.textContent)).toEqual(['🔁 Turn moved from leo', '✅ Done by Mia', '🆕 Created'])
    expect(items[1]).toHaveTextContent('for Fri, Jan 2')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('says there is no history yet for a mission with no entries', async () => {
    vi.mocked(fetchTaskLogs).mockResolvedValue([])
    await renderDashboard()
    await userEvent.click(screen.getByRole('button', { name: 'Show history of Tidy room' }))
    expect(await screen.findByText('No history yet.')).toBeInTheDocument()
  })

  it('opens a mission from the week chart: shows every mission, scrolls to its card and flashes it for two seconds', async () => {
    const busy = week()
    busy.days[0].items = [{ task_id: 2, occurrence_id: 21, title: 'Brush teeth', child_id: mia.id, child_name: 'Mia', status: 'pending', awaiting_approval: false }]
    vi.mocked(fetchWeek).mockResolvedValue(busy)
    await renderDashboard()
    const status = within(screen.getByRole('group', { name: 'Status' }))
    await userEvent.click(status.getByRole('button', { name: '😕 Missed' }))
    expect(screen.queryByRole('heading', { name: 'Brush teeth' })).not.toBeInTheDocument()

    vi.mocked(Element.prototype.scrollIntoView).mockClear()
    await userEvent.click(await screen.findByRole('button', { name: 'Open Brush teeth in missions' }))
    expect(status.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    const card = screen.getByRole('heading', { name: 'Brush teeth' }).closest('article')!
    expect(card).toHaveAttribute('id', 'task-2')
    expect(card).toHaveClass('mission-flash')
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' })

    await userEvent.click(screen.getByRole('button', { name: 'Open Brush teeth in missions' }))
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2)
    expect(card).toHaveClass('mission-flash')
    await waitFor(() => expect(card).not.toHaveClass('mission-flash'), { timeout: 3000 })
  })

  it('opens a minimized missions list when a mission is tapped in the week chart', async () => {
    const busy = week()
    busy.days[0].items = [{ task_id: 1, occurrence_id: null, title: 'Tidy room', child_id: mia.id, child_name: 'Mia', status: 'pending', awaiting_approval: false }]
    vi.mocked(fetchWeek).mockResolvedValue(busy)
    await renderDashboard()
    await userEvent.click(screen.getByRole('button', { name: /🎯 Missions/ }))
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    expect(localStorage.getItem('section-open:parent-missions')).toBe('false')

    await userEvent.click(await screen.findByRole('button', { name: 'Open Tidy room in missions' }))
    expect(screen.getByRole('button', { name: /🎯 Missions/ })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('heading', { name: 'Tidy room' }).closest('article')).toHaveClass('mission-flash')
    expect(localStorage.getItem('section-open:parent-missions')).toBe('true')
  })

  it('asks before deleting a task', async () => {
    await renderDashboard()
    await userEvent.click(screen.getByRole('button', { name: 'Delete Tidy room' }))
    await userEvent.click(screen.getByRole('button', { name: 'Keep it' }))
    expect(deleteTask).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Delete Tidy room' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '🗑️ Delete' }))
    expect(deleteTask).toHaveBeenCalledWith(1)
    expect(await screen.findByText(/Task deleted/)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows the family, its invite link and members', async () => {
    await renderDashboard()
    expect(screen.getByRole('button', { name: /🏠 The Riveras/ })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '🌟 Kids' })).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Invite link' })).toHaveValue(`${window.location.origin}/join?code=ABC123`)
    const members = within(screen.getByRole('list', { name: 'Family members' })).getAllByRole('listitem')
    expect(members).toHaveLength(3)
    expect(members[0]).toHaveTextContent('🐼Mom Rivera')
    expect(members[1]).toHaveTextContent('🐸Mia')
    expect(members[2]).toHaveTextContent('🦁leo')
  })

  it('copies the invite link without any way to make a new code', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await renderDashboard()
    await userEvent.click(screen.getByRole('button', { name: '📋 Copy link' }))
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/join?code=ABC123`)
    expect(await screen.findByRole('status')).toHaveTextContent('Invite link copied!')

    writeText.mockRejectedValueOnce(new Error('denied'))
    await userEvent.click(screen.getByRole('button', { name: '📋 Copy link' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't copy it")
    expect(screen.queryByRole('button', { name: /invite code/i })).not.toBeInTheDocument()
  })

  it('adds a kid with an avatar and colour, then closes the form', async () => {
    await renderDashboard()
    await userEvent.click(screen.getByRole('button', { name: '➕ Add a kid' }))
    const form = screen.getByRole('form', { name: 'Add a kid' })
    await userEvent.type(within(form).getByLabelText('Full name'), 'Zoe Rivera')
    await userEvent.type(within(form).getByLabelText('Email'), 'zoe@example.com')
    await userEvent.type(within(form).getByLabelText('Password (8+ characters)'), 'long-password')
    expect(within(form).getByText(/Without an email, Mom's email gets the account welcome/)).toBeInTheDocument()
    await userEvent.click(within(form).getByRole('button', { name: /Avatar/ }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Pick an avatar' })).getByRole('button', { name: '🐙' }))
    await userEvent.click(within(form).getByRole('button', { name: '✨ Add kid' }))
    expect(createChild).toHaveBeenCalledWith({
      full_name: 'Zoe Rivera',
      email: 'zoe@example.com',
      username: undefined,
      password: 'long-password',
      avatar: '🐙',
      color: '#ff4fa0',
    })
    expect(await screen.findByRole('status')).toHaveTextContent('Kid added!')
    expect(screen.queryByRole('form', { name: 'Add a kid' })).not.toBeInTheDocument()
    expect(fetchChildren).toHaveBeenCalledTimes(2)
  })

  it('closes the add-a-kid form with its close button, without adding anyone', async () => {
    await renderDashboard()
    await userEvent.click(screen.getByRole('button', { name: '➕ Add a kid' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Add a kid' })).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(createChild).not.toHaveBeenCalled()
  })

  it('adds a kid without an email, and says a parent gets the welcome when the parent has no name', async () => {
    render(<ParentDashboard user={{ ...parent, full_name: null }} onLogout={vi.fn()} />)
    await screen.findByRole('heading', { name: 'Tidy room' })
    await userEvent.click(screen.getByRole('button', { name: '➕ Add a kid' }))
    const form = screen.getByRole('form', { name: 'Add a kid' })
    expect(within(form).getByText(/Without an email, a parent's email gets the account welcome/)).toBeInTheDocument()
    await userEvent.type(within(form).getByLabelText('Full name'), 'Max')
    await userEvent.type(within(form).getByLabelText('Password (8+ characters)'), 'long-password')
    await userEvent.click(within(form).getByRole('button', { name: '✨ Add kid' }))
    expect(createChild).toHaveBeenCalledWith(expect.objectContaining({ full_name: 'Max', email: null }))
  })

  it('keeps the add-a-kid form open when the server refuses', async () => {
    vi.mocked(createChild).mockRejectedValueOnce(new Error('Email address or username has already been used.'))
    await renderDashboard()
    await userEvent.click(screen.getByRole('button', { name: '➕ Add a kid' }))
    const form = screen.getByRole('form', { name: 'Add a kid' })
    await userEvent.type(within(form).getByLabelText('Full name'), 'Zoe')
    await userEvent.type(within(form).getByLabelText('Email'), 'mia@example.com')
    await userEvent.type(within(form).getByLabelText('Username (optional)'), 'zoe')
    await userEvent.type(within(form).getByLabelText('Password (8+ characters)'), 'long-password')
    await userEvent.click(within(form).getByRole('button', { name: '✨ Add kid' }))
    expect(createChild).toHaveBeenCalledWith(expect.objectContaining({ username: 'zoe' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('already been used')
    expect(screen.getByRole('form', { name: 'Add a kid' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('form', { name: 'Add a kid' })).not.toBeInTheDocument()
  })

  it('lists completions waiting for approval and approves or rejects them', async () => {
    vi.mocked(fetchParentTasks).mockResolvedValue([
      task({ assignments: [assignment(mia.id, { awaiting_approval: true })] }),
      recurringTask({
        occurrences: [
          occurrence(21, '2026-01-03T00:00:00Z', { awaiting_approval: true, completed_by: mia.id }),
          occurrence(20, '2026-01-02T00:00:00Z', { awaiting_approval: true, completed_by: null }),
        ],
      }),
    ])
    await renderDashboard()
    const approvals = sectionOf(/Waiting for your OK \(3\)/)
    const items = within(approvals).getAllByRole('listitem')
    expect(items.map((li) => li.textContent)).toEqual([
      'Mia says “Tidy room” is done✅ Approve✖️ Decline',
      expect.stringMatching(/^Mia says “Brush teeth” is done/),
      expect.stringMatching(/^A kid says “Brush teeth” is done/),
    ])

    await userEvent.click(within(items[0]).getByRole('button', { name: '✅ Approve' }))
    expect(approveTask).toHaveBeenCalledWith(1, mia.id)
    expect(await screen.findByRole('status')).toHaveTextContent('Stars awarded! ⭐')

    await userEvent.click(within(items[1]).getByRole('button', { name: '✅ Approve' }))
    expect(approveOccurrence).toHaveBeenCalledWith(21)
    await userEvent.click(within(items[2]).getByRole('button', { name: '✖️ Decline' }))
    expect(rejectOccurrence).toHaveBeenCalledWith(20)
    expect(await screen.findByText(/Sent back to try again/)).toBeInTheDocument()
  })

  it('rejects a one-time completion from the approvals list', async () => {
    vi.mocked(fetchParentTasks).mockResolvedValue([task({ assignments: [assignment(leo.id, { awaiting_approval: true })] })])
    await renderDashboard()
    await userEvent.click(within(sectionOf(/Waiting for your OK \(/)).getByRole('button', { name: '✖️ Decline' }))
    expect(rejectTask).toHaveBeenCalledWith(1, leo.id)
  })

  it('hides the approvals section when nothing is waiting', async () => {
    await renderDashboard()
    expect(screen.queryByRole('button', { name: /Waiting for your OK \(/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Ideas from your kids/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: /Reward ideas from kids/ })).not.toBeInTheDocument()
  })

  it('lists mission ideas from kids, then approves one and declines another', async () => {
    const ideas: Suggestion[] = [
      { id: 6, title: 'Wash the car', description: 'Inside too', child_id: mia.id, child_name: 'Mia', created_at: '2026-01-05T09:00:00Z' },
      { id: 7, title: 'Make pancakes', description: null, child_id: leo.id, child_name: 'leo', created_at: '2026-01-04T09:00:00Z' },
    ]
    vi.mocked(fetchSuggestions).mockResolvedValue(ideas)
    vi.mocked(approveSuggestion).mockResolvedValue(task({ id: 9, title: 'Wash the car' }))
    await renderDashboard()
    const inbox = sectionOf(/Ideas from your kids \(2\)/)
    const items = within(inbox).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Mia suggests “Wash the car”Inside too')
    expect(items[1]).toHaveTextContent('leo suggests “Make pancakes”')

    vi.mocked(fetchSuggestions).mockResolvedValue([ideas[1]])
    await userEvent.click(within(items[0]).getByRole('button', { name: '✅ Approve' }))
    expect(approveSuggestion).toHaveBeenCalledWith(6)
    expect(await screen.findByRole('status')).toHaveTextContent('Mission added! 💡')
    expect(fetchParentTasks).toHaveBeenCalledTimes(2)
    expect(await screen.findByRole('button', { name: /Ideas from your kids \(1\)/ })).toBeInTheDocument()

    vi.mocked(fetchSuggestions).mockResolvedValue([])
    await userEvent.click(within(sectionOf(/Ideas from your kids/)).getByRole('button', { name: '✖️ Decline' }))
    expect(declineSuggestion).toHaveBeenCalledWith(7)
    expect(await screen.findByText(/Idea declined/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Ideas from your kids/ })).not.toBeInTheDocument()
  })

  it('shows why a mission idea could not be approved', async () => {
    vi.mocked(fetchSuggestions).mockResolvedValue([{ id: 6, title: 'Wash the car', description: null, child_id: mia.id, child_name: 'Mia', created_at: '2026-01-05T09:00:00Z' }])
    vi.mocked(approveSuggestion).mockRejectedValue(new Error('This idea was already handled.'))
    await renderDashboard()
    await userEvent.click(screen.getByRole('button', { name: '✅ Approve' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('already handled')
  })

  it('lists rewards and hands over a requested reward', async () => {
    vi.mocked(fetchRedemptions).mockResolvedValue([redemption({ id: 4, child_name: 'Mia' })])
    await renderDashboard()
    expect(screen.getByRole('list', { name: 'Rewards' })).toHaveTextContent('Pizza night')
    expect(screen.getByRole('list', { name: 'Reward requests' })).toHaveTextContent('Mia')
    await userEvent.click(screen.getByRole('button', { name: '✅ Fulfill' }))
    expect(fulfillRedemption).toHaveBeenCalledWith(4)
    expect(await screen.findByRole('status')).toHaveTextContent('Handed over! 🎁')
  })

  it('keeps the reward ideas and requests inside the rewards section, after the shop, with no copy elsewhere', async () => {
    vi.mocked(fetchRedemptions).mockResolvedValue([redemption({ id: 4, child_name: 'Mia' })])
    vi.mocked(fetchRewardSuggestions).mockResolvedValue([{ id: 11, name: 'Ice cream', emoji: '🍦', cost: 2, child_id: mia.id, child_name: 'Mia', created_at: '2026-01-05T09:00:00Z' }])
    await renderDashboard()
    const segment = sectionOf(/🎁 Rewards/)
    const shop = within(segment).getByRole('list', { name: 'Rewards' })
    const requests = within(segment).getByRole('region', { name: /Kids' reward requests/ })
    const ideas = within(segment).getByRole('region', { name: /Ideas from kids/ })
    expect(ideas).toHaveTextContent('Ice cream')
    expect(within(requests).getByRole('list', { name: 'Reward requests' })).toHaveTextContent('Mia')
    expect(shop.compareDocumentPosition(requests) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(requests.compareDocumentPosition(ideas) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getAllByRole('region', { name: /Kids' reward requests/ })).toHaveLength(1)
    expect(screen.getAllByRole('region', { name: /Ideas from kids/ })).toHaveLength(1)
  })

  it('asks for a kid before a mission can be made, and opens the add-a-kid form from there', async () => {
    vi.mocked(fetchChildren).mockResolvedValue([])
    await renderDashboard()
    await userEvent.click(screen.getByRole('button', { name: '➕ New task' }))
    const form = screen.getByRole('form', { name: 'New task' })
    expect(within(form).getByText('Add a kid first, then you can give them missions 🧒')).toBeInTheDocument()
    expect(within(form).getByRole('button', { name: '✨ Create task' })).toBeDisabled()
    await userEvent.click(within(form).getByRole('button', { name: '➕ Add a kid' }))
    expect(screen.getByRole('form', { name: 'Add a kid' })).toBeInTheDocument()
  })

  it('shows the kid-first message from the server when a mission is saved with no kids', async () => {
    vi.mocked(createTask).mockRejectedValueOnce(new Error('Add a kid before creating missions.'))
    await renderDashboard()
    await userEvent.click(screen.getByRole('button', { name: '➕ New task' }))
    const form = screen.getByRole('form', { name: 'New task' })
    await userEvent.type(within(form).getByLabelText('Task name'), 'Walk dog')
    await userEvent.type(within(form).getByLabelText('Due date'), '2099-01-01')
    await userEvent.click(within(form).getByLabelText(/Mia/))
    await userEvent.click(within(form).getByRole('button', { name: '✨ Create task' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Add a kid before creating missions.')
    expect(screen.getByRole('form', { name: 'New task' })).toBeInTheDocument()
  })

  it('lists reward ideas from kids, adds one to the shop, then declines another', async () => {
    const ideas: RewardSuggestion[] = [
      { id: 11, name: 'Ice cream', emoji: '🍦', cost: 2, child_id: mia.id, child_name: 'Mia', created_at: '2026-01-05T09:00:00Z' },
      { id: 12, name: 'Movie night', emoji: null, cost: 3, child_id: leo.id, child_name: 'leo', created_at: '2026-01-04T09:00:00Z' },
    ]
    vi.mocked(fetchRewardSuggestions).mockResolvedValue(ideas)
    vi.mocked(approveRewardSuggestion).mockResolvedValue(reward({ id: 5, name: 'Ice cream', cost: 2 }))
    await renderDashboard()
    const inbox = screen.getByRole('region', { name: /Ideas from kids/ })
    const items = within(inbox).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('Ice creamMia suggests it · ⭐ 2 stars')
    expect(items[1]).toHaveTextContent('Movie nightleo suggests it · ⭐ 3 stars')

    vi.mocked(fetchRewardSuggestions).mockResolvedValue([ideas[1]])
    vi.mocked(fetchRewards).mockResolvedValue([reward(), reward({ id: 5, name: 'Ice cream', cost: 2 })])
    await userEvent.click(within(items[0]).getByRole('button', { name: '✅ Add to shop' }))
    expect(approveRewardSuggestion).toHaveBeenCalledWith(11, 2)
    expect(await screen.findByRole('status')).toHaveTextContent('Added to the shop! 🎁')
    expect(fetchRewards).toHaveBeenCalledTimes(2)
    expect(await within(screen.getByRole('region', { name: /Ideas from kids/ })).findByRole('listitem')).toHaveTextContent('Movie night')

    vi.mocked(fetchRewardSuggestions).mockResolvedValue([])
    await userEvent.click(within(screen.getByRole('region', { name: /Ideas from kids/ })).getByRole('button', { name: '✖️ Decline' }))
    expect(declineRewardSuggestion).toHaveBeenCalledWith(12)
    expect(await screen.findByText(/Reward idea declined/)).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: /Ideas from kids/ })).getByText(/No ideas from kids right now/)).toBeInTheDocument()
  })

  it('turns each counter into a filter for its status, counting kids’ tickets, and scrolls to the missions', async () => {
    vi.mocked(fetchParentTasks).mockResolvedValue([
      task({ assignments: [assignment(mia.id, { awaiting_approval: true })] }),
      recurringTask({ assignments: [assignment(mia.id), assignment(leo.id)] }),
    ])
    await renderDashboard()
    expect(screen.getByRole('button', { name: /^3\s*All tasks$/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^2\s*To do$/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^1\s*Waiting for OK$/ })).toBeInTheDocument()

    const counters: [RegExp, string][] = [
      [/^\d+\s*All tasks$/, 'All'],
      [/^\d+\s*Done$/, '✅ Done'],
      [/^\d+\s*Working$/, '🚀 Working on it'],
      [/^\d+\s*To do$/, '📌 To do'],
      [/^\d+\s*Waiting for OK$/, '⏳ Waiting for your OK'],
      [/^\d+\s*Missed$/, '😕 Missed'],
    ]
    const status = within(screen.getByRole('group', { name: 'Status' }))
    for (const [counter, filter] of counters) {
      vi.mocked(Element.prototype.scrollIntoView).mockClear()
      await userEvent.click(screen.getByRole('button', { name: counter }))
      expect(status.getByRole('button', { name: filter })).toHaveAttribute('aria-pressed', 'true')
      expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
    }
  })

  it('shows the segment shortcuts of the parent page in the top bar', async () => {
    await renderDashboard()
    expect(within(screen.getByRole('banner')).getByTestId('segment-shortcuts')).toHaveTextContent('parent')
  })

  it('opens the missions when a counter is tapped while they are minimized', async () => {
    localStorage.setItem('section-open:parent-missions', 'false')
    render(<ParentDashboard user={parent} onLogout={vi.fn()} />)
    expect(await screen.findByRole('button', { name: /🎯 Missions/ })).toHaveAttribute('aria-expanded', 'false')
    vi.mocked(Element.prototype.scrollIntoView).mockClear()
    await userEvent.click(screen.getByRole('button', { name: /^\d+\s*To do$/ }))
    expect(screen.getByRole('button', { name: /🎯 Missions/ })).toHaveAttribute('aria-expanded', 'true')
    expect(localStorage.getItem('section-open:parent-missions')).toBe('true')
    expect(await screen.findByRole('heading', { name: 'Tidy room' })).toBeInTheDocument()
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1)
  })

  it('approves one kid’s ticket for a mission, and the other kid stays waiting', async () => {
    vi.mocked(fetchParentTasks)
      .mockResolvedValueOnce([task({ assignments: [assignment(mia.id, { awaiting_approval: true }), assignment(leo.id, { awaiting_approval: true })] })])
      .mockResolvedValue([task({ assignments: [assignment(mia.id, { completed: true }), assignment(leo.id, { awaiting_approval: true })] })])
    await renderDashboard()
    const tickets = () => within(within(sectionOf(/🎯 Missions/)).getByRole('list', { name: "Each kid's progress" })).getAllByRole('listitem')
    const [miaTicket] = tickets()
    expect(miaTicket).toHaveTextContent('Mia⏳ Waiting for your OK✅ Approve✖️ Decline')
    expect(tickets()[1]).toHaveTextContent('leo⏳ Waiting for your OK✅ Approve✖️ Decline')

    await userEvent.click(within(miaTicket).getByRole('button', { name: '✅ Approve' }))
    expect(approveTask).toHaveBeenCalledTimes(1)
    expect(approveTask).toHaveBeenCalledWith(1, mia.id)
    expect(await screen.findByRole('status')).toHaveTextContent('Stars awarded! ⭐')
    expect(tickets()[0]).toHaveTextContent('Mia✅ Done')
    expect(tickets()[1]).toHaveTextContent('leo⏳ Waiting for your OK✅ Approve✖️ Decline')
  })

  it('declines one kid’s request, and decides a repeat through its occurrence', async () => {
    vi.mocked(fetchParentTasks).mockResolvedValue([
      task({ assignments: [assignment(mia.id, { awaiting_approval: true }), assignment(leo.id, { awaiting_approval: true })] }),
      recurringTask({
        assignments: [assignment(mia.id), assignment(leo.id)],
        occurrences: [occurrence(21, '2026-01-03T00:00:00Z', { awaiting_approval: true, completed_by: leo.id })],
      }),
    ])
    await renderDashboard()
    const missionCard = screen.getByRole('heading', { name: 'Tidy room' }).closest('article')!
    const leoTicket = within(within(missionCard).getByRole('list', { name: "Each kid's progress" })).getAllByRole('listitem')[1]
    await userEvent.click(within(leoTicket).getByRole('button', { name: '✖️ Decline' }))
    expect(rejectTask).toHaveBeenCalledWith(1, leo.id)
    expect(rejectTask).toHaveBeenCalledTimes(1)
    expect(await screen.findByText(/Sent back to try again/)).toBeInTheDocument()

    const repeatCard = screen.getByRole('heading', { name: 'Brush teeth' }).closest('article')!
    const repeatTickets = within(within(repeatCard).getByRole('list', { name: "Each kid's progress" })).getAllByRole('listitem')
    expect(repeatTickets[1]).toHaveTextContent('leo⏳ Waiting for your OK✅ Approve✖️ Decline')
    await userEvent.click(within(repeatTickets[1]).getByRole('button', { name: '✅ Approve' }))
    expect(approveOccurrence).toHaveBeenCalledWith(21)
  })

  it('minimizes a section, keeps the top card visible, and remembers the choice', async () => {
    await renderDashboard()
    const toggle = screen.getByRole('button', { name: /🏠 The Riveras/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('textbox', { name: 'Invite link' })).not.toBeInTheDocument()
    expect(localStorage.getItem('section-open:parent-family')).toBe('false')
    expect(screen.getByText('Hello, Mom! 🌈')).toBeInTheDocument()
    expect(screen.getByText('All tasks')).toBeInTheDocument()
    await userEvent.click(toggle)
    expect(screen.getByRole('textbox', { name: 'Invite link' })).toBeInTheDocument()
  })

  it('opens the add-a-kid form from a mission even when the family section is minimized', async () => {
    vi.mocked(fetchChildren).mockResolvedValue([])
    localStorage.setItem('section-open:parent-family', 'false')
    await renderDashboard()
    await userEvent.click(screen.getByRole('button', { name: '➕ New task' }))
    await userEvent.click(within(screen.getByRole('form', { name: 'New task' })).getByRole('button', { name: '➕ Add a kid' }))
    expect(screen.getByRole('dialog', { name: 'Add a kid' })).toBeInTheDocument()
  })

  it('shows the week chart for the family', async () => {
    await renderDashboard()
    expect(await screen.findByRole('button', { name: /📅 Week at a glance/ })).toBeInTheDocument()
    expect(fetchWeek).toHaveBeenCalled()
  })
  it('shows each kid’s gold coins, and reloads them after a coin change is added', async () => {
    await renderDashboard()
    const allowanceList = screen.getByRole('list', { name: "Kids' allowances" })
    const miaBlock = within(allowanceList).getByRole('heading', { name: 'Mia' }).closest('li')!
    expect(within(miaBlock).getByText('🪙 12')).toBeInTheDocument()
    expect(within(miaBlock).getByText('Helped with dinner')).toBeInTheDocument()
    expect(fetchKidAllowance).toHaveBeenCalledWith(mia.id)
    expect(fetchKidAllowance).toHaveBeenCalledWith(leo.id)

    await userEvent.click(within(miaBlock).getByRole('button', { name: '➕ Coin change' }))
    const dialog = screen.getByRole('dialog', { name: 'Coin change for Mia' })
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Helped with dinner')
    await userEvent.click(within(dialog).getByRole('button', { name: '🪙 Save coins' }))
    expect(addCoinChange).toHaveBeenCalledWith(mia.id, { kind: 'good', amount: 5, reason: 'Helped with dinner' })
    expect(await screen.findByRole('status')).toHaveTextContent('Coins updated 🪙')
    expect(fetchKidAllowance).toHaveBeenCalledTimes(4)
  })

  /** Taps a notification target, the way the notification centre reports it. */
  const openNotification = (target: string) => act(() => seen.notification!.onOpen!(target))

  it('opens the reward requests a notification points at, expanding the rewards section and flashing the requests', async () => {
    localStorage.setItem('section-open:parent-shop', 'false')
    vi.mocked(fetchRedemptions).mockResolvedValue([redemption({ id: 4, child_name: 'Mia' })])
    await renderDashboard()
    expect(screen.queryByRole('region', { name: /Kids' reward requests/ })).not.toBeInTheDocument()

    openNotification('requests')
    const requests = await screen.findByRole('region', { name: /Kids' reward requests/ })
    expect(screen.getByRole('button', { name: /🎁 Rewards/ })).toHaveAttribute('aria-expanded', 'true')
    await waitFor(() => expect(requests).toHaveClass('mission-flash'))
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
  })

  it('opens the reward ideas a notification points at, and the reward a notification names on the page it is on', async () => {
    localStorage.setItem('section-open:parent-shop', 'false')
    vi.mocked(fetchRewards).mockResolvedValue(Array.from({ length: 6 }, (_, i) => reward({ id: i + 1, name: `Treat ${i + 1}` })))
    vi.mocked(fetchRewardSuggestions).mockResolvedValue([{ id: 11, name: 'Ice cream', emoji: '🍦', cost: 2, child_id: mia.id, child_name: 'Mia', created_at: '2026-01-05T09:00:00Z' }])
    await renderDashboard()

    openNotification('ideas')
    expect(await screen.findByRole('region', { name: /Ideas from kids/ })).toHaveTextContent('Ice cream')
    await waitFor(() => expect(document.getElementById('rewards-ideas')).toHaveClass('mission-flash'))

    openNotification('reward:6')
    await waitFor(() => expect(document.getElementById('reward-6')).toHaveClass('mission-flash'))
    expect(screen.getByRole('navigation', { name: 'Pages' })).toHaveTextContent('Page 2 of 2')
  })

  it('opens the mission ideas, the approvals and the allowance a notification points at', async () => {
    localStorage.setItem('section-open:parent-ideas', 'false')
    localStorage.setItem('section-open:parent-approvals', 'false')
    localStorage.setItem('section-open:parent-allowance', 'false')
    vi.mocked(fetchParentTasks).mockResolvedValue([task({ assignments: [assignment(mia.id, { awaiting_approval: true })] }), recurringTask(), rotatingTask()])
    vi.mocked(fetchSuggestions).mockResolvedValue([{ id: 5, title: 'Wash the car', description: null, child_id: mia.id, child_name: 'Mia', created_at: '2026-01-05T09:00:00Z' }])
    await renderDashboard()
    expect(screen.queryByRole('list', { name: "Kids' allowances" })).not.toBeInTheDocument()

    openNotification('suggestions')
    expect(await screen.findByRole('button', { name: /💡 Ideas from your kids/ })).toHaveAttribute('aria-expanded', 'true')
    await waitFor(() => expect(document.getElementById('parent-ideas')).toHaveClass('mission-flash'))

    openNotification('approvals')
    expect(await screen.findByRole('button', { name: /Waiting for your OK \(/ })).toHaveAttribute('aria-expanded', 'true')

    openNotification('coins')
    expect(await screen.findByRole('list', { name: "Kids' allowances" })).toBeInTheDocument()
    await waitFor(() => expect(document.getElementById('parent-allowance')).toHaveClass('mission-flash'))
  })

  it('shows the money under the rewards, loads it again when the dashboard reloads, and a money notification opens it', async () => {
    localStorage.setItem('section-open:parent-money', 'false')
    await renderDashboard()
    const money = screen.getByRole('button', { name: /💰 Money/ })
    expect(money).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('button', { name: /🎁 Rewards/ }).compareDocumentPosition(money) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByRole('button', { name: /🪙 Allowance/ }).compareDocumentPosition(money) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(fetchKidMoney).not.toHaveBeenCalledWith(leo.id)

    vi.mocked(Element.prototype.scrollIntoView).mockClear()
    openNotification('money')
    expect(await screen.findByText(/Parents owe Mia/)).toBeInTheDocument()
    expect(money).toHaveAttribute('aria-expanded', 'true')
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled())
    expect(screen.getByRole('group', { name: 'Whose money' })).toBeInTheDocument()

    const before = vi.mocked(fetchKidMoney).mock.calls.length
    const calls = vi.mocked(useAutoRefresh).mock.calls
    await act(async () => calls[calls.length - 1][1]())
    await waitFor(() => expect(vi.mocked(fetchKidMoney).mock.calls.length).toBeGreaterThan(before))
  })

  it('opens a mission a notification points at with every status shown, and flashes its card', async () => {
    await renderDashboard()
    await userEvent.click(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: '😕 Missed' }))
    expect(screen.queryByRole('heading', { name: 'Tidy room' })).not.toBeInTheDocument()

    openNotification('task:1')
    const card = (await screen.findByRole('heading', { name: 'Tidy room' })).closest('article')!
    expect(card).toHaveAttribute('id', 'task-1')
    expect(within(screen.getByRole('group', { name: 'Status' })).getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true')
    expect(card).toHaveClass('mission-flash')
  })

  it('ignores a notification it does not know, and a target that is not on the page', async () => {
    await renderDashboard()
    openNotification('something:else')
    openNotification('reward:999')
    expect(document.querySelector('.mission-flash')).toBeNull()
  })

  it('stops flashing the place a notification opened after two seconds', async () => {
    localStorage.setItem('section-open:parent-shop', 'false')
    await renderDashboard()
    vi.useFakeTimers()
    try {
      openNotification('requests')
      act(() => {
        vi.advanceTimersByTime(2100)
      })
      expect(document.querySelector('.mission-flash')).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it('passes the turn on, shows the kid who has it now, and says who it went to', async () => {
    vi.mocked(fetchParentTasks).mockResolvedValue([task(), recurringTask(), rotatingTask()])
    await renderDashboard()
    expect(screen.getByText('🔁 Now: Mia')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '⏭️ Next kid' })).toHaveAttribute('title', 'Pass the turn to the next kid')

    const passed = rotatingTask({ assignments: [assignment(mia.id, { rotation_order: 0, is_active: false }), assignment(leo.id, { rotation_order: 1, is_active: true })] })
    vi.mocked(advanceTask).mockResolvedValueOnce(passed)
    vi.mocked(fetchParentTasks).mockResolvedValue([task(), recurringTask(), passed])
    await userEvent.click(screen.getByRole('button', { name: '⏭️ Next kid' }))
    expect(advanceTask).toHaveBeenCalledWith(3)
    expect(await screen.findByText(/Passed to leo 🔁/)).toBeInTheDocument()
    expect(screen.getByText('🔁 Now: leo')).toBeInTheDocument()
    expect(screen.queryByText('🔁 Now: Mia')).not.toBeInTheDocument()
  })

  it('says the turn was passed on even when nobody is named as up', async () => {
    vi.mocked(advanceTask).mockResolvedValueOnce(rotatingTask({ assignments: [assignment(mia.id, { is_active: false })] }))
    await renderDashboard()
    await userEvent.click(screen.getByRole('button', { name: '⏭️ Next kid' }))
    expect(await screen.findByText(/Passed to the next kid 🔁/)).toBeInTheDocument()
  })

  it('switches the missions between cards and a list, and remembers the choice', async () => {
    await renderDashboard()
    expect(screen.getByRole('button', { name: '🃏 Cards' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('heading', { name: 'Tidy room' }).closest('article')).toHaveClass('card')

    await userEvent.click(screen.getByRole('button', { name: '📋 List' }))
    expect(localStorage.getItem('parent-missions-view')).toBe('list')
    const row = screen.getByRole('heading', { name: 'Tidy room' }).closest('article')!
    expect(row).not.toHaveClass('card')
    expect(within(row).getByRole('button', { name: 'Edit Tidy room' })).toHaveAttribute('title', 'Edit')
    await userEvent.click(within(row).getByRole('button', { name: 'Show history of Tidy room' }))
    expect(fetchTaskLogs).toHaveBeenCalledWith(1)
  })

  it('opens the missions as a list when the parent chose the list before', async () => {
    localStorage.setItem('parent-missions-view', 'list')
    await renderDashboard()
    expect(screen.getByRole('button', { name: '📋 List' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('heading', { name: 'Tidy room' }).closest('article')).not.toHaveClass('card')
  })

  it('lays out the sections in the saved order and hides or minimizes the ones the parent turned off, keeping the greeting fixed', async () => {
    localStorage.setItem('layout:parent', JSON.stringify([{ id: 'parent-week', visible: false, open: true }, { id: 'parent-missions', visible: true, open: false }]))
    render(<ParentDashboard user={parent} onLogout={vi.fn()} />)
    expect(await screen.findByRole('button', { name: /🎯 Missions/ })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: /📅 Week at a glance/ })).not.toBeInTheDocument()
    expect(screen.getByText('Hello, Mom! 🌈')).toBeInTheDocument()
  })

  it('keeps the counters working when the missions section is hidden', async () => {
    localStorage.setItem('layout:parent', JSON.stringify([{ id: 'parent-missions', visible: false, open: true }]))
    render(<ParentDashboard user={parent} onLogout={vi.fn()} />)
    await screen.findByRole('button', { name: /🎁 Rewards/ })
    expect(screen.queryByRole('button', { name: /🎯 Missions/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Done/ }))
    expect(screen.queryByRole('heading', { name: 'Tidy room' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /🎁 Rewards/ })).toBeInTheDocument()
  })

  it('reloads the dashboard when the server reports a change on one of the paths it shows', async () => {
    await renderDashboard()
    const [paths, onChange] = vi.mocked(useAutoRefresh).mock.lastCall!
    expect(paths).toEqual(
      expect.arrayContaining(['/parent/tasks', '/parent/rewards', '/parent/redemptions', '/me/notifications', '/family', '/parent/suggestions', '/parent/reward-suggestions', '/parent/reward-bank']),
    )
    vi.mocked(fetchParentTasks).mockClear()
    await act(async () => onChange())
    expect(fetchParentTasks).toHaveBeenCalledTimes(1)
  })

  it('gives the family panel the user change handler, so a new photo shows at once', async () => {
    const onUserChange = vi.fn()
    render(<ParentDashboard user={parent} onLogout={vi.fn()} onUserChange={onUserChange} />)
    await screen.findByRole('heading', { name: 'Tidy room' })
    expect(seen.family?.onUserChange).toBe(onUserChange)
  })
})
