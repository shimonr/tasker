import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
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
import MoneySection from '../components/MoneySection'
import Modal from '../components/Modal'
import Navbar from '../components/Navbar'
import NotificationCenter from '../components/NotificationCenter'
import RewardsManager from '../components/RewardsManager'
import SuggestionInbox from '../components/SuggestionInbox'
import TaskCard from '../components/TaskCard'
import TaskForm from '../components/TaskForm'
import TaskHistory from '../components/TaskHistory'
import TaskSections from '../components/TaskSections'
import { useToast } from '../components/Toast'
import ViewToggle, { type ViewMode } from '../components/ViewToggle'
import WeekChart from '../components/WeekChart'
import { useFocusFlash, type Focus } from '../components/ListTools'
import { layoutSections } from '../lib/layout'
import { useAutoRefresh } from '../lib/autoRefresh'
import { avatarFor, nameFor, pendingApprovals, ticketsFor, TICKET_STATUS, TICKET_STATUSES, userName, type PendingApproval, type Ticket, type TicketStatus } from '../lib/tasks'

interface ParentDashboardProps {
  user: User
  onLogout: () => void
  onUserChange?: (user: User) => void
}

type StatusFilter = TicketStatus | 'all'

/** Where a notification's target is shown: the section to open, and the element to scroll to and flash. */
interface Place {
  section: string
  anchor: string
}

/** The notification targets that open a section (the mission and reward targets are built from their ids). */
const PLACES: Record<string, Place> = {
  requests: { section: 'parent-shop', anchor: 'rewards-requests' },
  ideas: { section: 'parent-shop', anchor: 'rewards-ideas' },
  suggestions: { section: 'parent-ideas', anchor: 'parent-ideas' },
  approvals: { section: 'parent-approvals', anchor: 'parent-approvals' },
  coins: { section: 'parent-allowance', anchor: 'parent-allowance' },
  allowance: { section: 'parent-allowance', anchor: 'parent-allowance' },
  money: { section: 'parent-money', anchor: 'parent-money' },
}

/** Remembers the missions view (cards or list) in this browser. */
const VIEW_KEY = 'parent-missions-view'

/** A wrapper with the id that a notification scrolls to. It flashes while it is the focus. */
function Anchor({ id, flashing, children }: { id: string; flashing: string | null; children: ReactNode }) {
  return <div id={id} className={`scroll-mt-24 rounded-3xl ${flashing === id ? 'mission-flash' : ''}`}>{children}</div>
}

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

export default function ParentDashboard({ user, onLogout, onUserChange }: ParentDashboardProps) {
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
  /** The mission the week chart opened: it scrolls into view and flashes for two seconds. `n` changes on every tap. */
  const [flash, setFlash] = useState<{ taskId: number; n: number } | null>(null)
  const [deleting, setDeleting] = useState<Task | null>(null)
  const [view, setView] = useState<ViewMode>(() => (localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'cards'))
  /** A notification's request to open a section and show a place in it. `n` changes on every tap; it clears after two seconds. */
  const [focus, setFocus] = useState<(Focus & Place) | null>(null)
  const formRef = useRef<HTMLDivElement>(null)
  const missionsRef = useRef<HTMLDivElement>(null)
  const { toast, attempt, notify } = useToast()
  const cancelDelete = () => setDeleting(null)
  const flashing = useFocusFlash(focus)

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

  // Quietly reloads the dashboard when something it shows changed on the server.
  useAutoRefresh(
    ['/parent/tasks', '/parent/rewards', '/parent/redemptions', '/me/notifications', '/family', '/parent/suggestions', '/parent/reward-suggestions', '/parent/reward-bank'],
    () => {
      attempt(load)
    },
  )

  useEffect(() => {
    if (formOpen) formRef.current!.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [formOpen, editing])

  useEffect(() => {
    if (!flash) return
    const timer = setTimeout(() => setFlash(null), 2000)
    return () => clearTimeout(timer)
  }, [flash])

  useEffect(() => {
    if (!focus) return
    const timer = setTimeout(() => setFocus(null), 2000)
    return () => clearTimeout(timer)
  }, [focus])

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
    missionsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  /** From the week chart: show every mission, open the missions list and flash that mission's card. */
  const showMission = (taskId: number) => {
    setStatusFilter('all')
    setKindFilter('all')
    setKidFilter('all')
    setFlash((current) => ({ taskId, n: (current?.n ?? 0) + 1 }))
  }

  /** A notification was tapped: open the section it points at and flash the place in it. */
  const openTarget = (target: string) => {
    const [kind, id] = target.split(':')
    if (kind === 'task') return showMission(Number(id))
    const place = kind === 'reward' ? { section: 'parent-shop', anchor: `reward-${id}` } : PLACES[target]
    if (place) setFocus((current) => ({ ...place, n: (current?.n ?? 0) + 1 }))
  }

  /** The reveal counter for the section a notification opened, or undefined for the others. */
  const revealFor = (section: string) => (focus?.section === section ? focus.n : undefined)

  const changeView = (next: ViewMode) => {
    setView(next)
    localStorage.setItem(VIEW_KEY, next)
  }

  /** Passes a turn-taking mission to the next kid, then shows who has the turn now. */
  const passTurn = (taskId: number) =>
    attempt(async () => {
      const passed = await advanceTask(taskId)
      await load()
      const now = passed.assignments.find((a) => a.is_active)
      notify(`Passed to ${now ? nameFor(now.child_id, kids) : 'the next kid'} 🔁`)
    })

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16">
      <Navbar user={user} onLogout={onLogout} />
      {toast}

      <section className="mb-6">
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
      </section>

      {layoutSections('parent', [
        {
          id: 'parent-notifications',
          render: (open) => (
            <NotificationCenter id="parent-notifications" user={user} members={family?.members ?? []} onOpen={openTarget} onAction={load} defaultOpen={open} />
          ),
        },
        {
          id: 'parent-stats',
          render: (open) => (
            <CollapsibleSection id="parent-stats" title="⭐ Star champions" className="card mb-6 border-sunny-200" defaultOpen={open}>
              {stats && stats.children.length > 0 ? (
                <ol aria-label="Star champions" className="space-y-2">
                  {stats.children.map((entry, index) => (
                    <li key={entry.child_id} className="flex items-center gap-3 rounded-2xl bg-sunny-50 px-3 py-2">
                      <span className="w-8 text-center text-2xl" aria-hidden="true">
                        {MEDALS[index] ?? avatarFor({ id: entry.child_id, avatar: entry.avatar })}
                      </span>
                      <span className="min-w-0 flex-1 font-semibold">
                        <span className="block truncate">{entry.name}</span>
                        <span className="block text-xs font-normal text-grape-700">
                          earned {entry.stars} · spent {entry.spent}
                        </span>
                      </span>
                      <span className="chip bg-sunny-200 text-grape-900" title="Stars to spend: earned minus spent on rewards">
                        ⭐ {entry.balance}
                      </span>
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
          ),
        },
        {
          id: 'parent-approvals',
          render: (open) => (
            <Anchor id="parent-approvals" flashing={flashing}>
              <Approvals items={pendingApprovals(tasks, kids)} onDecide={decide} reveal={revealFor('parent-approvals')} defaultOpen={open} />
            </Anchor>
          ),
        },
        {
          id: 'parent-ideas',
          render: (open) => (
            <Anchor id="parent-ideas" flashing={flashing}>
              <SuggestionInbox suggestions={suggestions} onDecide={decideSuggestion} reveal={revealFor('parent-ideas')} defaultOpen={open} />
            </Anchor>
          ),
        },
        {
          id: 'parent-family',
          render: (open) =>
            family && (
              <div className="mb-6">
                <FamilyPanel
                  family={family}
                  currentUserId={user.id}
                  run={refreshAfter}
                  onNotify={notify}
                  onAddKid={() => setAddingKid(true)}
                  onUserChange={onUserChange}
                  defaultOpen={open}
                />
              </div>
            ),
        },
        {
          id: 'parent-allowance',
          render: (open) => (
            <Anchor id="parent-allowance" flashing={flashing}>
              <AllowanceCard kids={kids} allowances={allowances} run={refreshAfter} reveal={revealFor('parent-allowance')} defaultOpen={open} />
            </Anchor>
          ),
        },
        {
          id: 'parent-money',
          render: (open) => (
            <MoneySection id="parent-money" viewer="parent" kids={kids} version={version} defaultOpen={open} reveal={revealFor('parent-money')} />
          ),
        },
        {
          id: 'parent-week',
          render: (open) => <WeekChart version={version} onOpenMission={showMission} defaultOpen={open} />,
        },
        {
          id: 'parent-missions',
          render: (open) => (
            <div ref={missionsRef} className="mb-6 scroll-mt-24">
              <CollapsibleSection id="parent-missions" title="🎯 Missions" className="card border-grape-100" reveal={flash?.n} defaultOpen={open}>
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
                  <div className="flex justify-end">
                    <ViewToggle value={view} onChange={changeView} />
                  </div>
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
                      variant={view === 'list' ? 'list' : 'card'}
                      viewer="parent"
                      kids={kids}
                      tickets={shownTickets(task)}
                      onDecide={decide}
                      flash={flash?.taskId === task.id ? flash.n : undefined}
                      onStatusChange={(taskId, status: TaskStatus) => refreshAfter(() => updateTaskStatus(taskId, status))}
                      onOccurrenceStatusChange={(occurrenceId, status) => refreshAfter(() => updateOccurrenceStatus(occurrenceId, status))}
                      onAdvance={passTurn}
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
          ),
        },
        {
          id: 'parent-shop',
          render: (open) => (
            <section className="scroll-mt-24">
              <CollapsibleSection id="parent-shop" title="🎁 Rewards" className="card mb-6 border-sunny-200" defaultOpen={open} reveal={revealFor('parent-shop')}>
                <p className="mb-4 text-grape-700">Kids spend their stars on these. Spent stars are never taken back.</p>
                <RewardsManager
                  rewards={rewards}
                  suggestions={rewardIdeas}
                  redemptions={redemptions}
                  run={refreshAfter}
                  onDecideIdea={decideRewardIdea}
                  onFulfill={(id) => refreshAfter(() => fulfillRedemption(id), 'Handed over! 🎁')}
                  focus={focus}
                />
              </CollapsibleSection>
            </section>
          ),
        },
      ])}

      {addingKid && (
        <Modal title="Add a kid" subtitle="Family member" onClose={() => setAddingKid(false)}>
          <AddKidForm parentName={user.full_name?.split(' ')[0]} onSubmit={addKid} onCancel={() => setAddingKid(false)} />
        </Modal>
      )}

      {log && (
        <Modal title={log.task.title} subtitle="History" onClose={() => setLog(null)}>
          <TaskHistory entries={log.entries} />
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
