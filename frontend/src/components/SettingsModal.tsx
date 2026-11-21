import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { fetchNotificationSettings, saveNotificationSettings } from '../api'
import { celebrationsEnabled, setCelebrationsEnabled } from '../lib/celebrations'
import type { EmailNotificationSettings, NotificationSettings, User } from '../types'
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

  return createPortal(
    <>
      {toast}
      <Modal title="Settings" subtitle="Make it just right" onClose={onClose}>
        <div className="space-y-4">
          <NotificationToggle onNotify={notify} />
          {user.role === 'parent' && <EmailSettings notify={notify} />}
          <CelebrationsSwitch notify={notify} />
          <LayoutReset />
        </div>
      </Modal>
    </>,
    document.body,
  )
}
