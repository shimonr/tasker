import { StrictMode } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BadgeCelebration, { Celebration } from './BadgeCelebration'

const badge = { key: 'streak_3', title: 'On a roll', emoji: '🔥', earned: true }

const setReducedMotion = (reduce: boolean) => vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: reduce }))

/** The allowance pop-up, as the kid's dashboard shows it. */
const allowance = { title: 'Allowance unlocked! 🪙', subtitle: 'Goal reached', emoji: '🪙', caption: 'You reached your goal of 20 gold coins' }

describe('BadgeCelebration', () => {
  beforeEach(() => localStorage.clear())
  afterEach(() => vi.unstubAllGlobals())

  it('announces the new badge with balloons, corner confetti and sparkles, and closes with Yay', async () => {
    setReducedMotion(false)
    const onClose = vi.fn()
    render(<BadgeCelebration badge={badge} onClose={onClose} />)
    expect(screen.getByRole('dialog', { name: '🏅 New badge: On a roll!' })).toBeInTheDocument()
    expect(screen.getByText('On a roll', { selector: 'p' })).toBeInTheDocument()
    expect(screen.getByText('🔥')).toHaveClass('animate-bounce')
    expect(screen.getByTestId('corner-confetti').querySelectorAll('.celebrate-burst')).toHaveLength(48)
    expect(document.querySelectorAll('.celebrate-rise')).toHaveLength(5)
    expect(document.querySelectorAll('.celebrate-twinkle')).toHaveLength(6)
    expect(document.querySelector('[data-motion="animated"]')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Yay! 🎉' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('shows the same card still, without confetti, balloons, sparkles or bouncing, when the device asks for reduced motion', () => {
    setReducedMotion(true)
    render(<BadgeCelebration badge={badge} onClose={vi.fn()} />)
    expect(screen.getByRole('dialog', { name: '🏅 New badge: On a roll!' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Yay! 🎉' })).toBeInTheDocument()
    expect(screen.getByText('🔥')).not.toHaveClass('animate-bounce')
    expect(screen.queryByTestId('corner-confetti')).not.toBeInTheDocument()
    expect(document.querySelector('.celebrate-rise')).toBeNull()
    expect(document.querySelector('.celebrate-twinkle')).toBeNull()
    expect(document.querySelector('[data-motion="static"]')).toBeInTheDocument()
  })

  it('celebrates an allowance unlock with the coin and the goal, in the same festive card', () => {
    setReducedMotion(false)
    render(<Celebration {...allowance} onClose={vi.fn()} />)
    expect(screen.getByRole('dialog', { name: 'Allowance unlocked! 🪙' })).toBeInTheDocument()
    expect(screen.getByText('You reached your goal of 20 gold coins')).toBeInTheDocument()
    expect(screen.getByText('🪙')).toHaveClass('animate-bounce')
    expect(screen.getByTestId('corner-confetti')).toBeInTheDocument()
    expect(document.querySelectorAll('.celebrate-rise')).toHaveLength(5)
  })

  it('shows the allowance card still when the device asks for reduced motion', () => {
    setReducedMotion(true)
    render(<Celebration {...allowance} onClose={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Yay! 🎉' })).toBeInTheDocument()
    expect(screen.queryByTestId('corner-confetti')).not.toBeInTheDocument()
    expect(document.querySelector('[data-motion="static"]')).toBeInTheDocument()
  })

  it('shows nothing and closes at once when celebrations are switched off on this device', () => {
    setReducedMotion(false)
    localStorage.setItem('celebrations', 'false')
    const onClose = vi.fn()
    render(<Celebration {...allowance} onClose={onClose} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('closes a switched-off celebration only once, even when React runs its effects twice', () => {
    setReducedMotion(false)
    localStorage.setItem('celebrations', 'false')
    const onClose = vi.fn()
    render(
      <StrictMode>
        <BadgeCelebration badge={badge} onClose={onClose} />
      </StrictMode>,
    )
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
