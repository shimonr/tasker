import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import TaskCard from './TaskCard'
import type { Task } from '../types'
import { assignment, leo, mia, occurrence, recurringTask, rotatingTask, task } from '../test/fixtures'
import { fromDateInput, shiftDate, ticketsFor, todayInput, type Ticket } from '../lib/tasks'

const parentProps = () => ({
  viewer: 'parent' as const,
  kids: [mia, leo],
  tickets: [] as Ticket[],
  onDecide: vi.fn(),
  onStatusChange: vi.fn(),
  onOccurrenceStatusChange: vi.fn(),
  onShowLog: vi.fn(),
  onDelete: vi.fn(),
  onEdit: vi.fn(),
  onAdvance: vi.fn(),
})

const childProps = (childId = mia.id) => ({
  viewer: 'child' as const,
  childId,
  onComplete: vi.fn(),
  onStart: vi.fn(),
  onCompleteOccurrence: vi.fn(),
})

describe('TaskCard for parents', () => {
  it('shows details, assignees and all parent actions', async () => {
    const props = parentProps()
    const t = task({ assignments: [assignment(mia.id, { completed: true }), assignment(leo.id)] })
    render(<TaskCard task={t} {...props} />)

    expect(screen.getByRole('heading', { name: 'Tidy room' })).toBeInTheDocument()
    expect(screen.getByText('Toys in the box')).toBeInTheDocument()
    expect(screen.getByText(/Due .*2030/)).toBeInTheDocument()
    expect(screen.getByTitle('High priority')).toHaveTextContent('🔥 High')
    expect(screen.getByTitle('Gold stars for finishing it')).toHaveTextContent('⭐ 3')
    expect(screen.getByText('👥 Mia ✅, leo')).toBeInTheDocument()

    await userEvent.selectOptions(screen.getByLabelText('Task status'), 'failed')
    expect(props.onStatusChange).toHaveBeenCalledWith(1, 'failed')
    await userEvent.click(screen.getByRole('button', { name: '✏️ Edit' }))
    expect(props.onEdit).toHaveBeenCalledWith(t)
    await userEvent.click(screen.getByRole('button', { name: 'Show history of Tidy room' }))
    expect(props.onShowLog).toHaveBeenCalledWith(t)
    await userEvent.click(screen.getByRole('button', { name: 'Delete Tidy room' }))
    expect(props.onDelete).toHaveBeenCalledWith(t)
    expect(screen.queryByRole('button', { name: /Next kid/ })).not.toBeInTheDocument()
  })

  it('handles tasks without assignees, description or priority', () => {
    render(<TaskCard task={task({ assignments: [], description: null, priority: null, due_date: null })} {...parentProps()} />)
    expect(screen.getByText('👥 Nobody yet')).toBeInTheDocument()
    expect(screen.queryByText(/Due/)).not.toBeInTheDocument()
    expect(screen.queryByText(/⭐/)).not.toBeInTheDocument()
  })

  it('shows the stars a mission is worth, and falls back to the priority for older tasks', () => {
    const { rerender } = render(<TaskCard task={task({ stars: 7 })} {...parentProps()} />)
    expect(screen.getByTitle('Gold stars for finishing it')).toHaveTextContent('⭐ 7')
    rerender(<TaskCard task={task({ priority: 'Low' })} {...parentProps()} />)
    expect(screen.getByTitle('Gold stars for finishing it')).toHaveTextContent('⭐ 1')
    rerender(<TaskCard task={task({ priority: null })} {...parentProps()} />)
    expect(screen.queryByTitle('Gold stars for finishing it')).not.toBeInTheDocument()
  })

  it('shows the stars to kids too', () => {
    render(<TaskCard task={task({ stars: 4, assignments: [assignment(mia.id)] })} {...childProps()} />)
    expect(screen.getByTitle('Gold stars for finishing it')).toHaveTextContent('⭐ 4')
  })

  it('shows who has the turn now and who is next, and lets the parent pass a rotating task on', async () => {
    const props = parentProps()
    render(<TaskCard task={rotatingTask()} {...props} />)
    expect(screen.getByText('🔁 Now: Mia')).toBeInTheDocument()
    expect(screen.getByText('Next: leo')).toBeInTheDocument()
    expect(screen.getByText('👥 👉 Mia, leo')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '⏭️ Next kid' }))
    expect(props.onAdvance).toHaveBeenCalledWith(3)
  })

  it('names the next kid in rotation order, even when the kids before them already had a turn, and wraps round to the start', () => {
    const turn = (activeId: number) =>
      rotatingTask({
        assignments: [
          assignment(mia.id, { rotation_order: 0, is_active: activeId === mia.id, completed: false }),
          assignment(leo.id, { rotation_order: 1, is_active: activeId === leo.id, completed: activeId === 4 }),
          assignment(4, { rotation_order: 2, is_active: activeId === 4, completed: false }),
        ],
      })
    const zoe = { ...mia, id: 4, full_name: 'Zoe' }
    const { rerender } = render(<TaskCard task={turn(leo.id)} {...parentProps()} kids={[mia, leo, zoe]} />)
    expect(screen.getByText('🔁 Now: leo')).toBeInTheDocument()
    expect(screen.getByText('Next: Zoe')).toBeInTheDocument()
    rerender(<TaskCard task={turn(4)} {...parentProps()} kids={[mia, leo, zoe]} />)
    expect(screen.getByText('🔁 Now: Zoe')).toBeInTheDocument()
    expect(screen.getByText('Next: Mia')).toBeInTheDocument()
  })

  it('leaves out the next kid when only one kid is on the mission', () => {
    render(<TaskCard task={rotatingTask({ assignments: [assignment(leo.id, { rotation_order: 0, is_active: true })] })} {...parentProps()} />)
    expect(screen.getByText('🔁 Now: leo')).toBeInTheDocument()
    expect(screen.queryByText(/Next:/)).not.toBeInTheDocument()
  })

  it('shows a kid who is not up as waiting for their turn, never as to do', () => {
    const turns = rotatingTask({ status: 'pending', assignments: [assignment(mia.id, { is_active: true }), assignment(leo.id, { rotation_order: 1, is_active: false })] })
    render(<TaskCard task={turns} {...parentProps()} tickets={ticketsFor(turns, [mia, leo])} />)
    const tickets = within(screen.getByRole('list', { name: "Each kid's progress" })).getAllByRole('listitem')
    expect(tickets[0]).toHaveTextContent('Mia📌 To do')
    expect(tickets[1]).toHaveTextContent('leo⏸️ Waiting for their turn')
    expect(tickets[1]).not.toHaveTextContent('To do')
  })

  it('never shows a turn-taking mission as done: no done state, no done option, no tick on a kid who had a turn', () => {
    const finished = rotatingTask({
      status: 'completed',
      assignments: [assignment(mia.id, { completed: true, is_active: false }), assignment(leo.id, { is_active: true })],
    })
    render(<TaskCard task={finished} {...parentProps()} />)
    expect(screen.getByText('👥 Mia, 👉 leo')).toBeInTheDocument()
    const select = screen.getByLabelText('Task status')
    expect(select).toHaveValue('pending')
    expect(within(select).queryByRole('option', { name: /Done/ })).not.toBeInTheDocument()
  })

  it('says nobody has the turn when a turn-taking mission has no kid up next', () => {
    render(<TaskCard task={rotatingTask({ assignments: [assignment(mia.id, { is_active: false }), assignment(leo.id, { is_active: false })] })} {...parentProps()} />)
    expect(screen.getByText('🔁 Nobody has the turn right now')).toBeInTheDocument()
  })

  it('keeps the Done option for one-time and repeating missions', () => {
    render(<TaskCard task={task()} {...parentProps()} />)
    expect(within(screen.getByLabelText('Task status')).getByRole('option', { name: /Done/ })).toBeInTheDocument()
  })

  it('scrolls to a card when it is flashed, and flashes it only while it has a flash value', () => {
    const scroll = vi.mocked(Element.prototype.scrollIntoView)
    scroll.mockClear()
    const { rerender } = render(<TaskCard task={task({ id: 7 })} {...parentProps()} />)
    const card = screen.getByRole('heading', { name: 'Tidy room' }).closest('article')!
    expect(card).toHaveAttribute('id', 'task-7')
    expect(card).not.toHaveClass('mission-flash')
    expect(scroll).not.toHaveBeenCalled()

    rerender(<TaskCard task={task({ id: 7 })} {...parentProps()} flash={1} />)
    expect(card).toHaveClass('mission-flash')
    expect(scroll).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' })

    rerender(<TaskCard task={task({ id: 7 })} {...parentProps()} flash={2} />)
    expect(scroll).toHaveBeenCalledTimes(2)

    rerender(<TaskCard task={task({ id: 7 })} {...parentProps()} />)
    expect(card).not.toHaveClass('mission-flash')
  })

  it('edits current and past occurrences of a recurring task', async () => {
    const props = parentProps()
    render(<TaskCard task={recurringTask()} {...props} />)
    expect(screen.getByText('Every day')).toBeInTheDocument()
    expect(screen.queryByLabelText('Task status')).not.toBeInTheDocument()

    await userEvent.selectOptions(screen.getByLabelText('Today status'), 'completed')
    expect(props.onOccurrenceStatusChange).toHaveBeenCalledWith(21, 'completed')

    const toggle = screen.getByRole('button', { name: '📆 History (1)' })
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    const history = screen.getByRole('list')
    await userEvent.selectOptions(within(history).getByRole('combobox'), 'failed')
    expect(props.onOccurrenceStatusChange).toHaveBeenCalledWith(20, 'failed')
    await userEvent.click(screen.getByRole('button', { name: '📆 Hide history' }))
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('shows the start date of a recurring task that has not started yet', () => {
    const notStarted = recurringTask({ occurrences: [], start_date: '2030-02-01T00:00:00Z' })
    render(<TaskCard task={notStarted} {...parentProps()} tickets={ticketsFor(notStarted, [mia, leo])} />)
    expect(screen.getByText(/Starts .*2030/)).toBeInTheDocument()
    expect(screen.getByText('To do')).toBeInTheDocument()
    expect(screen.queryByText('Today')).not.toBeInTheDocument()
  })
})

describe('TaskCard tickets for parents', () => {
  it('shows one ticket per kid with that kid’s own status, and no buttons unless a kid is waiting', () => {
    const shared = task({ status: 'in_progress', assignments: [assignment(mia.id, { completed: true }), assignment(leo.id)] })
    render(<TaskCard task={shared} {...parentProps()} tickets={ticketsFor(shared, [mia, leo])} />)
    const tickets = within(screen.getByRole('list', { name: "Each kid's progress" })).getAllByRole('listitem')
    expect(tickets[0]).toHaveTextContent('Mia✅ Done')
    expect(tickets[1]).toHaveTextContent('leo🚀 Working on it')
    expect(screen.queryByRole('button', { name: '✅ Approve' })).not.toBeInTheDocument()
  })

  it('gives each waiting kid their own Approve and Decline, and passes the kid on', async () => {
    const both = task({ assignments: [assignment(mia.id, { awaiting_approval: true }), assignment(leo.id, { awaiting_approval: true })] })
    const props = parentProps()
    render(<TaskCard task={both} {...props} tickets={ticketsFor(both, [mia, leo])} />)
    const [first, second] = within(screen.getByRole('list', { name: "Each kid's progress" })).getAllByRole('listitem')
    expect(first).toHaveTextContent('Mia⏳ Waiting for your OK✅ Approve✖️ Decline')
    expect(second).toHaveTextContent('leo⏳ Waiting for your OK✅ Approve✖️ Decline')

    await userEvent.click(within(second).getByRole('button', { name: '✅ Approve' }))
    expect(props.onDecide).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'task', taskId: 1, childId: leo.id }), true)
    await userEvent.click(within(first).getByRole('button', { name: '✖️ Decline' }))
    expect(props.onDecide).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'task', taskId: 1, childId: mia.id }), false)
  })

  it('lets a parent decide on a repeat through its occurrence', async () => {
    const repeat = recurringTask({
      assignments: [assignment(mia.id), assignment(leo.id)],
      occurrences: [occurrence(21, '2026-01-03T00:00:00Z', { awaiting_approval: true, completed_by: mia.id })],
    })
    const props = parentProps()
    render(<TaskCard task={repeat} {...props} tickets={ticketsFor(repeat, [mia, leo])} />)
    const [miaTicket, leoTicket] = within(screen.getByRole('list', { name: "Each kid's progress" })).getAllByRole('listitem')
    expect(leoTicket).toHaveTextContent('leo📌 To do')
    await userEvent.click(within(miaTicket).getByRole('button', { name: '✅ Approve' }))
    expect(props.onDecide).toHaveBeenCalledWith(expect.objectContaining({ kind: 'occurrence', occurrenceId: 21 }), true)
    await userEvent.click(within(miaTicket).getByRole('button', { name: '✖️ Decline' }))
    expect(props.onDecide).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'occurrence', occurrenceId: 21 }), false)
  })

  it('shows the tickets it is given, so a filter can hide the rest', () => {
    const both = task({ assignments: [assignment(mia.id, { awaiting_approval: true }), assignment(leo.id)] })
    const onlyLeo: Ticket[] = ticketsFor(both, [mia, leo]).filter((ticket) => ticket.childId === leo.id)
    render(<TaskCard task={both} {...parentProps()} tickets={onlyLeo} />)
    expect(within(screen.getByRole('list', { name: "Each kid's progress" })).getAllByRole('listitem')).toHaveLength(1)
    expect(screen.queryByRole('button', { name: '✅ Approve' })).not.toBeInTheDocument()
  })
})

describe('TaskCard for kids', () => {
  it('lets a kid finish or start a one-time task', async () => {
    const props = childProps()
    render(<TaskCard task={task()} {...props} />)
    expect(screen.queryByText(/👥/)).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '✅ I did it!' }))
    expect(props.onComplete).toHaveBeenCalledWith(1)
    await userEvent.click(screen.getByRole('button', { name: "🚀 I'm on it" }))
    expect(props.onStart).toHaveBeenCalledWith(1)
  })

  it('hides "I\'m on it" once started and all buttons once the kid is done', () => {
    const { rerender } = render(<TaskCard task={task({ status: 'in_progress' })} {...childProps()} />)
    expect(screen.queryByRole('button', { name: "🚀 I'm on it" })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '✅ I did it!' })).toBeInTheDocument()

    const shared: Task = task({ status: 'in_progress', assignments: [assignment(mia.id, { completed: true }), assignment(leo.id)] })
    rerender(<TaskCard task={shared} {...childProps()} />)
    expect(screen.getByText('Done!')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('only lets the active kid finish a rotating task', () => {
    const { rerender } = render(<TaskCard task={rotatingTask()} {...childProps(mia.id)} />)
    expect(screen.getByText('🔁 Your turn!')).toBeInTheDocument()
    rerender(<TaskCard task={rotatingTask()} {...childProps(leo.id)} />)
    expect(screen.getByText('⏳ Not your turn yet')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '⏳ Not your turn' })).toBeDisabled()
  })

  it('never shows a turn-taking mission the kid already passed as done', () => {
    const passed = rotatingTask({
      status: 'completed',
      assignments: [assignment(mia.id, { is_active: false, completed: true }), assignment(leo.id, { rotation_order: 1 })],
    })
    render(<TaskCard task={passed} {...childProps(mia.id)} />)
    expect(screen.queryByText(/Done/)).not.toBeInTheDocument()
    expect(screen.getByText('⏳ Not your turn yet')).toBeInTheDocument()
  })

  it("completes today's occurrence and shows read-only history", async () => {
    const props = childProps()
    const { rerender } = render(<TaskCard task={recurringTask()} {...props} />)
    await userEvent.click(screen.getByRole('button', { name: '✅ I did it!' }))
    expect(props.onCompleteOccurrence).toHaveBeenCalledWith(21)
    await userEvent.click(screen.getByRole('button', { name: /History/ }))
    expect(within(screen.getByRole('list')).getByText('Done!')).toBeInTheDocument()

    const done = recurringTask({ occurrences: [occurrence(21, '2026-01-03T00:00:00Z', { status: 'completed' })] })
    rerender(<TaskCard task={done} {...props} />)
    expect(screen.getByText('All done, superstar! 🌟')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /History/ })).not.toBeInTheDocument()
  })
})

describe('TaskCard waiting for approval and due-date hints', () => {
  const dateInput = (offsetDays: number) => fromDateInput(shiftDate(todayInput(), offsetDays))

  it('says a kid is waiting for a yes on a one-time task instead of offering the button', () => {
    render(<TaskCard task={task({ requires_approval: true, assignments: [assignment(mia.id, { awaiting_approval: true })] })} {...childProps()} />)
    expect(screen.getByText('⏳ Waiting for a grown-up to say yes')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '✅ I did it!' })).not.toBeInTheDocument()
  })

  it('says a repeat is waiting for a yes until a grown-up decides', () => {
    const waiting = recurringTask({ occurrences: [occurrence(21, '2026-01-03T00:00:00Z', { awaiting_approval: true })] })
    render(<TaskCard task={waiting} {...childProps()} />)
    expect(screen.getByText('⏳ Waiting for a grown-up to say yes')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '✅ I did it!' })).not.toBeInTheDocument()
  })

  it('does not treat a repeat with no occurrence yet as waiting', () => {
    render(<TaskCard task={recurringTask({ occurrences: [] })} {...childProps()} />)
    expect(screen.queryByText(/Waiting/)).not.toBeInTheDocument()
  })

  it('warns kids about tasks due tomorrow, and not about tasks for parents', () => {
    const { rerender } = render(<TaskCard task={task({ due_date: dateInput(1) })} {...childProps()} />)
    expect(screen.getByText('⏰ Due tomorrow')).toBeInTheDocument()
    rerender(<TaskCard task={task({ due_date: dateInput(0) })} {...parentProps()} />)
    expect(screen.queryByText('⏰ Due today!')).not.toBeInTheDocument()
  })
})

describe('TaskCard as a compact list row', () => {
  const listProps = () => ({ ...parentProps(), variant: 'list' as const })

  it('shows the mission, each kid with a status chip, the due date and the icon actions with tooltips', async () => {
    const props = listProps()
    const shared = task({ priority: 'High', status: 'in_progress', assignments: [assignment(mia.id, { completed: true }), assignment(leo.id)] })
    const { container } = render(<TaskCard task={shared} {...props} tickets={ticketsFor(shared, [mia, leo])} />)
    const row = screen.getByRole('article')
    expect(row).toHaveAttribute('id', 'task-1')
    expect(within(row).getByRole('heading', { name: 'Tidy room' })).toBeInTheDocument()
    expect(within(row).getByLabelText('Who is doing it')).toHaveTextContent('Mia: ✅ Done')
    expect(within(row).getByLabelText('Who is doing it')).toHaveTextContent('leo: 🚀 Working on it')
    expect(within(row).getByText(/Due/)).toBeInTheDocument()
    expect(container.querySelector('[title="High priority"]')).toHaveClass('bg-bubble-500')
    expect(within(row).queryByRole('button', { name: '✅ I did it!' })).not.toBeInTheDocument()

    const history = within(row).getByRole('button', { name: 'Show history of Tidy room' })
    expect(history).toHaveAttribute('title', 'Show history')
    await userEvent.click(history)
    expect(props.onShowLog).toHaveBeenCalledWith(shared)

    const edit = within(row).getByRole('button', { name: 'Edit Tidy room' })
    expect(edit).toHaveAttribute('title', 'Edit')
    await userEvent.click(edit)
    expect(props.onEdit).toHaveBeenCalledWith(shared)

    const remove = within(row).getByRole('button', { name: 'Delete Tidy room' })
    expect(remove).toHaveAttribute('title', 'Delete')
    await userEvent.click(remove)
    expect(props.onDelete).toHaveBeenCalledWith(shared)
  })

  it('says nobody is on a mission with no kids, marks a repeat, and uses a fallback dot for an unknown priority', () => {
    const { rerender } = render(<TaskCard task={task({ assignments: [], priority: null })} {...listProps()} />)
    expect(screen.getByLabelText('Who is doing it')).toHaveTextContent('Nobody yet')
    expect(screen.queryByText(/Due/)).toBeInTheDocument()
    rerender(<TaskCard task={recurringTask({ priority: 'Urgent' })} {...listProps()} />)
    expect(screen.getByText('Every day')).toBeInTheDocument()
    expect(screen.queryByText(/Due/)).not.toBeInTheDocument()
    expect(document.querySelector('[title="Urgent priority"]')).toHaveClass('bg-grape-200')
  })

  it('lets a kid see only their own status chip and the due date, with no parent actions', () => {
    render(<TaskCard task={task({ status: 'in_progress' })} {...childProps()} variant="list" />)
    const row = screen.getByRole('article')
    expect(within(row).getByLabelText('Who is doing it')).toHaveTextContent('🚀 Working on it')
    expect(within(row).getByText(/Due/)).toBeInTheDocument()
    expect(within(row).queryByRole('button')).not.toBeInTheDocument()
  })

  it('flashes the row when it is focused, like the card', () => {
    const { rerender } = render(<TaskCard task={task()} {...listProps()} />)
    expect(screen.getByRole('article')).not.toHaveClass('mission-flash')
    rerender(<TaskCard task={task()} {...listProps()} flash={1} />)
    expect(screen.getByRole('article')).toHaveClass('mission-flash')
  })
})
