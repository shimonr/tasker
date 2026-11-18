import { useId } from 'react'

/** Avatar emoji, grouped by theme. Every picker shows the same set. */
export const AVATAR_GROUPS: { label: string; emojis: string[] }[] = [
  { label: '🐾 Animals', emojis: ['🦊', '🐼', '🐸', '🦁', '🐯', '🐨', '🐙', '🐶', '🐱', '🐵', '🐰', '🐻', '🐧', '🦖', '🐢', '🐬'] },
  { label: '⚽ Sports', emojis: ['⚽', '🏀', '🏈', '⚾', '🎾', '🏐', '🏉', '🎱', '🏓', '🏸', '🥊', '🏊', '🚴', '🛹'] },
  { label: '🚀 Space', emojis: ['🚀', '🛸', '🌍', '🌙', '⭐', '🌟', '💫', '✨', '🌕', '👽', '🌠', '🌌', '🔭', '🪐'] },
  { label: '🍕 Food', emojis: ['🍕', '🍔', '🍟', '🌮', '🍩', '🍦', '🍎', '🍌', '🍉', '🍓', '🥕', '🧁', '🍪', '🥞'] },
  { label: '🐉 Fantasy', emojis: ['🦄', '🐉', '🧚', '🧙', '🧜', '🦸', '🦹', '🏰', '👑', '💎', '🔮', '🧝', '🧞', '🧌'] },
  { label: '😀 Faces', emojis: ['😀', '😎', '🤓', '🥳', '😺', '😸', '🤠', '🥸', '🤩', '😇', '🤖', '👾', '👻', '🎃'] },
]

export const AVATARS = AVATAR_GROUPS.flatMap((group) => group.emojis)

/** The avatar used when someone does not pick one. */
export const DEFAULT_AVATAR = '🦊'

interface EmojiPickerProps {
  value: string
  onChange: (emoji: string) => void
}

/** Pick one avatar emoji from grouped grids of tiles. */
export default function EmojiPicker({ value, onChange }: EmojiPickerProps) {
  const group = useId()
  return (
    <fieldset>
      <legend className="label">Avatar</legend>
      <div className="max-h-72 space-y-3 overflow-y-auto rounded-2xl bg-grape-50/60 p-3">
        {AVATAR_GROUPS.map((set) => (
          <div key={set.label} role="group" aria-label={set.label}>
            <p className="mb-1 text-xs font-bold uppercase tracking-wide text-grape-700">{set.label}</p>
            <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-10">
              {set.emojis.map((emoji) => (
                <label key={emoji} className="choice !px-0 text-2xl">
                  <input type="radio" name={group} value={emoji} className="sr-only" checked={value === emoji} onChange={() => onChange(emoji)} />
                  {emoji}
                </label>
              ))}
            </div>
          </div>
        ))}
      </div>
    </fieldset>
  )
}
