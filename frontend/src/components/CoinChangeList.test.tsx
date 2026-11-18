import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import CoinChangeList from './CoinChangeList'
import { coinChange } from '../test/fixtures'

const changes = [
  coinChange({ id: 2, kind: 'bad', amount: 3, reason: 'Left the bike out', parent_name: 'Dad Rivera' }),
  coinChange({ id: 1, kind: 'good', amount: 5, reason: 'Helped with dinner', parent_name: null }),
]

describe('CoinChangeList', () => {
  it('says so when there are no coin changes this period', () => {
    render(<CoinChangeList changes={[]} />)
    expect(screen.getByText('No coin changes yet')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Coin changes' })).not.toBeInTheDocument()
  })

  it('shows each change with its kind, signed amount, reason, who made it and the date', () => {
    render(<CoinChangeList changes={changes} />)
    const [penalty, bonus] = within(screen.getByRole('list', { name: 'Coin changes' })).getAllByRole('listitem')
    expect(penalty).toHaveTextContent('⚠️')
    expect(penalty).toHaveTextContent('−3')
    expect(penalty).toHaveTextContent('Left the bike out')
    expect(penalty).toHaveTextContent(/Dad Rivera · Nov \d+, 2026/)
    expect(bonus).toHaveTextContent('🎁')
    expect(bonus).toHaveTextContent('+5')
    expect(bonus).toHaveTextContent('Helped with dinner')
    expect(bonus.textContent).not.toContain('·')
    expect(bonus).toHaveTextContent(/Nov \d+, 2026/)
  })

  it('has no undo buttons for a kid', () => {
    render(<CoinChangeList changes={changes} />)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('undoes a change only after a second tap', async () => {
    const onDelete = vi.fn()
    render(<CoinChangeList changes={changes} onDelete={onDelete} />)
    await userEvent.click(screen.getByRole('button', { name: 'Undo Left the bike out' }))
    expect(onDelete).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Undo Left the bike out' })).toHaveTextContent('Tap again to undo')

    await userEvent.click(screen.getByRole('button', { name: 'Undo Left the bike out' }))
    expect(onDelete).toHaveBeenCalledWith(changes[0])
    expect(screen.getByRole('button', { name: 'Undo Left the bike out' })).toHaveTextContent('↩️ Undo')
  })

  it('moves the second-tap prompt to another change when a different one is tapped first', async () => {
    const onDelete = vi.fn()
    render(<CoinChangeList changes={changes} onDelete={onDelete} />)
    await userEvent.click(screen.getByRole('button', { name: 'Undo Left the bike out' }))
    await userEvent.click(screen.getByRole('button', { name: 'Undo Helped with dinner' }))
    expect(onDelete).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Undo Helped with dinner' })).toHaveTextContent('Tap again to undo')
    expect(screen.getByRole('button', { name: 'Undo Left the bike out' })).toHaveTextContent('↩️ Undo')
  })
})
