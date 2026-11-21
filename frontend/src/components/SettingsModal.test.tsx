import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fetchNotificationSettings, saveNotificationSettings } from '../api'
import type { NotificationSettings, User } from '../types'
import { admin, mia, parent } from '../test/fixtures'
import SettingsModal from './SettingsModal'

vi.mock('../api', () => ({ fetchNotificationSettings: vi.fn(), saveNotificationSettings: vi.fn() }))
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
    localStorage.setItem('tasker_token', 'keep-me')
    renderModal(mia)
    await userEvent.click(screen.getByRole('button', { name: '📂 Open every section again' }))
    expect(localStorage.getItem('section-open:parent-shop')).toBeNull()
    expect(localStorage.getItem('section-open:kid-missions')).toBeNull()
    expect(localStorage.getItem('tasker_token')).toBe('keep-me')
    expect(reload).toHaveBeenCalledTimes(1)
    Object.defineProperty(window, 'location', { configurable: true, value: location })
  })

  it('draws on the page body, not inside the top bar it opens from', () => {
    const { container } = render(<SettingsModal user={mia} onClose={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
    expect(document.body).toContainElement(dialog())
  })
})
