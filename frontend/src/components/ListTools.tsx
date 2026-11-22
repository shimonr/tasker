import { useEffect, useState } from 'react'

/** How many rows a list shows before it needs another page. */
export const PAGE_SIZE = 5

/** Classes for a list that may grow: it keeps its own height and scrolls inside the card. */
export const SCROLL_WINDOW = 'max-h-[32rem] overflow-y-auto pr-1'

/** One page of a list. The page number is clamped to the pages there are, so a shorter list never shows an empty page. */
export function pageItems<T>(items: T[], page: number, size = PAGE_SIZE) {
  const pageCount = Math.max(1, Math.ceil(items.length / size))
  const current = Math.min(Math.max(1, page), pageCount)
  return { items: items.slice((current - 1) * size, current * size), page: current, pageCount }
}

interface PagerProps {
  page: number
  pageCount: number
  onPageChange: (page: number) => void
}

/** Previous and next buttons with the page count. Renders nothing when everything fits on one page. */
export function Pager({ page, pageCount, onPageChange }: PagerProps) {
  if (pageCount <= 1) return null
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-2">
      <button type="button" className="btn-ghost btn-sm" disabled={page <= 1} title="Previous page" onClick={() => onPageChange(page - 1)}>
        ◀ Previous
      </button>
      <span className="text-sm font-semibold text-grape-700">
        Page {page} of {pageCount}
      </span>
      <button type="button" className="btn-ghost btn-sm" disabled={page >= pageCount} title="Next page" onClick={() => onPageChange(page + 1)}>
        Next ▶
      </button>
    </nav>
  )
}

interface ChoiceSelectProps<T extends string> {
  label: string
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
}

function ChoiceSelect<T extends string>({ label, value, options, onChange }: ChoiceSelectProps<T>) {
  return (
    <label className="flex items-center gap-2 text-sm font-bold text-grape-700">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as T)} className="input w-auto py-1.5 text-sm">
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

/** A drop-down that orders a list. */
export function SortSelect<T extends string>({ label = 'Sort by', ...props }: Omit<ChoiceSelectProps<T>, 'label'> & { label?: string }) {
  return <ChoiceSelect label={label} {...props} />
}

/** A drop-down that narrows a list to one kind of row. */
export function FilterSelect<T extends string>(props: ChoiceSelectProps<T>) {
  return <ChoiceSelect {...props} />
}

/** A request to scroll to the element with this id and flash it. `n` changes on every request. */
export interface Focus {
  anchor: string
  n: number
}

/**
 * Scrolls to the focused element and returns its id for two seconds, so the caller can flash it.
 * Returns null when nothing is flashing. The scroll waits a tick, so an element the same render just showed is in the DOM.
 */
export function useFocusFlash(focus: Focus | null | undefined): string | null {
  const [flashing, setFlashing] = useState<string | null>(null)

  useEffect(() => {
    if (!focus) return
    const timer = setTimeout(() => document.getElementById(focus.anchor)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0)
    setFlashing(focus.anchor)
    return () => clearTimeout(timer)
  }, [focus])

  useEffect(() => {
    if (!flashing) return
    const timer = setTimeout(() => setFlashing(null), 2000)
    return () => clearTimeout(timer)
  }, [flashing])

  return flashing
}
