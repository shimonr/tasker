import { act, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const health = vi.hoisted(() => ({ fetch: vi.fn() }))
vi.mock('../api', () => ({ fetchHealth: health.fetch }))

/** The chip keeps the health answer for the whole page load, so each test gets a fresh copy of the module. */
async function renderLogin() {
  const { default: LoginPage } = await import('./LoginPage')
  let view!: ReturnType<typeof render>
  await act(async () => {
    view = render(
      <MemoryRouter>
        <LoginPage onLogin={vi.fn()} />
      </MemoryRouter>,
    )
  })
  return view
}

describe('LoginPage environment chip', () => {
  beforeEach(() => {
    vi.resetModules()
    health.fetch.mockReset()
  })

  it.each([
    ['prod', 'PROD v1.2.0', 'bg-leaf-200'],
    ['qa', 'QA v1.2.0', 'bg-sunny-300'],
    ['development', 'DEV v1.2.0', 'bg-gray-200'],
  ])('shows the %s environment in its colour, as on the other pages', async (environment, text, colour) => {
    health.fetch.mockResolvedValue({ status: 'ok', version: '1.2.0', environment })
    await renderLogin()
    expect(await screen.findByText(text)).toHaveClass('chip', colour)
    expect(screen.getByRole('button', { name: "🚀 Let's go!" })).toBeInTheDocument()
  })

  it('asks the server once per page load', async () => {
    health.fetch.mockResolvedValue({ status: 'ok', version: '1.2.0', environment: 'qa' })
    const { unmount } = await renderLogin()
    await screen.findByText('QA v1.2.0')
    unmount()
    await renderLogin()
    expect(await screen.findByText('QA v1.2.0')).toBeInTheDocument()
    expect(health.fetch).toHaveBeenCalledTimes(1)
  })

  it('still shows the form, with no chip, when the health check fails', async () => {
    health.fetch.mockRejectedValue(new Error('Network Error'))
    await renderLogin()
    await act(() => new Promise((settled) => setTimeout(settled, 0)))
    expect(screen.queryByText(/v1\.2\.0/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: "🚀 Let's go!" })).toBeInTheDocument()
  })
})
