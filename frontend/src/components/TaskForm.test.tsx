import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { fetchTaskBank } from '../api'
import TaskForm from './TaskForm'
import { fromDateInput, toDateInput, todayInput } from '../lib/tasks'
import { assignment, leo, mia, recurringTask, rotatingTask, task } from '../test/fixtures'

vi.mock('../api', () => ({ fetchTaskBank: vi.fn() }))

/** Lets a rejected or resolved request finish before the test looks at the form. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)))

const setup = (editing = null as Parameters<typeof TaskForm>[0]['editing'], kids = [mia, leo]) => {
  const onSubmit = vi.fn().mockResolvedValue(true)
  const onCancel = vi.fn()
  const onAddKid = vi.fn()
  render(<TaskForm kids={kids} editing={editing} onSubmit={onSubmit} onCancel={onCancel} onAddKid={onAddKid} />)
  return { onSubmit, onCancel, onAddKid }
}

const future = () => toDateInput(new Date(Date.now() + 3 * 86400000).toISOString())

describe('TaskForm', () => {
  beforeEach(() => {
    vi.mocked(fetchTaskBank).mockResolvedValue(['Take out the garbage', 'Vacuum'])
  })

  it('offers the idea bank as chips that fill only the title', async () => {
    setup()
    const ideas = await screen.findByRole('group', { name: 'Task ideas' })
    expect(ideas).toHaveTextContent('💡 Ideas')
    await userEvent.type(screen.getByLabelText('Details (optional)'), 'Upstairs')
    await userEvent.type(screen.getByLabelText('Task name'), 'Old name')
    await userEvent.click(screen.getByRole('button', { name: 'Vacuum' }))
    expect(screen.getByLabelText('Task name')).toHaveValue('Vacuum')
    expect(screen.getByLabelText('Details (optional)')).toHaveValue('Upstairs')
    expect(fetchTaskBank).toHaveBeenCalledTimes(1)
  })

  it('hides the ideas when the bank is empty or cannot be loaded', async () => {
    vi.mocked(fetchTaskBank).mockResolvedValueOnce([])
    const { unmount } = render(<TaskForm kids={[mia]} editing={null} onSubmit={vi.fn()} onCancel={vi.fn()} onAddKid={vi.fn()} />)
    await settle()
    expect(screen.queryByRole('group', { name: 'Task ideas' })).not.toBeInTheDocument()
    unmount()

    vi.mocked(fetchTaskBank).mockRejectedValueOnce(new Error('Server down'))
    setup()
    await settle()
    expect(screen.queryByRole('group', { name: 'Task ideas' })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Task name')).toBeEnabled()
  })

  it('does not offer ideas when editing a task', async () => {
    setup(task({ assignments: [assignment(mia.id)] }))
    await settle()
    expect(fetchTaskBank).not.toHaveBeenCalled()
    expect(screen.queryByRole('group', { name: 'Task ideas' })).not.toBeInTheDocument()
  })
  it('creates a one-time task', async () => {
    const { onSubmit } = setup()
    await userEvent.type(screen.getByLabelText('Task name'), 'Feed cat')
    await userEvent.type(screen.getByLabelText('Details (optional)'), 'Twice')
    await userEvent.type(screen.getByLabelText('Due date'), future())
    await userEvent.click(screen.getByLabelText('🔥 High'))
    await userEvent.click(screen.getByLabelText(/Mia/))
    await userEvent.click(screen.getByRole('button', { name: '✨ Create task' }))
    expect(onSubmit).toHaveBeenCalledWith({
      title: 'Feed cat',
      description: 'Twice',
      priority: 'High',
      stars: 3,
      task_type: 'adhoc',
      assignee_ids: [mia.id],
      due_date: fromDateInput(future()),
      start_date: undefined,
      recurrence: undefined,
      requires_approval: false,
    })
  })

  it('sends the grown-up approval choice, and prefills it when editing', async () => {
    const { onSubmit } = setup()
    await userEvent.click(screen.getByLabelText(/Repeats/))
    await userEvent.type(screen.getByLabelText('Task name'), 'Mow lawn')
    await userEvent.click(screen.getByLabelText(/Needs a grown-up/))
    await userEvent.click(screen.getByLabelText(/Mia/))
    await userEvent.click(screen.getByRole('button', { name: '✨ Create task' }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ requires_approval: true }))
  })

  it('shows an approval task as already needing approval', () => {
    setup(task({ requires_approval: true, assignments: [assignment(mia.id)] }))
    expect(screen.getByLabelText(/Needs a grown-up/)).toBeChecked()
  })

  it('creates a weekly recurring task starting today by default', async () => {
    const { onSubmit } = setup()
    await userEvent.click(screen.getByLabelText(/Repeats/))
    expect(screen.queryByLabelText('Due date')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Starting on')).toHaveValue(todayInput())
    await userEvent.type(screen.getByLabelText('Task name'), 'Laundry')
    await userEvent.click(screen.getByLabelText('Every week'))
    await userEvent.click(screen.getByLabelText(/leo/))
    await userEvent.click(screen.getByRole('button', { name: '✨ Create task' }))
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      task_type: 'recurring',
      recurrence: 'weekly',
      start_date: fromDateInput(todayInput(), '00:00:00'),
      due_date: undefined,
      priority: 'Medium',
    })
    await userEvent.clear(screen.getByLabelText('Starting on'))
    await userEvent.type(screen.getByLabelText('Starting on'), '2030-02-03')
    await userEvent.click(screen.getByRole('button', { name: '✨ Create task' }))
    expect(onSubmit.mock.calls[1][0]).toMatchObject({
      start_date: fromDateInput('2030-02-03', '00:00:00'),
      due_date: undefined,
      priority: 'Medium',
    })
  })

  it('validates kids, turns and past due dates', async () => {
    const { onSubmit } = setup()
    await userEvent.type(screen.getByLabelText('Task name'), 'X')
    await userEvent.type(screen.getByLabelText('Due date'), '2020-01-01')
    await userEvent.click(screen.getByRole('button', { name: '✨ Create task' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Pick at least one kid')

    await userEvent.click(screen.getByLabelText(/Mia/))
    await userEvent.click(screen.getByRole('button', { name: '✨ Create task' }))
    expect(screen.getByRole('alert')).toHaveTextContent("can't be in the past")

    await userEvent.click(screen.getByLabelText(/Taking turns/))
    await userEvent.click(screen.getByRole('button', { name: '✨ Create task' }))
    expect(screen.getByRole('alert')).toHaveTextContent('at least 2 kids')

    await userEvent.click(screen.getByLabelText(/leo/))
    await userEvent.click(screen.getByLabelText(/leo/)) // toggling off again
    await userEvent.click(screen.getByLabelText(/leo/))
    await userEvent.click(screen.getByRole('button', { name: '✨ Create task' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ task_type: 'rotating', assignee_ids: [mia.id, leo.id], due_date: undefined })
  })

  it('prefills when editing and keeps an overdue date that was not changed', async () => {
    const overdue = task({ due_date: '2020-01-01T12:00:00Z', assignments: [assignment(leo.id)] })
    const { onSubmit, onCancel } = setup(overdue)
    expect(screen.getByLabelText('Task name')).toHaveValue('Tidy room')
    expect(screen.getByLabelText(/One-time/)).toBeDisabled()
    expect(screen.getByLabelText(/leo/)).toBeChecked()
    await userEvent.click(screen.getByRole('button', { name: '💾 Save changes' }))
    expect(onSubmit).toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
  })

  it('prefills recurring and rotating tasks', () => {
    setup(recurringTask({ description: null, priority: null, recurrence: 'monthly' }))
    expect(screen.getByLabelText('Every month')).toBeChecked()
    expect(screen.getByLabelText('Starting on')).toHaveValue(toDateInput('2026-01-01T00:00:00Z'))
    expect(screen.getByLabelText('Details (optional)')).toHaveValue('')
    expect(screen.getByLabelText('🌟 Medium')).toBeChecked()
  })

  it('prefills a rotating task without dates', () => {
    setup(rotatingTask({ start_date: null }))
    expect(screen.getByLabelText(/Taking turns/)).toBeChecked()
  })

  it('asks for a kid first when there are none, and cannot be saved until there is one', async () => {
    const { onSubmit, onAddKid } = setup(null, [])
    expect(screen.getByText('Add a kid first, then you can give them missions 🧒')).toBeInTheDocument()
    await userEvent.type(screen.getByLabelText('Task name'), 'Feed cat')
    expect(screen.getByRole('button', { name: '✨ Create task' })).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: '➕ Add a kid' }))
    expect(onAddKid).toHaveBeenCalledTimes(1)
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('shows no kid notice once there are kids', () => {
    setup()
    expect(screen.queryByText(/Add a kid first/)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: '✨ Create task' })).toBeEnabled()
  })

  it('defaults the reward size from the priority until a size is picked', async () => {
    const { onSubmit } = setup()
    expect(screen.getByLabelText('⭐ 2')).toBeChecked()
    await userEvent.click(screen.getByLabelText('🔥 High'))
    expect(screen.getByLabelText('⭐ 3')).toBeChecked()
    await userEvent.click(screen.getByLabelText('🌱 Low'))
    expect(screen.getByLabelText('⭐ 1')).toBeChecked()

    await userEvent.click(screen.getByLabelText('⭐ 7'))
    await userEvent.click(screen.getByLabelText('🔥 High'))
    expect(screen.getByLabelText('⭐ 7')).toBeChecked()
    await userEvent.type(screen.getByLabelText('Task name'), 'Mow lawn')
    await userEvent.type(screen.getByLabelText('Due date'), future())
    await userEvent.click(screen.getByLabelText(/Mia/))
    await userEvent.click(screen.getByRole('button', { name: '✨ Create task' }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ priority: 'High', stars: 7 }))
  })

  it('shows the saved reward size when editing, and the priority default for older tasks', () => {
    const { unmount } = render(<TaskForm kids={[mia]} editing={task({ stars: 5 })} onSubmit={vi.fn()} onCancel={vi.fn()} onAddKid={vi.fn()} />)
    expect(screen.getByLabelText('⭐ 5')).toBeChecked()
    unmount()
    setup(task({ priority: 'Low', assignments: [assignment(mia.id)] }))
    expect(screen.getByLabelText('⭐ 1')).toBeChecked()
  })

  it('sends taking-turns kids in the order they were tapped, so the first one starts', async () => {
    const { onSubmit } = setup()
    await userEvent.type(screen.getByLabelText('Task name'), 'Walk the dog')
    await userEvent.click(screen.getByLabelText(/Taking turns/))
    expect(screen.getByRole('group', { name: '👉 Who starts?' })).toBeInTheDocument()
    await userEvent.click(screen.getByLabelText(/leo/))
    await userEvent.click(screen.getByLabelText(/Mia/))
    await userEvent.click(screen.getByRole('button', { name: '✨ Create task' }))
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ task_type: 'rotating', assignee_ids: [leo.id, mia.id] })
  })

  it('lists the chosen kids first, numbered in turn order, and renumbers when a kid is tapped off', async () => {
    const { onSubmit } = setup(null, [mia, leo, { ...mia, id: 4, full_name: 'Zoe' }])
    await userEvent.type(screen.getByLabelText('Task name'), 'Walk the dog')
    await userEvent.click(screen.getByLabelText(/Taking turns/))
    await userEvent.click(screen.getByLabelText(/Zoe/))
    await userEvent.click(screen.getByLabelText(/leo/))
    await userEvent.click(screen.getByLabelText(/Mia/))
    const chips = () => within(screen.getByRole('group', { name: '👉 Who starts?' })).getAllByRole('checkbox').map((box) => box.closest('label')?.textContent)
    expect(chips()).toEqual(['1🐯 Zoe', '2🦁 leo', '3🐸 Mia'])
    await userEvent.click(screen.getByLabelText(/Zoe/))
    expect(chips()).toEqual(['1🦁 leo', '2🐸 Mia', '🐯 Zoe'])
    await userEvent.click(screen.getByRole('button', { name: '✨ Create task' }))
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ assignee_ids: [leo.id, mia.id] })
  })

  it('explains that taking turns needs two kids, in the order they take turns', async () => {
    const { onSubmit } = setup()
    await userEvent.type(screen.getByLabelText('Task name'), 'Trash')
    await userEvent.click(screen.getByLabelText(/Taking turns/))
    await userEvent.click(screen.getByLabelText(/leo/))
    await userEvent.click(screen.getByRole('button', { name: '✨ Create task' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Taking turns needs at least 2 kids. Tap them in the order they should take turns.')
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('keeps the kids of a one-time task that has no turn order saved', () => {
    setup(task({ assignments: [assignment(leo.id), assignment(mia.id)] }))
    expect(screen.getByLabelText(/leo/)).toBeChecked()
    expect(screen.getByLabelText(/Mia/)).toBeChecked()
  })

  it('starts editing a taking-turns task from its saved rotation, not the order the kids came in', async () => {
    const { onSubmit } = setup(rotatingTask({ assignments: [assignment(leo.id, { rotation_order: 1 }), assignment(mia.id, { rotation_order: 0 })] }))
    expect(screen.getByRole('group', { name: '👉 Who starts?' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '💾 Save changes' }))
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ assignee_ids: [mia.id, leo.id] })
  })
})
