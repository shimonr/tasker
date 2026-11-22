import { FormEvent, useEffect, useState } from 'react'
import { fetchTaskBank } from '../api'
import type { Priority, Recurrence, Task, TaskInput, TaskType, User } from '../types'
import { PRIORITY, RECURRENCE, TASK_TYPE, fromDateInput, kidEmoji, toDateInput, todayInput, userName } from '../lib/tasks'

interface TaskFormProps {
  kids: User[]
  editing: Task | null
  onSubmit: (input: TaskInput) => Promise<unknown>
  onCancel: () => void
  onAddKid: () => void
}

const REWARD_SIZES = Array.from({ length: 10 }, (_, i) => i + 1)

/** Create or edit a task. Remount with a new `key` to reset it for a different task. */
export default function TaskForm({ kids, editing, onSubmit, onCancel, onAddKid }: TaskFormProps) {
  const initialDue = editing?.due_date ? toDateInput(editing.due_date) : ''
  const [taskType, setTaskType] = useState<TaskType>(editing?.task_type ?? 'adhoc')
  const [title, setTitle] = useState(editing?.title ?? '')
  const [description, setDescription] = useState(editing?.description ?? '')
  const [dueDate, setDueDate] = useState(initialDue)
  const [startDate, setStartDate] = useState(editing?.start_date ? toDateInput(editing.start_date) : todayInput())
  const [recurrence, setRecurrence] = useState<Recurrence>(editing?.recurrence ?? 'daily')
  const [priority, setPriority] = useState<Priority>((editing?.priority as Priority) ?? 'Medium')
  // null means "not picked yet": the reward size follows the priority.
  const [starsPick, setStarsPick] = useState<number | null>(editing?.stars ?? null)
  const stars = starsPick ?? PRIORITY[priority].stars
  // The kids in the order they take turns: the first one is the starter. Editing starts from the saved rotation.
  const [childIds, setChildIds] = useState<number[]>(
    [...(editing?.assignments ?? [])].sort((a, b) => (a.rotation_order ?? 0) - (b.rotation_order ?? 0)).map((a) => a.child_id),
  )
  const [needsApproval, setNeedsApproval] = useState(editing?.requires_approval ?? false)
  const [ideas, setIdeas] = useState<string[]>([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  // A new task starts from the family's idea bank. If it cannot be loaded, the ideas row simply stays hidden.
  useEffect(() => {
    if (editing) return
    fetchTaskBank().then(setIdeas).catch(() => {})
  }, [editing])

  const toggleChild = (id: number) => setChildIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]))
  // Taking turns lists the chosen kids first, in the order they take turns, then the rest.
  const shownKids =
    taskType === 'rotating' ? [...childIds.flatMap((id) => kids.filter((kid) => kid.id === id)), ...kids.filter((kid) => !childIds.includes(kid.id))] : kids

  const validate = () => {
    if (childIds.length === 0) return 'Pick at least one kid for this task.'
    if (taskType === 'rotating' && childIds.length < 2) return 'Taking turns needs at least 2 kids. Tap them in the order they should take turns.'
    if (taskType === 'adhoc' && dueDate < todayInput() && dueDate !== initialDue) return "The due date can't be in the past."
    return ''
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const problem = validate()
    setError(problem)
    if (problem) return
    setSaving(true)
    await onSubmit({
      title,
      description,
      priority,
      stars,
      task_type: taskType,
      assignee_ids: childIds,
      due_date: taskType === 'adhoc' ? fromDateInput(dueDate) : undefined,
      start_date: taskType === 'recurring' ? fromDateInput(startDate, '00:00:00') : undefined,
      recurrence: taskType === 'recurring' ? recurrence : undefined,
      requires_approval: needsApproval,
    })
    setSaving(false)
  }

  return (
    <form className="space-y-5" onSubmit={handleSubmit} aria-label={editing ? 'Edit task' : 'New task'}>
      {kids.length === 0 && (
        <div className="flex flex-col gap-3 rounded-3xl bg-sunny-100 px-4 py-3 text-grape-900 sm:flex-row sm:items-center sm:justify-between">
          <p className="font-bold">Add a kid first, then you can give them missions 🧒</p>
          <button type="button" className="btn-success btn-sm shrink-0" onClick={onAddKid}>
            ➕ Add a kid
          </button>
        </div>
      )}

      <fieldset>
        <legend className="label">What kind of task?</legend>
        <div className="grid grid-cols-3 gap-2">
          {(Object.keys(TASK_TYPE) as TaskType[]).map((type) => (
            <label key={type} className="choice flex-col text-sm sm:flex-row sm:text-base">
              <input
                type="radio"
                name="task-type"
                className="sr-only"
                checked={taskType === type}
                onChange={() => setTaskType(type)}
                disabled={Boolean(editing)}
              />
              <span className="text-2xl" aria-hidden="true">
                {TASK_TYPE[type].emoji}
              </span>
              {TASK_TYPE[type].label}
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <label className="label" htmlFor="task-title">
          Task name
        </label>
        <input id="task-title" required maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Feed the cat 🐱" className="input" />
      </div>
      {ideas.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Task ideas">
          <span className="chip bg-sunny-200 text-grape-900">💡 Ideas</span>
          {ideas.map((idea) => (
            <button key={idea} type="button" className="chip bg-white py-2 text-grape-700 shadow-chunky hover:bg-grape-50" onClick={() => setTitle(idea)}>
              {idea}
            </button>
          ))}
        </div>
      )}
      <div>
        <label className="label" htmlFor="task-description">
          Details (optional)
        </label>
        <textarea id="task-description" maxLength={2000} rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className="input" />
      </div>

      {taskType === 'adhoc' && (
        <div>
          <label className="label" htmlFor="task-due">
            Due date
          </label>
          <input id="task-due" type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="input" />
        </div>
      )}

      {taskType === 'recurring' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <fieldset>
            <legend className="label">How often?</legend>
            <div className="grid grid-cols-2 gap-2">
              {(Object.keys(RECURRENCE) as Recurrence[]).map((value) => (
                <label key={value} className="choice text-sm">
                  <input type="radio" name="recurrence" className="sr-only" checked={recurrence === value} onChange={() => setRecurrence(value)} />
                  {RECURRENCE[value].label}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label className="label" htmlFor="task-start">
              Starting on
            </label>
            <input id="task-start" type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} className="input" />
          </div>
        </div>
      )}

      <fieldset>
        <legend className="label">How important?</legend>
        <div className="grid grid-cols-3 gap-2">
          {(Object.keys(PRIORITY) as Priority[]).map((value) => (
            <label key={value} className="choice text-sm">
              <input type="radio" name="priority" className="sr-only" checked={priority === value} onChange={() => setPriority(value)} />
              {PRIORITY[value].emoji} {value}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="label">⭐ Reward size</legend>
        <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
          {REWARD_SIZES.map((value) => (
            <label key={value} className="choice !px-0 text-sm">
              <input type="radio" name="stars" className="sr-only" checked={stars === value} onChange={() => setStarsPick(value)} />
              ⭐ {value}
            </label>
          ))}
        </div>
        <p className="mt-2 text-sm text-grape-700">Gold stars the kid earns for finishing it. Kids spend them in the shop.</p>
      </fieldset>

      <fieldset>
        <legend className="label">{taskType === 'rotating' ? '👉 Who starts?' : "Who's doing it?"}</legend>
        {kids.length === 0 ? (
          <p className="rounded-2xl bg-grape-50 px-4 py-3 text-grape-700">Nobody to pick yet.</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {shownKids.map((kid) => {
                const turn = childIds.indexOf(kid.id)
                return (
                  <label key={kid.id} className="choice">
                    <input type="checkbox" className="sr-only" checked={turn >= 0} onChange={() => toggleChild(kid.id)} />
                    {taskType === 'rotating' && turn >= 0 && (
                      <span className="chip bg-grape-500 px-2 py-0 text-white" aria-hidden="true">
                        {turn + 1}
                      </span>
                    )}
                    <span aria-hidden="true">{kidEmoji(kid.id)}</span> {userName(kid)}
                  </label>
                )
              })}
            </div>
            {taskType === 'rotating' && (
              <p className="mt-2 text-sm text-grape-700">Tap the kids in the order they take turns. The first kid you tap starts. Tap again to take a kid out.</p>
            )}
          </>
        )}
      </fieldset>

      <label className="choice">
        <input type="checkbox" className="sr-only" checked={needsApproval} onChange={(e) => setNeedsApproval(e.target.checked)} />
        🛡️ Needs a grown-up's approval
      </label>

      {error && (
        <p role="alert" className="rounded-2xl bg-rose-50 px-4 py-2 font-semibold text-rose-600">
          {error}
        </p>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="submit" disabled={saving || kids.length === 0} className="btn-primary flex-1">
          {editing ? '💾 Save changes' : '✨ Create task'}
        </button>
        <button type="button" onClick={onCancel} className="btn-ghost">
          Cancel
        </button>
      </div>
    </form>
  )
}
