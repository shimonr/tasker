import { useEffect, useRef, useState } from 'react'
import type { Recurrence, Task, TaskStatus, User } from '../types'
import {
  PRIORITY,
  RECURRENCE,
  STATUS,
  STATUSES,
  TASK_TYPE,
  TICKET_STATUS,
  currentOccurrence,
  dueHint,
  formatDate,
  nameFor,
  turnsFor,
  type PendingApproval,
  type Ticket,
} from '../lib/tasks'

interface ParentProps {
  viewer: 'parent'
  kids: User[]
  onStatusChange: (taskId: number, status: TaskStatus) => void
  onOccurrenceStatusChange: (occurrenceId: number, status: TaskStatus) => void
  onShowLog: (task: Task) => void
  onDelete: (task: Task) => void
  onEdit: (task: Task) => void
  onAdvance: (taskId: number) => void
  /** This mission's tickets for the kids the parent is looking at: one per kid, each with that kid's own status. */
  tickets: Ticket[]
  onDecide: (item: PendingApproval, approve: boolean) => void
  /** Set to a new value to scroll to this card and flash it. Undefined while it is not flashing. */
  flash?: number
}

interface ChildProps {
  viewer: 'child'
  childId: number
  onComplete: (taskId: number) => void
  onStart: (taskId: number) => void
  onCompleteOccurrence: (occurrenceId: number) => void
  /** Set to a new value to scroll to this card and flash it, as for a grown-up. Undefined while it is not flashing. */
  flash?: number
}

/** `card` is the full card. `list` is one compact row per mission, with the same actions and status for the parent. */
export type TaskCardProps = { task: Task; variant?: 'card' | 'list' } & (ParentProps | ChildProps)

const PRIORITY_DOT: Record<string, string> = { High: 'bg-bubble-500', Medium: 'bg-sunny-400', Low: 'bg-leaf-400' }

export function StatusPill({ status }: { status: TaskStatus }) {
  const meta = STATUS[status]
  return (
    <span className={`chip shrink-0 ring-2 ${meta.className}`}>
      <span aria-hidden="true">{meta.emoji}</span> {meta.label}
    </span>
  )
}

/** A turn-taking mission is never done, so its status choices leave "Done!" out. */
const TURN_STATUSES = STATUSES.filter((status) => status !== 'completed')

function StatusSelect({
  value,
  label,
  onChange,
  className = 'w-auto',
  options = STATUSES,
}: {
  value: TaskStatus
  label: string
  onChange: (status: TaskStatus) => void
  className?: string
  options?: TaskStatus[]
}) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as TaskStatus)} className={`input py-2 text-sm font-semibold ${className}`}>
      {options.map((status) => (
        <option key={status} value={status}>
          {STATUS[status].emoji} {STATUS[status].label}
        </option>
      ))}
    </select>
  )
}

export default function TaskCard(props: TaskCardProps) {
  const { task } = props
  const [showHistory, setShowHistory] = useState(false)
  const cardRef = useRef<HTMLElement>(null)
  const flash = props.flash
  useEffect(() => {
    if (flash !== undefined) cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [flash])
  const type = TASK_TYPE[task.task_type]
  const recurring = task.task_type === 'recurring'
  const rotating = task.task_type === 'rotating'
  const recurrence = RECURRENCE[task.recurrence as Recurrence]
  const current = currentOccurrence(task)
  const turns = turnsFor(task)
  const priority = PRIORITY[task.priority ?? '']
  // Tasks saved before stars existed show the stars their priority used to give.
  const stars = task.stars ?? priority?.stars
  const mine = props.viewer === 'child' ? task.assignments.find((a) => a.child_id === props.childId) : undefined
  // A turn-taking mission is never done for a kid: once their turn has passed, it shows as to do.
  const status: TaskStatus = recurring
    ? current?.status ?? 'pending'
    : rotating
      ? mine?.is_active && task.status !== 'completed' ? task.status : 'pending'
      : mine?.completed
        ? 'completed'
        : task.status
  const myTurn = !rotating || Boolean(mine?.is_active)
  const awaiting = props.viewer === 'child' && Boolean(recurring ? current?.awaiting_approval : mine?.awaiting_approval)
  const hint = props.viewer === 'child' && task.due_date && !recurring && status !== 'completed' ? dueHint(task.due_date) : null

  if (props.variant === 'list') {
    return (
      <article
        id={`task-${task.id}`}
        ref={cardRef}
        className={`scroll-mt-24 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-3xl border-2 bg-white px-4 py-3 ${type.border} ${flash !== undefined ? 'mission-flash' : ''}`}
      >
        <span className="text-2xl" aria-hidden="true">
          {type.emoji}
        </span>
        {task.priority && <span className={`h-3 w-3 shrink-0 rounded-full ${PRIORITY_DOT[task.priority] ?? 'bg-grape-200'}`} title={`${task.priority} priority`} />}
        <div className="min-w-0 flex-1 basis-40">
          <h3 className="break-words font-bold text-grape-900">{task.title}</h3>
          <ul className="mt-1 flex flex-wrap gap-1.5 text-xs" aria-label="Who is doing it">
            {props.viewer === 'parent' ? (
              props.tickets.length > 0 ? (
                props.tickets.map((ticket) => {
                  const meta = TICKET_STATUS[ticket.status]
                  return (
                    <li key={ticket.key} className={`chip py-0.5 ring-2 ${meta.className}`}>
                      {ticket.who}: <span aria-hidden="true">{meta.emoji}</span> {meta.label}
                    </li>
                  )
                })
              ) : (
                <li className="chip bg-grape-50 py-0.5 text-grape-700">Nobody yet</li>
              )
            ) : (
              <li>
                <StatusPill status={status} />
              </li>
            )}
          </ul>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {task.due_date && !recurring && <span className="chip bg-sunny-100 text-grape-700">📅 Due {formatDate(task.due_date)}</span>}
          {recurring && <span className="chip bg-ocean-100 text-ocean-600">{recurrence.label}</span>}
          {props.viewer === 'parent' && (
            <span className="flex gap-1">
              <button type="button" className="btn-ghost btn-sm px-3" aria-label={`Show history of ${task.title}`} title="Show history" onClick={() => props.onShowLog(task)}>
                <span aria-hidden="true">📜</span>
              </button>
              <button type="button" className="btn-ghost btn-sm px-3" aria-label={`Edit ${task.title}`} title="Edit" onClick={() => props.onEdit(task)}>
                <span aria-hidden="true">✏️</span>
              </button>
              <button type="button" className="btn-ghost btn-sm px-3 text-rose-500" aria-label={`Delete ${task.title}`} title="Delete" onClick={() => props.onDelete(task)}>
                <span aria-hidden="true">🗑️</span>
              </button>
            </span>
          )}
        </div>
      </article>
    )
  }

  return (
    <article id={`task-${task.id}`} ref={cardRef} className={`card scroll-mt-24 flex flex-col gap-4 ${type.border} ${flash !== undefined ? 'mission-flash' : ''}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <span className={`chip ${type.chip}`}>
            <span aria-hidden="true">{type.emoji}</span> {recurring ? recurrence.label : type.label}
          </span>
          <div className="mt-2 flex items-start gap-2">
            <h3 className="min-w-0 break-words text-xl text-grape-900 sm:text-2xl">{task.title}</h3>
            {props.viewer === 'parent' && (
              <button type="button" className="btn-ghost btn-sm shrink-0 px-3" aria-label={`Show history of ${task.title}`} title="Show history" onClick={() => props.onShowLog(task)}>
                <span aria-hidden="true">📜</span>
              </button>
            )}
          </div>
        </div>
        {props.viewer === 'child' && <StatusPill status={status} />}
      </div>

      {task.description && <p className="whitespace-pre-line break-words text-grape-700">{task.description}</p>}

      <div className="flex flex-wrap gap-2 text-sm">
        {task.due_date && !recurring && <span className="chip bg-sunny-100 text-grape-700">📅 Due {formatDate(task.due_date)}</span>}
        {hint && <span className={`chip ${hint.tone === 'overdue' ? 'bg-rose-100 text-rose-600' : 'bg-tangy-100 text-tangy-600'}`}>{hint.text}</span>}
        {recurring && !current && task.start_date && <span className="chip bg-sunny-100 text-grape-700">🚦 Starts {formatDate(task.start_date)}</span>}
        {priority && (
          <span className="chip bg-tangy-100 text-tangy-600" title={`${task.priority} priority`}>
            {priority.emoji} {task.priority}
          </span>
        )}
        {stars !== undefined && (
          <span className="chip bg-sunny-200 text-grape-900" title="Gold stars for finishing it">
            ⭐ {stars}
          </span>
        )}
        {props.viewer === 'parent' && (
          <span className="chip bg-grape-50 text-grape-700">
            👥{' '}
            {task.assignments.length === 0
              ? 'Nobody yet'
              : task.assignments
                  .map((a) => `${rotating && a.is_active ? '👉 ' : ''}${nameFor(a.child_id, props.kids)}${a.completed && !rotating ? ' ✅' : ''}`)
                  .join(', ')}
          </span>
        )}
      </div>

      {rotating && props.viewer === 'child' && (
        <p className="rounded-2xl bg-grape-50 px-4 py-2 font-semibold text-grape-700">{myTurn ? '🔁 Your turn!' : '⏳ Not your turn yet'}</p>
      )}
      {rotating && props.viewer === 'parent' && (
        <div className="flex flex-wrap gap-2 font-semibold">
          {turns.now ? (
            <span className="chip bg-ocean-100 text-ocean-600">🔁 Now: {nameFor(turns.now.child_id, props.kids)}</span>
          ) : (
            <span className="chip bg-grape-50 text-grape-700">🔁 Nobody has the turn right now</span>
          )}
          {turns.next && <span className="chip bg-grape-50 text-grape-700">Next: {nameFor(turns.next.child_id, props.kids)}</span>}
        </div>
      )}

      {props.viewer === 'parent' && props.tickets.length > 0 && (
        <ul aria-label="Each kid's progress" className="grid gap-2">
          {props.tickets.map((ticket) => {
            const meta = TICKET_STATUS[ticket.status]
            const approval = ticket.approval
            return (
              <li key={ticket.key} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-grape-50/60 px-4 py-2">
                <span className="min-w-0 break-words font-bold text-grape-900">{ticket.who}</span>
                <span className={`chip shrink-0 ring-2 ${meta.className}`}>
                  <span aria-hidden="true">{meta.emoji}</span> {meta.label}
                </span>
                {approval && (
                  <span className="flex w-full gap-2 sm:w-auto">
                    <button type="button" className="btn-success btn-sm flex-1 sm:flex-none" onClick={() => props.onDecide(approval, true)}>
                      ✅ Approve
                    </button>
                    <button type="button" className="btn-ghost btn-sm flex-1 sm:flex-none" onClick={() => props.onDecide(approval, false)}>
                      ✖️ Decline
                    </button>
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {recurring && current && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-ocean-50 px-4 py-3">
          <span className="font-bold text-ocean-600">{recurrence.current}</span>
          {props.viewer === 'child' ? (
            current.status === 'completed' ? (
              <span className="font-semibold text-leaf-600">All done, superstar! 🌟</span>
            ) : awaiting ? (
              <span className="font-semibold text-sunny-500">⏳ Waiting for a grown-up to say yes</span>
            ) : (
              <button type="button" className="btn-success" onClick={() => props.onCompleteOccurrence(current.id)}>
                ✅ I did it!
              </button>
            )
          ) : (
            <StatusSelect value={current.status} label={`${recurrence.current} status`} onChange={(s) => props.onOccurrenceStatusChange(current.id, s)} />
          )}
        </div>
      )}

      {recurring && task.occurrences.length > 1 && (
        <div>
          <button type="button" className="btn-ghost btn-sm" aria-expanded={showHistory} onClick={() => setShowHistory((v) => !v)}>
            📆 {showHistory ? 'Hide history' : `History (${task.occurrences.length - 1})`}
          </button>
          {showHistory && (
            <ul className="mt-3 grid gap-2">
              {task.occurrences.slice(1).map((occurrence) => (
                <li key={occurrence.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-grape-50/60 px-4 py-2">
                  <span className="font-semibold text-grape-700">{formatDate(occurrence.occurrence_date)}</span>
                  {props.viewer === 'parent' ? (
                    <StatusSelect
                      value={occurrence.status}
                      label={`Status for ${formatDate(occurrence.occurrence_date)}`}
                      onChange={(s) => props.onOccurrenceStatusChange(occurrence.id, s)}
                    />
                  ) : (
                    <StatusPill status={occurrence.status} />
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {props.viewer === 'child' && !recurring && status !== 'completed' && awaiting && (
        <p className="font-semibold text-sunny-500">⏳ Waiting for a grown-up to say yes</p>
      )}

      {props.viewer === 'child' && !recurring && status !== 'completed' && !awaiting && (
        <div className="flex flex-wrap gap-2">
          {myTurn ? (
            <>
              <button type="button" className="btn-success flex-1 sm:flex-none" onClick={() => props.onComplete(task.id)}>
                ✅ I did it!
              </button>
              {task.status === 'pending' && (
                <button type="button" className="btn-sunny flex-1 sm:flex-none" onClick={() => props.onStart(task.id)}>
                  🚀 I'm on it
                </button>
              )}
            </>
          ) : (
            <button type="button" className="btn-ghost" disabled>
              ⏳ Not your turn
            </button>
          )}
        </div>
      )}

      {props.viewer === 'parent' && (
        <div className="flex flex-wrap items-center gap-2 border-t-2 border-dashed border-grape-100 pt-4">
          {!recurring && (
            <StatusSelect
              value={rotating && task.status === 'completed' ? 'pending' : task.status}
              label="Task status"
              className="w-full sm:w-auto"
              options={rotating ? TURN_STATUSES : STATUSES}
              onChange={(s) => props.onStatusChange(task.id, s)}
            />
          )}
          <button type="button" className="btn-ghost btn-sm" onClick={() => props.onEdit(task)}>
            ✏️ Edit
          </button>
          {rotating && (
            <button type="button" className="btn-sunny btn-sm" title="Pass the turn to the next kid" onClick={() => props.onAdvance(task.id)}>
              ⏭️ Next kid
            </button>
          )}
          <button type="button" className="btn-ghost btn-sm ml-auto text-rose-500" aria-label={`Delete ${task.title}`} title="Delete" onClick={() => props.onDelete(task)}>
            🗑️
          </button>
        </div>
      )}
    </article>
  )
}
