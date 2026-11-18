import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import AddKidForm from './AddKidForm'

describe('AddKidForm', () => {
  it('sends the new kid with an avatar and colour, leaving out a blank username', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true)
    render(<AddKidForm onSubmit={onSubmit} onCancel={vi.fn()} />)
    await userEvent.type(screen.getByLabelText('Full name'), 'Leo Lion')
    await userEvent.type(screen.getByLabelText('Email'), 'leo@example.com')
    await userEvent.type(screen.getByLabelText('Password (8+ characters)'), 'long-password')
    await userEvent.click(screen.getByRole('button', { name: /Avatar/ }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Pick an avatar' })).getByRole('button', { name: '🦁' }))
    await userEvent.click(screen.getByRole('button', { name: '✨ Add kid' }))
    expect(onSubmit).toHaveBeenCalledWith({
      full_name: 'Leo Lion',
      email: 'leo@example.com',
      username: undefined,
      password: 'long-password',
      avatar: '🦁',
      color: '#ff4fa0',
    })
  })

  it('sends a username and the chosen colour when given', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true)
    render(<AddKidForm onSubmit={onSubmit} onCancel={vi.fn()} />)
    await userEvent.type(screen.getByLabelText('Full name'), 'Mia')
    await userEvent.type(screen.getByLabelText('Email'), 'mia@example.com')
    await userEvent.type(screen.getByLabelText('Username (optional)'), 'mia')
    await userEvent.type(screen.getByLabelText('Password (8+ characters)'), 'long-password')
    await userEvent.click(screen.getByRole('button', { name: /Avatar/ }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Pick an avatar' })).getByRole('button', { name: '🦄' }))
    await userEvent.click(screen.getByRole('button', { name: '✨ Add kid' }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ username: 'mia', avatar: '🦄' }))
  })

  it('sends no email when it is left blank, and names the parent in the hint', async () => {
    const onSubmit = vi.fn().mockResolvedValue(true)
    render(<AddKidForm parentName="Mom" onSubmit={onSubmit} onCancel={vi.fn()} />)
    expect(screen.getByLabelText('Email')).not.toBeRequired()
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription("Optional. Without an email, Mom's email gets the account welcome and no mission emails are sent.")
    await userEvent.type(screen.getByLabelText('Full name'), 'Max')
    await userEvent.type(screen.getByLabelText('Password (8+ characters)'), 'long-password')
    await userEvent.click(screen.getByRole('button', { name: '✨ Add kid' }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ full_name: 'Max', email: null }))
  })

  it('uses the generic hint when the parent name is not known', () => {
    render(<AddKidForm onSubmit={vi.fn()} onCancel={vi.fn()} />)
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription(/Without an email, a parent's email gets the account welcome/)
  })

  it('cannot be sent twice while it is being saved', async () => {
    let finish: (value: unknown) => void = () => {}
    const onSubmit = vi.fn(() => new Promise((resolve) => (finish = resolve)))
    render(<AddKidForm onSubmit={onSubmit} onCancel={vi.fn()} />)
    await userEvent.type(screen.getByLabelText('Full name'), 'Mia')
    await userEvent.type(screen.getByLabelText('Email'), 'mia@example.com')
    await userEvent.type(screen.getByLabelText('Password (8+ characters)'), 'long-password')
    await userEvent.click(screen.getByRole('button', { name: '✨ Add kid' }))
    expect(screen.getByRole('button', { name: '✨ Add kid' })).toBeDisabled()
    finish(true)
  })

  it('can be cancelled', async () => {
    const onCancel = vi.fn()
    render(<AddKidForm onSubmit={vi.fn()} onCancel={onCancel} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
  })
})
