import { useCallback, useEffect, useState } from 'react'
import {
  completeOccurrence,
  completeTask,
  fetchChildAllowance,
  fetchChildRedemptions,
  fetchChildRewards,
  fetchChildStats,
  fetchChildTasks,
  redeemReward,
  suggestMission,
  suggestReward,
  updateProfile,
  updateTaskStatus,
} from '../api'
import type { Allowance, Badge, ChildStats, ProfileUpdate, Redemption, Reward, RewardSuggestionInput, SuggestionInput, Task, User } from '../types'
import Avatar from '../components/Avatar'
import BadgeCelebration, { Celebration } from '../components/BadgeCelebration'
import BadgeGrid from '../components/BadgeGrid'
import CollapsibleSection from '../components/CollapsibleSection'
import CoinChangeList from '../components/CoinChangeList'
import CoinProgress from '../components/CoinProgress'
import MoneySection from '../components/MoneySection'
import Confetti from '../components/Confetti'
import Modal from '../components/Modal'
import Navbar from '../components/Navbar'
import NotificationCenter from '../components/NotificationCenter'
import ProfileEditor from '../components/ProfileEditor'
import RedemptionList from '../components/RedemptionList'
import RewardShop from '../components/RewardShop'
import SuggestMissionForm from '../components/SuggestMissionForm'
import SuggestRewardForm from '../components/SuggestRewardForm'
import TaskCard from '../components/TaskCard'
import TaskSections from '../components/TaskSections'
import { useToast } from '../components/Toast'
import ViewToggle, { type ViewMode } from '../components/ViewToggle'
import { celebrationCaption, takeAllowanceCelebration } from '../lib/allowance'
import { takeNewBadges } from '../lib/badges'
import { useAutoRefresh } from '../lib/autoRefresh'
import { revealSection } from '../lib/reveal'
import { celebrationsEnabled } from '../lib/celebrations'
import { layoutSections } from '../lib/layout'
import { countMissions, filterMissions, isMissionDone, MISSION_FILTERS, MISSION_STATUSES, openTargetFor, type MissionFilter, type MissionStatus } from '../lib/missionStatus'
import { todayInput, userName } from '../lib/tasks'

interface ChildDashboardProps {
  user: User
  onLogout: () => void
  onUserChange: (user: User) => void
}

function StatBubble({ emoji, value, label, className }: { emoji: string; value: number; label: string; className: string }) {
  return (
    <div className={`flex flex-col items-center rounded-3xl border-b-4 px-2 py-3 text-center ${className}`}>
      <span className="text-3xl" aria-hidden="true">
        {emoji}
      </span>
      <span className="text-2xl font-bold sm:text-3xl">{value}</span>
      <span className="text-xs font-semibold uppercase tracking-wide sm:text-sm">{label}</span>
    </div>
  )
}

export default function ChildDashboard({ user, onLogout, onUserChange }: ChildDashboardProps) {
  const [tasks, setTasks] = useState<Task[]>([])
  const [stats, setStats] = useState<ChildStats>({ stars: 0, spent: 0, balance: 0, completed_count: 0, streak_days: 0, badges: [] })
  const [rewards, setRewards] = useState<Reward[]>([])
  const [redemptions, setRedemptions] = useState<Redemption[]>([])
  const [allowance, setAllowance] = useState<Allowance | null>(null)
  const [loaded, setLoaded] = useState(false)
  /** Raised on every load, so the money section loads its own data again. */
  const [version, setVersion] = useState(0)
  const [celebrations, setCelebrations] = useState(0)
  const [editingProfile, setEditingProfile] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  const [suggestingReward, setSuggestingReward] = useState(false)
  /** Badges earned since the kid was last celebrated, shown one at a time. */
  const [badgeQueue, setBadgeQueue] = useState<Badge[]>([])
  /** The allowance period just unlocked, shown once it is earned. */
  const [unlocked, setUnlocked] = useState<Allowance | null>(null)
  /** The mission filter: set by a status button or a notification. */
  const [missionFilter, setMissionFilter] = useState<MissionFilter>('all')
  const [missionsView, setMissionsView] = useState<ViewMode>(() => (localStorage.getItem('kid-missions-view') === 'list' ? 'list' : 'cards'))
  /** Opens a section. `n` changes on every tap, so a section that was closed opens again. */
  const [reveal, setReveal] = useState<{ id: string; n: number } | null>(null)
  /** Scrolls to a section once it is on the page. */
  const [jump, setJump] = useState<{ id: string; n: number } | null>(null)
  /** The mission a notification opened: it scrolls into view and flashes. */
  const [flash, setFlash] = useState<{ taskId: number; n: number } | null>(null)
  const { toast, attempt } = useToast()

  const load = useCallback(async () => {
    const [nextTasks, nextStats, nextRewards, nextRedemptions, nextAllowance] = await Promise.all([
      fetchChildTasks(),
      fetchChildStats(),
      fetchChildRewards(),
      fetchChildRedemptions(),
      fetchChildAllowance(),
    ])
    setTasks(nextTasks)
    setStats(nextStats)
    const newBadges = takeNewBadges(user.id, nextStats.badges)
    if (newBadges.length > 0) setBadgeQueue((queue) => [...queue, ...newBadges])
    setRewards(nextRewards)
    setRedemptions(nextRedemptions)
    setAllowance(nextAllowance)
    if (takeAllowanceCelebration(user.id, nextAllowance, celebrationsEnabled())) setUnlocked(nextAllowance)
    setLoaded(true)
    setVersion((n) => n + 1)
  }, [user.id])

  useEffect(() => {
    attempt(load)
  }, [attempt, load])

  useAutoRefresh(['/child/tasks', '/child/rewards', '/child/redemptions', '/child/stats', '/child/allowance', '/child/money', '/child/investments', '/me/notifications'], load)

  useEffect(() => {
    if (jump) document.getElementById(jump.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [jump])

  /** Opens a section and scrolls to it. Its heading is always on the page, so the scroll does not wait for the body. */
  const showSection = (sectionId: string) => {
    setReveal((current) => ({ id: sectionId, n: (current?.n ?? 0) + 1 }))
    setJump((current) => ({ id: sectionId, n: (current?.n ?? 0) + 1 }))
  }

  /** A status button: shows the missions with that status, in the missions section. */
  const showStatus = (status: MissionStatus) => {
    setMissionFilter(status)
    revealSection('kid-missions')
  }

  /** A notification tap. One mission card is shown in full and flashes; a section opens. Unknown targets do nothing. */
  const openTarget = (target: string | null) => {
    const found = openTargetFor(target)
    if (!found) return
    if (found.kind === 'section') return showSection(found.sectionId)
    if (!tasks.some((task) => task.id === found.taskId)) return
    setMissionFilter('all')
    setReveal((current) => ({ id: 'kid-missions', n: (current?.n ?? 0) + 1 }))
    setFlash((current) => ({ taskId: found.taskId, n: (current?.n ?? 0) + 1 }))
  }

  const chooseView = (view: ViewMode) => {
    setMissionsView(view)
    localStorage.setItem('kid-missions-view', view)
  }

  const revealFor = (sectionId: string) => (reveal?.id === sectionId ? reveal.n : undefined)

  /** Tasks that need a grown-up's yes just say so, and do not celebrate yet. */
  const finish = async (action: () => Promise<unknown>, needsApproval: boolean) => {
    const done = await attempt(() => action().then(load), needsApproval ? 'Sent to your parent to approve 📬' : 'Awesome job! You earned stars ⭐')
    if (done && !needsApproval) setCelebrations((n) => n + 1)
  }

  const redeem = (reward: Reward) =>
    attempt(() => redeemReward(reward.id).then(load), `${reward.name} requested! A grown-up will hand it over 🎁`)

  const sendSuggestion = async (suggestion: SuggestionInput) => {
    if (await attempt(() => suggestMission(suggestion), 'Sent to your parent for approval 💌')) setSuggesting(false)
  }

  const sendRewardSuggestion = async (suggestion: RewardSuggestionInput) => {
    if (await attempt(() => suggestReward(suggestion), 'Sent to your parent for approval 💌')) setSuggestingReward(false)
  }

  const saveProfile = (profile: ProfileUpdate) =>
    attempt(async () => {
      onUserChange(await updateProfile(profile))
      setEditingProfile(false)
    }, 'Looking good! ✨')

  const today = todayInput()
  const doneCount = tasks.filter((task) => isMissionDone(task, user.id)).length
  const counts = countMissions(tasks, user.id, today)
  const missions = filterMissions([...tasks].sort((a, b) => Number(isMissionDone(a, user.id)) - Number(isMissionDone(b, user.id))), user.id, missionFilter, today)

  return (
    <div className="mx-auto max-w-5xl px-4 pb-16">
      <Navbar user={user} onLogout={onLogout} shortcutsFor="kid" />
      {toast}
      {celebrations > 0 && <Confetti key={celebrations} />}

      <section className="card mb-8 border-sunny-200 bg-gradient-to-br from-sunny-100 via-white to-bubble-50">
        <div className="flex items-center gap-4">
          <Avatar user={user} className="h-20 w-20 text-5xl shadow-chunky" />
          <div className="min-w-0 flex-1">
            <h1 className="text-3xl text-grape-900 sm:text-4xl">Hi {userName(user).split(' ')[0]}! 👋</h1>
            <p className="text-grape-700">Ready for today's adventure?</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className="btn-ghost btn-sm" onClick={() => setEditingProfile(true)}>
                ✏️ Edit my look
              </button>
              <button type="button" className="btn-sunny btn-sm" onClick={() => setSuggesting(true)}>
                💡 Suggest a mission
              </button>
            </div>
          </div>
        </div>
        <div className="mt-5 grid grid-cols-3 gap-3">
          <StatBubble emoji="⭐" value={stats.balance} label="Stars" className="border-sunny-400 bg-sunny-200 text-grape-900" />
          <StatBubble emoji="🔥" value={stats.streak_days} label="Day streak" className="border-tangy-600 bg-tangy-400 text-white" />
          <StatBubble emoji="✅" value={stats.completed_count} label="Done" className="border-leaf-600 bg-leaf-400 text-white" />
        </div>
        <p className="mt-3 text-center text-sm font-semibold text-grape-700">
          You've earned {stats.stars} stars in all and spent {stats.spent}.
        </p>
        {tasks.length > 0 && (
          <div className="mt-5">
            <div className="mb-1 flex justify-between text-sm font-semibold text-grape-700">
              <span>Today's progress</span>
              <span>
                {doneCount} of {tasks.length} done
              </span>
            </div>
            <div
              className="h-5 overflow-hidden rounded-full bg-white ring-2 ring-grape-100"
              role="progressbar"
              aria-label="Today's progress"
              aria-valuemin={0}
              aria-valuemax={tasks.length}
              aria-valuenow={doneCount}
            >
              <div
                className="h-full rounded-full bg-gradient-to-r from-bubble-400 via-sunny-300 to-leaf-400 transition-all duration-700"
                style={{ width: `${(doneCount / tasks.length) * 100}%` }}
              />
            </div>
          </div>
        )}
        <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {MISSION_STATUSES.map(({ key, label }) => (
            <button
              key={key}
              type="button"
              className="btn-ghost btn-sm w-full justify-between"
              title={`Show ${label} missions`}
              aria-label={`${label}: ${counts[key]}`}
              onClick={() => showStatus(key)}
            >
              <span>{label}</span>
              <span className="chip bg-white text-grape-900 shadow-chunky" aria-hidden="true">
                {counts[key]}
              </span>
            </button>
          ))}
        </div>
      </section>

      {layoutSections('kid', [
        {
          id: 'kid-gold',
          render: (open) =>
            allowance && (
              <CollapsibleSection id="kid-gold" title="🪙 Gold coins" className="mb-8 scroll-mt-24" defaultOpen={open} reveal={revealFor('kid-gold')}>
                <div className="space-y-4">
                  <CoinProgress allowance={allowance} viewer="kid" />
                  <CoinChangeList changes={allowance.changes} />
                </div>
              </CollapsibleSection>
            ),
        },
        {
          id: 'kid-money',
          render: (open) =>
            loaded && <MoneySection id="kid-money" viewer="kid" version={version} defaultOpen={open} reveal={revealFor('kid-money')} />,
        },
        {
          id: 'kid-notifications',
          render: (open) => <NotificationCenter id="kid-notifications" user={user} onOpen={openTarget} onAction={load} defaultOpen={open} />,
        },
        {
          id: 'kid-missions',
          render: (open) =>
            loaded && (
              <CollapsibleSection id="kid-missions" title="📋 My missions" className="scroll-mt-24" defaultOpen={open} reveal={revealFor('kid-missions')}>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <div role="group" aria-label="Show missions" className="flex flex-wrap gap-2">
                    {MISSION_FILTERS.map(({ key, label }) => (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={missionFilter === key}
                        onClick={() => setMissionFilter(key)}
                        className={`${missionFilter === key ? 'btn-primary' : 'btn-ghost'} btn-sm`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <ViewToggle value={missionsView} onChange={chooseView} />
                </div>
                <TaskSections
                  tasks={missions}
                  empty={missionFilter === 'all' ? <>🎈 No tasks right now. Go play!</> : <>Nothing here right now. Try another one! 🎈</>}
                  renderTask={(task) => (
                    <TaskCard
                      key={task.id}
                      task={task}
                      variant={missionsView === 'list' ? 'list' : 'card'}
                      viewer="child"
                      childId={user.id}
                      flash={flash?.taskId === task.id ? flash.n : undefined}
                      onComplete={(taskId) => finish(() => completeTask(taskId), task.requires_approval)}
                      onCompleteOccurrence={(occurrenceId) => finish(() => completeOccurrence(occurrenceId), task.requires_approval)}
                      onStart={(taskId) => attempt(() => updateTaskStatus(taskId, 'in_progress').then(load), "Go go go! 🚀")}
                    />
                  )}
                />
              </CollapsibleSection>
            ),
        },
        {
          id: 'kid-shop',
          render: (open) => (
            <CollapsibleSection id="kid-shop" title="🛍️ Reward shop" className="card mt-8 scroll-mt-24 border-sunny-200" defaultOpen={open}>
              <p className="mb-4 text-grape-700">You have ⭐ {stats.balance} to spend.</p>
              <RewardShop rewards={rewards} balance={stats.balance} onRedeem={redeem} />
            </CollapsibleSection>
          ),
        },
        {
          id: 'kid-suggest',
          render: (open) => (
            <CollapsibleSection id="kid-suggest" title="💡 Reward ideas" className="card mt-8 scroll-mt-24 border-sunny-200" defaultOpen={open} reveal={revealFor('kid-suggest')}>
              <button type="button" className="btn-sunny btn-sm" onClick={() => setSuggestingReward(true)}>
                💡 Suggest a reward
              </button>
            </CollapsibleSection>
          ),
        },
        {
          id: 'kid-badges',
          render: (open) => (
            <CollapsibleSection id="kid-badges" title="🏅 My badges" className="card mt-8 border-grape-100" defaultOpen={open}>
              <BadgeGrid badges={stats.badges} />
            </CollapsibleSection>
          ),
        },
        {
          id: 'kid-rewards',
          render: (open) => (
            <CollapsibleSection id="kid-rewards" title="🎁 My rewards" className="card mt-8 scroll-mt-24 border-bubble-200" defaultOpen={open} reveal={revealFor('kid-rewards')}>
              <RedemptionList redemptions={redemptions} emptyText="Nothing yet. Save up your stars and pick a treat! ⭐" />
            </CollapsibleSection>
          ),
        },
      ])}

      {editingProfile && (
        <Modal title="My look" subtitle="Make it yours" onClose={() => setEditingProfile(false)}>
          <ProfileEditor user={user} onSave={saveProfile} />
        </Modal>
      )}

      {suggesting && (
        <Modal title="Suggest a mission" subtitle="Your idea goes to a grown-up" onClose={() => setSuggesting(false)}>
          <SuggestMissionForm onSubmit={sendSuggestion} onCancel={() => setSuggesting(false)} />
        </Modal>
      )}

      {badgeQueue.length > 0 && (
        <BadgeCelebration key={badgeQueue[0].key} badge={badgeQueue[0]} onClose={() => setBadgeQueue((queue) => queue.slice(1))} />
      )}

      {unlocked && badgeQueue.length === 0 && (
        <Celebration
          title="🎉 Allowance unlocked! 🪙"
          subtitle="Goal reached"
          emoji="🪙"
          caption={celebrationCaption(unlocked)}
          onClose={() => setUnlocked(null)}
        />
      )}

      {suggestingReward && (
        <Modal title="Suggest a reward" subtitle="Your idea goes to a grown-up" onClose={() => setSuggestingReward(false)}>
          <SuggestRewardForm onSubmit={sendRewardSuggestion} onCancel={() => setSuggestingReward(false)} />
        </Modal>
      )}
    </div>
  )
}
