import type { Assignment, Occurrence, Recurrence, StatusLog, Task, TaskStatus, TaskType, User, UserRole } from '../types'

const DAY_MS = 86400000

export const STATUS: Record<TaskStatus, { label: string; emoji: string; className: string }> = {
  pending: { label: 'To do', emoji: '⏳', className: 'bg-sunny-100 text-sunny-500 ring-sunny-200' },
  in_progress: { label: 'Working on it', emoji: '🚀', className: 'bg-ocean-100 text-ocean-600 ring-ocean-200' },
  failed: { label: 'Missed', emoji: '😕', className: 'bg-rose-100 text-rose-600 ring-rose-200' },
  completed: { label: 'Done!', emoji: '🎉', className: 'bg-leaf-100 text-leaf-600 ring-leaf-200' },
}

export const STATUSES = Object.keys(STATUS) as TaskStatus[]

export const TASK_TYPE: Record<TaskType, { label: string; emoji: string; border: string; chip: string }> = {
  adhoc: { label: 'One-time', emoji: '🎯', border: 'border-bubble-200', chip: 'bg-bubble-100 text-bubble-600' },
  recurring: { label: 'Repeats', emoji: '🔁', border: 'border-ocean-200', chip: 'bg-ocean-100 text-ocean-600' },
  rotating: { label: 'Taking turns', emoji: '🔄', border: 'border-grape-200', chip: 'bg-grape-100 text-grape-700' },
}

export const RECURRENCE: Record<Recurrence, { label: string; current: string; section: string; emoji: string }> = {
  daily: { label: 'Every day', current: 'Today', section: 'Daily chores', emoji: '☀️' },
  weekly: { label: 'Every week', current: 'This week', section: 'Weekly chores', emoji: '📅' },
  monthly: { label: 'Every month', current: 'This month', section: 'Monthly chores', emoji: '🗓️' },
  yearly: { label: 'Every year', current: 'This year', section: 'Yearly chores', emoji: '🎂' },
}

export const PRIORITY: Record<string, { emoji: string; stars: number }> = {
  Low: { emoji: '🌱', stars: 1 },
  Medium: { emoji: '🌟', stars: 2 },
  High: { emoji: '🔥', stars: 3 },
}

const SECTIONS: { key: string; title: string; emoji: string; matches: (task: Task) => boolean }[] = [
  { key: 'adhoc', title: 'One-time missions', emoji: '🎯', matches: (t) => t.task_type === 'adhoc' },
  ...(Object.keys(RECURRENCE) as Recurrence[]).map((recurrence) => ({
    key: recurrence,
    title: RECURRENCE[recurrence].section,
    emoji: RECURRENCE[recurrence].emoji,
    matches: (t: Task) => t.task_type === 'recurring' && t.recurrence === recurrence,
  })),
  { key: 'rotating', title: 'Taking turns', emoji: '🔄', matches: (t) => t.task_type === 'rotating' },
]

/** Group tasks into display sections, leaving out empty ones. */
export const groupTasks = (tasks: Task[]) =>
  SECTIONS.map(({ matches, ...section }) => ({ ...section, tasks: tasks.filter(matches) })).filter((s) => s.tasks.length > 0)

/** The backend returns occurrences newest first; the first one is the current period. */
export const currentOccurrence = (task: Task): Occurrence | undefined => task.occurrences[0]

/** On a turn-taking mission: the kid who has the turn now, and the kid after them in rotation order, which is who the next pass hands it to. */
export const turnsFor = (task: Task): { now?: Assignment; next?: Assignment } => {
  const order = [...task.assignments].sort((a, b) => (a.rotation_order ?? 0) - (b.rotation_order ?? 0))
  const now = order.find((a) => a.is_active)
  if (!now) return {}
  const next = order.length > 1 ? order[(order.indexOf(now) + 1) % order.length] : undefined
  return { now, next }
}

/** One line of a mission's history, e.g. "✅ Done by Ann". A missing kid leaves the name out. */
export const historyLine = ({ kind, child_name: who }: Pick<StatusLog, 'kind' | 'child_name'>): string => {
  switch (kind) {
    case 'created':
      return '🆕 Created'
    case 'edited':
      return '✏️ Edited'
    case 'reset':
      return '♻️ Reset'
    case 'completed':
      return who ? `✅ Done by ${who}` : '✅ Done'
    case 'approval_requested':
      return who ? `🙋 Asked for approval · ${who}` : '🙋 Asked for approval'
    case 'approved':
      return who ? `👍 Approved · ${who}` : '👍 Approved'
    case 'declined':
      return who ? `👎 Not this time · ${who}` : '👎 Not this time'
    case 'turn_passed':
      return who ? `🔁 Turn passed to ${who}` : '🔁 Turn passed'
  }
}

export const userName = (user: Pick<User, 'full_name' | 'username' | 'email'>) => user.full_name || user.username || user.email || ''

/** Says that a kid's email is optional. Names the parent when it is known, otherwise speaks of "a parent". */
export const kidEmailHint = (parentName?: string) =>
  `Optional. Without an email, ${parentName ? `${parentName}'s` : "a parent's"} email gets the account welcome and no mission emails are sent.`

export const nameFor = (userId: number, users: User[]) => {
  const user = users.find((u) => u.id === userId)
  return user ? userName(user) : `Kid #${userId}`
}

export const homeFor = (role: UserRole) => `/${role}`

export const formatDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

const pad = (n: number) => String(n).padStart(2, '0')

/** ISO timestamp -> local yyyy-mm-dd for <input type="date">. */
export const toDateInput = (iso: string) => {
  const d = new Date(iso)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/** yyyy-mm-dd -> ISO timestamp at a local time (noon by default, so the calendar day survives any timezone). */
export const fromDateInput = (value: string, time = '12:00:00') => new Date(`${value}T${time}`).toISOString()

const KID_EMOJI = ['🦊', '🐼', '🐸', '🦁', '🐯', '🐨', '🐙', '🦄']

export const kidEmoji = (id: number) => KID_EMOJI[id % KID_EMOJI.length]

export const DEFAULT_COLOR = '#ff4fa0'

/** The emoji a person chose for themselves, or a stable default. */
export const avatarFor = (user: Pick<User, 'id' | 'avatar'>) => user.avatar || kidEmoji(user.id)

export const todayInput = () => toDateInput(new Date().toISOString())

/** Shifts a yyyy-mm-dd calendar date by whole days (calendar maths in UTC, so no timezone drift). */
export const shiftDate = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)

/** Formats a calendar day (yyyy-mm-dd, or the UTC day of an ISO timestamp) without shifting it into the viewer's timezone. */
export const dayLabel = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date.slice(0, 10)}T12:00:00Z`).toLocaleDateString(undefined, { ...options, timeZone: 'UTC' })

/** A friendly nudge on a child's card when a one-time task is due today, tomorrow or already late. */
export const dueHint = (due: string, today = todayInput()): { tone: 'overdue' | 'soon'; text: string } | null => {
  const days = Math.round((Date.parse(`${toDateInput(due)}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS)
  if (days < 0) return { tone: 'overdue', text: '😬 Overdue! Let’s get it done.' }
  if (days === 0) return { tone: 'soon', text: '⏰ Due today!' }
  if (days === 1) return { tone: 'soon', text: '⏰ Due tomorrow' }
  return null
}

interface PendingBase {
  key: string
  who: string
  title: string
}

export type PendingApproval =
  | (PendingBase & { kind: 'task'; taskId: number; childId: number })
  | (PendingBase & { kind: 'occurrence'; occurrenceId: number; date: string })

/** Completions that a child finished and a parent still has to approve or reject. */
export const pendingApprovals = (tasks: Task[], kids: User[]): PendingApproval[] =>
  tasks.flatMap((task): PendingApproval[] =>
    task.task_type === 'recurring'
      ? task.occurrences
          .filter((o) => o.awaiting_approval)
          .map((o) => ({
            kind: 'occurrence',
            key: `occurrence-${o.id}`,
            who: o.completed_by ? nameFor(o.completed_by, kids) : 'A kid',
            title: task.title,
            occurrenceId: o.id,
            date: o.occurrence_date,
          }))
      : task.assignments
          .filter((a) => a.awaiting_approval)
          .map((a) => ({
            kind: 'task',
            key: `task-${task.id}-${a.child_id}`,
            who: nameFor(a.child_id, kids),
            title: task.title,
            taskId: task.id,
            childId: a.child_id,
          })),
  )

/**
 * A kid's own status on a mission. "waiting" is a job a kid finished that a grown-up still has to approve.
 * "turn" is a kid on a turn-taking mission who is not up right now.
 */
export type TicketStatus = TaskStatus | 'waiting' | 'turn'

export const TICKET_STATUS: Record<TicketStatus, { label: string; emoji: string; className: string }> = {
  pending: { label: 'To do', emoji: '📌', className: STATUS.pending.className },
  in_progress: { label: 'Working on it', emoji: '🚀', className: STATUS.in_progress.className },
  waiting: { label: 'Waiting for your OK', emoji: '⏳', className: 'bg-sunny-100 text-sunny-500 ring-sunny-200' },
  turn: { label: 'Waiting for their turn', emoji: '⏸️', className: 'bg-grape-50 text-grape-700 ring-grape-200' },
  completed: { label: 'Done', emoji: '✅', className: STATUS.completed.className },
  failed: { label: 'Missed', emoji: '😕', className: STATUS.failed.className },
}

/** The order of the status filter buttons. */
export const TICKET_STATUSES: TicketStatus[] = ['pending', 'in_progress', 'waiting', 'completed', 'failed']

export interface Ticket {
  key: string
  /** Null for a finished job whose kid is no longer on the mission. */
  childId: number | null
  who: string
  status: TicketStatus
  /** Set on a waiting ticket: the same item the Approvals list shows for it. */
  approval?: PendingApproval
}

/** One ticket per kid on a mission, each with that kid's own status. A repeat has one shared occurrence per day, so its tickets follow that day. */
export const ticketsFor = (task: Task, kids: User[]): Ticket[] => {
  if (task.task_type !== 'recurring') {
    // A turn-taking mission is never done: a kid who had a turn is just waiting for the next round, so it shows no done state.
    const rotating = task.task_type === 'rotating'
    const missionStatus: TaskStatus = rotating && task.status === 'completed' ? 'pending' : task.status
    return task.assignments.map((a): Ticket => {
      const who = nameFor(a.child_id, kids)
      const key = `task-${task.id}-${a.child_id}`
      // A finished kid is done; a kid who asked for a yes waits; a kid who is not up waits for their turn; otherwise the mission's own status applies to them.
      if (a.completed && !rotating) return { key, childId: a.child_id, who, status: 'completed' }
      if (a.awaiting_approval) {
        return { key, childId: a.child_id, who, status: 'waiting', approval: { kind: 'task', key, who, title: task.title, taskId: task.id, childId: a.child_id } }
      }
      if (rotating && !a.is_active) return { key, childId: a.child_id, who, status: 'turn' }
      return { key, childId: a.child_id, who, status: missionStatus }
    })
  }

  const current = currentOccurrence(task)
  if (!current) {
    return task.assignments.map((a): Ticket => ({ key: `task-${task.id}-${a.child_id}`, childId: a.child_id, who: nameFor(a.child_id, kids), status: 'pending' }))
  }

  // A repeat has one occurrence a day, so its tickets follow that day. Someone waiting who is not one of the mission's kids (or nobody recorded) still gets a ticket.
  const kidIds: (number | null)[] = task.assignments.map((a) => a.child_id)
  const finishedBy = current.completed_by ?? null
  if (current.awaiting_approval && !kidIds.includes(finishedBy)) kidIds.push(finishedBy)
  return kidIds.map((childId): Ticket => {
    const who = childId === null ? 'A kid' : nameFor(childId, kids)
    const key = `occurrence-${current.id}-${childId ?? 'someone'}`
    if (current.awaiting_approval && childId === finishedBy) {
      return { key, childId, who, status: 'waiting', approval: { kind: 'occurrence', key, who, title: task.title, occurrenceId: current.id, date: current.occurrence_date } }
    }
    // A finished repeat belongs to the kid who finished it, or to nobody on the mission (a grown-up ticked it off).
    if (current.status === 'completed') {
      const mine = childId === finishedBy || !kidIds.includes(finishedBy)
      return { key, childId, who, status: mine ? 'completed' : 'pending' }
    }
    return { key, childId, who, status: current.status }
  })
}
