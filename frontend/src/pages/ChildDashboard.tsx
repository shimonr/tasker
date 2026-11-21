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
import { takeAllowanceCelebration } from '../lib/allowance'
import { takeNewBadges } from '../lib/badges'
import { celebrationsEnabled } from '../lib/celebrations'
import { currentOccurrence, userName } from '../lib/tasks'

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
  const [celebrations, setCelebrations] = useState(0)
  const [editingProfile, setEditingProfile] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  const [suggestingReward, setSuggestingReward] = useState(false)
  /** Badges earned since the kid was last celebrated, shown one at a time. */
  const [badgeQueue, setBadgeQueue] = useState<Badge[]>([])
  /** The allowance period just unlocked, shown once it is earned. */
  const [unlocked, setUnlocked] = useState<Allowance | null>(null)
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
  }, [user.id])

  useEffect(() => {
    attempt(load)
  }, [attempt, load])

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

  const isDone = (task: Task) =>
    task.task_type === 'recurring'
      ? currentOccurrence(task)?.status === 'completed'
      : Boolean(task.assignments.find((a) => a.child_id === user.id)?.completed)
  const doneCount = tasks.filter(isDone).length

  return (
    <div className="mx-auto max-w-5xl px-4 pb-16">
      <Navbar user={user} onLogout={onLogout} />
      {toast}
      {celebrations > 0 && <Confetti key={celebrations} />}

      {allowance && (
        <>
          <CoinProgress allowance={allowance} viewer="kid" />
          <CollapsibleSection id="kid-coins" title="🪙 Coin changes this period" className="card mb-8 border-leaf-200">
            <CoinChangeList changes={allowance.changes} />
          </CollapsibleSection>
        </>
      )}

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
      </section>

      <NotificationCenter user={user} />

      {loaded && (
        <CollapsibleSection id="kid-missions" title="📋 My missions" className="">
          <TaskSections
            tasks={[...tasks].sort((a, b) => Number(isDone(a)) - Number(isDone(b)))}
            empty={<>🎈 No tasks right now. Go play!</>}
            renderTask={(task) => (
              <TaskCard
                key={task.id}
                task={task}
                viewer="child"
                childId={user.id}
                onComplete={(taskId) => finish(() => completeTask(taskId), task.requires_approval)}
                onCompleteOccurrence={(occurrenceId) => finish(() => completeOccurrence(occurrenceId), task.requires_approval)}
                onStart={(taskId) => attempt(() => updateTaskStatus(taskId, 'in_progress').then(load), "Go go go! 🚀")}
              />
            )}
          />
        </CollapsibleSection>
      )}

      <CollapsibleSection id="kid-shop" title="🛍️ Reward shop" className="card mt-8 border-sunny-200">
        <p className="mb-4 text-grape-700">You have ⭐ {stats.balance} to spend.</p>
        <RewardShop rewards={rewards} balance={stats.balance} onRedeem={redeem} />
      </CollapsibleSection>

      <CollapsibleSection id="kid-suggest" title="💡 Reward ideas" className="card mt-8 border-sunny-200">
        <button type="button" className="btn-sunny btn-sm" onClick={() => setSuggestingReward(true)}>
          💡 Suggest a reward
        </button>
      </CollapsibleSection>

      <CollapsibleSection id="kid-badges" title="🏅 My badges" className="card mt-8 border-grape-100">
        <BadgeGrid badges={stats.badges} />
      </CollapsibleSection>

      <CollapsibleSection id="kid-rewards" title="🎁 My rewards" className="card mt-8 border-bubble-200">
        <RedemptionList redemptions={redemptions} emptyText="Nothing yet. Save up your stars and pick a treat! ⭐" />
      </CollapsibleSection>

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
          caption={unlocked.target === null ? 'You reached your goal!' : `You reached your goal of ${unlocked.target} gold coins`}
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
