import { FormEvent, KeyboardEvent, useCallback, useEffect, useState } from 'react'
import {
  archiveNotification,
  dismissNotification,
  fetchNotifications,
  notificationAction,
  replyToNotification,
  restoreNotification,
  sendAnnouncement,
} from '../api'
import type { ApiError } from '../api'
import { KIND_EMOJI, timeAgo } from '../lib/notifications'
import type { AnnouncementInput, Notification, NotificationAction, User } from '../types'
import AnnouncementForm from './AnnouncementForm'
import CollapsibleSection from './CollapsibleSection'
import { useToast } from './Toast'

const REPLY_MAX = 500

/** What each action button says. A parent confirms a money request instead of approving it. */
const actionLabel = (action: NotificationAction, item: Notification) =>
  action === 'approve' ? (item.kind === 'money_request' ? '✅ Confirm' : '✅ Approve') : action === 'decline' ? '✖️ Decline' : '🎁 Fulfill'

const ACTION_BUTTON: Record<NotificationAction, string> = { approve: 'btn-success', decline: 'btn-danger', fulfill: 'btn-pink' }

/** The toast after an action went through. */
const actionDone = (action: NotificationAction, item: Notification) =>
  action === 'approve' ? (item.kind === 'money_request' ? 'Confirmed 💰' : 'Approved ✅') : action === 'decline' ? 'Declined' : 'Handed over 🎁'

interface NotificationItemProps {
  item: Notification
  archived: boolean
  /** Opens what the item is about. Only called for items with a target. */
  onOpen?: (target: string) => void
  /** Resolves true when the reply went out, which closes the reply box. */
  onReply: (message: string) => Promise<boolean>
  /** Approves, declines or fulfils what the item is about. */
  onAction: (action: NotificationAction) => Promise<unknown>
  onArchive: () => void
  onRestore: () => void
  onDismiss: () => void
}

/** One inbox item: its kind, what it says, who and when, and what the reader can do with it. */
function NotificationItem({ item, archived, onOpen, onReply, onAction, onArchive, onRestore, onDismiss }: NotificationItemProps) {
  const [acting, setActing] = useState(false)
  const [replying, setReplying] = useState(false)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const target = item.target
  // Tapping the text opens the item's target. The buttons sit outside this block, so they never open it.
  const openItem = target && onOpen ? () => onOpen(target) : undefined

  const openFromKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return
    event.preventDefault()
    openItem?.()
  }

  const cancelReply = () => {
    setReplying(false)
    setDraft('')
  }

  const act = async (action: NotificationAction) => {
    setActing(true)
    await onAction(action)
    setActing(false)
  }

  const sendReply = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSending(true)
    const sent = await onReply(draft.trim())
    setSending(false)
    if (sent) cancelReply()
  }

  return (
    <li className="rounded-3xl border-2 border-grape-100 bg-white p-4">
      <div
        className={`flex items-start gap-3 ${openItem ? 'cursor-pointer rounded-2xl focus-visible:ring-4 focus-visible:ring-grape-200' : ''}`}
        role={openItem ? 'button' : undefined}
        tabIndex={openItem ? 0 : undefined}
        onClick={openItem}
        onKeyDown={openFromKeyboard}
      >
        <span className="text-3xl" aria-hidden="true">
          {KIND_EMOJI[item.kind]}
        </span>
        <div className="min-w-0 flex-1">
          <p className="break-words font-bold text-grape-900">{item.title}</p>
          {item.quote && (
            <blockquote className="mt-1 break-words rounded-2xl border-l-4 border-bubble-200 bg-bubble-50 px-3 py-2 text-sm text-grape-700">
              <span className="font-semibold">↪️ You said:</span> {item.quote}
            </blockquote>
          )}
          <p className="mt-1 whitespace-pre-line break-words text-grape-700">{item.body}</p>
          <p className="mt-1 text-sm font-semibold text-grape-400">
            {item.from_name && <>{item.from_name} · </>}
            <time dateTime={item.created_at}>{timeAgo(item.created_at)}</time>
          </p>
        </div>
      </div>

      {!archived && item.actions.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label={`Actions for ${item.title}`}>
          {item.actions.map((action) => (
            <button key={action} type="button" className={`${ACTION_BUTTON[action]} btn-sm`} disabled={acting} onClick={() => act(action)}>
              {actionLabel(action, item)}
            </button>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {item.can_reply && !archived && !replying && (
          <button type="button" className="btn-sunny btn-sm" onClick={() => setReplying(true)}>
            💬 Reply
          </button>
        )}
        {archived ? (
          <button type="button" className="btn-ghost btn-sm" onClick={onRestore}>
            ↩️ Restore
          </button>
        ) : (
          <button type="button" className="btn-ghost btn-sm" onClick={onArchive}>
            🗃️ Archive
          </button>
        )}
        <button type="button" className="btn-ghost btn-sm" onClick={onDismiss}>
          ✖️ Dismiss
        </button>
      </div>

      {replying && (
        <form className="mt-3 space-y-2" onSubmit={sendReply} aria-label={`Reply to ${item.title}`}>
          <label className="label" htmlFor={`reply-${item.id}`}>
            Your reply
          </label>
          <textarea
            id={`reply-${item.id}`}
            rows={3}
            maxLength={REPLY_MAX}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            className="input resize-y"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-grape-700">
              {draft.length}/{REPLY_MAX}
            </span>
            <div className="flex gap-2">
              <button type="button" className="btn-ghost btn-sm" onClick={cancelReply}>
                Cancel
              </button>
              <button type="submit" className="btn-primary btn-sm" disabled={draft.trim() === '' || sending}>
                {sending ? '💬 Sending…' : '💬 Send reply'}
              </button>
            </div>
          </div>
        </form>
      )}
    </li>
  )
}

interface NotificationCenterProps {
  /** Section id, so the layout can save its order and open state. */
  id?: string
  /** Open unless the layout or the user has minimized it. */
  defaultOpen?: boolean
  user: User
  /** Parents only: the family, so an announcement can be sent to picked people. */
  members?: User[]
  /** Called with an item's target when it is tapped, so the page can open that task, reward or section. */
  onOpen?: (target: string) => void
  /** Called after a parent approved, declined or fulfilled something from the inbox, so the page can reload its data. */
  onAction?: () => void
}

/**
 * The bundled inbox for parents and kids: what happened, what is waiting for an answer, and the archive.
 * Parents also send announcements from here.
 */
export default function NotificationCenter({ id = 'notifications', user, members = [], onOpen, onAction, defaultOpen }: NotificationCenterProps) {
  const [tab, setTab] = useState<'inbox' | 'archived'>('inbox')
  const [inbox, setInbox] = useState<Notification[]>([])
  const [archive, setArchive] = useState<Notification[]>([])
  const [loaded, setLoaded] = useState(false)
  const [announcing, setAnnouncing] = useState(false)
  const { toast, attempt, notify } = useToast()

  const load = useCallback(async () => {
    const [active, archived] = await Promise.all([fetchNotifications(false), fetchNotifications(true)])
    setInbox(active)
    setArchive(archived)
    setLoaded(true)
  }, [])

  useEffect(() => {
    attempt(load)
  }, [attempt, load])

  /** Runs an action, then fetches both lists again so the count and the lists stay true. */
  const run = (action: () => Promise<unknown>, success?: string) => attempt(() => action().then(load), success)

  /** Sends the action, says what happened, and fetches again. "Already handled" is not an error worth shouting about. */
  const act = async (item: Notification, action: NotificationAction) => {
    try {
      await notificationAction(item.id, action)
      notify(actionDone(action, item))
      onAction?.()
    } catch (error) {
      notify((error as ApiError).status === 409 ? 'Someone already handled this.' : (error as Error).message, 'error')
    }
    await attempt(load)
  }

  const announce = async (input: AnnouncementInput) => {
    try {
      const sent = await sendAnnouncement(input)
      notify(`Announcement sent to ${sent.recipient_count} ${sent.recipient_count === 1 ? 'person' : 'people'} 📣`)
      return true
    } catch (error) {
      notify((error as Error).message, 'error')
      return false
    }
  }

  const archived = tab === 'archived'
  const shown = archived ? archive : inbox

  return (
    <>
      {toast}
      <CollapsibleSection
        id={id}
        defaultOpen={defaultOpen}
        title={
          <span className="inline-flex flex-wrap items-center gap-2">
            🔔 Notifications
            {inbox.length > 0 && (
              <>
                {' '}
                <span className="chip bg-bubble-500 text-white">{inbox.length}</span>
              </>
            )}
          </span>
        }
        className="card mb-6 border-bubble-200"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
            <button type="button" aria-pressed={!archived} onClick={() => setTab('inbox')} className={`${archived ? 'btn-ghost' : 'btn-primary'} btn-sm`}>
              📥 Inbox
            </button>
            <button type="button" aria-pressed={archived} onClick={() => setTab('archived')} className={`${archived ? 'btn-primary' : 'btn-ghost'} btn-sm`}>
              🗃️ Archived
            </button>
          </div>
          {user.role === 'parent' && (
            <button type="button" className="btn-pink btn-sm" onClick={() => setAnnouncing(true)}>
              📣 Announce
            </button>
          )}
        </div>

        {loaded && shown.length === 0 ? (
          <p className="rounded-3xl bg-grape-50 px-4 py-6 text-center font-semibold text-grape-700">
            {archived ? 'Nothing archived yet. 🗃️' : 'All caught up! 🎉'}
          </p>
        ) : (
          <ul className="space-y-3">
            {shown.map((item) => (
              <NotificationItem
                key={item.id}
                item={item}
                archived={archived}
                onOpen={onOpen}
                onAction={(action) => act(item, action)}
                onReply={(message) => run(() => replyToNotification(item.id, message), 'Reply sent! 💬')}
                onArchive={() => run(() => archiveNotification(item.id))}
                onRestore={() => run(() => restoreNotification(item.id))}
                onDismiss={() => run(() => dismissNotification(item.id))}
              />
            ))}
          </ul>
        )}
      </CollapsibleSection>

      {announcing && <AnnouncementForm people={members.filter((member) => member.id !== user.id)} onSubmit={announce} onClose={() => setAnnouncing(false)} />}
    </>
  )
}
