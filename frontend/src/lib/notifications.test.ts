import { KIND_EMOJI, timeAgo } from './notifications'

describe('timeAgo', () => {
  const now = Date.parse('2026-11-21T12:00:00Z')
  const ago = (ms: number) => new Date(now - ms).toISOString()

  it('speaks in minutes, hours and days while it is recent', () => {
    expect(timeAgo(ago(20_000), now)).toBe('just now')
    expect(timeAgo(ago(5 * 60_000), now)).toBe('5 min ago')
    expect(timeAgo(ago(3 * 60 * 60_000), now)).toBe('3 h ago')
    expect(timeAgo(ago(2 * 24 * 60 * 60_000), now)).toBe('2 d ago')
  })

  it('shows the date once it is a week old', () => {
    const iso = ago(8 * 24 * 60 * 60_000)
    expect(timeAgo(iso, now)).toBe(new Date(iso).toLocaleDateString())
  })

  it('does not go negative when the clocks disagree a little', () => {
    expect(timeAgo(ago(-5 * 60_000), now)).toBe('just now')
  })
})

describe('KIND_EMOJI', () => {
  it('gives every kind its own emoji', () => {
    expect(KIND_EMOJI.mission_assigned).toBe('🎯')
    expect(KIND_EMOJI.your_turn).toBe('🔁')
    expect(KIND_EMOJI.approval_request).toBe('🙋')
    expect(KIND_EMOJI.approved).toBe('✅')
    expect(KIND_EMOJI.declined).toBe('❌')
    expect(KIND_EMOJI.money_request).toBe('💰')
    expect(KIND_EMOJI.money_decision).toBe('💵')
    expect(KIND_EMOJI.announcement).toBe('📣')
    expect(KIND_EMOJI.reply).toBe('💬')
    expect(new Set(Object.values(KIND_EMOJI)).size).toBe(Object.keys(KIND_EMOJI).length)
  })
})
