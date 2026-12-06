import axios from 'axios'
import type {
  Allowance,
  AllowanceTargetInput,
  ChildStats,
  CoinChange,
  CoinChangeInput,
  FamilySummary,
  FamilyView,
  Health,
  JoinInput,
  Message,
  NewChild,
  NewParent,
  NewUser,
  Occurrence,
  ParentStats,
  ProfileUpdate,
  PushConfig,
  PushSubscriptionInput,
  Redemption,
  Reward,
  RewardIdea,
  RewardInput,
  RewardSuggestion,
  RewardSuggestionInput,
  RewardUpdate,
  SignupInput,
  StatusLog,
  Suggestion,
  SuggestionInput,
  Task,
  TaskInput,
  TaskStatus,
  Token,
  User,
  UserUpdate,
  WeekView,
  Announcement,
  AnnouncementInput,
  Notification,
  NotificationAction,
  NotificationSettings,
  ChildMoneyInput,
  InvestmentInput,
  Investment,
  InvestmentsView,
  MoneyTransaction,
  MoneyView,
  ParentMoneyInput,
  ChildSummary,
  ParentSummary,
} from './types'

// Same-origin "<base path>/api" by default (nginx or the Vite dev proxy forwards it to the backend).
const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || `${import.meta.env.BASE_URL}api`,
  timeout: 15000,
})

let onUnauthorized: () => void = () => {}

export const setUnauthorizedHandler = (handler: () => void) => {
  onUnauthorized = handler
}

export const setAuthToken = (token: string | null) => {
  if (token) {
    api.defaults.headers.common.Authorization = `Bearer ${token}`
  } else {
    delete api.defaults.headers.common.Authorization
  }
}

/** An API failure: the friendly message, plus the HTTP status when the server replied. */
export interface ApiError extends Error {
  status?: number
}

interface ValidationIssue {
  loc: (string | number)[]
  msg: string
}

export const messageFrom = (error: unknown): string => {
  if (axios.isAxiosError(error)) {
    const detail = error.response?.data?.detail
    if (detail === 'Email or username already registered') return 'Email address or username has already been used.'
    if (typeof detail === 'string') return detail
    if (Array.isArray(detail)) {
      return (detail as ValidationIssue[]).map((issue) => `${issue.loc[issue.loc.length - 1]}: ${issue.msg}`).join(' ')
    }
    if (!error.response) return "Can't reach the server. Check your connection and try again."
  }
  return 'Something went wrong. Please try again.'
}

api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (axios.isAxiosError(error) && error.response?.status === 401 && error.config?.url !== '/token') {
      onUnauthorized()
    }
    const failure: ApiError = new Error(messageFrom(error))
    failure.status = error.response?.status
    return Promise.reject(failure)
  },
)

const data = <T>(request: Promise<{ data: T }>) => request.then((response) => response.data)

export const login = (username: string, password: string) =>
  data<Token>(api.post('/token', new URLSearchParams({ username, password })))
export const forgotPassword = (email: string) => data<{ message: string }>(api.post('/auth/forgot-password', { email }))
export const resetPasswordWithToken = (token: string, newPassword: string) =>
  data<{ message: string }>(api.post('/auth/reset-password', { token, new_password: newPassword }))
export const getMe = () => data<User>(api.get('/me'))
export const signup = (input: SignupInput) => data<Message>(api.post('/auth/signup', input))
export const joinFamily = (input: JoinInput) => data<Message>(api.post('/auth/join', input))
export const verifyEmail = (token: string) => data<Message>(api.post('/auth/verify-email', { token }))
export const resendVerification = (email: string) => data<Message>(api.post('/auth/resend-verification', { email }))
export const changePassword = (currentPassword: string, newPassword: string) =>
  data<Token>(api.post('/me/password', { current_password: currentPassword, new_password: newPassword }))
export const updateProfile = (profile: ProfileUpdate) => data<User>(api.put('/me/profile', profile))
export const uploadPhoto = (dataUrl: string) => data<User>(api.put('/me/photo', { data_url: dataUrl }))
export const removePhoto = () => data<User>(api.delete('/me/photo'))
/** Has the server turn a HEIC picture into a JPEG (the browser cannot show HEIC). Resolves with the JPEG bytes. */
export const convertHeic = (file: Blob) =>
  data<Blob>(api.post('/me/photo/convert', file, { responseType: 'blob', headers: { 'Content-Type': 'application/octet-stream' } }))
export const fetchHealth = () => data<Health>(api.get('/health'))

export const fetchUsers = () => data<User[]>(api.get('/admin/users'))
export const createUser = (user: NewUser) => data<User>(api.post('/admin/users', user))
export const updateUser = (userId: number, user: UserUpdate) => data<User>(api.put(`/admin/users/${userId}`, user))
export const deleteUser = (userId: number) => data(api.delete(`/admin/users/${userId}`))
export const resetPassword = (email: string, password: string) =>
  data(api.post('/admin/reset-password', { email, new_password: password }))

export const fetchFamily = () => data<FamilyView>(api.get('/family'))
export const putFamilyPhoto = (dataUrl: string) => data<FamilyView>(api.put('/parent/family/photo', { data_url: dataUrl }))
export const deleteFamilyPhoto = () => data<FamilyView>(api.delete('/parent/family/photo'))
/** Clears the family's tasks, rewards, requests, coins, notifications and announcements. `confirm` must be the family's exact name; only the family owner may do it, with their password. */
export const resetFamily = (confirm: string, password: string) => data<Message>(api.post('/parent/family/reset', { confirm, password }))
/** The family owner replaces the invite code: the old link stops working. */
export const regenerateInviteCode = () => data<FamilyView>(api.post('/parent/family/invite-code/regenerate'))
export const fetchChildren = () => data<User[]>(api.get('/parent/children'))
export const createChild = (child: NewChild) => data<User>(api.post('/parent/children', child))
export const createParent = (parent: NewParent) => data<User>(api.post('/parent/parents', parent))
export const updateMember = (memberId: number, member: ProfileUpdate) => data<User>(api.put(`/parent/members/${memberId}`, member))
export const deleteMember = (memberId: number) => data<Message>(api.delete(`/parent/members/${memberId}`))
/** A grown-up sets a new password for a kid in the family. */
export const setMemberPassword = (memberId: number, password: string) =>
  data<Message>(api.put(`/parent/members/${memberId}/password`, { password }))
export const fetchParentTasks = () => data<Task[]>(api.get('/parent/tasks'))
export const fetchStats = () => data<ParentStats>(api.get('/parent/tasks/stats'))
export const createTask = (task: TaskInput) => data<Task>(api.post('/parent/tasks', task))
export const updateTask = (taskId: number, task: TaskInput) => data<Task>(api.put(`/parent/tasks/${taskId}`, task))
export const deleteTask = (taskId: number) => data(api.delete(`/parent/tasks/${taskId}`))
export const advanceTask = (taskId: number) => data<Task>(api.post(`/parent/tasks/${taskId}/advance`))
export const fetchTaskLogs = (taskId: number) => data<StatusLog[]>(api.get(`/parent/tasks/${taskId}/log`))
export const updateTaskStatus = (taskId: number, status: TaskStatus) => data(api.post(`/tasks/${taskId}/status`, { status }))
export const updateOccurrenceStatus = (occurrenceId: number, status: TaskStatus) =>
  data<Occurrence>(api.put(`/occurrences/${occurrenceId}/status`, { status }))
export const approveTask = (taskId: number, childId: number) => data<Task>(api.post(`/parent/tasks/${taskId}/approve`, { child_id: childId }))
export const rejectTask = (taskId: number, childId: number) => data<Task>(api.post(`/parent/tasks/${taskId}/reject`, { child_id: childId }))
export const approveOccurrence = (occurrenceId: number) => data<Occurrence>(api.post(`/parent/occurrences/${occurrenceId}/approve`))
export const rejectOccurrence = (occurrenceId: number) => data<Occurrence>(api.post(`/parent/occurrences/${occurrenceId}/reject`))
export const fetchWeek = (start?: string) => data<WeekView>(api.get('/parent/week', { params: { start } }))
export const fetchRewards = () => data<Reward[]>(api.get('/parent/rewards'))
export const createReward = (reward: RewardInput) => data<Reward>(api.post('/parent/rewards', reward))
export const updateReward = (rewardId: number, reward: RewardUpdate) => data<Reward>(api.put(`/parent/rewards/${rewardId}`, reward))
export const deleteReward = (rewardId: number) => data(api.delete(`/parent/rewards/${rewardId}`))
export const fetchRewardBank = () => data<RewardIdea[]>(api.get('/parent/reward-bank'))
export const fetchRewardSuggestions = () => data<RewardSuggestion[]>(api.get('/parent/reward-suggestions'))
export const approveRewardSuggestion = (suggestionId: number, cost: number) =>
  data<Reward>(api.post(`/parent/reward-suggestions/${suggestionId}/approve`, { cost }))
export const declineRewardSuggestion = (suggestionId: number) => data<Message>(api.post(`/parent/reward-suggestions/${suggestionId}/decline`))
export const fetchRedemptions = () => data<Redemption[]>(api.get('/parent/redemptions'))
export const fulfillRedemption = (redemptionId: number) => data<Redemption>(api.post(`/parent/redemptions/${redemptionId}/fulfill`))
export const fetchAdminFamilies = () => data<FamilySummary[]>(api.get('/admin/families'))
export const fetchTaskBank = () => data<string[]>(api.get('/parent/task-bank'))
export const fetchSuggestions = () => data<Suggestion[]>(api.get('/parent/suggestions'))
export const approveSuggestion = (suggestionId: number) => data<Task>(api.post(`/parent/suggestions/${suggestionId}/approve`))
export const declineSuggestion = (suggestionId: number) => data<Message>(api.post(`/parent/suggestions/${suggestionId}/decline`))
export const fetchKidAllowance = (childId: number) => data<Allowance>(api.get(`/parent/children/${childId}/allowance`))
export const setAllowanceTarget = (childId: number, input: AllowanceTargetInput) =>
  data<Allowance>(api.put(`/parent/children/${childId}/allowance`, input))
export const addCoinChange = (childId: number, change: CoinChangeInput) => data<CoinChange>(api.post(`/parent/children/${childId}/coin-changes`, change))
export const deleteCoinChange = (changeId: number) => data<Message>(api.delete(`/parent/coin-changes/${changeId}`))

export const fetchChildTasks = () => data<Task[]>(api.get('/child/tasks'))
export const fetchChildStats = () => data<ChildStats>(api.get('/child/stats'))
export const completeTask = (taskId: number) => data(api.post(`/child/tasks/${taskId}/complete`))
export const completeOccurrence = (occurrenceId: number) => data<Occurrence>(api.post(`/occurrences/${occurrenceId}/complete`))
export const fetchChildRewards = () => data<Reward[]>(api.get('/child/rewards'))
export const redeemReward = (rewardId: number) => data<Redemption>(api.post(`/child/rewards/${rewardId}/redeem`))
export const fetchChildRedemptions = () => data<Redemption[]>(api.get('/child/redemptions'))
export const fetchChildAllowance = () => data<Allowance>(api.get('/child/allowance'))
export const suggestMission = (suggestion: SuggestionInput) => data<Suggestion>(api.post('/child/suggestions', suggestion))
export const suggestReward = (suggestion: RewardSuggestionInput) => data<RewardSuggestion>(api.post('/child/reward-suggestions', suggestion))

export const fetchPushConfig = () => data<PushConfig>(api.get('/push/config'))
export const subscribePush = (subscription: PushSubscriptionInput) => data<Message>(api.post('/me/push-subscriptions', subscription))
export const unsubscribePush = (endpoint: string) => data<Message>(api.delete('/me/push-subscriptions', { data: { endpoint } }))

export const fetchNotifications = (archived: boolean) => data<Notification[]>(api.get('/me/notifications', { params: { archived } }))
export const dismissNotification = (notificationId: number) => data<Message>(api.post(`/me/notifications/${notificationId}/dismiss`))
export const archiveNotification = (notificationId: number) => data<Notification>(api.post(`/me/notifications/${notificationId}/archive`))
export const restoreNotification = (notificationId: number) => data<Notification>(api.post(`/me/notifications/${notificationId}/restore`))
export const notificationAction = (notificationId: number, action: NotificationAction) =>
  data<Message>(api.post(`/me/notifications/${notificationId}/action`, { action }))
export const replyToNotification = (notificationId: number, message: string) =>
  data<Message>(api.post(`/me/notifications/${notificationId}/reply`, { message }))
export const fetchNotificationSettings = () => data<NotificationSettings>(api.get('/me/notification-settings'))
export const saveNotificationSettings = (settings: NotificationSettings) => data<NotificationSettings>(api.put('/me/notification-settings', settings))
export const sendAnnouncement = (announcement: AnnouncementInput) => data<Announcement>(api.post('/parent/announcements', announcement))

export const fetchKidMoney = (childId: number) => data<MoneyView>(api.get(`/parent/children/${childId}/money`))
export const addMoneyTransaction = (childId: number, input: ParentMoneyInput) =>
  data<MoneyTransaction>(api.post(`/parent/children/${childId}/money/transactions`, input))
export const decideMoneyTransaction = (transactionId: number, approve: boolean) =>
  data<MoneyTransaction>(api.post(`/parent/money/transactions/${transactionId}/decide`, { approve }))
export const fetchKidInvestments = (childId: number) => data<InvestmentsView>(api.get(`/parent/children/${childId}/investments`))
export const createInvestment = (childId: number, input: InvestmentInput) =>
  data<Investment>(api.post(`/parent/children/${childId}/investments`, input))
export const updateInvestment = (investmentId: number, input: InvestmentInput) =>
  data<Investment>(api.put(`/parent/investments/${investmentId}`, input))
export const deleteInvestment = (investmentId: number) => data(api.delete(`/parent/investments/${investmentId}`))
export const setKidCurrency = (childId: number, currency: string) =>
  data<{ currency: string }>(api.put(`/parent/children/${childId}/currency`, { currency }))

export const fetchChildMoney = () => data<MoneyView>(api.get('/child/money'))
export const addChildMoneyTransaction = (input: ChildMoneyInput) => data<MoneyTransaction>(api.post('/child/money/transactions', input))
export const fetchChildInvestments = () => data<InvestmentsView>(api.get('/child/investments'))

export const fetchParentSummary = () => data<ParentSummary>(api.get('/parent/summary'))
export const fetchChildSummary = () => data<ChildSummary>(api.get('/child/summary'))

export default api
