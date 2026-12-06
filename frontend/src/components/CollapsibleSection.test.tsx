import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import CollapsibleSection from './CollapsibleSection'
import { revealSection } from '../lib/reveal'

describe('CollapsibleSection', () => {
  beforeEach(() => localStorage.clear())

  it('minimizes and shows its body, and remembers the choice', async () => {
    const { unmount } = render(
      <CollapsibleSection id="tasks" title="📋 Missions">
        <p>Body text</p>
      </CollapsibleSection>,
    )
    const toggle = screen.getByRole('button', { name: /Missions/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')

    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Body text')).not.toBeInTheDocument()
    expect(localStorage.getItem('section-open:tasks')).toBe('false')
    unmount()

    render(
      <CollapsibleSection id="tasks" title="📋 Missions">
        <p>Body text</p>
      </CollapsibleSection>,
    )
    expect(screen.getByRole('button', { name: /Missions/ })).toHaveAttribute('aria-expanded', 'false')
  })

  it('starts minimized when defaultOpen is false, unless a choice is stored', async () => {
    const { unmount } = render(
      <CollapsibleSection id="tasks" title="📋 Missions" defaultOpen={false}>
        <p>Body text</p>
      </CollapsibleSection>,
    )
    expect(screen.getByRole('button', { name: /Missions/ })).toHaveAttribute('aria-expanded', 'false')
    unmount()

    localStorage.setItem('section-open:tasks', 'true')
    render(
      <CollapsibleSection id="tasks" title="📋 Missions" defaultOpen={false}>
        <p>Body text</p>
      </CollapsibleSection>,
    )
    expect(screen.getByRole('button', { name: /Missions/ })).toHaveAttribute('aria-expanded', 'true')
  })

  it('opens a minimized section when it is revealed, and remembers that', async () => {
    localStorage.setItem('section-open:tasks', 'false')
    const { rerender } = render(
      <CollapsibleSection id="tasks" title="📋 Missions">
        <p>Body text</p>
      </CollapsibleSection>,
    )
    expect(screen.queryByText('Body text')).not.toBeInTheDocument()
    rerender(
      <CollapsibleSection id="tasks" title="📋 Missions" reveal={1}>
        <p>Body text</p>
      </CollapsibleSection>,
    )
    expect(screen.getByRole('button', { name: /Missions/ })).toHaveAttribute('aria-expanded', 'true')
    expect(localStorage.getItem('section-open:tasks')).toBe('true')

    await userEvent.click(screen.getByRole('button', { name: /Missions/ }))
    expect(screen.queryByText('Body text')).not.toBeInTheDocument()
    rerender(
      <CollapsibleSection id="tasks" title="📋 Missions" reveal={1}>
        <p>Body text</p>
      </CollapsibleSection>,
    )
    expect(screen.queryByText('Body text')).not.toBeInTheDocument()
  })

  describe('revealSection', () => {
    const scroll = () => vi.mocked(Element.prototype.scrollIntoView)
    const closed = () => {
      localStorage.setItem('section-open:tasks', 'false')
      return render(
        <CollapsibleSection id="tasks" title="📋 Missions">
          <p>Body text</p>
        </CollapsibleSection>,
      )
    }

    afterEach(() => {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    })

    it('opens a closed section, remembers that, scrolls to it smoothly and flashes it for two seconds', () => {
      vi.useFakeTimers()
      closed()
      const section = document.getElementById('tasks')!
      expect(section).toHaveClass('scroll-mt-40')
      expect(section).not.toHaveClass('mission-flash')

      act(() => revealSection('tasks'))
      expect(screen.getByText('Body text')).toBeInTheDocument()
      expect(localStorage.getItem('section-open:tasks')).toBe('true')
      expect(scroll()).toHaveBeenCalledTimes(1)
      expect(scroll().mock.instances[0]).toBe(section)
      expect(scroll()).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
      expect(section).toHaveClass('mission-flash')

      act(() => {
        vi.advanceTimersByTime(1999)
      })
      expect(section).toHaveClass('mission-flash')
      act(() => {
        vi.advanceTimersByTime(1)
      })
      expect(section).not.toHaveClass('mission-flash')
    })

    it('restarts the flash when revealed again, and keeps an open section open', () => {
      vi.useFakeTimers()
      render(
        <CollapsibleSection id="tasks" title="📋 Missions">
          <p>Body text</p>
        </CollapsibleSection>,
      )
      act(() => revealSection('tasks'))
      act(() => {
        vi.advanceTimersByTime(1500)
      })
      act(() => revealSection('tasks'))
      act(() => {
        vi.advanceTimersByTime(1500)
      })
      expect(document.getElementById('tasks')).toHaveClass('mission-flash')
      expect(screen.getByText('Body text')).toBeInTheDocument()
      expect(scroll()).toHaveBeenCalledTimes(2)
    })

    it('ignores another id', () => {
      closed()
      act(() => revealSection('money'))
      expect(screen.queryByText('Body text')).not.toBeInTheDocument()
      expect(scroll()).not.toHaveBeenCalled()
      expect(document.getElementById('tasks')).not.toHaveClass('mission-flash')
    })

    it('uses instant scrolling when the user prefers reduced motion', () => {
      vi.stubGlobal('matchMedia', vi.fn((query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' })))
      closed()
      act(() => revealSection('tasks'))
      expect(scroll()).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' })
    })

    it('uses smooth scrolling when motion is not reduced', () => {
      vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false }))
      closed()
      act(() => revealSection('tasks'))
      expect(scroll()).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
    })

    it('stops listening when it unmounts', () => {
      const { unmount } = closed()
      unmount()
      act(() => revealSection('tasks'))
      expect(localStorage.getItem('section-open:tasks')).toBe('false')
      expect(scroll()).not.toHaveBeenCalled()
    })
  })
})
