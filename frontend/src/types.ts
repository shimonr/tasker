export type UserRole = 'admin' | 'parent' | 'child'

export interface User {
  id: number
  /** Kids may have no email. */
  email: string | null
  username?: string | null
  full_name?: string | null
  role: UserRole
  created_at: string
  family_id?: number | null
  family_name?: string | null
  avatar?: string | null
  /** A profile photo as a data URL; when set, it replaces the emoji avatar. */
  avatar_photo?: string | null
  /** The family's picture as a data URL, shown in the top bar in place of the 🎈. */
  family_photo?: string | null
  color?: string | null
  /** True for the parent who created the family: only they may reset it, change the invite link, or manage other parents. */
  is_family_owner?: boolean
  email_verified: boolean
}

export interface Token {
  access_token: string
  token_type: string
}

/** GET /api/health: the server's version and its environment name (from APP_ENV, e.g. "prod", "qa", "development"). */
export interface Health {
  status: string
  version: string
  environment: string
}

export interface SignupInput {
  family_name: string
  full_name: string
  email: string
  username?: string
  password: string
  avatar?: string | null
}

export interface JoinInput {
  invite_code: string
  role: 'parent' | 'child'
  full_name: string
  /** Required for a parent; null or left out for a kid. */
  email: string | null
  username?: string
  password: string
  avatar?: string | null
}

export interface Message {
  message: string
}

export interface FamilyView {
  id: number
  name: string
  invite_code: string
  /** The id of the parent who owns the family. */
  owner_id?: number
  members: User[]
  /** The family's picture as a data URL, or null for the 🏠 placeholder. */
  avatar_photo?: string | null
}

export interface FamilySummary {
  id: number
  name: string
  member_count: number
}

export type TaskStatus = 'pending' | 'in_progress' | 'failed' | 'completed'

export type TaskType = 'adhoc' | 'recurring' | 'rotating'

export type Recurrence = 'daily' | 'weekly' | 'monthly' | 'yearly'

export type Priority = 'Low' | 'Medium' | 'High'

export interface Assignment {
  id: number
  child_id: number
  completed: boolean
  completed_at?: string | null
  assigned_at: string
  rotation_order?: number | null
  is_active: boolean
  awaiting_approval: boolean
}

export interface Occurrence {
  id: number
  task_id: number
  occurrence_date: string
  status: TaskStatus
  completed_at?: string | null
  completed_by?: number | null
  awaiting_approval: boolean
}

export interface Task {
  id: number
  title: string
  description?: string | null
  due_date?: string | null
  start_date?: string | null
  priority?: string | null
  recurrence?: Recurrence | null
  task_type: TaskType
  status: TaskStatus
  requires_approval: boolean
  /** Gold stars a kid earns for finishing it. Missing on tasks saved before stars existed. */
  stars?: number
  created_by: number
  created_at: string
  assignments: Assignment[]
  occurrences: Occurrence[]
}

export interface TaskInput {
  title: string
  description?: string
  due_date?: string
  start_date?: string
  priority?: Priority
  /** 1 to 10. Left out, the server picks it from the priority. */
  stars?: number
  assignee_ids: number[]
  recurrence?: Recurrence
  task_type: TaskType
  requires_approval?: boolean
}

/** What happened to a mission, as the history shows it. */
export type LogKind = 'created' | 'completed' | 'approval_requested' | 'approved' | 'declined' | 'turn_passed' | 'reset' | 'edited'

/** One line of a mission's history, newest first. */
export interface StatusLog {
  id: number
  at: string
  kind: LogKind
  /** The kid this is about, or null when no kid is involved. */
  child_name: string | null
  /** For a repeating mission, the day it happened to (yyyy-mm-dd). */
  occurrence_date: string | null
  note: string | null
}

export interface Badge {
  key: string
  title: string
  emoji: string
  earned: boolean
}

export interface ChildStats {
  stars: number
  spent: number
  balance: number
  completed_count: number
  streak_days: number
  badges: Badge[]
}

export interface LeaderboardEntry extends ChildStats {
  child_id: number
  name: string
  avatar?: string | null
  color?: string | null
}

export interface ParentStats {
  total_tasks: number
  completed_tasks: number
  pending_tasks: number
  in_progress_tasks: number
  failed_tasks: number
  children: LeaderboardEntry[]
}

export interface NewUser {
  username?: string
  /** Optional for a kid; required otherwise. */
  email: string | null
  full_name?: string
  role: UserRole
  password: string
  family_id?: number
  avatar?: string | null
}

export type UserUpdate = Partial<Pick<User, 'username' | 'email' | 'full_name' | 'role'>>

export interface NewChild {
  full_name: string
  email?: string | null
  username?: string
  password: string
  avatar?: string
  color?: string
}

/** Changing a parent's email unverifies it and sends a new verification link. */
export interface ProfileUpdate {
  full_name?: string
  username?: string
  /** null clears a kid's email. */
  email?: string | null
  avatar?: string
  color?: string
}

export interface NewParent {
  full_name: string
  email: string
  username?: string
  password: string
  avatar?: string
}

export interface Reward {
  id: number
  name: string
  emoji?: string | null
  cost: number
  active: boolean
}

export interface RewardInput {
  name: string
  emoji?: string
  cost: number
}

export interface RewardUpdate {
  name?: string
  emoji?: string
  cost?: number
  active?: boolean
}

/** A starter reward idea from the family's reward bank. */
export interface RewardIdea {
  name: string
  emoji: string
  cost: number
}

/** A reward a kid asked a parent to add to the shop. */
export interface RewardSuggestion {
  id: number
  name: string
  emoji: string | null
  cost: number
  child_id: number
  child_name: string | null
  created_at: string
}

export interface RewardSuggestionInput {
  name: string
  emoji?: string | null
  /** 1 to 10 stars. */
  cost: number
}

/** A mission idea a kid sent to a parent for approval. */
export interface Suggestion {
  id: number
  title: string
  description: string | null
  child_id: number
  child_name: string
  created_at: string
}

export interface SuggestionInput {
  title: string
  description?: string | null
}

export interface Redemption {
  id: number
  reward_id?: number | null
  reward_name: string
  reward_emoji?: string | null
  child_id: number
  child_name: string
  cost: number
  status: 'requested' | 'fulfilled'
  created_at: string
  fulfilled_at?: string | null
}

export type AllowancePeriod = 'week' | 'month'

/** A change to a kid's gold coins: a bonus ("good") or a penalty ("bad"). */
export interface CoinChange {
  id: number
  kind: 'good' | 'bad'
  amount: number
  reason: string
  /** Null when the grown-up who made the change is no longer in the family. */
  parent_name: string | null
  created_at: string
}

export interface Allowance {
  /** Gold coins to reach in each period. Null when no target is set. */
  target: number | null
  period: AllowancePeriod
  /** Stars earned this period plus coin changes. Can drop below zero after penalties. */
  coins: number
  /** First day of the current period (yyyy-mm-dd). */
  period_start: string
  /** Last day of the current period (yyyy-mm-dd). */
  period_end: string
  earned: boolean
  /** Money paid when the goal is earned. Null when none is set. */
  amount: number | null
  /** HUF, USD, ILS or EUR. */
  currency: string
  /** This period's coin changes, newest first. */
  changes: CoinChange[]
}

export interface AllowanceTargetInput {
  /** 0 to 1000. Null clears the target. */
  target: number | null
  period: AllowancePeriod
  /** 0 or more. Null clears the amount. */
  amount?: number | null
  currency?: string
}

export interface CoinChangeInput {
  kind: 'good' | 'bad'
  /** 1 to 100 coins. */
  amount: number
  /** 1 to 200 characters. */
  reason: string
}

export interface WeekItem {
  task_id: number
  occurrence_id?: number | null
  title: string
  priority?: string | null
  child_id: number
  child_name: string
  status: TaskStatus
  awaiting_approval: boolean
  due_date?: string | null
}

export interface WeekView {
  start: string
  days: { date: string; items: WeekItem[] }[]
}

export interface PushConfig {
  /** The server's VAPID public key, or null when push is not configured on this server. */
  public_key: string | null
}

export interface PushSubscriptionInput {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

/** The kinds of inbox item the notification centre shows. */
export type NotificationKind =
  | 'mission_assigned'
  | 'your_turn'
  | 'mission_done'
  | 'approval_request'
  | 'approved'
  | 'declined'
  | 'mission_idea'
  | 'reward_request'
  | 'reward_idea'
  | 'reward_decision'
  | 'money_request'
  | 'money_decision'
  | 'coin_change'
  | 'allowance_earned'
  | 'announcement'
  | 'reply'

/** One item in someone's notification centre. Archived items are listed separately. */
export interface Notification {
  id: number
  kind: NotificationKind
  title: string
  body: string
  created_at: string
  from_name: string | null
  task_id: number | null
  reward_id: number | null
  archived: boolean
  /** True when the sender can get a reply (a kid's idea, a grown-up's question). */
  can_reply: boolean
  /** On a reply notification: the text it responded to. */
  quote?: string | null
  /** Where tapping the item goes: "task:<id>", "reward:<id>", "requests", "ideas", "suggestions", "approvals", "coins", "allowance", or null. */
  target?: string | null
  /** What a parent can do with the item right now, straight from the inbox. */
  actions: NotificationAction[]
}

export type NotificationAction = 'approve' | 'decline' | 'fulfill'

/** Email messages a parent can switch on or off. */
export interface EmailNotificationSettings {
  mission_done: boolean
  approval_requests: boolean
  reward_requests: boolean
  announcements: boolean
  allowance: boolean
}

export interface NotificationSettings {
  email: EmailNotificationSettings
}

export type AnnouncementAudience = 'all_kids' | 'all_parents' | 'specific'

export interface AnnouncementInput {
  /** 1 to 80 characters. */
  title: string
  /** 1 to 1000 characters. */
  message: string
  audience: AnnouncementAudience
  /** Only used for "specific": the people who get it. */
  recipient_ids: number[]
}

export interface Announcement extends AnnouncementInput {
  id: number
  recipient_count: number
  created_at: string
}

export type MoneyStatus = 'pending' | 'confirmed' | 'declined'

/** One entry in a kid's cash flow log. Positive: the parents owe the kid. Negative: the kid owes the parents. */
export interface MoneyTransaction {
  id: number
  amount: number
  reason: string
  status: MoneyStatus
  /** Null when the person who added it was deleted. */
  created_by_name: string | null
  /** `system` for the automatic weekly allowance entry. */
  created_by_role: 'parent' | 'child' | 'system'
  /** `allowance:<date>` for the automatic allowance entry, otherwise null. */
  source: string | null
  created_at: string
  decided_by_name: string | null
  decided_at: string | null
}

/** A kid's balance (the sum of the confirmed entries) and the whole log, newest first. */
export interface MoneyView {
  child_id: number
  currency: string
  balance: number
  transactions: MoneyTransaction[]
}

/** What a parent adds: confirmed at once. `amount` is signed and not zero. */
export interface ParentMoneyInput {
  amount: number
  reason: string
}

/** What a kid adds: a claim ("they owe me") or a debt ("I owe them"), pending until a parent decides. `amount` is positive. */
export interface ChildMoneyInput {
  direction: 'claim' | 'debt'
  amount: number
  reason: string
}

export type InvestmentStatus = 'upcoming' | 'running' | 'matured'

/** Money set aside to grow with simple interest (365-day year). The last four fields are worked out by the server. */
export interface Investment {
  id: number
  child_id?: number
  name: string
  principal: number
  start_date: string
  end_date: string
  /** Percent per year. */
  annual_rate: number
  created_at: string
  earned: number
  current_value: number
  final_value: number
  status: InvestmentStatus
}

export interface InvestmentInput {
  name: string
  principal: number
  start_date: string
  end_date: string
  annual_rate: number
}

export interface InvestmentsView {
  child_id: number
  currency: string
  items: Investment[]
  totals: { principal: number; current_value: number; final_value: number }
}

/** The summary page (GET /parent/summary and GET /child/summary). */
export interface MissionCounts {
  todo: number
  working: number
  waiting: number
  done: number
  overdue: number
  due_today: number
}

export type SummaryPeriod = 'week' | 'month'

export interface SummaryAllowance {
  target: number | null
  period: SummaryPeriod | null
  coins: number
  earned: boolean
  amount: number | null
}

export interface SummaryInvestment {
  name: string
  principal: number
  start_date: string
  end_date: string
  annual_rate: number
  earned: number
  current_value: number
  final_value: number
  status: InvestmentStatus
  currency: string
}

export interface ParentSummaryKid {
  child_id: number
  name: string
  avatar: string | null
  currency: string
  stars_earned: number
  stars_spent: number
  stars_balance: number
  streak_days: number
  badges_earned: number
  missions: MissionCounts
  allowance: SummaryAllowance
  money_balance: number
  investments_current_value: number
  investments_final_value: number
}

export interface ParentSummary {
  /** ISO UTC. */
  generated_at: string
  family_name: string
  kids: ParentSummaryKid[]
  attention: {
    approvals: { child_name: string; mission_title: string; task_id: number }[]
    reward_requests: { child_name: string; reward_name: string; created_at: string }[]
    money_requests: { child_name: string; amount: number; reason: string; created_at: string }[]
    mission_ideas: number
    reward_ideas: number
  }
  completed_last_7_days: { child_name: string; count: number }[]
  investments: (SummaryInvestment & { child_name: string })[]
}

export interface ChildSummary {
  generated_at: string
  name: string
  currency: string
  stars: { earned: number; spent: number; balance: number; streak_days: number; badges_earned: number; badges_total: number }
  missions: {
    counts: MissionCounts
    open: { task_id: number; title: string; kind: 'one_time' | 'repeating' | 'turns'; due_date: string | null; status: 'todo' | 'working' | 'waiting' | 'overdue' }[]
  }
  allowance: SummaryAllowance
  money: { balance: number; pending_count: number; recent: MoneyTransaction[] }
  investments: SummaryInvestment[]
  rewards: { waiting: { reward_name: string; created_at: string }[]; redeemed_count: number }
}
