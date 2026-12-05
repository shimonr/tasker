import { render, screen, within } from '@testing-library/react'
import TaskHistory from './TaskHistory'
import type { LogKind, StatusLog } from '../types'

const entry = (id: number, kind: LogKind, extra: Partial<StatusLog> = {}): StatusLog => ({
  id,
  at: '2026-11-20T10:30:00Z',
  kind,
  child_name: null,
  occurrence_date: null,
  note: null,
  ...extra,
})

describe('TaskHistory', () => {
  it('says so when a mission has no history yet', () => {
    render(<TaskHistory entries={[]} />)
    expect(screen.getByText('No history yet.')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Mission history' })).not.toBeInTheDocument()
  })

  it('shows each kind with its emoji and the kid it is about', () => {
    render(
      <TaskHistory
        entries={[
          entry(1, 'completed', { child_name: 'Ann' }),
          entry(2, 'approval_requested', { child_name: 'Ben' }),
          entry(3, 'approved', { child_name: 'Ann' }),
          entry(4, 'declined', { child_name: 'Ann' }),
          entry(5, 'turn_passed', { child_name: 'Ben' }),
          entry(6, 'created'),
          entry(7, 'edited'),
          entry(8, 'reset'),
        ]}
      />,
    )
    const items = within(screen.getByRole('list', { name: 'Mission history' })).getAllByRole('listitem')
    expect(items.map((li) => li.querySelector('p.font-bold')?.textContent)).toEqual([
      '✅ Done by Ann',
      '🙋 Asked for approval · Ben',
      '👍 Approved · Ann',
      '👎 Not this time · Ann',
      '🔁 Turn moved from Ben',
      '🆕 Created',
      '✏️ Edited',
      '♻️ Reset',
    ])
  })

  it('leaves the name out when no kid is involved', () => {
    render(
      <TaskHistory
        entries={[entry(1, 'completed'), entry(2, 'approval_requested'), entry(3, 'approved'), entry(4, 'declined'), entry(5, 'turn_passed')]}
      />,
    )
    const labels = within(screen.getByRole('list', { name: 'Mission history' }))
      .getAllByRole('listitem')
      .map((li) => li.querySelector('p.font-bold')?.textContent)
    expect(labels).toEqual(['✅ Done', '🙋 Asked for approval', '👍 Approved', '👎 Not this time', '🔁 Turn moved'])
  })

  it('shows the time, and the day a repeat was about', () => {
    render(<TaskHistory entries={[entry(1, 'completed', { child_name: 'Ann', occurrence_date: '2026-11-23' }), entry(2, 'created')]} />)
    const [repeat, plain] = within(screen.getByRole('list', { name: 'Mission history' })).getAllByRole('listitem')
    expect(repeat).toHaveTextContent(new Date('2026-11-20T10:30:00Z').toLocaleString())
    expect(repeat).toHaveTextContent('for Mon, Nov 23')
    expect(plain).not.toHaveTextContent('for ')
  })

  it('shows a note under the line when there is one', () => {
    render(<TaskHistory entries={[entry(1, 'declined', { child_name: 'Ben', note: 'Try the bathroom too' })]} />)
    expect(screen.getByText('Try the bathroom too')).toBeInTheDocument()
  })
})
