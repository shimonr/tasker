import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from './App'
import { getMe, joinFamily, login, setAuthToken, setUnauthorizedHandler, signup, unsubscribePush, verifyEmail } from './api'
import { stopPushOnThisBrowser } from './lib/push'
import { TOKEN_KEY } from './lib/tokenKey'
import { admin, mia, parent } from './test/fixtures'

vi.mock('./api', () => ({
  getMe: vi.fn(),
  login: vi.fn(),
  setAuthToken: vi.fn(),
  setUnauthorizedHandler: vi.fn(),
  forgotPassword: vi.fn(),
  resetPasswordWithToken: vi.fn(),
  signup: vi.fn(),
  joinFamily: vi.fn(),
  verifyEmail: vi.fn(),
  resendVerification: vi.fn(),
  unsubscribePush: vi.fn(),
}))
vi.mock('./lib/push', async (importOriginal) => ({ ...(await importOriginal<typeof import('./lib/push')>()), stopPushOnThisBrowser: vi.fn() }))
vi.mock('./pages/ParentDashboard', () => ({ default: ({ onLogout }: { onLogout: () => void }) => <button onClick={onLogout}>parent page</button> }))
vi.mock('./pages/ChildDashboard', () => ({ default: () => <p>child page</p> }))
vi.mock('./pages/SummaryPage', () => ({ default: ({ user }: { user: { role: string } }) => <p>summary page for {user.role}</p> }))
vi.mock('./pages/AdminPage', () => ({ default: ({ onNewToken }: { onNewToken: (token: string) => void }) => <button onClick={() => onNewToken('rotated')}>admin page</button> }))

const visit = (path: string) => window.history.pushState({}, '', path)

describe('App', () => {
  beforeEach(() => {
    localStorage.clear()
    visit('/')
  })

  it('sends visitors without a token to the login page', async () => {
    visit('/parent')
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Welcome back! 👋' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/login')
    expect(getMe).not.toHaveBeenCalled()
  })

  it('signs in and lands on the role home page', async () => {
    vi.mocked(login).mockResolvedValue({ access_token: 'tok', token_type: 'bearer' })
    vi.mocked(getMe).mockResolvedValue(mia)
    visit('/login')
    render(<App />)
    await userEvent.type(await screen.findByLabelText('Username or email'), 'mia')
    await userEvent.type(screen.getByLabelText('Password'), 'secret')
    await userEvent.click(screen.getByRole('button', { name: "🚀 Let's go!" }))
    expect(await screen.findByText('child page')).toBeInTheDocument()
    expect(localStorage.getItem(TOKEN_KEY)).toBe('tok')
    expect(setAuthToken).toHaveBeenCalledWith('tok')
    expect(window.location.pathname).toBe('/child')
  })

  it('restores a saved session and logs out', async () => {
    localStorage.setItem(TOKEN_KEY, 'saved')
    vi.mocked(getMe).mockResolvedValue(parent)
    render(<App />)
    expect(screen.getByText(/Loading/)).toBeInTheDocument()
    await userEvent.click(await screen.findByText('parent page'))
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
    expect(setAuthToken).toHaveBeenLastCalledWith(null)
    expect(await screen.findByRole('heading', { name: 'Welcome back! 👋' })).toBeInTheDocument()
  })

  it("stops this browser's notifications on logout, before the token is removed", async () => {
    localStorage.setItem(TOKEN_KEY, 'saved')
    vi.mocked(getMe).mockResolvedValue(parent)
    let tokenDuringStop: string | null = null
    vi.mocked(stopPushOnThisBrowser).mockImplementationOnce(async () => {
      tokenDuringStop = localStorage.getItem(TOKEN_KEY)
    })
    render(<App />)
    await userEvent.click(await screen.findByText('parent page'))
    expect(await screen.findByRole('heading', { name: 'Welcome back! 👋' })).toBeInTheDocument()
    expect(stopPushOnThisBrowser).toHaveBeenCalledWith(unsubscribePush)
    expect(tokenDuringStop).toBe('saved')
  })

  it('signs out on a 401 without calling the server, but still drops the browser subscription', async () => {
    localStorage.setItem(TOKEN_KEY, 'saved')
    vi.mocked(getMe).mockResolvedValue(parent)
    render(<App />)
    await screen.findByText('parent page')
    const [[onUnauthorized]] = vi.mocked(setUnauthorizedHandler).mock.calls.slice(-1)
    act(() => onUnauthorized())
    expect(await screen.findByRole('heading', { name: 'Welcome back! 👋' })).toBeInTheDocument()
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
    expect(stopPushOnThisBrowser).toHaveBeenCalledWith()
  })

  it('opens my account from any role, and asks signed-out visitors to log in first', async () => {
    localStorage.setItem(TOKEN_KEY, 'saved')
    vi.mocked(getMe).mockResolvedValue(mia)
    visit('/account')
    render(<App />)
    expect(await screen.findByRole('heading', { name: '👤 My account' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/account')
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeInTheDocument()
  })

  it('sends signed-out visitors from my account to the log-in page', async () => {
    visit('/account')
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Welcome back! 👋' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/login')
  })

  it('opens the summary for a parent and for a kid', async () => {
    localStorage.setItem(TOKEN_KEY, 'saved')
    vi.mocked(getMe).mockResolvedValue(parent)
    visit('/summary')
    const { unmount } = render(<App />)
    expect(await screen.findByText('summary page for parent')).toBeInTheDocument()
    unmount()
    vi.mocked(getMe).mockResolvedValue(mia)
    render(<App />)
    expect(await screen.findByText('summary page for child')).toBeInTheDocument()
    expect(window.location.pathname).toBe('/summary')
  })

  it('sends an admin from the summary to the admin page, and signed-out visitors to log in', async () => {
    localStorage.setItem(TOKEN_KEY, 'saved')
    vi.mocked(getMe).mockResolvedValue(admin)
    visit('/summary')
    const { unmount } = render(<App />)
    expect(await screen.findByText('admin page')).toBeInTheDocument()
    expect(window.location.pathname).toBe('/admin')
    unmount()
    localStorage.clear()
    visit('/summary')
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Welcome back! 👋' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/login')
  })

  it('keeps users on pages for their own role', async () => {
    localStorage.setItem(TOKEN_KEY, 'saved')
    vi.mocked(getMe).mockResolvedValue(admin)
    visit('/child')
    render(<App />)
    expect(await screen.findByText('admin page')).toBeInTheDocument()
    expect(window.location.pathname).toBe('/admin')
  })

  it('redirects signed-in users away from public pages', async () => {
    localStorage.setItem(TOKEN_KEY, 'saved')
    vi.mocked(getMe).mockResolvedValue(mia)
    visit('/forgot-password')
    render(<App />)
    expect(await screen.findByText('child page')).toBeInTheDocument()
  })

  it('drops an expired token and registers the 401 handler', async () => {
    localStorage.setItem(TOKEN_KEY, 'expired')
    vi.mocked(getMe).mockRejectedValue(new Error('Could not validate credentials'))
    visit('/reset-password?token=x')
    render(<App />)
    expect(await screen.findByRole('heading', { name: /Pick a new password/ })).toBeInTheDocument()
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
    expect(setUnauthorizedHandler).toHaveBeenCalledWith(expect.any(Function))
  })

  it('shows the forgot password page to visitors', async () => {
    visit('/forgot-password')
    render(<App />)
    expect(await screen.findByRole('heading', { name: /Forgot your password/ })).toBeInTheDocument()
  })

  it('signs up a new family and asks them to confirm their email instead of signing in', async () => {
    vi.mocked(signup).mockResolvedValue({ message: 'We sent a link to mom@example.com. Open it to finish signing up.' })
    visit('/signup')
    render(<App />)
    await userEvent.type(await screen.findByLabelText('Family name'), 'The Riveras')
    await userEvent.type(screen.getByLabelText('Your name'), 'Mom Rivera')
    await userEvent.type(screen.getByLabelText('Email'), 'mom@example.com')
    await userEvent.type(screen.getByLabelText('Password (8+ characters)'), 'long-password')
    await userEvent.click(screen.getByRole('button', { name: '🏡 Create our family' }))
    expect(await screen.findByRole('heading', { name: 'Check your inbox' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('mom@example.com')
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
    expect(setAuthToken).not.toHaveBeenCalled()
    expect(getMe).not.toHaveBeenCalled()
    expect(window.location.pathname).toBe('/signup')
  })

  it('joins a family from an invite link as a kid, then asks them to confirm their email', async () => {
    vi.mocked(joinFamily).mockResolvedValue({ message: 'We sent a link to mia@example.com. Open it to finish signing up.' })
    visit('/join?code=ABC123')
    render(<App />)
    expect(await screen.findByLabelText('Invite code')).toHaveValue('ABC123')
    await userEvent.click(screen.getByLabelText('🌟 Kid'))
    await userEvent.type(screen.getByLabelText('Your name'), 'Mia')
    await userEvent.type(screen.getByLabelText('Email'), 'mia@example.com')
    await userEvent.type(screen.getByLabelText('Password (8+ characters)'), 'long-password')
    await userEvent.click(screen.getByRole('button', { name: '🎟️ Join the family' }))
    expect(await screen.findByRole('heading', { name: 'Check your inbox' })).toBeInTheDocument()
    expect(joinFamily).toHaveBeenCalledWith(expect.objectContaining({ invite_code: 'ABC123', role: 'child' }))
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
    expect(window.location.pathname).toBe('/join')
  })

  it('confirms an email link while signed out', async () => {
    vi.mocked(verifyEmail).mockResolvedValue({ message: 'Your email is confirmed. You can sign in now.' })
    visit('/verify-email?token=abc')
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Your email is confirmed 🎉' })).toBeInTheDocument()
    expect(verifyEmail).toHaveBeenCalledWith('abc')
    expect(getMe).not.toHaveBeenCalled()
    expect(window.location.pathname).toBe('/verify-email')
  })

  it('stores the new token when an admin changes their password', async () => {
    localStorage.setItem(TOKEN_KEY, 'saved')
    vi.mocked(getMe).mockResolvedValue(admin)
    visit('/admin')
    render(<App />)
    await userEvent.click(await screen.findByText('admin page'))
    expect(localStorage.getItem(TOKEN_KEY)).toBe('rotated')
    expect(setAuthToken).toHaveBeenLastCalledWith('rotated')
  })
})
