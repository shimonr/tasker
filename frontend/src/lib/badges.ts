import type { Badge } from '../types'

const seenKey = (kidId: number) => `badges-seen:${kidId}`

/** The badge keys a kid was last celebrated for. A damaged value counts as none. */
function readSeen(stored: string): Set<string> {
  try {
    return new Set(JSON.parse(stored) as string[])
  } catch {
    return new Set()
  }
}

/**
 * The badges a kid has earned since they were last celebrated, and remembers the current ones.
 * The very first visit (nothing stored yet) remembers the badges and celebrates none, so old kids are not spammed.
 */
export function takeNewBadges(kidId: number, badges: Badge[], storage: Storage = localStorage): Badge[] {
  const earned = badges.filter((badge) => badge.earned)
  const key = seenKey(kidId)
  const stored = storage.getItem(key)
  storage.setItem(key, JSON.stringify(earned.map((badge) => badge.key)))
  if (stored === null) return []
  const seen = readSeen(stored)
  return earned.filter((badge) => !seen.has(badge.key))
}
