import { act, render, screen } from '@testing-library/react'
import { mia } from '../test/fixtures'

const health = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('../api', () => ({ fetchHealth: health.fetch }))

/** The Navbar keeps the health answer for the whole page load, so each test gets a fresh copy of the module. */
async function renderNavbar() {
  const { default: Navbar } = await import('./Navbar')
  let view!: ReturnType<typeof render>
  await act(async () => {
    view = render(<Navbar user={mia} onLogout={vi.fn()} />)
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
})
