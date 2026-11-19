import { useCallback, useEffect, useRef, useState } from 'react'
import {
  advanceTask,
  approveOccurrence,
  approveRewardSuggestion,
  approveSuggestion,
  approveTask,
  createChild,
  createTask,
  declineRewardSuggestion,
  declineSuggestion,
  deleteTask,
  fetchChildren,
  fetchFamily,
  fetchKidAllowance,
  fetchParentTasks,
  fetchRedemptions,
  fetchRewards,
  fetchRewardSuggestions,
  fetchStats,
  fetchSuggestions,
  fetchTaskLogs,
  fulfillRedemption,
  rejectOccurrence,
  rejectTask,
  updateOccurrenceStatus,
  updateTask,
  updateTaskStatus,
} from '../api'
import type { Allowance, FamilyView, NewChild, ParentStats, Redemption, Reward, RewardSuggestion, StatusLog, Suggestion, Task, TaskInput, TaskStatus, TaskType, User } from '../types'
import AddKidForm from '../components/AddKidForm'
import AllowanceCard from '../components/AllowanceCard'
import Approvals from '../components/Approvals'
import CollapsibleSection from '../components/CollapsibleSection'
import FamilyPanel from '../components/FamilyPanel'
import Modal from '../components/Modal'
import Navbar from '../components/Navbar'
import NotificationToggle from '../components/NotificationToggle'
import RedemptionList from '../components/RedemptionList'
import RewardIdeaInbox from '../components/RewardIdeaInbox'
import RewardsManager from '../components/RewardsManager'
import SuggestionInbox from '../components/SuggestionInbox'
import TaskCard, { StatusPill } from '../components/TaskCard'
import TaskForm from '../components/TaskForm'
import TaskSections from '../components/TaskSections'
import { useToast } from '../components/Toast'
import WeekChart from '../components/WeekChart'
import { avatarFor, nameFor, pendingApprovals, ticketsFor, TICKET_STATUS, TICKET_STATUSES, userName, type PendingApproval, type Ticket, type TicketStatus } from '../lib/tasks'

interface ParentDashboardProps {
  user: User
  onLogout: () => void
}

type StatusFilter = TicketStatus | 'all'

/** The counters on the top card. Tapping one sets the missions status filter to its status. */
const TILES: { status: StatusFilter; label: string; emoji: string; className: string }[] = [
  { status: 'all', label: 'All tasks', emoji: '📋', className: 'bg-grape-500 border-grape-700 text-white' },
  { status: 'completed', label: 'Done', emoji: '✅', className: 'bg-leaf-400 border-leaf-600 text-white' },
  { status: 'in_progress', label: 'Working', emoji: '🚀', className: 'bg-ocean-400 border-ocean-600 text-white' },
  { status: 'pending', label: 'To do', emoji: '📌', className: 'bg-sunny-300 border-sunny-500 text-grape-900' },
  { status: 'waiting', label: 'Waiting for OK', emoji: '⏳', className: 'bg-tangy-400 border-tangy-600 text-white' },
  { status: 'failed', label: 'Missed', emoji: '😕', className: 'bg-bubble-400 border-bubble-600 text-white' },
]
const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  ...TICKET_STATUSES.map((status) => ({ value: status, label: `${TICKET_STATUS[status].emoji} ${TICKET_STATUS[status].label}` })),
]
const KIND_FILTERS: { value: TaskType | 'all'; label: string }[] = [
  { value: 'all', label: 'All kinds' },
  { value: 'adhoc', label: '🎯 One-time' },
  { value: 'recurring', label: '🔁 Repeating' },
  { value: 'rotating', label: '🔄 Taking turns' },
]
const MEDALS = ['🥇', '🥈', '🥉']

interface FilterRowProps<T extends string | number> {
  label: string
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}

/** A row of filter chips that wraps on a phone. The chosen one is pressed. */
function FilterRow<T extends string | number>({ label, options, value, onChange }: FilterRowProps<T>) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-2">
      <span className="w-full text-sm font-bold text-grape-700 sm:w-16">{label}</span>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`${value === option.value ? 'btn-primary' : 'btn-ghost'} btn-sm`}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export default function ParentDashboard({ user, onLogout }: ParentDashboardProps) {
  const [tasks, setTasks] = useState<Task[]>([])
  const [kids, setKids] = useState<User[]>([])
  const [stats, setStats] = useState<ParentStats | null>(null)
  const [family, setFamily] = useState<FamilyView | null>(null)
  const [rewards, setRewards] = useState<Reward[]>([])
  const [redemptions, setRedemptions] = useState<Redemption[]>([])
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [rewardIdeas, setRewardIdeas] = useState<RewardSuggestion[]>([])
  const [allowances, setAllowances] = useState<Record<number, Allowance>>({})
  const [version, setVersion] = useState(0)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [kindFilter, setKindFilter] = useState<TaskType | 'all'>('all')
  const [kidFilter, setKidFilter] = useState<number | 'all'>('all')
  const [addingKid, setAddingKid] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Task | null>(null)
  const [log, setLog] = useState<{ task: Task; entries: StatusLog[] } | null>(null)
  const [deleting, setDeleting] = useState<Task | null>(null)
  const formRef = useRef<HTMLDivElement>(null)
  const missionsRef = useRef<HTMLDivElement>(null)
  const { toast, attempt, notify } = useToast()
  const cancelDelete = () => setDeleting(null)

  const load = useCallback(async () => {
    const [nextTasks, nextStats, nextKids, nextFamily, nextRewards, nextRedemptions, nextSuggestions, nextRewardIdeas] = await Promise.all([
      fetchParentTasks(),
      fetchStats(),
      fetchChildren(),
      fetchFamily(),
      fetchRewards(),
      fetchRedemptions(),
      fetchSuggestions(),
      fetchRewardSuggestions(),
    ])
    const nextAllowances = await Promise.all(nextKids.map((kid) => fetchKidAllowance(kid.id)))
    setTasks(nextTasks)
    setStats(nextStats)
    setKids(nextKids)
    setFamily(nextFamily)
    setRewards(nextRewards)
    setRedemptions(nextRedemptions)
    setSuggestions(nextSuggestions)
    setRewardIdeas(nextRewardIdeas)
    setAllowances(Object.fromEntries(nextKids.map((kid, index) => [kid.id, nextAllowances[index]])))
    setVersion((n) => n + 1)
  }, [])

  useEffect(() => {
    attempt(load)
  }, [attempt, load])

  useEffect(() => {
    if (formOpen) formRef.current!.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [formOpen, editing])

  const closeForm = () => {
    setFormOpen(false)
    setEditing(null)
  }

  const saveTask = (input: TaskInput) =>
    attempt(
      async () => {
        await (editing ? updateTask(editing.id, input) : createTask(input))
        closeForm()
        await load()
      },
      editing ? 'Task updated!' : 'Task created!',
    )

  const refreshAfter = (action: () => Promise<unknown>, success?: string) => attempt(() => action().then(load), success)

  const addKid = async (child: NewChild) => {
    if (await refreshAfter(() => createChild(child), 'Kid added! 🎉')) setAddingKid(false)
  }

  const decide = (item: PendingApproval, approve: boolean) =>
    refreshAfter(() => {
      if (item.kind === 'task') return approve ? approveTask(item.taskId, item.childId) : rejectTask(item.taskId, item.childId)
      return approve ? approveOccurrence(item.occurrenceId) : rejectOccurrence(item.occurrenceId)
    }, approve ? 'Stars awarded! ⭐' : 'Sent back to try again')

  const decideSuggestion = (suggestion: Suggestion, approve: boolean) =>
    refreshAfter(
      () => (approve ? approveSuggestion(suggestion.id) : declineSuggestion(suggestion.id)),
      approve ? 'Mission added! 💡' : 'Idea declined. Maybe next time!',
    )

  const decideRewardIdea = (idea: RewardSuggestion, approve: boolean) =>
    refreshAfter(
      () => (approve ? approveRewardSuggestion(idea.id, idea.cost) : declineRewardSuggestion(idea.id)),
      approve ? 'Added to the shop! 🎁' : 'Reward idea declined. Maybe next time!',
    )

  const changedBy = (userId: number) => (userId === user.id ? userName(user) : nameFor(userId, kids))

  // Tickets are per kid, so the counters and the list both count kids' statuses, not missions.
  const allTickets = tasks.flatMap((task) => ticketsFor(task, kids))
  const countFor = (status: StatusFilter) => (status === 'all' ? (stats?.total_tasks ?? 0) : allTickets.filter((t) => t.status === status).length)

  const matchesKind = (task: Task) => kindFilter === 'all' || task.task_type === kindFilter
  const matchesTicket = (ticket: Ticket) =>
    (statusFilter === 'all' || ticket.status === statusFilter) && (kidFilter === 'all' || ticket.childId === kidFilter)
  const shownTickets = (task: Task) => ticketsFor(task, kids).filter(matchesTicket)
  const filtering = statusFilter !== 'all' || kidFilter !== 'all'
  const visible = tasks.filter((task) => matchesKind(task) && (!filtering || shownTickets(task).length > 0))

  const showStatus = (status: StatusFilter) => {
    setStatusFilter(status)
    missionsRef.current!.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16">
      <Navbar user={user} onLogout={onLogout} />
      {toast}

      <section className="mb-6 grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <div className="card border-grape-100">
          <h1 className="text-3xl text-grape-900">Hello, {userName(user).split(' ')[0]}! 🌈</h1>
          <p className="mt-1 text-grape-700">Here's how the family adventure is going.</p>
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {TILES.map((tile) => (
              <button
                key={tile.status}
                type="button"
                onClick={() => showStatus(tile.status)}
                className={`rounded-3xl border-b-4 px-3 py-3 text-center first:col-span-2 sm:first:col-span-1 ${tile.className}`}
              >
                <div className="text-2xl" aria-hidden="true">
                  {tile.emoji}
                </div>
                <div className="text-2xl font-bold">{countFor(tile.status)}</div>
                <div className="text-xs font-semibold uppercase tracking-wide">{tile.label}</div>
              </button>
            ))}
          </div>
        </div>
        <CollapsibleSection id="parent-stats" title="⭐ Star champions" className="card border-sunny-200">
          {stats && stats.children.length > 0 ? (
            <ol aria-label="Star champions" className="space-y-2">
              {stats.children.map((entry, index) => (
                <li key={entry.child_id} className="flex items-center gap-3 rounded-2xl bg-sunny-50 px-3 py-2">
                  <span className="w-8 text-center text-2xl" aria-hidden="true">
                    {MEDALS[index] ?? avatarFor({ id: entry.child_id, avatar: entry.avatar })}
                  </span>
                  <span className="min-w-0 flex-1 truncate font-semibold">{entry.name}</span>
                  <span className="chip bg-sunny-200 text-grape-900">⭐ {entry.stars}</span>
                  <span className="chip bg-tangy-100 text-tangy-600" title="Day streak">
                    🔥 {entry.streak_days}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-grape-700">Stars appear here as kids finish their tasks.</p>
          )}
        </CollapsibleSection>
      </section>

      <NotificationToggle onNotify={notify} />
      <Approvals items={pendingApprovals(tasks, kids)} onDecide={decide} />
      <SuggestionInbox suggestions={suggestions} onDecide={decideSuggestion} />
      <RewardIdeaInbox suggestions={rewardIdeas} onDecide={decideRewardIdea} />

      <div className="mb-6">
        {family && <FamilyPanel family={family} currentUserId={user.id} run={refreshAfter} onNotify={notify} onAddKid={() => setAddingKid(true)} />}
      </div>

      <AllowanceCard kids={kids} allowances={allowances} run={refreshAfter} />

      <WeekChart version={version} />

      <div ref={missionsRef} className="mb-6 scroll-mt-24">
        <CollapsibleSection id="parent-missions" title="🎯 Missions" className="card border-grape-100">
          <div ref={formRef} className="mb-6 scroll-mt-24">
            {formOpen ? (
              <section className="card border-bubble-200">
                <h2 className="mb-4 text-2xl text-grape-900">{editing ? '✏️ Edit task' : '✨ New task'}</h2>
                <TaskForm
                  key={editing?.id ?? 'new'}
                  kids={kids}
                  editing={editing}
                  onSubmit={saveTask}
                  onCancel={closeForm}
                  onAddKid={() => setAddingKid(true)}
                />
              </section>
            ) : (
              <button type="button" className="btn-pink w-full text-lg sm:w-auto" onClick={() => setFormOpen(true)}>
                ➕ New task
              </button>
            )}
          </div>

          <div className="mb-6 space-y-3">
            <FilterRow label="Status" options={STATUS_FILTERS} value={statusFilter} onChange={setStatusFilter} />
            <FilterRow label="Kind" options={KIND_FILTERS} value={kindFilter} onChange={setKindFilter} />
            <FilterRow
              label="Kid"
              options={[{ value: 'all', label: '🌈 All kids' }, ...kids.map((kid) => ({ value: kid.id, label: `${avatarFor(kid)} ${userName(kid)}` }))]}
              value={kidFilter}
              onChange={setKidFilter}
            />
          </div>

          <TaskSections
            tasks={visible}
            empty={<>🪁 No tasks here yet. Tap “New task” to start the fun!</>}
            renderTask={(task) => (
              <TaskCard
                key={task.id}
                task={task}
                viewer="parent"
                kids={kids}
                tickets={shownTickets(task)}
                onDecide={decide}
                onStatusChange={(taskId, status: TaskStatus) => refreshAfter(() => updateTaskStatus(taskId, status))}
                onOccurrenceStatusChange={(occurrenceId, status) => refreshAfter(() => updateOccurrenceStatus(occurrenceId, status))}
                onAdvance={(taskId) => refreshAfter(() => advanceTask(taskId), 'Passed to the next kid! 🔄')}
                onEdit={(t) => {
                  setEditing(t)
                  setFormOpen(true)
                }}
                onShowLog={(t) => attempt(async () => setLog({ task: t, entries: await fetchTaskLogs(t.id) }))}
                onDelete={setDeleting}
              />
            )}
          />
        </CollapsibleSection>
      </div>

      <section className="mt-10 grid gap-6 lg:grid-cols-2">
        <CollapsibleSection id="parent-shop" title="🎁 Rewards" className="card border-sunny-200">
          <p className="mb-4 text-grape-700">Kids spend their stars on these. Spent stars are never taken back.</p>
          <RewardsManager rewards={rewards} run={refreshAfter} />
        </CollapsibleSection>
        <CollapsibleSection id="parent-rewards" title="🛎️ Reward requests" className="card border-bubble-200">
          <p className="mb-4 text-grape-700">When a kid asks for a reward, hand it over here and tap Fulfill.</p>
          <RedemptionList
            redemptions={redemptions}
            emptyText="No requests yet. They show up here when a kid spends stars."
            onFulfill={(id) => refreshAfter(() => fulfillRedemption(id), 'Handed over! 🎁')}
          />
        </CollapsibleSection>
      </section>

      {addingKid && (
        <Modal title="Add a kid" subtitle="Family member" onClose={() => setAddingKid(false)}>
          <AddKidForm parentName={user.full_name?.split(' ')[0]} onSubmit={addKid} onCancel={() => setAddingKid(false)} />
        </Modal>
      )}

      {log && (
        <Modal title={log.task.title} subtitle="Status history" onClose={() => setLog(null)}>
          <ul className="space-y-2">
            {log.entries.map((entry) => (
              <li key={entry.id} className="rounded-2xl bg-grape-50 px-4 py-3">
                <p className="text-sm text-grape-400">{new Date(entry.changed_at).toLocaleString()}</p>
                <p className="mt-1 flex flex-wrap items-center gap-2 text-grape-900">
                  <strong>{changedBy(entry.changed_by)}</strong> <StatusPill status={entry.previous_status} /> ➜ <StatusPill status={entry.new_status} />
                </p>
              </li>
            ))}
          </ul>
        </Modal>
      )}

      {deleting && (
        <Modal title={`Delete “${deleting.title}”?`} subtitle="Are you sure?" onClose={cancelDelete}>
          <p className="text-grape-700">This removes the task and its history for everyone.</p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-ghost" onClick={cancelDelete}>
              Keep it
            </button>
            <button
              type="button"
              className="btn-danger"
              onClick={() =>
                refreshAfter(async () => {
                  await deleteTask(deleting.id)
                  setDeleting(null)
                }, 'Task deleted')
              }
            >
              🗑️ Delete
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
