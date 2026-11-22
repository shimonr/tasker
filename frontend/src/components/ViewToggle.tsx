export type ViewMode = 'cards' | 'list'

interface ViewToggleProps {
  value: ViewMode
  onChange: (value: ViewMode) => void
}

const VIEWS: { value: ViewMode; label: string }[] = [
  { value: 'cards', label: '🃏 Cards' },
  { value: 'list', label: '📋 List' },
]

/** A segmented switch between the card and the list view of the same items. The chosen view is pressed. */
export default function ViewToggle({ value, onChange }: ViewToggleProps) {
  return (
    <div role="group" aria-label="View" className="inline-flex rounded-full bg-grape-50 p-1 shadow-chunky">
      {VIEWS.map((view) => (
        <button
          key={view.value}
          type="button"
          aria-pressed={value === view.value}
          title={`Show as ${view.label.slice(3).toLowerCase()}`}
          onClick={() => onChange(view.value)}
          className={`rounded-full px-4 py-1.5 text-sm font-bold transition ${value === view.value ? 'bg-grape-500 text-white shadow-chunky' : 'text-grape-700 hover:bg-white'}`}
        >
          {view.label}
        </button>
      ))}
    </div>
  )
}
