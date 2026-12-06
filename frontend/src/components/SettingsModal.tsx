import { FormEvent, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { fetchNotificationSettings, resetFamily, saveNotificationSettings } from '../api'
import { celebrationsEnabled, setCelebrationsEnabled } from '../lib/celebrations'
import { refreshSeconds, setRefreshSeconds } from '../lib/autoRefresh'
import type { EmailNotificationSettings, NotificationSettings, User } from '../types'
import FormField from './FormField'
import LayoutEditor from './LayoutEditor'
import Modal from './Modal'
import NotificationToggle from './NotificationToggle'
import { useToast } from './Toast'

type Notify = (text: string, kind?: 'success' | 'error') => void

const EMAIL_OPTIONS: { key: keyof EmailNotificationSettings; label: string }[] = [
  { key: 'mission_done', label: '✅ Mission done by a kid' },
  { key: 'approval_requests', label: '🙋 Approval requests' },
  { key: 'reward_requests', label: '🎁 Reward requests' },
  { key: 'announcements', label: '📣 Announcements' },
  { key: 'allowance', label: '🪙 Allowance goal reached' },
]

/** A parent's email switches. Each one saves as soon as it changes; if the save fails, the switch goes back. */
function EmailSettings({ notify }: { notify: Notify }) {
  const [settings, setSettings] = useState<NotificationSettings | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    fetchNotificationSettings()
      .then(setSettings)
      .catch(() => {
        setLoadFailed(true)
        notify("Couldn't load your email settings. Please try again.", 'error')
      })
  }, [notify])

  const change = async (current: NotificationSettings, key: keyof EmailNotificationSettings, on: boolean) => {
    const previous = current
    const next = { email: { ...current.email, [key]: on } }
    setSettings(next)
    setBusy(true)
    try {
      setSettings(await saveNotificationSettings(next))
      notify('Email settings saved ✉️')
    } catch {
      setSettings(previous)
      notify("Couldn't save that email setting. Please try again.", 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="card border-sunny-200" aria-labelledby="settings-email-heading">
      <h3 id="settings-email-heading" className="text-2xl text-grape-900">
        ✉️ Email notifications
      </h3>
      <p className="mt-1 text-grape-700">Choose which news should also land in your inbox.</p>
      {settings ? (
        <ul className="mt-4 space-y-1">
          {EMAIL_OPTIONS.map(({ key, label }) => (
            <li key={key}>
              <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-2xl px-3 hover:bg-grape-50">
                <input
                  type="checkbox"
                  className="h-5 w-5 shrink-0 accent-grape-600"
                  checked={settings.email[key]}
                  disabled={busy}
                  onChange={(event) => change(settings, key, event.target.checked)}
                />
                <span className="font-semibold text-grape-900">{label}</span>
              </label>
            </li>
          ))}
        </ul>
      ) : (
        !loadFailed && <p className="mt-4 text-grape-700">Loading…</p>
      )}
    </section>
  )
}

/** Celebrations (confetti and pop-ups) on or off on this device. */
function CelebrationsSwitch({ notify }: { notify: Notify }) {
  const [on, setOn] = useState(celebrationsEnabled)

  const change = (next: boolean) => {
    setCelebrationsEnabled(next)
    setOn(next)
    notify(next ? 'Celebrations are on! 🎉' : 'Celebrations are off.')
  }

  return (
    <section className="card border-bubble-200">
      <label className="flex cursor-pointer items-center justify-between gap-4">
        <span className="min-w-0">
          <span className="block text-2xl text-grape-900">🎉 Celebrations</span>
          <span className="mt-1 block text-grape-700">Confetti and badge pop-ups when something great happens.</span>
        </span>
        <input type="checkbox" role="switch" className="h-6 w-11 shrink-0 accent-grape-600" checked={on} onChange={(event) => change(event.target.checked)} />
      </label>
    </section>
  )
}

/** Shows every section again: CollapsibleSection remembers which ones were minimized. */
function LayoutReset() {
  const openEverySection = () => {
    Object.keys(localStorage)
      .filter((key) => key.startsWith('section-open:'))
      .forEach((key) => localStorage.removeItem(key))
    window.location.reload()
  }

  return (
    <section className="card">
      <h3 className="text-2xl text-grape-900">📂 Sections</h3>
      <p className="mt-1 text-grape-700">Sections you minimized stay minimized. Open them all again here.</p>
      <button type="button" className="btn-ghost btn-sm mt-3" onClick={openEverySection}>
        📂 Open every section again
      </button>
    </section>
  )
}

const UPDATE_OPTIONS = [
  { seconds: 0, label: 'Off' },
  { seconds: 30, label: 'Every 30 seconds' },
  { seconds: 60, label: 'Every minute' },
  { seconds: 120, label: 'Every 2 minutes' },
  { seconds: 300, label: 'Every 5 minutes' },
]

/** How often the page quietly checks for changes. It only refreshes when something has changed. */
function UpdateChecks({ notify }: { notify: Notify }) {
  const [seconds, setSeconds] = useState(refreshSeconds)

  const change = (next: number) => {
    setRefreshSeconds(next)
    setSeconds(next)
    notify(next === 0 ? 'Update checks are off.' : 'Update checks saved 🔄')
  }

  return (
    <section className="card border-ocean-200">
      <label htmlFor="update-checks" className="block text-2xl text-grape-900">
        🔄 Check for updates
      </label>
      <p className="mt-1 text-grape-700">The app only refreshes when something has changed.</p>
      <select id="update-checks" className="input mt-3" value={seconds} onChange={(event) => change(Number(event.target.value))}>
        {UPDATE_OPTIONS.map((option) => (
          <option key={option.seconds} value={option.seconds}>
            {option.label}
          </option>
        ))}
      </select>
    </section>
  )
}

/** Opens the layout editor: which sections show, their order, and whether each one starts open. */
function LayoutCard({ onOpen }: { onOpen: () => void }) {
  return (
    <section className="card border-sunny-200">
      <h3 className="text-2xl text-grape-900">🧩 Your layout</h3>
      <p className="mt-1 text-grape-700">Choose which sections show, their order, and whether each one starts open.</p>
      <button type="button" className="btn-sunny btn-sm mt-3" onClick={onOpen}>
        🧩 Layout
      </button>
    </section>
  )
}

const WIPE_WARNING = 'This deletes every task, reward, request, coin, notification and announcement for this family. Your family’s people stay: parents, kids, their emails, pictures and passwords.'

/** Says why the reset was refused in words a family understands. */
const resetFailure = (error: Error & { status?: number }) => {
  if (error.status === 403 && error.message === 'Wrong password.') return "That password isn't right. Please try again."
  if (error.status === 429) return 'Too many tries. Please wait a few minutes and try again.'
  return error.message
}

/** The family owner only: clears the family's activity but keeps its people. It only runs once the family name is typed out exactly and the password is filled in. */
function StartFromScratch({ familyName, notify, onClose }: { familyName: string; notify: Notify; onClose: () => void }) {
  const [typed, setTyped] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const matches = familyName !== '' && typed === familyName && password !== ''

  const wipe = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!matches) return
    setBusy(true)
    try {
      await resetFamily(typed, password)
      notify('Everything is cleared. Let’s start fresh! 🧨')
      window.location.reload()
    } catch (error) {
      notify(resetFailure(error as Error), 'error')
      setBusy(false)
    }
  }

  return (
    <Modal title="Start from scratch?" subtitle="This can’t be undone" onClose={onClose}>
      <form className="space-y-4" onSubmit={wipe} aria-label="Start from scratch">
        <p className="text-grape-700">{WIPE_WARNING}</p>
        <FormField id="wipe-confirm" label={`Type ${familyName} to confirm`} autoComplete="off" value={typed} onChange={(event) => setTyped(event.target.value)} />
        <FormField
          id="wipe-password"
          label="Your password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Keep everything
          </button>
          <button type="submit" className="btn-danger" disabled={!matches || busy}>
            {busy ? '🧨 Deleting…' : '🧨 Delete everything'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

interface SettingsModalProps {
  user: User
  onClose: () => void
}

/**
 * The ⚙️ Settings dialog. It is drawn on the page body, not in the top bar: the bar blurs its background,
 * and that would trap a fixed-position dialog inside it.
 */
export default function SettingsModal({ user, onClose }: SettingsModalProps) {
  const { toast, notify } = useToast()
  const [starting, setStarting] = useState(false)
  const [layoutOpen, setLayoutOpen] = useState(false)

  return createPortal(
    <>
      {toast}
      <Modal title="Settings" subtitle="Make it just right" onClose={onClose}>
        <div className="space-y-4">
          <NotificationToggle onNotify={notify} />
          {user.role === 'parent' && <EmailSettings notify={notify} />}
          <CelebrationsSwitch notify={notify} />
          <UpdateChecks notify={notify} />
          <LayoutCard onOpen={() => setLayoutOpen(true)} />
          <LayoutReset />
          {user.role === 'parent' && user.is_family_owner && (
            <section className="card border-rose-400 bg-rose-50" aria-labelledby="start-over-heading">
              <h3 id="start-over-heading" className="text-2xl text-rose-700">
                🧨 Start from scratch
              </h3>
              <p className="mt-1 text-grape-900">{WIPE_WARNING}</p>
              <button type="button" className="btn-danger mt-4" onClick={() => setStarting(true)}>
                🧨 Start from scratch
              </button>
            </section>
          )}
        </div>
      </Modal>
      {starting && <StartFromScratch familyName={user.family_name ?? ''} notify={notify} onClose={() => setStarting(false)} />}
      {layoutOpen && <LayoutEditor user={user} onClose={() => setLayoutOpen(false)} />}
    </>,
    document.body,
  )
}
