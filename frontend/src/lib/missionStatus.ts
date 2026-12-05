import type { Task } from '../types'
import { currentOccurrence, toDateInput, todayInput } from './tasks'

/** How a kid's mission looks to them today. One mission can have several at once, e.g. due today and to do. */
export type MissionStatus = 'due_today' | 'overdue' | 'todo' | 'in_progress' | 'waiting' | 'done_today'

export type MissionFilter = 'all' | MissionStatus

/** The filter chips and counter buttons, in order. "All" is only a chip. */
export const MISSION_FILTERS: { key: MissionFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'due_today', label: '📅 Due today' },
  { key: 'overdue', label: '⏰ Overdue' },
  { key: 'todo', label: '📌 To do' },
  { key: 'in_progress', label: '🚀 Working on it' },
  { key: 'waiting', label: '⏳ Waiting for a grown-up' },
  { key: 'done_today', label: '✅ Done today' },
]

/** The statuses a kid's mission can have, in filter order (without "All"). */
export const MISSION_STATUSES = MISSION_FILTERS.filter((f): f is { key: MissionStatus; label: string } => f.key !== 'all')

/**
 * The statuses of one mission for one kid, judged on `today` (a yyyy-mm-dd day).
 * - A one-time mission is due on its due date; a turn-taking one only when it is this kid's turn.
 * - A repeating mission is judged on each occurrence: an open one dated today is due today, an earlier open one is overdue.
 * - A turn-taking mission counts only when it is this kid's turn, and is never done.
 * - Waiting means a kid finished it and a grown-up still has to say yes.
 * Empty when the mission is not this kid's to do right now.
 */
export function missionStatuses(task: Task, childId: number, today: string = todayInput()): Set<MissionStatus> {
  const found = new Set<MissionStatus>()
  const classify = (day: string | null | undefined) => {
    if (!day) return
    const date = toDateInput(day)
    if (date === today) found.add('due_today')
    if (date < today) found.add('overdue')
  }

  if (task.task_type === 'recurring') {
    for (const occurrence of task.occurrences) {
      if (occurrence.status === 'completed') {
        if (occurrence.completed_at && toDateInput(occurrence.completed_at) === today) found.add('done_today')
      } else if (occurrence.awaiting_approval) {
        found.add('waiting')
      } else if (occurrence.status === 'pending' || occurrence.status === 'in_progress') {
        found.add(occurrence.status === 'in_progress' ? 'in_progress' : 'todo')
        classify(occurrence.occurrence_date)
      }
    }
    return found
  }

  const mine = task.assignments.find((a) => a.child_id === childId)
  if (!mine) return found
  const turnTaking = task.task_type === 'rotating'
  if (turnTaking && !mine.is_active) return found

  if (!turnTaking && mine.completed) {
    if (mine.completed_at && toDateInput(mine.completed_at) === today) found.add('done_today')
    return found
  }
  if (mine.awaiting_approval) {
    found.add('waiting')
    return found
  }
  found.add(task.status === 'in_progress' ? 'in_progress' : 'todo')
  classify(task.due_date)
  return found
}

/** Whether a kid has finished a mission. A turn-taking mission is never done, even after the kid's turn passed. */
export function isMissionDone(task: Task, childId: number): boolean {
  if (task.task_type === 'rotating') return false
  if (task.task_type === 'recurring') return currentOccurrence(task)?.status === 'completed'
  return Boolean(task.assignments.find((a) => a.child_id === childId)?.completed)
}

/** How many missions match each status, for the counter buttons. */
export function countMissions(tasks: Task[], childId: number, today: string = todayInput()): Record<MissionStatus, number> {
  const counts = Object.fromEntries(MISSION_STATUSES.map(({ key }) => [key, 0])) as Record<MissionStatus, number>
  for (const task of tasks) {
    for (const status of missionStatuses(task, childId, today)) counts[status] += 1
  }
  return counts
}

/** The missions a filter shows. "All" shows every mission. */
export function filterMissions(tasks: Task[], childId: number, filter: MissionFilter, today: string = todayInput()): Task[] {
  if (filter === 'all') return tasks
  return tasks.filter((task) => missionStatuses(task, childId, today).has(filter))
}

/** Where a notification tap takes a kid: one mission card, or one of the dashboard's sections. */
export type OpenTarget = { kind: 'task'; taskId: number } | { kind: 'section'; sectionId: string }

const SECTION_FOR_TARGET = new Map<string, string>([
  ['coins', 'kid-gold'],
  ['allowance', 'kid-gold'],
  ['money', 'kid-money'],
  ['approvals', 'kid-missions'],
  ['requests', 'kid-rewards'],
  ['ideas', 'kid-suggest'],
  ['suggestions', 'kid-suggest'],
])

/** Maps a notification's target to where the kid should go. Unknown or missing targets give null. */
export function openTargetFor(target: string | null): OpenTarget | null {
  if (!target) return null
  const [kind, id] = target.split(/:(.*)/)
  if (kind === 'task') return /^\d+$/.test(id) ? { kind: 'task', taskId: Number(id) } : null
  if (kind === 'reward') return id ? { kind: 'section', sectionId: 'kid-rewards' } : null
  if (id !== undefined) return null
  const sectionId = SECTION_FOR_TARGET.get(kind)
  return sectionId ? { kind: 'section', sectionId } : null
}
