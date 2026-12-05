import type { NotificationKind } from '../types'

/** The emoji that tells the kinds of notification apart at a glance. */
export const KIND_EMOJI: Record<NotificationKind, string> = {
  mission_assigned: '🎯',
  your_turn: '🔁',
  mission_done: '🏁',
  approval_request: '🙋',
  approved: '✅',
  declined: '❌',
  mission_idea: '💡',
  reward_request: '🎁',
  reward_idea: '🛍️',
  reward_decision: '🎟️',
  money_request: '💰',
  money_decision: '💵',
  coin_change: '🪙',
  allowance_earned: '🏆',
  announcement: '📣',
  reply: '💬',
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** How long ago something happened, in words a child can read: "5 min ago", "3 h ago", and a date after a week. */
export function timeAgo(iso: string, now = Date.now()): string {
  const elapsed = now - new Date(iso).getTime()
  if (elapsed < MINUTE) return 'just now'
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)} min ago`
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)} h ago`
  if (elapsed < 7 * DAY) return `${Math.floor(elapsed / DAY)} d ago`
  return new Date(iso).toLocaleDateString()
}
