import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { User } from '../types'
import { mia } from '../test/fixtures'

const health = vi.hoisted(() => ({ fetch: vi.fn() }))
// The settings dialog asks for these when it opens; offline here, so it shows its fallbacks.
vi.mock('../api', () => ({
  fetchHealth: health.fetch,
  fetchPushConfig: vi.fn().mockRejectedValue(new Error('offline')),
  fetchNotificationSettings: vi.fn().mockRejectedValue(new Error('offline')),
}))

/** The Navbar keeps the health answer for the whole page load, so each test gets a fresh copy of the module. */
async function renderNavbar(user: User = mia) {
  const { default: Navbar } = await import('./Navbar')
  let view!: ReturnType<typeof render>
  await act(async () => {
    view = render(<Navbar user={user} onLogout={vi.fn()} />)
  })
  return view
}

describe('Navbar environment and version chip', () => {
  beforeEach(() => {
    vi.resetModules()
    health.fetch.mockReset()
  })

  it.each([
    ['prod', 'PROD v0.8.0', 'bg-leaf-200'],
    ['production', 'PROD v0.8.0', 'bg-leaf-200'],
    ['qa', 'QA v0.8.0', 'bg-sunny-300'],
    ['development', 'DEV v0.8.0', 'bg-gray-200'],
    ['dev', 'DEV v0.8.0', 'bg-gray-200'],
    ['staging', 'STAGING v0.8.0', 'bg-gray-200'],
  ])('shows %s as "%s" in its colour', async (environment, text, colour) => {
    health.fetch.mockResolvedValue({ status: 'ok', version: '0.8.0', environment })
    await renderNavbar()
    const chip = await screen.findByText(text)
    expect(chip).toHaveClass('chip', colour)
  })

  it('asks the server once per page load, however many pages render the Navbar', async () => {
    health.fetch.mockResolvedValue({ status: 'ok', version: '0.8.0', environment: 'qa' })
    const { unmount } = await renderNavbar()
    await screen.findByText('QA v0.8.0')
    unmount()
    await renderNavbar()
    expect(await screen.findByText('QA v0.8.0')).toBeInTheDocument()
    expect(health.fetch).toHaveBeenCalledTimes(1)
  })

  it('shows nothing when the health check fails', async () => {
    health.fetch.mockRejectedValue(new Error('Network Error'))
    await renderNavbar()
    await act(() => new Promise((settled) => setTimeout(settled, 0)))
    expect(health.fetch).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(/v0\.8\.0/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument()
  })

  it('opens the settings from the top bar and closes them again', async () => {
    health.fetch.mockRejectedValue(new Error('offline'))
    await renderNavbar()
    await userEvent.click(screen.getByRole('button', { name: 'Settings' }))
    const dialog = screen.getByRole('dialog', { name: 'Settings' })
    expect(within(dialog).getByRole('switch', { name: /Celebrations/ })).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('refreshes the page from the Refresh button, and logs out from Log out', async () => {
    const reload = vi.fn()
    const { location } = window
    Object.defineProperty(window, 'location', { configurable: true, value: { ...location, reload } })
    const onLogout = vi.fn()
    health.fetch.mockRejectedValue(new Error('offline'))
    const { default: Navbar } = await import('./Navbar')
    render(<Navbar user={mia} onLogout={onLogout} />)
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(reload).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('button', { name: 'Log out' }))
    expect(onLogout).toHaveBeenCalledTimes(1)
    Object.defineProperty(window, 'location', { configurable: true, value: location })
  })

  it('shows the family photo in place of the balloon when the family has one', async () => {
    await renderNavbar({ ...mia, family_photo: 'data:image/jpeg;base64,FAMILY' })
    const photo = screen.getByRole('img', { name: 'Family photo' })
    expect(photo).toHaveAttribute('src', 'data:image/jpeg;base64,FAMILY')
    expect(photo).toHaveClass('h-10', 'w-10', 'rounded-full', 'object-cover')
    expect(screen.queryByText('🎈')).not.toBeInTheDocument()
  })

  it('keeps the balloon when the family has no photo', async () => {
    await renderNavbar({ ...mia, family_photo: null })
    expect(screen.queryByRole('img', { name: 'Family photo' })).not.toBeInTheDocument()
    expect(screen.getByText('🎈')).toBeInTheDocument()
  })
})
