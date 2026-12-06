import { describe, expect, it } from 'vitest'
import { helpFor } from './help'
import type { UserRole } from '../types'

const ROLES: UserRole[] = ['parent', 'child', 'admin']

describe('help content', () => {
  it.each(ROLES)('has real, complete topics for %s', (role) => {
    const guide = helpFor(role)
    expect(guide.title.trim()).not.toBe('')
    expect(guide.subtitle.trim()).not.toBe('')
    expect(guide.topics.length).toBeGreaterThan(0)
    const ids = guide.topics.map((topic) => topic.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const topic of guide.topics) {
      expect(topic.id).toMatch(/^[a-z-]+$/)
      expect(topic.emoji.trim()).not.toBe('')
      expect(topic.heading.trim()).not.toBe('')
      expect(topic.paragraphs.length + topic.bullets.length).toBeGreaterThan(0)
      for (const line of [...topic.paragraphs, ...topic.bullets]) expect(line.trim()).not.toBe('')
    }
  })

  it('gives parents and kids the full tour and admins a short one', () => {
    expect(helpFor('parent').topics.length).toBeGreaterThanOrEqual(10)
    expect(helpFor('child').topics.length).toBeGreaterThanOrEqual(8)
    expect(helpFor('admin').topics.length).toBeLessThanOrEqual(3)
  })

  it('covers the parent topics the app promises', () => {
    const headings = helpFor('parent').topics.map((topic) => topic.heading)
    for (const wanted of ['Quick start', 'Missions', 'Approvals', 'Stars and rewards', 'Gold coins and allowance', 'Money', 'Notifications', 'Family', 'Week at a glance', 'Summary', 'Settings', 'Top bar shortcuts']) {
      expect(headings).toContain(wanted)
    }
  })

  it('speaks to kids as “you”', () => {
    const text = helpFor('child')
      .topics.flatMap((topic) => [...topic.paragraphs, ...topic.bullets])
      .join(' ')
    expect(text).toMatch(/\byou\b/i)
  })
})
