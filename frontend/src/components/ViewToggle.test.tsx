import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ViewToggle from './ViewToggle'

describe('ViewToggle', () => {
  it('offers cards and list, and presses the chosen one', () => {
    render(<ViewToggle value="cards" onChange={vi.fn()} />)
    expect(screen.getByRole('group', { name: 'View' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '🃏 Cards' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '📋 List' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('reports the view a parent picks, and shows the list as pressed when it is the value', async () => {
    const onChange = vi.fn()
    const { rerender } = render(<ViewToggle value="cards" onChange={onChange} />)
    await userEvent.click(screen.getByRole('button', { name: '📋 List' }))
    expect(onChange).toHaveBeenCalledWith('list')

    rerender(<ViewToggle value="list" onChange={onChange} />)
    expect(screen.getByRole('button', { name: '📋 List' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '🃏 Cards' })).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(screen.getByRole('button', { name: '🃏 Cards' }))
    expect(onChange).toHaveBeenLastCalledWith('cards')
  })

  it('gives each choice a tooltip', () => {
    render(<ViewToggle value="cards" onChange={vi.fn()} />)
    expect(screen.getByRole('button', { name: '📋 List' })).toHaveAttribute('title', 'Show as list')
    expect(screen.getByRole('button', { name: '🃏 Cards' })).toHaveAttribute('title', 'Show as cards')
  })
})
