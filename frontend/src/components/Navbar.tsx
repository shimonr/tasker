import { useEffect, useState } from 'react'
import { fetchHealth } from '../api'
import type { Health, User } from '../types'
import { userName } from '../lib/tasks'

const ROLE_BADGE = { admin: '🛡️ Admin', parent: '🦸 Parent', child: '🌟 Explorer' }
const ENVIRONMENT_LABEL: Record<string, string> = { prod: 'PROD', production: 'PROD', qa: 'QA', dev: 'DEV', development: 'DEV' }

let healthRequest: Promise<Health | null> | undefined

/** One request per page load: every page renders its own Navbar, so they share the answer. A failed request shows nothing. */
function loadHealth() {
  healthRequest ??= Promise.resolve()
    .then(() => fetchHealth())
    .catch(() => null)
  return healthRequest
}

/** PROD is green, QA amber, and anything else (such as DEV) grey. */
function environmentChip(environment: string) {
  const label = ENVIRONMENT_LABEL[environment.toLowerCase()] ?? environment.toUpperCase()
  const colour = label === 'PROD' ? 'bg-leaf-200 text-leaf-600' : label === 'QA' ? 'bg-sunny-300 text-grape-900' : 'bg-gray-200 text-gray-700'
  return { label, colour }
}

function EnvironmentChip({ health }: { health: Health }) {
  const { label, colour } = environmentChip(health.environment)
  return <span className={`chip shrink-0 whitespace-nowrap px-2 py-0.5 text-[10px] ${colour}`}>{`${label} v${health.version}`}</span>
}

interface NavbarProps {
  user: User
  onLogout: () => void
}

export default function Navbar({ user, onLogout }: NavbarProps) {
  const [health, setHealth] = useState<Health | null>(null)

  useEffect(() => {
    loadHealth().then(setHealth)
  }, [])

  return (
    <header className="sticky top-0 z-40 -mx-4 mb-6 border-b-4 border-white/70 bg-white/95 px-4 py-3 backdrop-blur-md sm:mx-0 sm:mt-4 sm:rounded-[28px] sm:border-4 sm:px-6 sm:shadow-chunky">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="animate-wiggle text-3xl sm:text-4xl" aria-hidden="true">
            🎈
          </span>
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <p className="truncate text-[11px] font-bold uppercase leading-tight tracking-[0.12em] text-bubble-500 sm:text-sm sm:tracking-[0.2em]">Family Task Adventure</p>
              {health && <EnvironmentChip health={health} />}
            </div>
            <p className="truncate text-lg font-bold text-grape-900 sm:text-xl">
              {userName(user)} <span className="hidden text-sm font-semibold text-grape-400 sm:inline">· {ROLE_BADGE[user.role]}</span>
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <a href={`${import.meta.env.BASE_URL}account`} className="btn-ghost btn-sm" aria-label="My account" title="My account">
            👤 <span className="hidden sm:inline">Me</span>
          </a>
          <button type="button" onClick={() => window.location.reload()} className="btn-ghost btn-sm" aria-label="Refresh" title="Refresh the page">
            🔄 <span className="hidden sm:inline">Refresh</span>
          </button>
          <button onClick={onLogout} className="btn-ghost btn-sm" aria-label="Log out">
            👋 <span className="hidden sm:inline">Log out</span>
          </button>
        </div>
      </div>
    </header>
  )
}
