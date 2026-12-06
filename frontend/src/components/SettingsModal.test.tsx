import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fetchNotificationSettings, resetFamily, saveNotificationSettings } from '../api'
import type { NotificationSettings, User } from '../types'
import { TOKEN_KEY } from '../lib/tokenKey'
import { admin, mia, parent } from '../test/fixtures'
import SettingsModal from './SettingsModal'

vi.mock('../api', () => ({ fetchNotificationSettings: vi.fn(), saveNotificationSettings: vi.fn(), resetFamily: vi.fn() }))
// The phone switch has its own tests; here it only has to be there and report back.
vi.mock('./NotificationToggle', async () => {
  const { createElement } = await import('react')
  return {
    default: ({ onNotify }: { onNotify: (text: string) => void }) => createElement('button', { type: 'button', onClick: () => onNotify('Phone check') }, '🔔 Phone check'),
  }
})

const SETTINGS: NotificationSettings = {
  email: { mission_done: true, approval_requests: true, reward_requests: false, announcements: false, allowance: false },
}

const renderModal = (user: User = parent) => {
  const onClose = vi.fn()
  render(<SettingsModal user={user} onClose={onClose} />)
  return { onClose }
}

const dialog = () => screen.getByRole('dialog', { name: 'Settings' })
const emailBox = (label: string) => within(dialog()).getByRole('checkbox', { name: label })
const celebrations = () => within(dialog()).getByRole('switch', { name: /Celebrations/ })
const riveras: User = { ...parent, family_name: 'The Riveras', is_family_owner: true }

describe('SettingsModal', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.mocked(fetchNotificationSettings).mockResolvedValue(SETTINGS)
    vi.mocked(saveNotificationSettings).mockImplementation(async (settings) => settings)
  })

  it('opens as a dialog with the phone switch, and closes with its close button', async () => {
    const { onClose } = renderModal()
    expect(dialog()).toBeInTheDocument()
    expect(within(dialog()).getByRole('heading', { name: 'Settings' })).toBeInTheDocument()
    await userEvent.click(within(dialog()).getByRole('button', { name: '🔔 Phone check' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Phone check')
    await userEvent.click(within(dialog()).getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('shows the parent’s five email switches, as they are saved', async () => {
    renderModal()
    expect(await screen.findByRole('checkbox', { name: '✅ Mission done by a kid' })).toBeChecked()
    expect(emailBox('🙋 Approval requests')).toBeChecked()
    expect(emailBox('🎁 Reward requests')).not.toBeChecked()
    expect(emailBox('📣 Announcements')).not.toBeChecked()
    expect(emailBox('🪙 Allowance goal reached')).not.toBeChecked()
    expect(within(dialog()).getAllByRole('checkbox')).toHaveLength(5)
    expect(fetchNotificationSettings).toHaveBeenCalledTimes(1)
  })

  it('saves the whole email block when one switch changes', async () => {
    renderModal()
    await userEvent.click(await screen.findByRole('checkbox', { name: '📣 Announcements' }))
    expect(saveNotificationSettings).toHaveBeenCalledWith({
      email: { mission_done: true, approval_requests: true, reward_requests: false, announcements: true, allowance: false },
    })
    expect(await screen.findByRole('status')).toHaveTextContent('Email settings saved ✉️')
    expect(emailBox('📣 Announcements')).toBeChecked()
  })

  it('switches a setting off and on again', async () => {
    renderModal()
    await userEvent.click(await screen.findByRole('checkbox', { name: '✅ Mission done by a kid' }))
    expect(saveNotificationSettings).toHaveBeenLastCalledWith(expect.objectContaining({ email: expect.objectContaining({ mission_done: false }) }))
    await waitFor(() => expect(emailBox('✅ Mission done by a kid')).toBeEnabled())
    await userEvent.click(emailBox('✅ Mission done by a kid'))
    expect(saveNotificationSettings).toHaveBeenLastCalledWith(expect.objectContaining({ email: expect.objectContaining({ mission_done: true }) }))
  })

  it('puts the switch back and says so when the save fails', async () => {
    vi.mocked(saveNotificationSettings).mockRejectedValueOnce(new Error('Server down'))
    renderModal()
    await userEvent.click(await screen.findByRole('checkbox', { name: '🎁 Reward requests' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save that email setting. Please try again.")
    expect(emailBox('🎁 Reward requests')).not.toBeChecked()
    await waitFor(() => expect(emailBox('🎁 Reward requests')).toBeEnabled())
  })

  it('waits for the settings to load before showing the switches', async () => {
    vi.mocked(fetchNotificationSettings).mockReturnValue(new Promise(() => {}))
    renderModal()
    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: '📣 Announcements' })).not.toBeInTheDocument()
  })

  it('explains when the email settings cannot be loaded', async () => {
    vi.mocked(fetchNotificationSettings).mockRejectedValue(new Error('Server down'))
    renderModal()
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load your email settings. Please try again.")
    expect(screen.queryByText('Loading…')).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: '📣 Announcements' })).not.toBeInTheDocument()
  })

  it.each([
    ['a kid', mia],
    ['an admin', admin],
  ])('does not show the email switches to %s', async (_, user) => {
    renderModal(user)
    expect(within(dialog()).queryByRole('heading', { name: /Email notifications/ })).not.toBeInTheDocument()
    expect(within(dialog()).queryByRole('checkbox', { name: /Mission done/ })).not.toBeInTheDocument()
    expect(fetchNotificationSettings).not.toHaveBeenCalled()
    expect(within(dialog()).getByRole('switch', { name: /Celebrations/ })).toBeInTheDocument()
  })

  it('turns celebrations off and on, and remembers it on this device', async () => {
    renderModal(mia)
    expect(celebrations()).toBeChecked()
    await userEvent.click(celebrations())
    expect(celebrations()).not.toBeChecked()
    expect(localStorage.getItem('celebrations')).toBe('false')
    expect(await screen.findByRole('status')).toHaveTextContent('Celebrations are off.')
    await userEvent.click(celebrations())
    expect(celebrations()).toBeChecked()
    expect(localStorage.getItem('celebrations')).toBe('true')
    expect(screen.getByRole('status')).toHaveTextContent('Celebrations are on! 🎉')
  })

  it('starts with celebrations off when they were switched off before', () => {
    localStorage.setItem('celebrations', 'false')
    renderModal(mia)
    expect(celebrations()).not.toBeChecked()
  })

  it('opens every minimized section again and reloads the page', async () => {
    const reload = vi.fn()
    const { location } = window
    Object.defineProperty(window, 'location', { configurable: true, value: { ...location, reload } })
    localStorage.setItem('section-open:parent-shop', 'false')
    localStorage.setItem('section-open:kid-missions', 'false')
    localStorage.setItem(TOKEN_KEY, 'keep-me')
    renderModal(mia)
    await userEvent.click(screen.getByRole('button', { name: '📂 Open every section again' }))
    expect(localStorage.getItem('section-open:parent-shop')).toBeNull()
    expect(localStorage.getItem('section-open:kid-missions')).toBeNull()
    expect(localStorage.getItem(TOKEN_KEY)).toBe('keep-me')
    expect(reload).toHaveBeenCalledTimes(1)
    Object.defineProperty(window, 'location', { configurable: true, value: location })
  })

  it('draws on the page body, not inside the top bar it opens from', () => {
    const { container } = render(<SettingsModal user={mia} onClose={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
    expect(document.body).toContainElement(dialog())
  })

  describe('checking for updates', () => {
    const picker = () => within(dialog()).getByRole('combobox', { name: '🔄 Check for updates' })

    it('defaults to every 2 minutes, and says it only refreshes when something has changed', () => {
      renderModal(mia)
      expect(picker()).toHaveValue('120')
      expect(within(dialog()).getByText('The app only refreshes when something has changed.')).toBeInTheDocument()
    })

    it('saves the chosen interval and says so, and Off stops the checks', async () => {
      renderModal(mia)
      await userEvent.selectOptions(picker(), '30')
      expect(localStorage.getItem('refresh-seconds')).toBe('30')
      expect(await screen.findByRole('status')).toHaveTextContent('Update checks saved 🔄')
      await userEvent.selectOptions(picker(), 'Off')
      expect(localStorage.getItem('refresh-seconds')).toBe('0')
      expect(screen.getByRole('status')).toHaveTextContent('Update checks are off.')
    })

    it('starts from the interval saved on this device', () => {
      localStorage.setItem('refresh-seconds', '300')
      renderModal(mia)
      expect(picker()).toHaveValue('300')
    })
  })

  it('opens the layout editor from its own card, for everyone', async () => {
    renderModal(mia)
    await userEvent.click(within(dialog()).getByRole('button', { name: '🧩 Layout' }))
    const layout = screen.getByRole('dialog', { name: '🧩 Layout' })
    expect(within(layout).getByRole('list', { name: 'Sections in order' })).toBeInTheDocument()
    await userEvent.click(within(layout).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog', { name: '🧩 Layout' })).not.toBeInTheDocument()
    expect(dialog()).toBeInTheDocument()
  })

  describe('start from scratch', () => {
    const { location } = window
    const reload = vi.fn()
    const startButton = () => within(dialog()).getByRole('button', { name: '🧨 Start from scratch' })
    const confirmDialog = () => screen.getByRole('dialog', { name: 'Start from scratch?' })
    const nameBox = () => within(confirmDialog()).getByRole('textbox')
    const passwordBox = () => within(confirmDialog()).getByLabelText('Your password')
    const deleteButton = () => within(confirmDialog()).getByRole('button', { name: /Delete everything|Deleting/ })

    beforeEach(() => {
      vi.mocked(resetFamily).mockResolvedValue({ message: 'Cleared' })
      Object.defineProperty(window, 'location', { configurable: true, value: { ...location, reload } })
    })

    afterEach(() => Object.defineProperty(window, 'location', { configurable: true, value: location }))

    it('explains what is deleted and what stays, to parents', () => {
      renderModal(riveras)
      expect(within(dialog()).getByRole('heading', { name: '🧨 Start from scratch' })).toBeInTheDocument()
      expect(within(dialog()).getByText(/This deletes every task, reward, request, coin, notification and announcement for this family/)).toHaveTextContent(
        'Your family’s people stay: parents, kids, their emails, pictures and passwords.',
      )
      expect(startButton()).toHaveClass('btn-danger')
    })

    it.each([
      ['a kid', mia],
      ['an admin', admin],
      ['a parent who is not the family owner', { ...parent, is_family_owner: false }],
      ['a parent whose owner status is unknown', parent],
    ])('is hidden from %s', (_, user) => {
      renderModal(user)
      expect(within(dialog()).queryByRole('button', { name: '🧨 Start from scratch' })).not.toBeInTheDocument()
      expect(within(dialog()).queryByText(/This deletes every task/)).not.toBeInTheDocument()
    })

    it('keeps delete disabled until the family name is typed exactly', async () => {
      renderModal(riveras)
      await userEvent.click(startButton())
      expect(deleteButton()).toBeDisabled()
      await userEvent.type(nameBox(), 'The Rivera')
      expect(deleteButton()).toBeDisabled()
      await userEvent.type(nameBox(), 's ')
      expect(deleteButton()).toBeDisabled()
      await userEvent.type(nameBox(), '{backspace}')
      expect(deleteButton()).toBeDisabled()
      await userEvent.type(passwordBox(), 'mom-secret')
      expect(deleteButton()).toBeEnabled()
      expect(resetFamily).not.toHaveBeenCalled()
    })

    it('keeps delete disabled without the password, even when the name matches', async () => {
      renderModal(riveras)
      await userEvent.click(startButton())
      await userEvent.type(nameBox(), 'The Riveras')
      expect(passwordBox()).toHaveAttribute('type', 'password')
      expect(deleteButton()).toBeDisabled()
    })

    it('deletes everything with the exact name, says so, then reloads the page', async () => {
      renderModal(riveras)
      await userEvent.click(startButton())
      await userEvent.type(nameBox(), 'The Riveras')
      await userEvent.type(passwordBox(), 'mom-secret')
      await userEvent.click(deleteButton())
      expect(resetFamily).toHaveBeenCalledWith('The Riveras', 'mom-secret')
      expect(await screen.findByRole('status')).toHaveTextContent('Everything is cleared. Let’s start fresh! 🧨')
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    })

    it('shows that it is deleting, and cannot be pressed twice', async () => {
      vi.mocked(resetFamily).mockReturnValue(new Promise(() => {}))
      renderModal(riveras)
      await userEvent.click(startButton())
      await userEvent.type(nameBox(), 'The Riveras')
      await userEvent.type(passwordBox(), 'mom-secret')
      await userEvent.click(deleteButton())
      expect(screen.getByRole('button', { name: '🧨 Deleting…' })).toBeDisabled()
    })

    it('explains a failed delete, keeps the dialog open, and lets the parent try again', async () => {
      vi.mocked(resetFamily).mockRejectedValueOnce(new Error("Can't reach the server."))
      renderModal(riveras)
      await userEvent.click(startButton())
      await userEvent.type(nameBox(), 'The Riveras')
      await userEvent.type(passwordBox(), 'mom-secret')
      await userEvent.click(deleteButton())
      expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server.")
      expect(reload).not.toHaveBeenCalled()
      expect(confirmDialog()).toBeInTheDocument()
      expect(deleteButton()).toBeEnabled()
    })

    it.each([
      ['a wrong password', Object.assign(new Error('Wrong password.'), { status: 403 }), "That password isn't right. Please try again."],
      ['too many wrong tries', Object.assign(new Error('Too many attempts.'), { status: 429 }), 'Too many tries. Please wait a few minutes and try again.'],
      ['a refusal for another reason', Object.assign(new Error('Only the family owner can do this.'), { status: 403 }), 'Only the family owner can do this.'],
    ])('explains %s in friendly words and keeps the dialog open', async (_, failure, message) => {
      vi.mocked(resetFamily).mockRejectedValueOnce(failure)
      renderModal(riveras)
      await userEvent.click(startButton())
      await userEvent.type(nameBox(), 'The Riveras')
      await userEvent.type(passwordBox(), 'oops')
      await userEvent.click(deleteButton())
      expect(await screen.findByRole('alert')).toHaveTextContent(message)
      expect(reload).not.toHaveBeenCalled()
      expect(deleteButton()).toBeEnabled()
    })

    it('does not submit the form while the name does not match', async () => {
      renderModal(riveras)
      await userEvent.click(startButton())
      await userEvent.type(nameBox(), 'nope')
      fireEvent.submit(within(confirmDialog()).getByRole('form', { name: 'Start from scratch' }))
      expect(resetFamily).not.toHaveBeenCalled()
    })

    it('keeps everything when cancelled', async () => {
      renderModal(riveras)
      await userEvent.click(startButton())
      await userEvent.type(nameBox(), 'The Riveras')
      await userEvent.type(passwordBox(), 'mom-secret')
      await userEvent.click(within(confirmDialog()).getByRole('button', { name: 'Keep everything' }))
      expect(screen.queryByRole('dialog', { name: 'Start from scratch?' })).not.toBeInTheDocument()
      expect(resetFamily).not.toHaveBeenCalled()
      expect(reload).not.toHaveBeenCalled()
    })

    it('cannot be confirmed for a family without a name', async () => {
      renderModal({ ...riveras, family_name: null })
      await userEvent.click(startButton())
      expect(deleteButton()).toBeDisabled()
      await userEvent.type(nameBox(), 'x')
      await userEvent.type(passwordBox(), 'mom-secret')
      expect(deleteButton()).toBeDisabled()
    })
  })
})
