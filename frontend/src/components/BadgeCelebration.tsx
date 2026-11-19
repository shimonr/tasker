import type { Badge } from '../types'
import Confetti from './Confetti'
import Modal from './Modal'

const BALLOON_COLOURS = ['#ff4fa0', '#ffd43b', '#4dc0ff', '#6fdc3b', '#a67cff']

interface BadgeCelebrationProps {
  badge: Badge
  onClose: () => void
}

/**
 * A festive pop-up for a badge the kid just earned. Balloons bob and confetti falls, unless the device asks for
 * reduced motion: then the same card is shown still, with no confetti.
 */
export default function BadgeCelebration({ badge, onClose }: BadgeCelebrationProps) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  return (
    <Modal title={`🏅 New badge: ${badge.title}!`} subtitle="Achievement unlocked" onClose={onClose}>
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-b from-sunny-100 via-white to-bubble-50 px-4 py-6 text-center" data-motion={reducedMotion ? 'static' : 'animated'}>
        <div className="flex justify-center gap-3" aria-hidden="true">
          {BALLOON_COLOURS.map((colour, i) => (
            <span
              key={colour}
              className={`h-12 w-10 rounded-full shadow-chunky ${reducedMotion ? '' : 'balloon'}`}
              style={{ backgroundColor: colour, animationDelay: `${i * 0.3}s` }}
            />
          ))}
        </div>
        <span className="mt-3 block text-7xl" aria-hidden="true">
          {badge.emoji}
        </span>
        <p className="mt-2 text-xl font-bold text-grape-900">{badge.title}</p>
        <button type="button" onClick={onClose} className="btn-sunny mt-5">
          Yay! 🎉
        </button>
        {!reducedMotion && <Confetti />}
      </div>
    </Modal>
  )
}
