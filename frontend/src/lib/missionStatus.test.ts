import { describe, expect, it } from 'vitest'
import { assignment, leo, mia, occurrence, recurringTask, rotatingTask, task } from '../test/fixtures'
import type { Task } from '../types'
import { countMissions, filterMissions, isMissionDone, missionStatuses, openTargetFor } from './missionStatus'
import { fromDateInput, shiftDate, todayInput } from './tasks'

const TODAY = '2026-11-22'
/** A local-noon timestamp on a calendar day, so the day reads back the same in any timezone. */
const at = (day: string, time = '12:00:00') => fromDateInput(day, time)
const statuses = (t: Task) => [...missionStatuses(t, mia.id, TODAY)].sort()

describe('missionStatuses: one-time missions', () => {
  it('is due today, and to do, when its due date is today', () => {
    expect(statuses(task({ due_date: at(TODAY) }))).toEqual(['due_today', 'todo'])
  })

  it('is overdue when its due date has passed and it is not done', () => {
    expect(statuses(task({ due_date: at(shiftDate(TODAY, -2)) }))).toEqual(['overdue', 'todo'])
  })

  it('is only to do when it is due later, or has no due date', () => {
    expect(statuses(task({ due_date: at(shiftDate(TODAY, 3)) }))).toEqual(['todo'])
    expect(statuses(task({ due_date: null }))).toEqual(['todo'])
  })

  it('is working on it when the mission is in progress', () => {
    expect(statuses(task({ status: 'in_progress', due_date: null }))).toEqual(['in_progress'])
  })

  it('is done today only when this kid finished it today', () => {
    const finished = task({ due_date: at(shiftDate(TODAY, -1)), assignments: [assignment(mia.id, { completed: true, completed_at: at(TODAY, '08:00:00') })] })
    expect(statuses(finished)).toEqual(['done_today'])
    const earlier = task({ assignments: [assignment(mia.id, { completed: true, completed_at: at(shiftDate(TODAY, -1)) })] })
    expect(statuses(earlier)).toEqual([])
    const noTime = task({ assignments: [assignment(mia.id, { completed: true, completed_at: null })] })
    expect(statuses(noTime)).toEqual([])
  })

  it('is waiting for a grown-up, and not overdue, when this kid asked for a yes', () => {
    const waiting = task({ due_date: at(shiftDate(TODAY, -2)), assignments: [assignment(mia.id, { awaiting_approval: true })] })
    expect(statuses(waiting)).toEqual(['waiting'])
  })

  it('belongs to no status for a kid who is not on it', () => {
    expect(statuses(task({ assignments: [assignment(leo.id)] }))).toEqual([])
  })
})

describe('missionStatuses: repeating missions', () => {
  it('judges each open occurrence by its own date', () => {
    const daily = recurringTask({
      occurrences: [
        occurrence(3, at(TODAY)),
        occurrence(2, at(shiftDate(TODAY, -1))),
        occurrence(1, at(shiftDate(TODAY, 1))),
      ],
    })
    expect(statuses(daily)).toEqual(['due_today', 'overdue', 'todo'])
  })

  it('is done today when an occurrence was completed today', () => {
    const daily = recurringTask({ occurrences: [occurrence(3, at(TODAY), { status: 'completed', completed_at: at(TODAY, '07:30:00') })] })
    expect(statuses(daily)).toEqual(['done_today'])
  })

  it('does not count an occurrence finished on an earlier day, or with no time, as done today', () => {
    const earlier = recurringTask({ occurrences: [occurrence(3, at(shiftDate(TODAY, -1)), { status: 'completed', completed_at: at(shiftDate(TODAY, -1)) })] })
    expect(statuses(earlier)).toEqual([])
    const noTime = recurringTask({ occurrences: [occurrence(3, at(TODAY), { status: 'completed', completed_at: null })] })
    expect(statuses(noTime)).toEqual([])
  })

  it('is waiting when an occurrence waits for a grown-up, and working on it when in progress', () => {
    expect(statuses(recurringTask({ occurrences: [occurrence(3, at(TODAY), { awaiting_approval: true })] }))).toEqual(['waiting'])
    expect(statuses(recurringTask({ occurrences: [occurrence(3, at(TODAY), { status: 'in_progress' })] }))).toEqual(['due_today', 'in_progress'])
  })

  it('ignores missed occurrences', () => {
    expect(statuses(recurringTask({ occurrences: [occurrence(3, at(shiftDate(TODAY, -4)), { status: 'failed' })] }))).toEqual([])
  })
})

describe('missionStatuses: turn-taking missions', () => {
  it('counts only when it is this kid\'s turn', () => {
    expect(statuses(rotatingTask({ due_date: at(TODAY) }))).toEqual(['due_today', 'todo'])
    expect(missionStatuses(rotatingTask(), leo.id, TODAY)).toEqual(new Set())
    const passed = rotatingTask({ assignments: [assignment(mia.id, { is_active: false, completed: true, completed_at: at(TODAY) })] })
    expect(statuses(passed)).toEqual([])
  })

  it('is waiting for a grown-up or in progress on its own turn', () => {
    expect(statuses(rotatingTask({ assignments: [assignment(mia.id, { awaiting_approval: true })] }))).toEqual(['waiting'])
    expect(statuses(rotatingTask({ status: 'in_progress' }))).toEqual(['in_progress'])
  })

  it('is never done today, even after the kid had a turn', () => {
    const turn = rotatingTask({ assignments: [assignment(mia.id, { completed: true, completed_at: at(TODAY) })] })
    expect(statuses(turn)).toEqual(['todo'])
  })
})

describe('isMissionDone', () => {
  it('is done for one-time and repeating missions the kid finished', () => {
    expect(isMissionDone(task({ assignments: [assignment(mia.id, { completed: true })] }), mia.id)).toBe(true)
    expect(isMissionDone(task({ assignments: [assignment(mia.id)] }), mia.id)).toBe(false)
    expect(isMissionDone(recurringTask(), mia.id)).toBe(false)
    expect(isMissionDone(recurringTask({ occurrences: [occurrence(3, at(TODAY), { status: 'completed' })] }), mia.id)).toBe(true)
  })

  it('is never done for a turn-taking mission', () => {
    expect(isMissionDone(rotatingTask({ assignments: [assignment(mia.id, { completed: true })] }), mia.id)).toBe(false)
  })
})

describe('countMissions and filterMissions', () => {
  const tasks = [
    task({ id: 1, title: 'Due', due_date: at(TODAY) }),
    task({ id: 2, title: 'Late', due_date: at(shiftDate(TODAY, -1)) }),
    recurringTask({ id: 3, title: 'Daily', occurrences: [occurrence(3, at(TODAY), { status: 'completed', completed_at: at(TODAY) })] }),
    task({ id: 4, title: 'Asked', assignments: [assignment(mia.id, { awaiting_approval: true })] }),
    task({ id: 5, title: 'Other kid', assignments: [assignment(leo.id)] }),
  ]

  it('counts each status across the missions', () => {
    expect(countMissions(tasks, mia.id, TODAY)).toEqual({
      due_today: 1,
      overdue: 1,
      todo: 2,
      in_progress: 0,
      waiting: 1,
      done_today: 1,
    })
  })

  it('shows every mission for All, and only the matching ones for a status', () => {
    expect(filterMissions(tasks, mia.id, 'all', TODAY)).toBe(tasks)
    expect(filterMissions(tasks, mia.id, 'due_today', TODAY).map((t) => t.title)).toEqual(['Due'])
    expect(filterMissions(tasks, mia.id, 'overdue', TODAY).map((t) => t.title)).toEqual(['Late'])
    expect(filterMissions(tasks, mia.id, 'waiting', TODAY).map((t) => t.title)).toEqual(['Asked'])
    expect(filterMissions(tasks, mia.id, 'done_today', TODAY).map((t) => t.title)).toEqual(['Daily'])
    expect(filterMissions(tasks, mia.id, 'in_progress', TODAY)).toEqual([])
  })

  it('uses the real current day when no day is given', () => {
    const dueToday = task({ due_date: fromDateInput(todayInput()) })
    expect(countMissions([dueToday], mia.id).due_today).toBe(1)
    expect(filterMissions([task({ due_date: null })], mia.id, 'todo')).toHaveLength(1)
  })
})

describe('openTargetFor', () => {
  it('opens one mission card for a task target', () => {
    expect(openTargetFor('task:42')).toEqual({ kind: 'task', taskId: 42 })
    expect(openTargetFor('task:abc')).toBeNull()
    expect(openTargetFor('task:')).toBeNull()
    expect(openTargetFor('task:1:2')).toBeNull()
  })

  it('opens the gold coins for coins and allowance', () => {
    expect(openTargetFor('coins')).toEqual({ kind: 'section', sectionId: 'kid-gold' })
    expect(openTargetFor('allowance')).toEqual({ kind: 'section', sectionId: 'kid-gold' })
  })

  it('opens the money section for money', () => {
    expect(openTargetFor('money')).toEqual({ kind: 'section', sectionId: 'kid-money' })
  })

  it('opens the rewards for rewards and requests', () => {
    expect(openTargetFor('reward:7')).toEqual({ kind: 'section', sectionId: 'kid-rewards' })
    expect(openTargetFor('reward:')).toBeNull()
    expect(openTargetFor('requests')).toEqual({ kind: 'section', sectionId: 'kid-rewards' })
  })

  it('opens the ideas section for ideas and suggestions, and the missions for approvals', () => {
    expect(openTargetFor('ideas')).toEqual({ kind: 'section', sectionId: 'kid-suggest' })
    expect(openTargetFor('suggestions')).toEqual({ kind: 'section', sectionId: 'kid-suggest' })
    expect(openTargetFor('approvals')).toEqual({ kind: 'section', sectionId: 'kid-missions' })
  })

  it('does nothing for a missing or unknown target', () => {
    expect(openTargetFor(null)).toBeNull()
    expect(openTargetFor('')).toBeNull()
    expect(openTargetFor('nonsense')).toBeNull()
    expect(openTargetFor('constructor')).toBeNull()
    expect(openTargetFor('coins:extra')).toBeNull()
  })
})
