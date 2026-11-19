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
})
