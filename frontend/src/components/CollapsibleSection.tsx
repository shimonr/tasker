import { useEffect, useRef, useState, type ReactNode } from 'react'
import { REVEAL_EVENT } from '../lib/reveal'

interface CollapsibleSectionProps {
  /** Remembers whether this section is open, per section, in this browser. */
  id: string
  title: ReactNode
  children: ReactNode
  className?: string
  /** Set to a new non-zero number to open the section, e.g. so a card inside it can be shown. */
  reveal?: number
  /** Whether it starts open when nothing is stored for it yet. Defaults to open. */
  defaultOpen?: boolean
}

/** A card whose body can be minimized. Tap the title row to open or close it. */
export default function CollapsibleSection({ id, title, children, className = 'card', reveal, defaultOpen = true }: CollapsibleSectionProps) {
  const storageKey = `section-open:${id}`
  const [open, setOpen] = useState(() => {
    const stored = localStorage.getItem(storageKey)
    return stored === null ? defaultOpen : stored !== 'false'
  })

  const sectionRef = useRef<HTMLElement>(null)
  /** Changes on every reveal event, so the flash restarts; null when the section is not flashing. */
  const [flash, setFlash] = useState<number | null>(null)

  useEffect(() => {
    const onReveal = (event: Event) => {
      if ((event as CustomEvent<string>).detail !== id) return
      setOpen(true)
      localStorage.setItem(storageKey, 'true')
      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      sectionRef.current!.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' })
      setFlash((n) => (n ?? 0) + 1)
    }
    window.addEventListener(REVEAL_EVENT, onReveal)
    return () => window.removeEventListener(REVEAL_EVENT, onReveal)
  }, [id, storageKey])

  useEffect(() => {
    if (flash === null) return
    const timer = setTimeout(() => setFlash(null), 2000)
    return () => clearTimeout(timer)
  }, [flash])

  useEffect(() => {
    if (!reveal) return
    setOpen(true)
    localStorage.setItem(storageKey, 'true')
  }, [reveal, storageKey])

  const toggle = () => {
    setOpen(!open)
    localStorage.setItem(storageKey, String(!open))
  }

  return (
    <section id={id} ref={sectionRef} className={`${className} scroll-mt-40${flash === null ? '' : ' mission-flash'}`}>
      <button type="button" aria-expanded={open} onClick={toggle} className="flex w-full items-center justify-between gap-3 text-left">
        <span className="text-2xl text-grape-900">{title}</span>
        <span className="chip shrink-0 bg-grape-50 text-grape-700">{open ? '➖ Minimize' : '➕ Show'}</span>
      </button>
      {open && <div className="mt-4">{children}</div>}
    </section>
  )
}
