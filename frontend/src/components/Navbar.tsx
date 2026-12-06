import { useEffect, useRef, useState } from 'react'
import type { User } from '../types'
import type { LayoutView } from '../lib/layout'
import { userName } from '../lib/tasks'
import EnvironmentChip from './EnvironmentChip'
import HelpModal from './HelpModal'
import SegmentShortcuts from './SegmentShortcuts'
import SettingsModal from './SettingsModal'

const ROLE_BADGE = { admin: '🛡️ Admin', parent: '🦸 Parent', child: '🌟 Explorer' }

/** Compact 40px icon buttons on phones. The text label joins the icon from lg up, where there is room. */
const ICON_BUTTON = 'btn-ghost btn-sm h-10 w-10 shrink-0 px-0'
const BAR_BUTTON = `${ICON_BUTTON} lg:w-auto lg:px-4`
const MENU_ITEM = 'flex min-h-[44px] w-full items-center gap-2 rounded-2xl px-3 text-left font-bold text-grape-900 hover:bg-grape-50'

interface NavbarProps {
  user: User
  onLogout: () => void
  /** Adds a second row of round buttons that jump to the segments of that page. No row when it is not given. */
  shortcutsFor?: LayoutView
}

export default function Navbar({ user, onLogout, shortcutsFor }: NavbarProps) {
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)
  const moreRef = useRef<HTMLButtonElement>(null)

  // The ⋯ menu closes on a click or tap anywhere else, and on Escape (focus goes back to its button).
  useEffect(() => {
    if (!menuOpen) return
    const onPointer = (event: MouseEvent) => {
      if (!menuRef.current!.contains(event.target as Node)) setMenuOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setMenuOpen(false)
      moreRef.current!.focus()
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  return (
    <header className="sticky top-0 z-40 -mx-4 mb-6 border-b-4 border-white/70 bg-white/95 px-3 py-3 backdrop-blur-md sm:mx-0 sm:mt-4 sm:rounded-[28px] sm:border-4 sm:px-6 sm:shadow-chunky">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          {user.family_photo ? (
            <img src={user.family_photo} alt="Family photo" className="h-8 w-8 shrink-0 rounded-full object-cover shadow-chunky sm:h-10 sm:w-10" />
          ) : (
            <span className="hidden animate-wiggle text-3xl sm:inline sm:text-4xl" aria-hidden="true">
              🎈
            </span>
          )}
          <div className="min-w-0">
            <p className="hidden truncate text-sm font-bold uppercase leading-tight tracking-[0.2em] text-bubble-500 sm:block">Family Task Adventure</p>
            <p className="truncate text-lg font-bold text-grape-900 sm:text-xl">
              {userName(user)} <span className="hidden text-sm font-semibold text-grape-400 sm:inline">· {ROLE_BADGE[user.role]}</span>
            </p>
            <div className="mt-0.5">
              <EnvironmentChip />
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          <a href={`${import.meta.env.BASE_URL}summary`} className={BAR_BUTTON} aria-label="Summary" title="Summary">
            <span aria-hidden="true">📊</span> <span className="hidden lg:inline">Summary</span>
          </a>
          <button type="button" onClick={() => setHelpOpen(true)} className={BAR_BUTTON} aria-label="Help" title="Help">
            <span aria-hidden="true">ℹ️</span> <span className="hidden lg:inline">Help</span>
          </button>
          <button type="button" onClick={() => setSettingsOpen(true)} className={BAR_BUTTON} aria-label="Settings" title="Settings">
            <span aria-hidden="true">⚙️</span> <span className="hidden lg:inline">Settings</span>
          </button>
          <button type="button" onClick={() => window.location.reload()} className={BAR_BUTTON} aria-label="Refresh" title="Refresh the page">
            <span aria-hidden="true">🔄</span> <span className="hidden lg:inline">Refresh</span>
          </button>
          <div ref={menuRef} className="relative">
            <button
              ref={moreRef}
              type="button"
              onClick={() => setMenuOpen(!menuOpen)}
              className={ICON_BUTTON}
              aria-label="More"
              title="More"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              <span aria-hidden="true">⋯</span>
            </button>
            {menuOpen && (
              <div role="menu" aria-label="More" className="absolute right-0 top-full z-50 mt-2 w-48 rounded-3xl border-4 border-white bg-white p-1.5 shadow-pop">
                <a role="menuitem" href={`${import.meta.env.BASE_URL}account`} className={MENU_ITEM} onClick={() => setMenuOpen(false)}>
                  <span aria-hidden="true">👤</span> My account
                </a>
                <button
                  type="button"
                  role="menuitem"
                  className={MENU_ITEM}
                  onClick={() => {
                    setMenuOpen(false)
                    onLogout()
                  }}
                >
                  <span aria-hidden="true">👋</span> Log out
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
      {shortcutsFor && (
        <div className="-mx-3 mt-2 sm:mx-0">
          <SegmentShortcuts view={shortcutsFor} />
        </div>
      )}
      {helpOpen && <HelpModal user={user} onClose={() => setHelpOpen(false)} />}
      {settingsOpen && <SettingsModal user={user} onClose={() => setSettingsOpen(false)} />}
    </header>
  )
}
