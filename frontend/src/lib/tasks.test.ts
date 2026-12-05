import {
  avatarFor,
  currentOccurrence,
  dayLabel,
  dueHint,
  formatDate,
  fromDateInput,
  groupTasks,
  historyLine,
  homeFor,
  kidEmailHint,
  kidEmoji,
  nameFor,
  pendingApprovals,
  shiftDate,
  ticketsFor,
  toDateInput,
  todayInput,
  turnsFor,
  userName,
  type Ticket,
} from './tasks'
import { assignment, leo, mia, occurrence, parent, recurringTask, rotatingTask, task } from '../test/fixtures'

describe('task helpers', () => {
  it('groups tasks into ordered, non-empty sections', () => {
    const weekly = recurringTask({ id: 5, recurrence: 'weekly' })
    const groups = groupTasks([rotatingTask(), weekly, task(), recurringTask()])
    expect(groups.map((g) => [g.title, g.tasks.map((t) => t.id)])).toEqual([
      ['One-time missions', [1]],
      ['Daily chores', [2]],
      ['Weekly chores', [5]],
      ['Taking turns', [3]],
    ])
    expect(groupTasks([])).toEqual([])
  })

  it('names users with sensible fallbacks', () => {
    expect(userName(mia)).toBe('Mia')
    expect(userName(leo)).toBe('leo')
    expect(userName({ email: 'x@example.com' })).toBe('x@example.com')
    expect(userName({ full_name: null, username: null, email: null })).toBe('')
    expect(nameFor(leo.id, [mia, leo])).toBe('leo')
    expect(nameFor(42, [mia])).toBe('Kid #42')
  })

  it('explains that a kid email is optional, naming the parent when known', () => {
    expect(kidEmailHint('Mom')).toBe("Optional. Without an email, Mom's email gets the account welcome and no mission emails are sent.")
    expect(kidEmailHint()).toBe("Optional. Without an email, a parent's email gets the account welcome and no mission emails are sent.")
  })

  it('round-trips date inputs through local noon so the day never shifts', () => {
    const iso = fromDateInput('2026-03-09')
    expect(new Date(iso).getHours()).toBe(12)
    expect(toDateInput(iso)).toBe('2026-03-09')
    expect(new Date(fromDateInput('2026-03-09', '00:00:00')).getHours()).toBe(0)
    expect(todayInput()).toBe(toDateInput(new Date().toISOString()))
  })

  it('has small display helpers', () => {
    expect(homeFor('child')).toBe('/child')
    expect(kidEmoji(2)).toBe(kidEmoji(10))
    expect(formatDate('2026-03-09T12:00:00Z')).toMatch(/2026/)
    expect(currentOccurrence(recurringTask())?.id).toBe(21)
    expect(currentOccurrence(task())).toBeUndefined()
  })
})

describe('family helpers', () => {
  it('uses the avatar a person picked, or a stable default', () => {
    expect(avatarFor({ id: 2, avatar: '🦄' })).toBe('🦄')
    expect(avatarFor({ id: 2, avatar: null })).toBe(kidEmoji(2))
  })

  it('shifts calendar dates across months and years', () => {
    expect(shiftDate('2026-01-31', 1)).toBe('2026-02-01')
    expect(shiftDate('2026-01-01', -7)).toBe('2025-12-25')
    expect(shiftDate('2026-11-16', 7)).toBe('2026-11-23')
  })

  it('labels calendar dates without timezone drift', () => {
    expect(dayLabel('2026-11-16', { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' })).toMatch(/Nov 16/)
    expect(dayLabel('2026-11-16', { month: 'short', day: 'numeric' })).toMatch(/Nov 16/)
    expect(dayLabel('2026-01-03T00:00:00Z', { month: 'short', day: 'numeric' })).toMatch(/Jan 3/)
  })

  it('hints at overdue, due-today and due-tomorrow one-time tasks only', () => {
    expect(dueHint('2026-03-09T12:00:00Z', '2026-03-10')).toEqual({ tone: 'overdue', text: '😬 Overdue! Let’s get it done.' })
    expect(dueHint(fromDateInput('2026-03-10'), '2026-03-10')).toEqual({ tone: 'soon', text: '⏰ Due today!' })
    expect(dueHint(fromDateInput('2026-03-11'), '2026-03-10')).toEqual({ tone: 'soon', text: '⏰ Due tomorrow' })
    expect(dueHint(fromDateInput('2026-03-12'), '2026-03-10')).toBeNull()
    expect(dueHint(fromDateInput(todayInput()))?.tone).toBe('soon')
  })

  it('lists completions waiting for a grown-up, per assignment or per repeat', () => {
    const waiting = task({ id: 4, title: 'Feed fish', assignments: [assignment(mia.id, { awaiting_approval: true }), assignment(leo.id)] })
    const daily = recurringTask({
      id: 5,
      title: 'Brush teeth',
      occurrences: [
        occurrence(50, '2026-01-03T00:00:00Z', { awaiting_approval: true, completed_by: leo.id }),
        occurrence(49, '2026-01-02T00:00:00Z', { awaiting_approval: true, completed_by: null }),
        occurrence(48, '2026-01-01T00:00:00Z'),
      ],
    })
    expect(pendingApprovals([task(), waiting, daily], [mia, leo])).toEqual([
      { key: 'task-4-2', who: 'Mia', title: 'Feed fish', kind: 'task', taskId: 4, childId: mia.id },
      { key: 'occurrence-50', who: 'leo', title: 'Brush teeth', kind: 'occurrence', occurrenceId: 50, date: '2026-01-03T00:00:00Z' },
      { key: 'occurrence-49', who: 'A kid', title: 'Brush teeth', kind: 'occurrence', occurrenceId: 49, date: '2026-01-02T00:00:00Z' },
    ])
    expect(pendingApprovals([task()], [mia])).toEqual([])
  })
})

describe('ticketsFor', () => {
  const kids = [mia, leo]
  const statuses = (tickets: Ticket[]) => tickets.map((t) => [t.who, t.status])
  const DAY = '2026-01-03T00:00:00Z'

  it('gives a one-time or taking-turns mission one ticket per kid, with that kid’s own status', () => {
    const shared = task({ status: 'in_progress', assignments: [assignment(mia.id, { completed: true }), assignment(leo.id, { awaiting_approval: true })] })
    const [miaTicket, leoTicket] = ticketsFor(shared, kids)
    expect(statuses([miaTicket, leoTicket])).toEqual([
      ['Mia', 'completed'],
      ['leo', 'waiting'],
    ])
    expect(leoTicket.approval).toEqual({ kind: 'task', key: 'task-1-3', who: 'leo', title: 'Tidy room', taskId: 1, childId: leo.id })
    expect(miaTicket.approval).toBeUndefined()
  })

  it('gives a kid who has not finished the mission’s own status, and a mission a grown-up finished is done for everyone on it', () => {
    expect(statuses(ticketsFor(task({ status: 'pending', assignments: [assignment(mia.id), assignment(leo.id)] }), kids))).toEqual([
      ['Mia', 'pending'],
      ['leo', 'pending'],
    ])
    expect(statuses(ticketsFor(task({ status: 'completed', assignments: [assignment(mia.id)] }), kids))).toEqual([['Mia', 'completed']])
  })

  it('has no tickets for a mission with nobody on it', () => {
    expect(ticketsFor(task({ assignments: [] }), kids)).toEqual([])
  })

  it('never gives a taking-turns mission a done ticket: a kid who is not up waits for their turn, and a finished mission reads as to do', () => {
    const turns = rotatingTask({
      status: 'completed',
      assignments: [assignment(mia.id, { completed: true, is_active: false }), assignment(leo.id, { is_active: true })],
    })
    expect(statuses(ticketsFor(turns, kids))).toEqual([
      ['Mia', 'turn'],
      ['leo', 'pending'],
    ])
    const inProgress = rotatingTask({ status: 'in_progress', assignments: [assignment(mia.id, { completed: true, is_active: false }), assignment(leo.id)] })
    expect(statuses(ticketsFor(inProgress, kids))).toEqual([
      ['Mia', 'turn'],
      ['leo', 'in_progress'],
    ])
    const waiting = rotatingTask({ assignments: [assignment(leo.id, { awaiting_approval: true })] })
    expect(statuses(ticketsFor(waiting, kids))).toEqual([['leo', 'waiting']])
  })

  it('gives each kid on a repeat a ticket for today, and only the kid who asked a waiting one', () => {
    const repeat = recurringTask({
      assignments: [assignment(mia.id), assignment(leo.id)],
      occurrences: [occurrence(21, DAY, { awaiting_approval: true, completed_by: mia.id }), occurrence(20, '2026-01-02T00:00:00Z', { status: 'completed' })],
    })
    const [miaTicket, leoTicket] = ticketsFor(repeat, kids)
    expect(statuses([miaTicket, leoTicket])).toEqual([
      ['Mia', 'waiting'],
      ['leo', 'pending'],
    ])
    expect(miaTicket.approval).toEqual({ kind: 'occurrence', key: 'occurrence-21-2', who: 'Mia', title: 'Brush teeth', occurrenceId: 21, date: DAY })
  })

  it('shows a finished repeat as done for the kid who finished it, and to do for the others', () => {
    const repeat = recurringTask({ assignments: [assignment(mia.id), assignment(leo.id)], occurrences: [occurrence(21, DAY, { status: 'completed', completed_by: leo.id })] })
    expect(statuses(ticketsFor(repeat, kids))).toEqual([
      ['Mia', 'pending'],
      ['leo', 'completed'],
    ])
  })

  it('counts a repeat a grown-up finished, or one nobody recorded, as done for everyone on it', () => {
    const byParent = recurringTask({ assignments: [assignment(mia.id), assignment(leo.id)], occurrences: [occurrence(21, DAY, { status: 'completed', completed_by: parent.id })] })
    expect(statuses(ticketsFor(byParent, kids))).toEqual([
      ['Mia', 'completed'],
      ['leo', 'completed'],
    ])
    const unrecorded = recurringTask({ assignments: [assignment(mia.id)], occurrences: [occurrence(21, DAY, { status: 'completed' })] })
    expect(statuses(ticketsFor(unrecorded, kids))).toEqual([['Mia', 'completed']])
  })

  it('keeps a waiting job visible when its kid has left the mission, or nobody recorded it', () => {
    const left = recurringTask({ assignments: [assignment(mia.id)], occurrences: [occurrence(21, DAY, { awaiting_approval: true, completed_by: leo.id })] })
    expect(statuses(ticketsFor(left, kids))).toEqual([
      ['Mia', 'pending'],
      ['leo', 'waiting'],
    ])
    const anonymous = recurringTask({ assignments: [assignment(mia.id)], occurrences: [occurrence(21, DAY, { awaiting_approval: true })] })
    expect(statuses(ticketsFor(anonymous, kids))).toEqual([
      ['Mia', 'pending'],
      ['A kid', 'waiting'],
    ])
  })

  it('shows a repeat that has not started, or has a status set, to each kid', () => {
    expect(statuses(ticketsFor(recurringTask({ occurrences: [], assignments: [assignment(mia.id), assignment(leo.id)] }), kids))).toEqual([
      ['Mia', 'pending'],
      ['leo', 'pending'],
    ])
    expect(statuses(ticketsFor(recurringTask({ assignments: [assignment(mia.id)], occurrences: [occurrence(21, DAY, { status: 'failed' })] }), kids))).toEqual([
      ['Mia', 'failed'],
    ])
  })
})

describe('turnsFor', () => {
  it('names the kid with the turn now and the kid after them in rotation order', () => {
    const { now, next } = turnsFor(rotatingTask())
    expect(now?.child_id).toBe(mia.id)
    expect(next?.child_id).toBe(leo.id)
  })

  it('follows rotation order, not the order the kids came in, and wraps back to the start', () => {
    const turns = turnsFor(
      rotatingTask({
        assignments: [
          assignment(leo.id, { rotation_order: 1, is_active: false, completed: true }),
          assignment(4, { rotation_order: 2, is_active: true }),
          assignment(mia.id, { rotation_order: 0, is_active: false }),
        ],
      }),
    )
    expect(turns.now?.child_id).toBe(4)
    expect(turns.next?.child_id).toBe(mia.id)
  })

  it('names the next kid even when the others already had their turn this round, the same kid the next pass hands to', () => {
    const turns = turnsFor(
      rotatingTask({
        assignments: [assignment(mia.id, { rotation_order: 0, completed: true, is_active: false }), assignment(leo.id, { rotation_order: 1, is_active: true, completed: false })],
      }),
    )
    expect(turns.next?.child_id).toBe(mia.id)
  })

  it('has no next kid for a single kid, and no turn when nobody is up', () => {
    expect(turnsFor(rotatingTask({ assignments: [assignment(mia.id, { is_active: true })] }))).toEqual({ now: expect.objectContaining({ child_id: mia.id }) })
    expect(turnsFor(rotatingTask({ assignments: [assignment(mia.id, { is_active: false }), assignment(leo.id, { is_active: false })] }))).toEqual({})
  })
})

describe('historyLine', () => {
  it('names the kid for each kind that is about someone, and leaves the name out when there is none', () => {
    expect(historyLine({ kind: 'completed', child_name: 'Ann' })).toBe('✅ Done by Ann')
    expect(historyLine({ kind: 'completed', child_name: null })).toBe('✅ Done')
    expect(historyLine({ kind: 'approval_requested', child_name: 'Ben' })).toBe('🙋 Asked for approval · Ben')
    expect(historyLine({ kind: 'approval_requested', child_name: null })).toBe('🙋 Asked for approval')
    expect(historyLine({ kind: 'approved', child_name: 'Ann' })).toBe('👍 Approved · Ann')
    expect(historyLine({ kind: 'approved', child_name: null })).toBe('👍 Approved')
    expect(historyLine({ kind: 'declined', child_name: 'Ann' })).toBe('👎 Not this time · Ann')
    expect(historyLine({ kind: 'declined', child_name: null })).toBe('👎 Not this time')
    expect(historyLine({ kind: 'turn_passed', child_name: 'Ben' })).toBe('🔁 Turn moved from Ben')
    expect(historyLine({ kind: 'turn_passed', child_name: null })).toBe('🔁 Turn moved')
  })

  it('has a fixed line for changes that are not about a kid', () => {
    expect(historyLine({ kind: 'created', child_name: null })).toBe('🆕 Created')
    expect(historyLine({ kind: 'edited', child_name: null })).toBe('✏️ Edited')
    expect(historyLine({ kind: 'reset', child_name: null })).toBe('♻️ Reset')
  })
})
