import { useState } from 'react'
import Modal from './Modal'

/** Avatar emoji, grouped by theme (about 250 in all). Every picker shows the same set. */
export const AVATAR_GROUPS: { label: string; emojis: string[] }[] = [
  { label: '🐾 Animals', emojis: ['🦊', '🐼', '🐸', '🦁', '🐯', '🐨', '🐙', '🐶', '🐱', '🐵', '🐰', '🐻', '🐧', '🦖', '🐢', '🐬', '🐮', '🐷', '🐭', '🐹', '🐔', '🐥', '🦆', '🦉', '🦋', '🐝', '🐞', '🐠', '🐳', '🦈', '🐘', '🦒'] },
  { label: '⚽ Sports', emojis: ['⚽', '🏀', '🏈', '⚾', '🎾', '🏐', '🏉', '🎱', '🏓', '🏸', '🥊', '🏊', '🚴', '🛹', '🏆', '🥇', '🥋', '🏹', '🎳', '🤾', '🏇', '🏂'] },
  { label: '🚀 Space', emojis: ['🚀', '🛸', '🌍', '🌙', '⭐', '🌟', '💫', '✨', '🌕', '👽', '🌠', '🌌', '🔭', '🪐', '🌑', '🌓', '🌗', '🌚'] },
  { label: '🍕 Food', emojis: ['🍕', '🍔', '🍟', '🌮', '🍩', '🍦', '🍎', '🍌', '🍉', '🍓', '🥕', '🧁', '🍪', '🥞', '🥐', '🍿', '🥨', '🍣', '🍜', '🍝', '🌭', '🥪', '🍗', '🍰', '🎂', '🍭', '🍬', '🍫', '🥑'] },
  { label: '🐉 Fantasy', emojis: ['🦄', '🐉', '🧚', '🧙', '🧜', '🦸', '🦹', '🏰', '👑', '💎', '🔮', '🧝', '🧞', '🧌', '🧛', '🥷', '🦅', '🦕', '🐲', '🧿', '🪄'] },
  { label: '😀 Faces', emojis: ['😀', '😎', '🤓', '🥳', '😺', '😸', '🤠', '🥸', '🤩', '😇', '🤖', '👾', '👻', '🎃', '😴', '😁', '😂', '🙂', '😉', '😋', '😜', '🤪', '🥰', '😍', '🤗', '🤔', '🥹'] },
  { label: '🎁 Treats', emojis: ['🎬', '📺', '🎮', '🛝', '🎁', '🎈', '🎉', '🪀', '🎠', '🎡', '🎢', '🪁', '🧸', '🎲', '🧩', '🎨'] },
  { label: '🎵 Music', emojis: ['🎵', '🎶', '🎤', '🎧', '🎸', '🎹', '🥁', '🎷', '🎺', '🎻', '🪗', '🎼', '📯'] },
  { label: '🚗 Vehicles', emojis: ['🚗', '🚕', '🚙', '🚌', '🚓', '🚑', '🚒', '🚜', '🚲', '🛴', '🚂', '⛵', '🚁', '🛵'] },
  { label: '🌿 Nature', emojis: ['🌳', '🌲', '🌴', '🌵', '🌷', '🌸', '🌹', '🌻', '🌼', '🍀', '🍁', '🍄', '🌱', '🌾', '🌺', '💐', '🌊', '🌋'] },
  { label: '⛅ Weather', emojis: ['🌈', '⛅', '⛄', '⚡', '🔥', '💧', '💦', '🌀', '☔', '🌞', '🌝'] },
  { label: '🏫 School', emojis: ['🏫', '📚', '📖', '🎒', '🧮', '🔬', '🧪', '🎓', '📐', '📝', '🏅'] },
  { label: '💖 Symbols', emojis: ['💖', '💗', '💜', '💙', '💚', '💛', '🧡', '💕', '💝', '💯', '✅', '🎯', '🏁', '💥', '🔑', '💰', '🪙', '🎊'] },
]

export const AVATARS = AVATAR_GROUPS.flatMap((group) => group.emojis)

/** The avatar used when someone does not pick one. */
export const DEFAULT_AVATAR = '🦊'

interface EmojiPickerProps {
  value: string
  onChange: (emoji: string) => void
  label?: string
}

/** Shows the current emoji as one button. Tapping it opens the grouped grid; picking an emoji closes the grid. */
export default function EmojiPicker({ value, onChange, label = 'Avatar' }: EmojiPickerProps) {
  const [open, setOpen] = useState(false)

  const pick = (emoji: string) => {
    onChange(emoji)
    setOpen(false)
  }

  return (
    <div className="flex items-center gap-3">
      <span className="label mb-0">{label}</span>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-label={`${label} ${value}, tap to change`}
        className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border-2 border-grape-100 bg-white text-3xl shadow-chunky transition hover:border-grape-300 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-grape-200"
      >
        <span aria-hidden="true">{value}</span>
      </button>

      {open && (
        <Modal title={`Pick an ${label.toLowerCase()}`} subtitle="Choose your look" onClose={() => setOpen(false)}>
          <div className="max-h-[50vh] space-y-3 overflow-y-auto pr-1">
            {AVATAR_GROUPS.map((set) => (
              <div key={set.label} role="group" aria-label={set.label}>
                <p className="mb-1 text-xs font-bold uppercase tracking-wide text-grape-700">{set.label}</p>
                <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-10">
                  {set.emojis.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      aria-label={emoji}
                      aria-pressed={value === emoji}
                      onClick={() => pick(emoji)}
                      className={`flex h-11 items-center justify-center rounded-2xl text-2xl transition hover:bg-grape-50 ${
                        value === emoji ? 'bg-grape-100 ring-4 ring-grape-300' : ''
                      }`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </div>
  )
}
