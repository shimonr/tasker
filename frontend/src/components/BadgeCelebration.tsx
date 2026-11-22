import { useEffect, useRef, type CSSProperties } from 'react'
import type { Badge } from '../types'
import { celebrationsEnabled } from '../lib/celebrations'
import Modal from './Modal'

const COLOURS = ['#ff4fa0', '#ffd43b', '#4dc0ff', '#6fdc3b', '#a67cff', '#ff922b']

/** Confetti shot up from both top corners, then falls. It is decoration only. */
function CornerConfetti() {
  return (
    <div aria-hidden="true" data-testid="corner-confetti" className="pointer-events-none fixed inset-0 z-[70] overflow-hidden">
      {Array.from({ length: 48 }, (_, i) => {
        const fromLeft = i % 2 === 0
        const spread = 120 + ((i * 53) % 260)
        return (
          <span
            key={i}
            className="celebrate-burst absolute top-0 block h-3 w-2 rounded-sm"
            style={
              {
                [fromLeft ? 'left' : 'right']: '-4px',
                backgroundColor: COLOURS[i % COLOURS.length],
                animationDelay: `${(i % 8) * 50}ms`,
                '--x': `${fromLeft ? spread : -spread}px`,
                '--y': `${60 + ((i * 29) % 30)}vh`,
                '--r': `${(i * 97) % 720}deg`,
              } as CSSProperties
            }
          />
        )
      })}
    </div>
  )
}

const BALLOON_COLOURS = ['#ff4fa0', '#ffd43b', '#4dc0ff', '#6fdc3b', '#a67cff']

/** Balloons float up from the bottom of the card, swaying as they go. They sit behind the text. */
function RisingBalloons() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {BALLOON_COLOURS.map((colour, i) => (
        <span key={colour} className="celebrate-rise absolute bottom-0 block" style={{ left: `${8 + i * 20}%`, animationDelay: `${i * 0.5}s` }}>
          <span className="celebrate-sway block h-14 w-11 rounded-full shadow-chunky" style={{ backgroundColor: colour, animationDelay: `${i * 0.3}s` }} />
        </span>
      ))}
    </div>
  )
}

/** Six sparkles on a ring around the emoji, twinkling in turn. */
function Sparkles() {
  return (
    <>
      {Array.from({ length: 6 }, (_, i) => {
        const angle = (i / 6) * Math.PI * 2
        return (
          <span
            key={i}
            aria-hidden="true"
            className="celebrate-twinkle absolute text-2xl"
            style={{ left: `${50 + 46 * Math.cos(angle)}%`, top: `${50 + 46 * Math.sin(angle)}%`, animationDelay: `${i * 0.25}s` }}
          >
            ✨
          </span>
        )
      })}
    </>
  )
}

interface CelebrationProps {
  /** The pop-up's heading, e.g. "🏅 New badge: On a roll!" or "Allowance unlocked! 🪙". */
  title: string
  subtitle: string
  /** The big bouncing emoji: a badge's emoji, 🪙 for the allowance, 🏆 for a trophy. */
  emoji: string
  /** The line under the emoji, e.g. the badge's name or the coin goal reached. */
  caption: string
  onClose: () => void
}

/**
 * A festive pop-up: confetti from both top corners, balloons floating up, sparkles around a bouncing emoji.
 * On a device that asks for reduced motion it is the same card, still. When celebrations are switched off on this device,
 * nothing is shown and the pop-up closes at once, so whatever queued it moves on.
 */
export function Celebration({ title, subtitle, emoji, caption, onClose }: CelebrationProps) {
  const enabled = celebrationsEnabled()
  const closed = useRef(false)

  useEffect(() => {
    // The ref keeps React's double-run effects (development Strict Mode) from closing it twice.
    if (enabled || closed.current) return
    closed.current = true
    onClose()
  }, [enabled, onClose])

  if (!enabled) return null

  const animated = !window.matchMedia('(prefers-reduced-motion: reduce)').matches

  return (
    <Modal title={title} subtitle={subtitle} onClose={onClose}>
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-b from-sunny-100 via-white to-bubble-50 px-4 py-6 text-center" data-motion={animated ? 'animated' : 'static'}>
        {animated && <RisingBalloons />}
        <div className="relative">
          <div className="relative mx-auto flex h-32 w-32 items-center justify-center">
            {animated && <Sparkles />}
            <span className={`inline-block text-7xl ${animated ? 'animate-bounce' : ''}`} aria-hidden="true">
              {emoji}
            </span>
          </div>
          <p className="mt-2 text-xl font-bold text-grape-900">{caption}</p>
          <button type="button" onClick={onClose} className="btn-sunny mt-5">
            Yay! 🎉
          </button>
        </div>
        {animated && <CornerConfetti />}
      </div>
    </Modal>
  )
}

interface BadgeCelebrationProps {
  badge: Badge
  onClose: () => void
}

/** The pop-up for a badge the kid just earned. */
export default function BadgeCelebration({ badge, onClose }: BadgeCelebrationProps) {
  return <Celebration title={`🏅 New badge: ${badge.title}!`} subtitle="Achievement unlocked" emoji={badge.emoji} caption={badge.title} onClose={onClose} />
}
