import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SuggestionInbox from './SuggestionInbox'
import type { Suggestion } from '../types'

const ideas: Suggestion[] = [
  { id: 6, title: 'Wash the car', description: 'Inside too', child_id: 2, child_name: 'Mia', created_at: '2026-01-05T09:00:00Z' },
  { id: 7, title: 'Make pancakes', description: null, child_id: 3, child_name: 'leo', created_at: '2026-01-04T09:00:00Z' },
]

describe('SuggestionInbox', () => {
  it('renders nothing when no ideas are waiting', () => {
    const { container } = render(<SuggestionInbox suggestions={[]} onDecide={vi.fn()} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('lists each idea with the kid who sent it, and lets a parent approve or decline it', async () => {
    const onDecide = vi.fn()
    render(<SuggestionInbox suggestions={ideas} onDecide={onDecide} />)
    expect(screen.getByRole('button', { name: /💡 Ideas from your kids \(2\)/ })).toBeInTheDocument()
    const [first, second] = screen.getAllByRole('listitem')
    expect(first).toHaveTextContent('Mia suggests “Wash the car”')
    expect(within(first).getByText('Inside too')).toBeInTheDocument()
    expect(second).toHaveTextContent('leo suggests “Make pancakes”')

    await userEvent.click(within(first).getByRole('button', { name: '✅ Approve' }))
    expect(onDecide).toHaveBeenLastCalledWith(ideas[0], true)
    await userEvent.click(within(second).getByRole('button', { name: '✖️ Decline' }))
    expect(onDecide).toHaveBeenLastCalledWith(ideas[1], false)
  })
})
