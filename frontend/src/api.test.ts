import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios'
import api, * as client from './api'

type Reply = { status: number; data?: unknown } | 'network'
let reply: Reply
let requests: InternalAxiosRequestConfig[]

beforeEach(() => {
  reply = { status: 200, data: { ok: true } }
  requests = []
  api.defaults.adapter = async (config) => {
    requests.push(config)
    if (reply === 'network') throw new AxiosError('Network Error', 'ERR_NETWORK', config)
    const response = { data: reply.data, status: reply.status, statusText: 'x', headers: {}, config }
    if (reply.status >= 400) throw new AxiosError('fail', 'ERR_BAD_RESPONSE', config, null, response)
    return response
  }
})

const last = () => requests[requests.length - 1]

describe('api client', () => {
  it('sends each call to the right endpoint and unwraps data', async () => {
    const calls: [() => Promise<unknown>, string, string, unknown?][] = [
      [() => client.forgotPassword('a@b.c'), 'post', '/auth/forgot-password', { email: 'a@b.c' }],
      [() => client.resetPasswordWithToken('tok', 'pw'), 'post', '/auth/reset-password', { token: 'tok', new_password: 'pw' }],
      [() => client.getMe(), 'get', '/me'],
      [() => client.fetchUsers(), 'get', '/admin/users'],
      [() => client.createUser({ email: 'a@b.c', role: 'child', password: 'pw' }), 'post', '/admin/users'],
      [() => client.updateUser(4, { full_name: 'X' }), 'put', '/admin/users/4', { full_name: 'X' }],
      [() => client.deleteUser(4), 'delete', '/admin/users/4'],
      [() => client.resetPassword('a@b.c', 'pw'), 'post', '/admin/reset-password', { email: 'a@b.c', new_password: 'pw' }],
      [() => client.fetchChildren(), 'get', '/parent/children'],
      [() => client.fetchParentTasks(), 'get', '/parent/tasks'],
      [() => client.fetchStats(), 'get', '/parent/tasks/stats'],
      [() => client.createTask({ title: 't', assignee_ids: [], task_type: 'adhoc' }), 'post', '/parent/tasks'],
      [() => client.updateTask(5, { title: 't', assignee_ids: [], task_type: 'adhoc' }), 'put', '/parent/tasks/5'],
      [() => client.deleteTask(5), 'delete', '/parent/tasks/5'],
      [() => client.advanceTask(5), 'post', '/parent/tasks/5/advance'],
      [() => client.fetchTaskLogs(5), 'get', '/parent/tasks/5/log'],
      [() => client.updateTaskStatus(5, 'failed'), 'post', '/tasks/5/status', { status: 'failed' }],
      [() => client.updateOccurrenceStatus(7, 'completed'), 'put', '/occurrences/7/status', { status: 'completed' }],
      [() => client.fetchChildTasks(), 'get', '/child/tasks'],
      [() => client.fetchChildStats(), 'get', '/child/stats'],
      [() => client.completeTask(5), 'post', '/child/tasks/5/complete'],
      [() => client.completeOccurrence(7), 'post', '/occurrences/7/complete'],
      [() => client.signup({ family_name: 'F', full_name: 'P', email: 'a@b.c', password: 'pw' }), 'post', '/auth/signup', { family_name: 'F', full_name: 'P', email: 'a@b.c', password: 'pw' }],
      [() => client.joinFamily({ invite_code: 'X1', role: 'child', full_name: 'K', email: 'a@b.c', password: 'pw' }), 'post', '/auth/join', { invite_code: 'X1', role: 'child', full_name: 'K', email: 'a@b.c', password: 'pw' }],
      [() => client.verifyEmail('tok'), 'post', '/auth/verify-email', { token: 'tok' }],
      [() => client.resendVerification('a@b.c'), 'post', '/auth/resend-verification', { email: 'a@b.c' }],
      [() => client.changePassword('old', 'new-pw'), 'post', '/me/password', { current_password: 'old', new_password: 'new-pw' }],
      [() => client.updateProfile({ avatar: '🦄', color: '#123456' }), 'put', '/me/profile', { avatar: '🦄', color: '#123456' }],
      [() => client.uploadPhoto('data:image/jpeg;base64,AAAA'), 'put', '/me/photo', { data_url: 'data:image/jpeg;base64,AAAA' }],
      [() => client.removePhoto(), 'delete', '/me/photo'],
      [() => client.fetchHealth(), 'get', '/health'],
      [() => client.fetchFamily(), 'get', '/family'],
      [() => client.putFamilyPhoto('data:image/jpeg;base64,AA'), 'put', '/parent/family/photo', { data_url: 'data:image/jpeg;base64,AA' }],
      [() => client.deleteFamilyPhoto(), 'delete', '/parent/family/photo'],
      [() => client.resetFamily('The Riveras', 'pw'), 'post', '/parent/family/reset', { confirm: 'The Riveras', password: 'pw' }],
      [() => client.regenerateInviteCode(), 'post', '/parent/family/invite-code/regenerate'],
      [() => client.createChild({ full_name: 'K', email: 'k@b.c', password: 'pw', avatar: '🐸' }), 'post', '/parent/children', { full_name: 'K', email: 'k@b.c', password: 'pw', avatar: '🐸' }],
      [() => client.createParent({ full_name: 'P', email: 'p@b.c', password: 'pw' }), 'post', '/parent/parents', { full_name: 'P', email: 'p@b.c', password: 'pw' }],
      [() => client.updateMember(4, { email: null, username: 'kid' }), 'put', '/parent/members/4', { email: null, username: 'kid' }],
      [() => client.deleteMember(4), 'delete', '/parent/members/4'],
      [() => client.setMemberPassword(4, 'new-secret-pw'), 'put', '/parent/members/4/password', { password: 'new-secret-pw' }],
      [() => client.approveTask(5, 2), 'post', '/parent/tasks/5/approve', { child_id: 2 }],
      [() => client.rejectTask(5, 2), 'post', '/parent/tasks/5/reject', { child_id: 2 }],
      [() => client.approveOccurrence(7), 'post', '/parent/occurrences/7/approve'],
      [() => client.rejectOccurrence(7), 'post', '/parent/occurrences/7/reject'],
      [() => client.fetchWeek(), 'get', '/parent/week'],
      [() => client.fetchRewards(), 'get', '/parent/rewards'],
      [() => client.createReward({ name: 'Pizza', cost: 10 }), 'post', '/parent/rewards', { name: 'Pizza', cost: 10 }],
      [() => client.updateReward(4, { active: false }), 'put', '/parent/rewards/4', { active: false }],
      [() => client.deleteReward(4), 'delete', '/parent/rewards/4'],
      [() => client.fetchRewardBank(), 'get', '/parent/reward-bank'],
      [() => client.fetchRewardSuggestions(), 'get', '/parent/reward-suggestions'],
      [() => client.approveRewardSuggestion(8, 3), 'post', '/parent/reward-suggestions/8/approve', { cost: 3 }],
      [() => client.declineRewardSuggestion(8), 'post', '/parent/reward-suggestions/8/decline'],
      [() => client.fetchRedemptions(), 'get', '/parent/redemptions'],
      [() => client.fulfillRedemption(4), 'post', '/parent/redemptions/4/fulfill'],
      [() => client.fetchAdminFamilies(), 'get', '/admin/families'],
      [() => client.fetchTaskBank(), 'get', '/parent/task-bank'],
      [() => client.fetchSuggestions(), 'get', '/parent/suggestions'],
      [() => client.approveSuggestion(6), 'post', '/parent/suggestions/6/approve'],
      [() => client.declineSuggestion(6), 'post', '/parent/suggestions/6/decline'],
      [() => client.suggestMission({ title: 'Wash car', description: null }), 'post', '/child/suggestions', { title: 'Wash car', description: null }],
      [() => client.suggestReward({ name: 'Ice cream', emoji: '🍦', cost: 2 }), 'post', '/child/reward-suggestions', { name: 'Ice cream', emoji: '🍦', cost: 2 }],
      [() => client.fetchChildRewards(), 'get', '/child/rewards'],
      [() => client.redeemReward(4), 'post', '/child/rewards/4/redeem'],
      [() => client.fetchChildRedemptions(), 'get', '/child/redemptions'],
      [() => client.fetchChildAllowance(), 'get', '/child/allowance'],
      [() => client.fetchKidMoney(4), 'get', '/parent/children/4/money'],
      [() => client.addMoneyTransaction(4, { amount: -300, reason: 'Broke a cup' }), 'post', '/parent/children/4/money/transactions', { amount: -300, reason: 'Broke a cup' }],
      [() => client.decideMoneyTransaction(6, true), 'post', '/parent/money/transactions/6/decide', { approve: true }],
      [() => client.fetchKidInvestments(4), 'get', '/parent/children/4/investments'],
      [
        () => client.createInvestment(4, { name: 'Piggy', principal: 1000, start_date: '2026-01-01', end_date: '2026-12-31', annual_rate: 5 }),
        'post',
        '/parent/children/4/investments',
        { name: 'Piggy', principal: 1000, start_date: '2026-01-01', end_date: '2026-12-31', annual_rate: 5 },
      ],
      [
        () => client.updateInvestment(9, { name: 'Piggy', principal: 1000, start_date: '2026-01-01', end_date: '2026-12-31', annual_rate: 5 }),
        'put',
        '/parent/investments/9',
        { name: 'Piggy', principal: 1000, start_date: '2026-01-01', end_date: '2026-12-31', annual_rate: 5 },
      ],
      [() => client.deleteInvestment(9), 'delete', '/parent/investments/9'],
      [() => client.setKidCurrency(4, 'EUR'), 'put', '/parent/children/4/currency', { currency: 'EUR' }],
      [() => client.fetchChildMoney(), 'get', '/child/money'],
      [() => client.addChildMoneyTransaction({ direction: 'claim', amount: 500, reason: 'Lent' }), 'post', '/child/money/transactions', { direction: 'claim', amount: 500, reason: 'Lent' }],
      [() => client.fetchChildInvestments(), 'get', '/child/investments'],
      [() => client.fetchParentSummary(), 'get', '/parent/summary'],
      [() => client.fetchChildSummary(), 'get', '/child/summary'],
      [() => client.fetchKidAllowance(4), 'get', '/parent/children/4/allowance'],
      [() => client.setAllowanceTarget(4, { target: 20, period: 'month' }), 'put', '/parent/children/4/allowance', { target: 20, period: 'month' }],
      [
        () => client.setAllowanceTarget(4, { target: 20, period: 'week', amount: 5000, currency: 'HUF' }),
        'put',
        '/parent/children/4/allowance',
        { target: 20, period: 'week', amount: 5000, currency: 'HUF' },
      ],
      [() => client.addCoinChange(4, { kind: 'bad', amount: 3, reason: 'Muddy shoes' }), 'post', '/parent/children/4/coin-changes', { kind: 'bad', amount: 3, reason: 'Muddy shoes' }],
      [() => client.deleteCoinChange(9), 'delete', '/parent/coin-changes/9'],
      [() => client.fetchPushConfig(), 'get', '/push/config'],
      [() => client.subscribePush({ endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } }), 'post', '/me/push-subscriptions', { endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } }],
      [() => client.unsubscribePush('https://push.example/1'), 'delete', '/me/push-subscriptions', { endpoint: 'https://push.example/1' }],
      [() => client.dismissNotification(3), 'post', '/me/notifications/3/dismiss'],
      [() => client.archiveNotification(3), 'post', '/me/notifications/3/archive'],
      [() => client.restoreNotification(3), 'post', '/me/notifications/3/restore'],
      [() => client.notificationAction(3, 'approve'), 'post', '/me/notifications/3/action', { action: 'approve' }],
      [() => client.replyToNotification(3, 'On my way'), 'post', '/me/notifications/3/reply', { message: 'On my way' }],
      [() => client.fetchNotificationSettings(), 'get', '/me/notification-settings'],
      [
        () => client.saveNotificationSettings({ email: { mission_done: true, approval_requests: false, reward_requests: true, announcements: true, allowance: false } }),
        'put',
        '/me/notification-settings',
        { email: { mission_done: true, approval_requests: false, reward_requests: true, announcements: true, allowance: false } },
      ],
      [() => client.sendAnnouncement({ title: 'Hi', message: 'Dinner at 6', audience: 'all_kids', recipient_ids: [] }), 'post', '/parent/announcements', { title: 'Hi', message: 'Dinner at 6', audience: 'all_kids', recipient_ids: [] }],
    ]
    for (const [call, method, url, body] of calls) {
      await expect(call()).resolves.toEqual({ ok: true })
      expect([last().method, last().url, last().baseURL]).toEqual([method, url, '/api'])
      if (body) expect(JSON.parse(last().data)).toEqual(body)
    }
  })

  it('asks for one week of the parent chart by start date', async () => {
    await client.fetchWeek('2026-01-05')
    expect(last().params).toEqual({ start: '2026-01-05' })
    await client.fetchWeek()
    expect(last().params).toEqual({ start: undefined })
  })

  it('posts the raw bytes of a HEIC picture to the server and takes a JPEG blob back', async () => {
    const jpeg = new Blob(['jpeg'], { type: 'image/jpeg' })
    reply = { status: 200, data: jpeg }
    const heic = new Blob(['heic'])
    await expect(client.convertHeic(heic)).resolves.toBe(jpeg)
    expect([last().method, last().url, last().responseType, last().data]).toEqual(['post', '/me/photo/convert', 'blob', heic])
    expect(AxiosHeaders.from(last().headers).get('Content-Type')).toBe('application/octet-stream')
  })

  it('asks for the inbox or the archive of notifications', async () => {
    await client.fetchNotifications(true)
    expect([last().url, last().params]).toEqual(['/me/notifications', { archived: true }])
    await client.fetchNotifications(false)
    expect(last().params).toEqual({ archived: false })
  })

  it('logs in with a form-encoded body', async () => {
    reply = { status: 200, data: { access_token: 'abc' } }
    await expect(client.login('mia', 'secret')).resolves.toEqual({ access_token: 'abc' })
    expect(last().data.toString()).toBe('username=mia&password=secret')
  })

  it('sets and clears the bearer token', async () => {
    client.setAuthToken('tok')
    await client.getMe()
    expect(AxiosHeaders.from(last().headers).get('Authorization')).toBe('Bearer tok')
    client.setAuthToken(null)
    await client.getMe()
    expect(AxiosHeaders.from(last().headers).has('Authorization')).toBe(false)
  })

  it('turns errors into friendly messages', async () => {
    reply = { status: 400, data: { detail: 'Email or username already registered' } }
    await expect(client.fetchUsers()).rejects.toThrow('Email address or username has already been used.')
    reply = { status: 400, data: { detail: 'Nope' } }
    await expect(client.fetchUsers()).rejects.toThrow('Nope')
    await expect(client.fetchUsers()).rejects.toMatchObject({ status: 400 })
    reply = { status: 422, data: { detail: [{ loc: ['body', 'password'], msg: 'too short' }, { loc: ['body', 'email'], msg: 'bad' }] } }
    await expect(client.fetchUsers()).rejects.toThrow('password: too short email: bad')
    reply = { status: 500, data: 'oops' }
    await expect(client.fetchUsers()).rejects.toThrow('Something went wrong. Please try again.')
    reply = 'network'
    await expect(client.fetchUsers()).rejects.toThrow("Can't reach the server")
    await expect(client.fetchUsers()).rejects.toMatchObject({ status: undefined })
    expect(client.messageFrom(new Error('plain'))).toBe('Something went wrong. Please try again.')
  })

  it('calls the unauthorized handler on 401 except for the login call', async () => {
    reply = { status: 401, data: { detail: 'Incorrect user or password' } }
    await expect(client.getMe()).rejects.toThrow() // default handler is a harmless no-op
    const handler = vi.fn()
    client.setUnauthorizedHandler(handler)
    await expect(client.login('mia', 'bad')).rejects.toThrow('Incorrect user or password')
    expect(handler).not.toHaveBeenCalled()
    await expect(client.getMe()).rejects.toThrow()
    expect(handler).toHaveBeenCalledTimes(1)
  })
})
