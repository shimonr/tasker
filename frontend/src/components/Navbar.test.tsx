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
async function renderNavbar(user: User = mia, props: { onLogout?: () => void; shortcutsFor?: 'parent' | 'kid' | 'admin' } = {}) {
  const { default: Navbar } = await import('./Navbar')
  let view!: ReturnType<typeof render>
  await act(async () => {
    view = render(<Navbar user={user} onLogout={props.onLogout ?? vi.fn()} shortcutsFor={props.shortcutsFor} />)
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
    expect(screen.getByRole('button', { name: 'More' })).toBeInTheDocument()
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

  it('refreshes the page from the Refresh button', async () => {
    const reload = vi.fn()
    const { location } = window
    Object.defineProperty(window, 'location', { configurable: true, value: { ...location, reload } })
    health.fetch.mockRejectedValue(new Error('offline'))
    await renderNavbar()
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(reload).toHaveBeenCalledTimes(1)
    Object.defineProperty(window, 'location', { configurable: true, value: location })
  })

  it('has compact icon buttons with a tooltip each, in order: Summary, Help, Settings, Refresh, More', async () => {
    health.fetch.mockRejectedValue(new Error('offline'))
    await renderNavbar()
    const bar = screen.getByRole('banner')
    const controls = within(bar).getAllByRole('link').concat(within(bar).getAllByRole('button'))
    const order = [...bar.querySelectorAll('a, button')].filter((el) => controls.includes(el as HTMLElement))
    expect(order.map((el) => el.getAttribute('aria-label'))).toEqual(['Summary', 'Help', 'Settings', 'Refresh', 'More'])
    expect(order.map((el) => el.getAttribute('title'))).toEqual(['Summary', 'Help', 'Settings', 'Refresh the page', 'More'])
    for (const el of order) expect(el).toHaveClass('h-10', 'w-10')
  })

  it('links the Summary button to the summary page', async () => {
    await renderNavbar()
    expect(screen.getByRole('link', { name: 'Summary' })).toHaveAttribute('href', `${import.meta.env.BASE_URL}summary`)
  })

  it('opens the help for the signed-in role and closes it with Got it!', async () => {
    health.fetch.mockRejectedValue(new Error('offline'))
    await renderNavbar({ ...mia, role: 'parent' })
    await userEvent.click(screen.getByRole('button', { name: 'Help' }))
    const dialog = screen.getByRole('dialog', { name: 'Help for parents' })
    expect(within(dialog).getByRole('button', { name: /Quick start/ })).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Got it!' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('opens the kid’s help for a kid', async () => {
    await renderNavbar({ ...mia, role: 'child' })
    await userEvent.click(screen.getByRole('button', { name: 'Help' }))
    expect(screen.getByRole('dialog', { name: 'Help for explorers' })).toBeInTheDocument()
  })

  describe('the ⋯ menu', () => {
    it('is closed at first and holds My account and Log out when opened', async () => {
      await renderNavbar()
      const more = screen.getByRole('button', { name: 'More' })
      expect(more).toHaveAttribute('aria-haspopup', 'menu')
      expect(more).toHaveAttribute('aria-expanded', 'false')
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Log out' })).not.toBeInTheDocument()

      await userEvent.click(more)
      expect(more).toHaveAttribute('aria-expanded', 'true')
      const menu = screen.getByRole('menu')
      expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent?.trim())).toEqual(['👤 My account', '👋 Log out'])
      expect(within(menu).getByRole('menuitem', { name: /My account/ })).toHaveAttribute('href', `${import.meta.env.BASE_URL}account`)
    })

    it('closes when the button is tapped again', async () => {
      await renderNavbar()
      await userEvent.click(screen.getByRole('button', { name: 'More' }))
      await userEvent.click(screen.getByRole('button', { name: 'More' }))
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    })

    it('closes on a click outside, but not on a click inside it', async () => {
      await renderNavbar()
      await userEvent.click(screen.getByRole('button', { name: 'More' }))
      await userEvent.click(screen.getByRole('menu'))
      expect(screen.getByRole('menu')).toBeInTheDocument()
      await userEvent.click(document.body)
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    })

    it('closes on Escape and gives the focus back to its button, ignoring other keys', async () => {
      await renderNavbar()
      const more = screen.getByRole('button', { name: 'More' })
      await userEvent.click(more)
      await userEvent.keyboard('a')
      expect(screen.getByRole('menu')).toBeInTheDocument()
      await userEvent.keyboard('{Escape}')
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
      expect(more).toHaveFocus()
    })

    it('logs out from Log out and closes', async () => {
      const onLogout = vi.fn()
      await renderNavbar(mia, { onLogout })
      await userEvent.click(screen.getByRole('button', { name: 'More' }))
      await userEvent.click(screen.getByRole('menuitem', { name: /Log out/ }))
      expect(onLogout).toHaveBeenCalledTimes(1)
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    })

    it('closes after choosing My account', async () => {
      await renderNavbar()
      await userEvent.click(screen.getByRole('button', { name: 'More' }))
      await userEvent.click(screen.getByRole('menuitem', { name: /My account/ }))
      expect(screen.queryByRole('menu')).not.toBeInTheDocument()
    })
  })

  describe('segment shortcuts row', () => {
    it('is absent without the prop', async () => {
      await renderNavbar()
      expect(screen.queryByRole('navigation', { name: 'Jump to a segment' })).not.toBeInTheDocument()
    })

    it.each([
      ['parent', 'Missions'],
      ['kid', 'My missions'],
      ['admin', 'Everyone'],
    ] as const)('is the second row of the header for the %s page', async (view, label) => {
      await renderNavbar(mia, { shortcutsFor: view })
      const row = within(screen.getByRole('banner')).getByRole('navigation', { name: 'Jump to a segment' })
      expect(within(row).getByRole('button', { name: label })).toBeInTheDocument()
    })
  })

  it('shows the family photo in place of the balloon when the family has one', async () => {
    await renderNavbar({ ...mia, family_photo: 'data:image/jpeg;base64,FAMILY' })
    const photo = screen.getByRole('img', { name: 'Family photo' })
    expect(photo).toHaveAttribute('src', 'data:image/jpeg;base64,FAMILY')
    expect(photo).toHaveClass('h-8', 'w-8', 'sm:h-10', 'sm:w-10', 'rounded-full', 'object-cover')
    expect(screen.queryByText('🎈')).not.toBeInTheDocument()
  })

  it('keeps the balloon when the family has no photo', async () => {
    await renderNavbar({ ...mia, family_photo: null })
    expect(screen.queryByRole('img', { name: 'Family photo' })).not.toBeInTheDocument()
    expect(screen.getByText('🎈')).toBeInTheDocument()
  })
})
