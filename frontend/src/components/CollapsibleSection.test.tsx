import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import CollapsibleSection from './CollapsibleSection'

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
})
