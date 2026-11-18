import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import SuggestMissionForm from './SuggestMissionForm'

describe('SuggestMissionForm', () => {
  it('sends the idea with its details', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true)
    render(<SuggestMissionForm onSubmit={onSubmit} onCancel={vi.fn()} />)
    await userEvent.type(screen.getByLabelText('Mission idea'), 'Wash the car')
    await userEvent.type(screen.getByLabelText('Details (optional)'), 'Inside too')
    await userEvent.click(screen.getByRole('button', { name: '💌 Send to my grown-up' }))
    expect(onSubmit).toHaveBeenCalledWith({ title: 'Wash the car', description: 'Inside too' })
  })

  it('sends no details when they are left blank, and cannot be sent twice while saving', async () => {
    let finish: (value: unknown) => void = () => {}
    const onSubmit = vi.fn(() => new Promise((resolve) => (finish = resolve)))
    render(<SuggestMissionForm onSubmit={onSubmit} onCancel={vi.fn()} />)
    expect(screen.getByLabelText('Mission idea')).toBeRequired()
    await userEvent.type(screen.getByLabelText('Mission idea'), 'Make pancakes')
    await userEvent.click(screen.getByRole('button', { name: '💌 Send to my grown-up' }))
    expect(onSubmit).toHaveBeenCalledWith({ title: 'Make pancakes', description: null })
    expect(screen.getByRole('button', { name: '💌 Send to my grown-up' })).toBeDisabled()
    finish(true)
  })

  it('can be cancelled', async () => {
    const onCancel = vi.fn()
    render(<SuggestMissionForm onSubmit={vi.fn()} onCancel={onCancel} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
  })
})
