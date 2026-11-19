import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import BadgeCelebration from './BadgeCelebration'

const badge = { key: 'streak_3', title: 'On a roll', emoji: '🔥', earned: true }

const setReducedMotion = (reduce: boolean) => vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: reduce }))

describe('BadgeCelebration', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('announces the new badge with balloons and confetti, and closes with Yay', async () => {
    setReducedMotion(false)
    const onClose = vi.fn()
    render(<BadgeCelebration badge={badge} onClose={onClose} />)
    expect(screen.getByRole('dialog', { name: '🏅 New badge: On a roll!' })).toBeInTheDocument()
    expect(screen.getByText('🔥')).toBeInTheDocument()
    expect(screen.getByTestId('confetti')).toBeInTheDocument()
    expect(document.querySelectorAll('.balloon')).toHaveLength(5)
    expect(document.querySelector('[data-motion="animated"]')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Yay! 🎉' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('shows the same card still, without confetti or bobbing, when the device asks for reduced motion', () => {
    setReducedMotion(true)
    render(<BadgeCelebration badge={badge} onClose={vi.fn()} />)
    expect(screen.getByRole('dialog', { name: '🏅 New badge: On a roll!' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Yay! 🎉' })).toBeInTheDocument()
    expect(screen.queryByTestId('confetti')).not.toBeInTheDocument()
    expect(document.querySelector('.balloon')).toBeNull()
    expect(document.querySelector('[data-motion="static"]')).toBeInTheDocument()
  })
})
