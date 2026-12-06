import { CATALOG, getLayout, type LayoutView } from '../lib/layout'
import { revealSection } from '../lib/reveal'

interface SegmentShortcutsProps {
  view: LayoutView
}

/**
 * One small round button per visible segment of the page, in the saved order. A tap opens that segment and scrolls to it.
 * The icon is the emoji that starts the segment's title. The row scrolls sideways when there are too many to fit.
 */
export default function SegmentShortcuts({ view }: SegmentShortcutsProps) {
  const titles = new Map(CATALOG[view].map(({ id, title }) => [id, title]))
  const segments = getLayout(view)
    .filter(({ visible }) => visible)
    .map(({ id }) => {
      const [icon, ...words] = titles.get(id)!.split(' ')
      return { id, icon, label: words.join(' ') }
    })

  return (
    <nav
      aria-label="Jump to a segment"
      className="overflow-x-auto [-ms-overflow-style:none] [mask-image:linear-gradient(to_right,transparent,#000_14px,#000_calc(100%-14px),transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <div className="mx-auto flex w-max items-center gap-1.5 px-4 py-1">
        {segments.map(({ id, icon, label }) => (
          <button
            key={id}
            type="button"
            onClick={() => revealSection(id)}
            title={label}
            aria-label={label}
            className="flex h-9 w-9 shrink-0 select-none items-center justify-center rounded-full bg-grape-50 text-lg transition hover:bg-grape-100 active:scale-95"
          >
            <span aria-hidden="true">{icon}</span>
          </button>
        ))}
      </div>
    </nav>
  )
}
