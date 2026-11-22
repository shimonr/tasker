import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { CATALOG, getLayout, resetLayout, saveLayout, type Layout, type LayoutView } from '../lib/layout'
import type { User, UserRole } from '../types'
import Modal from './Modal'
import { useToast } from './Toast'

const VIEW_FOR_ROLE: Record<UserRole, LayoutView> = { parent: 'parent', child: 'kid', admin: 'admin' }

/** The layout with one section moved to `index`; the others keep their order. */
const moveTo = (layout: Layout, id: string, index: number): Layout => {
  const item = layout.find((entry) => entry.id === id)!
  const rest = layout.filter((entry) => entry.id !== id)
  return [...rest.slice(0, index), item, ...rest.slice(index)]
}

interface LayoutEditorProps {
  user: User
  onClose: () => void
}

/**
 * Lets someone pick which sections of their page show, in what order, and whether each one starts open.
 * Drag a section by its title, or use the ▲ and ▼ buttons.
 */
export default function LayoutEditor({ user, onClose }: LayoutEditorProps) {
  const view = VIEW_FOR_ROLE[user.role]
  const [layout, setLayout] = useState<Layout>(() => getLayout(view))
  const [dragging, setDragging] = useState<string | null>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const { toast, notify } = useToast()

  const titleOf = (id: string) => CATALOG[view].find((section) => section.id === id)!.title

  const update = (id: string, change: Partial<Layout[number]>) =>
    setLayout((current) => current.map((item) => (item.id === id ? { ...item, ...change } : item)))

  /** Follows the pointer: the section moves to the slot under it, counting only the other sections. */
  const startDrag = (id: string) => (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(id)
    const follow = (move: PointerEvent) => {
      const others = Array.from(listRef.current!.querySelectorAll<HTMLElement>('[data-section]')).filter((row) => row.dataset.section !== id)
      const index = others.filter((row) => {
        const box = row.getBoundingClientRect()
        return move.clientY > box.top + box.height / 2
      }).length
      setLayout((current) => moveTo(current, id, index))
    }
    const stop = () => {
      setDragging(null)
      window.removeEventListener('pointermove', follow)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
    window.addEventListener('pointermove', follow)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
  }

  const save = () => {
    saveLayout(view, layout)
    notify('Layout saved! 🧩')
  }

  const reset = () => {
    resetLayout(view)
    setLayout(getLayout(view))
    notify('Back to the standard layout ↩️')
  }

  return (
    <>
      {toast}
      <Modal title="🧩 Layout" subtitle="Make it yours" onClose={onClose}>
        <p className="text-grape-700">Drag a section by its title, or use ▲ and ▼. Hide the ones you never use, and pick whether each one starts open.</p>
        <ul ref={listRef} aria-label="Sections in order" className="mt-4 space-y-2">
          {layout.map((item, index) => {
            const title = titleOf(item.id)
            return (
              <li
                key={item.id}
                data-section={item.id}
                className={`rounded-2xl border-2 bg-white p-3 ${dragging === item.id ? 'border-grape-400 shadow-pop' : 'border-grape-100'} ${item.visible ? '' : 'opacity-60'}`}
              >
                <div
                  className="flex cursor-grab touch-none select-none items-center gap-3 active:cursor-grabbing"
                  onPointerDown={startDrag(item.id)}
                  title="Drag to reorder"
                >
                  <span className="text-xl text-grape-400" aria-hidden="true">
                    ⠿
                  </span>
                  <span className="min-w-0 font-bold text-grape-900">{title}</span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={() => setLayout((current) => moveTo(current, item.id, index - 1))}
                    disabled={index === 0}
                    aria-label={`Move ${title} up`}
                    title="Move up"
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={() => setLayout((current) => moveTo(current, item.id, index + 1))}
                    disabled={index === layout.length - 1}
                    aria-label={`Move ${title} down`}
                    title="Move down"
                  >
                    ▼
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={() => update(item.id, { visible: !item.visible })}
                    aria-label={item.visible ? `Hide ${title}` : `Show ${title}`}
                    title={item.visible ? 'Shown. Tap to hide it.' : 'Hidden. Tap to show it.'}
                  >
                    {item.visible ? '👁️' : '🙈'}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost btn-sm"
                    onClick={() => update(item.id, { open: !item.open })}
                    title="Whether this section starts open"
                  >
                    {item.open ? '📂 Open by default' : '📁 Closed by default'}
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-between">
          <button type="button" className="btn-ghost" onClick={reset}>
            ↩️ Reset to standard
          </button>
          <button type="button" className="btn-success" onClick={save}>
            💾 Save layout
          </button>
        </div>
      </Modal>
    </>
  )
}
