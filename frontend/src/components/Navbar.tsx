import { useState } from 'react'
import type { User } from '../types'
import { userName } from '../lib/tasks'
import EnvironmentChip from './EnvironmentChip'
import SettingsModal from './SettingsModal'

const ROLE_BADGE = { admin: '🛡️ Admin', parent: '🦸 Parent', child: '🌟 Explorer' }

interface NavbarProps {
  user: User
  onLogout: () => void
}

export default function Navbar({ user, onLogout }: NavbarProps) {
  const [settingsOpen, setSettingsOpen] = useState(false)

  return (
    <header className="sticky top-0 z-40 -mx-4 mb-6 border-b-4 border-white/70 bg-white/95 px-4 py-3 backdrop-blur-md sm:mx-0 sm:mt-4 sm:rounded-[28px] sm:border-4 sm:px-6 sm:shadow-chunky">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {user.family_photo ? (
            <img src={user.family_photo} alt="Family photo" className="h-10 w-10 shrink-0 rounded-full object-cover shadow-chunky" />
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
        <div className="flex shrink-0 items-center gap-2">
          <a href={`${import.meta.env.BASE_URL}account`} className="btn-ghost btn-sm" aria-label="My account" title="My account">
            👤 <span className="hidden sm:inline">Me</span>
          </a>
          <button type="button" onClick={() => setSettingsOpen(true)} className="btn-ghost btn-sm" aria-label="Settings" title="Settings">
            ⚙️ <span className="hidden sm:inline">Settings</span>
          </button>
          <button type="button" onClick={() => window.location.reload()} className="btn-ghost btn-sm" aria-label="Refresh" title="Refresh the page">
            🔄 <span className="hidden sm:inline">Refresh</span>
          </button>
          <button onClick={onLogout} className="btn-ghost btn-sm" aria-label="Log out">
            👋 <span className="hidden sm:inline">Log out</span>
          </button>
        </div>
      </div>
      {settingsOpen && <SettingsModal user={user} onClose={() => setSettingsOpen(false)} />}
    </header>
  )
}
