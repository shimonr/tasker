import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  archiveNotification,
  dismissNotification,
  fetchNotifications,
  notificationAction,
  replyToNotification,
  restoreNotification,
  sendAnnouncement,
} from '../api'
import type { Notification, User } from '../types'
import { leo, mia, parent } from '../test/fixtures'
import NotificationCenter from './NotificationCenter'

vi.mock('../api', () => ({
  fetchNotifications: vi.fn(),
  notificationAction: vi.fn(),
  archiveNotification: vi.fn(),
  dismissNotification: vi.fn(),
  restoreNotification: vi.fn(),
  replyToNotification: vi.fn(),
  sendAnnouncement: vi.fn(),
}))

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

const note = (extra: Partial<Notification> = {}): Notification => ({
  id: 1,
  kind: 'approval_request',
  title: 'Mia wants a star',
  body: 'Tidy room is done',
  created_at: minutesAgo(5),
  from_name: 'Mia',
  task_id: 1,
  reward_id: null,
  archived: false,
  can_reply: false,
  actions: [],
  ...extra,
})

/** The lists the fake server holds. Every action changes them, and the centre fetches them again. */
let inbox: Notification[]
let archive: Notification[]

const renderCenter = (user = mia, members?: User[]) => render(<NotificationCenter user={user} members={members} />)
const card = async (title: string) => (await screen.findByText(title)).closest('li') as HTMLElement

describe('NotificationCenter', () => {
  beforeEach(() => {
    localStorage.clear()
    inbox = [note()]
    archive = []
    vi.mocked(fetchNotifications).mockImplementation(async (archived) => (archived ? archive : inbox))
    vi.mocked(dismissNotification).mockImplementation(async (id) => {
      inbox = inbox.filter((item) => item.id !== id)
      archive = archive.filter((item) => item.id !== id)
      return { message: 'Dismissed' }
    })
    vi.mocked(archiveNotification).mockImplementation(async (id) => {
      const item = inbox.find((entry) => entry.id === id)!
      inbox = inbox.filter((entry) => entry.id !== id)
      archive = [...archive, { ...item, archived: true }]
      return { ...item, archived: true }
    })
    vi.mocked(restoreNotification).mockImplementation(async (id) => {
      const item = archive.find((entry) => entry.id === id)!
      archive = archive.filter((entry) => entry.id !== id)
      inbox = [...inbox, { ...item, archived: false }]
      return { ...item, archived: false }
    })
    vi.mocked(replyToNotification).mockResolvedValue({ message: 'Sent' })
    vi.mocked(sendAnnouncement).mockImplementation(async (input) => ({ id: 9, ...input, recipient_count: 2, created_at: minutesAgo(0) }))
  })

  describe('fetching and showing the list', () => {
    it('loads the inbox and the archive when it appears', async () => {
      renderCenter()
      expect(await screen.findByText('Mia wants a star')).toBeInTheDocument()
      expect(fetchNotifications).toHaveBeenCalledWith(false)
      expect(fetchNotifications).toHaveBeenCalledWith(true)
    })

    it('titles the section and counts the active items', async () => {
      inbox = [note(), note({ id: 2, title: 'Leo is done' })]
      renderCenter()
      expect(await screen.findByRole('button', { name: /🔔 Notifications 2/ })).toBeInTheDocument()
    })

    it('shows no count when nothing is waiting', async () => {
      inbox = []
      renderCenter()
      const title = await screen.findByRole('button', { name: /🔔 Notifications/ })
      expect(title.textContent).not.toMatch(/\d/)
    })

    it('shows the kind emoji, title, body, sender and a relative time', async () => {
      renderCenter()
      const item = await card('Mia wants a star')
      expect(within(item).getByText('🙋')).toBeInTheDocument()
      expect(within(item).getByText('Tidy room is done')).toBeInTheDocument()
      expect(within(item).getByText(/Mia ·/)).toBeInTheDocument()
      expect(within(item).getByText('5 min ago')).toBeInTheDocument()
    })

    it('leaves the sender out when there is none', async () => {
      inbox = [note({ kind: 'allowance_earned', title: 'Goal reached', from_name: null })]
      renderCenter()
      const item = await card('Goal reached')
      expect(within(item).getByText('🏆')).toBeInTheDocument()
      expect(within(item).queryByText(/·/)).not.toBeInTheDocument()
    })

    it('says so when nothing is waiting', async () => {
      inbox = []
      renderCenter()
      expect(await screen.findByText('All caught up! 🎉')).toBeInTheDocument()
    })

    it('can be minimized like the other sections', async () => {
      renderCenter()
      await screen.findByText('Mia wants a star')
      await userEvent.click(screen.getByRole('button', { name: /🔔 Notifications/ }))
      expect(screen.queryByText('Mia wants a star')).not.toBeInTheDocument()
      expect(localStorage.getItem('section-open:notifications')).toBe('false')
    })

    it('tells me when the notifications cannot be loaded', async () => {
      vi.mocked(fetchNotifications).mockRejectedValueOnce(new Error("Can't reach the server."))
      renderCenter()
      expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server.")
      expect(screen.queryByText('All caught up! 🎉')).not.toBeInTheDocument()
    })
  })

  describe('actions', () => {
    it('dismisses an item straight away, without asking', async () => {
      renderCenter()
      await userEvent.click(await screen.findByRole('button', { name: '✖️ Dismiss' }))
      expect(dismissNotification).toHaveBeenCalledWith(1)
      expect(await screen.findByText('All caught up! 🎉')).toBeInTheDocument()
      expect(screen.queryByText('Mia wants a star')).not.toBeInTheDocument()
    })

    it('archives an item and moves it to the archived list', async () => {
      renderCenter()
      await userEvent.click(await screen.findByRole('button', { name: '🗃️ Archive' }))
      expect(archiveNotification).toHaveBeenCalledWith(1)
      expect(await screen.findByText('All caught up! 🎉')).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: '🗃️ Archived' }))
      expect(screen.getByText('Mia wants a star')).toBeInTheDocument()
    })

    it('restores an archived item to the inbox', async () => {
      inbox = []
      archive = [note({ archived: true })]
      renderCenter()
      await userEvent.click(await screen.findByRole('button', { name: '🗃️ Archived' }))
      await userEvent.click(screen.getByRole('button', { name: '↩️ Restore' }))
      expect(restoreNotification).toHaveBeenCalledWith(1)
      await userEvent.click(screen.getByRole('button', { name: '📥 Inbox' }))
      expect(screen.getByText('Mia wants a star')).toBeInTheDocument()
    })

    it('says so when an action fails, and keeps the item', async () => {
      vi.mocked(archiveNotification).mockRejectedValueOnce(new Error('Server down'))
      renderCenter()
      await userEvent.click(await screen.findByRole('button', { name: '🗃️ Archive' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('Server down')
      expect(screen.getByText('Mia wants a star')).toBeInTheDocument()
    })

    it('replies to an item that can be answered, and closes the box', async () => {
      inbox = [note({ can_reply: true })]
      renderCenter()
      await userEvent.click(await screen.findByRole('button', { name: '💬 Reply' }))
      const box = screen.getByLabelText('Your reply')
      expect(box).toHaveAttribute('maxLength', '500')
      expect(screen.getByRole('button', { name: '💬 Send reply' })).toBeDisabled()
      await userEvent.type(box, '  On my way  ')
      expect(screen.getByText('13/500')).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: '💬 Send reply' }))
      expect(replyToNotification).toHaveBeenCalledWith(1, 'On my way')
      expect(await screen.findByRole('status')).toHaveTextContent('Reply sent! 💬')
      expect(screen.queryByLabelText('Your reply')).not.toBeInTheDocument()
    })

    it('shows the reply button only for items that can be answered', async () => {
      inbox = [note({ can_reply: false })]
      renderCenter()
      await screen.findByText('Mia wants a star')
      expect(screen.queryByRole('button', { name: '💬 Reply' })).not.toBeInTheDocument()
    })

    it('can drop a reply that is being written', async () => {
      inbox = [note({ can_reply: true })]
      renderCenter()
      await userEvent.click(await screen.findByRole('button', { name: '💬 Reply' }))
      await userEvent.type(screen.getByLabelText('Your reply'), 'Not sure')
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(screen.queryByLabelText('Your reply')).not.toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: '💬 Reply' }))
      expect(screen.getByLabelText('Your reply')).toHaveValue('')
    })

    it('keeps the reply box open with the words when the reply fails', async () => {
      inbox = [note({ can_reply: true })]
      vi.mocked(replyToNotification).mockRejectedValueOnce(new Error('Server down'))
      renderCenter()
      await userEvent.click(await screen.findByRole('button', { name: '💬 Reply' }))
      await userEvent.type(screen.getByLabelText('Your reply'), 'Yes')
      await userEvent.click(screen.getByRole('button', { name: '💬 Send reply' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('Server down')
      expect(screen.getByLabelText('Your reply')).toHaveValue('Yes')
      expect(screen.getByRole('button', { name: '💬 Send reply' })).toBeEnabled()
    })
  })

  describe('the archived list', () => {
    it('lists archived items with Restore and Dismiss, and no Reply or Archive', async () => {
      archive = [note({ id: 5, title: 'Old news', can_reply: true, archived: true })]
      renderCenter()
      await userEvent.click(await screen.findByRole('button', { name: '🗃️ Archived' }))
      expect(screen.getByRole('button', { name: '🗃️ Archived' })).toHaveAttribute('aria-pressed', 'true')
      expect(screen.getByRole('button', { name: '📥 Inbox' })).toHaveAttribute('aria-pressed', 'false')
      const item = await card('Old news')
      expect(within(item).getByRole('button', { name: '↩️ Restore' })).toBeInTheDocument()
      expect(within(item).getByRole('button', { name: '✖️ Dismiss' })).toBeInTheDocument()
      expect(within(item).queryByRole('button', { name: '💬 Reply' })).not.toBeInTheDocument()
      expect(within(item).queryByRole('button', { name: '🗃️ Archive' })).not.toBeInTheDocument()
    })

    it('dismisses an archived item', async () => {
      archive = [note({ id: 5, title: 'Old news', archived: true })]
      renderCenter()
      await userEvent.click(await screen.findByRole('button', { name: '🗃️ Archived' }))
      await userEvent.click(screen.getByRole('button', { name: '✖️ Dismiss' }))
      expect(dismissNotification).toHaveBeenCalledWith(5)
      expect(await screen.findByText('Nothing archived yet. 🗃️')).toBeInTheDocument()
    })

    it('says so when nothing is archived', async () => {
      renderCenter()
      await userEvent.click(await screen.findByRole('button', { name: '🗃️ Archived' }))
      expect(screen.getByText('Nothing archived yet. 🗃️')).toBeInTheDocument()
      expect(screen.queryByText('All caught up! 🎉')).not.toBeInTheDocument()
    })
  })

  describe('announcements', () => {
    it('is only offered to a parent', async () => {
      renderCenter(mia)
      await screen.findByText('Mia wants a star')
      expect(screen.queryByRole('button', { name: '📣 Announce' })).not.toBeInTheDocument()
    })

    it('sends an announcement to everyone the parent picks, and says how many got it', async () => {
      renderCenter(parent, [parent, mia, leo])
      await userEvent.click(await screen.findByRole('button', { name: '📣 Announce' }))
      const form = screen.getByRole('dialog', { name: 'Send an announcement' })
      await userEvent.type(within(form).getByLabelText('Title'), 'Pizza night')
      await userEvent.type(within(form).getByLabelText('Message'), 'Friday at 6')
      await userEvent.click(within(form).getByRole('radio', { name: '🎯 Specific people' }))
      expect(within(form).queryByRole('checkbox', { name: 'Mom Rivera' })).not.toBeInTheDocument()
      await userEvent.click(within(form).getByRole('checkbox', { name: 'Mia' }))
      await userEvent.click(within(form).getByRole('checkbox', { name: 'leo' }))
      await userEvent.click(within(form).getByRole('button', { name: '📣 Send announcement' }))
      expect(sendAnnouncement).toHaveBeenCalledWith({ title: 'Pizza night', message: 'Friday at 6', audience: 'specific', recipient_ids: [2, 3] })
      expect(await screen.findByRole('status')).toHaveTextContent('Announcement sent to 2 people 📣')
      expect(screen.queryByRole('dialog', { name: 'Send an announcement' })).not.toBeInTheDocument()
    })

    it('uses the singular for one person', async () => {
      renderCenter(parent, [parent, mia])
      await userEvent.click(await screen.findByRole('button', { name: '📣 Announce' }))
      vi.mocked(sendAnnouncement).mockResolvedValueOnce({ id: 3, title: 'Hi', message: 'Hey', audience: 'all_kids', recipient_ids: [], recipient_count: 1, created_at: minutesAgo(0) })
      const form = screen.getByRole('dialog', { name: 'Send an announcement' })
      await userEvent.type(within(form).getByLabelText('Title'), 'Hi')
      await userEvent.type(within(form).getByLabelText('Message'), 'Hey')
      await userEvent.click(within(form).getByRole('button', { name: '📣 Send announcement' }))
      expect(await screen.findByRole('status')).toHaveTextContent('Announcement sent to 1 person 📣')
    })

    it('keeps the form open and says why when the announcement cannot be sent', async () => {
      renderCenter(parent, [parent, mia])
      await userEvent.click(await screen.findByRole('button', { name: '📣 Announce' }))
      vi.mocked(sendAnnouncement).mockRejectedValueOnce(new Error("Can't reach the server."))
      const form = screen.getByRole('dialog', { name: 'Send an announcement' })
      await userEvent.type(within(form).getByLabelText('Title'), 'Hi')
      await userEvent.type(within(form).getByLabelText('Message'), 'Hey')
      await userEvent.click(within(form).getByRole('button', { name: '📣 Send announcement' }))
      expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server.")
      expect(screen.getByRole('dialog', { name: 'Send an announcement' })).toBeInTheDocument()
    })

    it('closes the form without sending when it is cancelled', async () => {
      renderCenter(parent)
      await userEvent.click(await screen.findByRole('button', { name: '📣 Announce' }))
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
      expect(sendAnnouncement).not.toHaveBeenCalled()
    })

    it('works without a family list', async () => {
      renderCenter(parent)
      await userEvent.click(await screen.findByRole('button', { name: '📣 Announce' }))
      await userEvent.click(screen.getByRole('radio', { name: '🎯 Specific people' }))
      expect(screen.getByText('No one else is in the family yet.')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: '📣 Send announcement' })).toBeDisabled()
    })
  })

  describe('reply quotes and tapping an item', () => {
    it('shows the text a reply answered, above the reply', async () => {
      inbox = [note({ kind: 'reply', title: 'Mia replied', body: 'Yes, after lunch', quote: 'Can I have a pet?' })]
      renderCenter(parent)
      const item = await card('Mia replied')
      const quote = within(item).getByText(/You said:/)
      expect(quote.closest('blockquote')).toHaveTextContent('↪️ You said: Can I have a pet?')
      expect(quote.compareDocumentPosition(within(item).getByText('Yes, after lunch')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('shows no quote when there is none', async () => {
      renderCenter()
      const item = await card('Mia wants a star')
      expect(within(item).queryByText(/You said:/)).not.toBeInTheDocument()
    })

    it('opens the item’s target when it is tapped', async () => {
      const onOpen = vi.fn()
      inbox = [note({ target: 'task:7' })]
      render(<NotificationCenter user={mia} onOpen={onOpen} />)
      await userEvent.click(within(await card('Mia wants a star')).getByText('Tidy room is done'))
      expect(onOpen).toHaveBeenCalledWith('task:7')
    })

    it('opens the target from the keyboard with Enter or Space, and ignores other keys', async () => {
      const onOpen = vi.fn()
      inbox = [note({ target: 'requests' })]
      render(<NotificationCenter user={mia} onOpen={onOpen} />)
      const item = await card('Mia wants a star')
      const tappable = within(item).getByRole('button', { name: /Mia wants a star/ })
      expect(tappable).toHaveAttribute('tabindex', '0')
      tappable.focus()
      await userEvent.keyboard('{Enter}')
      expect(onOpen).toHaveBeenLastCalledWith('requests')
      await userEvent.keyboard(' ')
      expect(onOpen).toHaveBeenCalledTimes(2)
      await userEvent.keyboard('a')
      expect(onOpen).toHaveBeenCalledTimes(2)
    })

    it('does not open anything when the item has no target', async () => {
      const onOpen = vi.fn()
      inbox = [note({ target: null })]
      render(<NotificationCenter user={mia} onOpen={onOpen} />)
      const item = await card('Mia wants a star')
      const text = within(item).getByText('Tidy room is done')
      await userEvent.click(text)
      fireEvent.keyDown(text, { key: 'Enter' })
      expect(onOpen).not.toHaveBeenCalled()
      expect(within(item).queryByRole('button', { name: /Mia wants a star/ })).not.toBeInTheDocument()
    })

    it('does not open anything when the page did not ask to be told', async () => {
      inbox = [note({ target: 'task:7' })]
      renderCenter()
      const item = await card('Mia wants a star')
      await userEvent.click(within(item).getByText('Tidy room is done'))
      expect(within(item).queryByRole('button', { name: /Mia wants a star/ })).not.toBeInTheDocument()
    })

    it('does not open the item when Archive, Restore, Dismiss or the reply box are used', async () => {
      const onOpen = vi.fn()
      inbox = [note({ target: 'task:7', can_reply: true })]
      render(<NotificationCenter user={mia} onOpen={onOpen} />)
      await userEvent.click(await screen.findByRole('button', { name: '💬 Reply' }))
      await userEvent.type(screen.getByLabelText('Your reply'), 'Ok')
      await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      await userEvent.click(screen.getByRole('button', { name: '🗃️ Archive' }))
      expect(archiveNotification).toHaveBeenCalledWith(1)
      await userEvent.click(await screen.findByRole('button', { name: '🗃️ Archived' }))
      await userEvent.click(await screen.findByRole('button', { name: '↩️ Restore' }))
      expect(restoreNotification).toHaveBeenCalledWith(1)
      await userEvent.click(await screen.findByRole('button', { name: '📥 Inbox' }))
      await userEvent.click(await screen.findByRole('button', { name: '✖️ Dismiss' }))
      expect(dismissNotification).toHaveBeenCalledWith(1)
      expect(onOpen).not.toHaveBeenCalled()
    })
  })

  describe('approving, declining and fulfilling from the inbox', () => {
    const request = (extra: Partial<Notification> = {}) =>
      note({ id: 4, kind: 'reward_request', title: 'Mia wants Pizza', body: 'Costs 5 coins', target: 'requests', actions: ['fulfill', 'decline'], ...extra })

    beforeEach(() => {
      vi.mocked(notificationAction).mockImplementation(async (id) => {
        inbox = inbox.filter((item) => item.id !== id)
        archive = [...archive, note({ id, archived: true })]
        return { message: 'Done' }
      })
    })

    it('shows no action buttons when the item has none', async () => {
      renderCenter(parent)
      const item = await card('Mia wants a star')
      expect(within(item).queryByRole('group', { name: /Actions for/ })).not.toBeInTheDocument()
      expect(within(item).queryByRole('button', { name: /Approve|Confirm|Decline|Fulfill/ })).not.toBeInTheDocument()
    })

    it('does not offer actions on an archived item', async () => {
      archive = [note({ id: 5, title: 'Old request', archived: true, actions: ['approve'] })]
      inbox = []
      renderCenter(parent)
      await userEvent.click(await screen.findByRole('button', { name: '🗃️ Archived' }))
      const item = await card('Old request')
      expect(within(item).queryByRole('button', { name: /Approve/ })).not.toBeInTheDocument()
    })

    it.each([
      ['approve', 'approval_request', '✅ Approve', 'Approved ✅'],
      ['approve', 'money_request', '✅ Confirm', 'Confirmed 💰'],
      ['decline', 'reward_request', '✖️ Decline', 'Declined'],
      ['fulfill', 'reward_request', '🎁 Fulfill', 'Handed over 🎁'],
    ] as const)('%s on a %s item says "%s", sends it and toasts "%s"', async (action, kind, label, toast) => {
      inbox = [request({ kind, actions: [action] })]
      renderCenter(parent)
      const item = await card('Mia wants Pizza')
      expect(within(item).getAllByRole('button', { name: /✅|✖️ Decline|🎁/ })).toHaveLength(1)
      await userEvent.click(within(item).getByRole('button', { name: label }))
      expect(notificationAction).toHaveBeenCalledWith(4, action)
      expect(await screen.findByRole('status')).toHaveTextContent(toast)
    })

    it('shows every action the item offers', async () => {
      inbox = [request({ actions: ['approve', 'decline', 'fulfill'] })]
      renderCenter(parent)
      const item = await card('Mia wants Pizza')
      for (const label of ['✅ Approve', '✖️ Decline', '🎁 Fulfill']) expect(within(item).getByRole('button', { name: label })).toBeInTheDocument()
    })

    it('fetches the lists again, removes the handled item and tells the page', async () => {
      const onAction = vi.fn()
      inbox = [request()]
      render(<NotificationCenter user={parent} onAction={onAction} />)
      await userEvent.click(within(await card('Mia wants Pizza')).getByRole('button', { name: '🎁 Fulfill' }))
      await waitFor(() => expect(screen.queryByText('Mia wants Pizza')).not.toBeInTheDocument())
      expect(fetchNotifications).toHaveBeenCalledTimes(4)
      expect(onAction).toHaveBeenCalledTimes(1)
    })

    it('works when the page did not pass onAction', async () => {
      inbox = [request()]
      renderCenter(parent)
      await userEvent.click(within(await card('Mia wants Pizza')).getByRole('button', { name: '✖️ Decline' }))
      expect(await screen.findByRole('status')).toHaveTextContent('Declined')
    })

    it('says someone already handled it on a 409, refetches and does not tell the page', async () => {
      const onAction = vi.fn()
      inbox = [request()]
      vi.mocked(notificationAction).mockImplementationOnce(async () => {
        inbox = []
        throw Object.assign(new Error('Already handled.'), { status: 409 })
      })
      render(<NotificationCenter user={parent} onAction={onAction} />)
      await userEvent.click(within(await card('Mia wants Pizza')).getByRole('button', { name: '🎁 Fulfill' }))
      expect(await screen.findByRole('alert')).toHaveTextContent('Someone already handled this.')
      await waitFor(() => expect(screen.queryByText('Mia wants Pizza')).not.toBeInTheDocument())
      expect(onAction).not.toHaveBeenCalled()
    })

    it('shows the friendly message for other failures and keeps the item and its buttons', async () => {
      inbox = [request()]
      vi.mocked(notificationAction).mockRejectedValueOnce(Object.assign(new Error("Can't reach the server. Check your connection and try again."), { status: undefined }))
      renderCenter(parent)
      const item = await card('Mia wants Pizza')
      await userEvent.click(within(item).getByRole('button', { name: '🎁 Fulfill' }))
      expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server")
      expect(within(item).getByRole('button', { name: '🎁 Fulfill' })).toBeEnabled()
    })

    it('does not open the item’s target when an action is tapped', async () => {
      const onOpen = vi.fn()
      inbox = [request()]
      render(<NotificationCenter user={parent} onOpen={onOpen} />)
      await userEvent.click(within(await card('Mia wants Pizza')).getByRole('button', { name: '🎁 Fulfill' }))
      expect(notificationAction).toHaveBeenCalled()
      expect(onOpen).not.toHaveBeenCalled()
    })
  })
})
