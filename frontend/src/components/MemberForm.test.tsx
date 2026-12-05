import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { setMemberPassword } from '../api'
import { mia, parent } from '../test/fixtures'
import MemberForm from './MemberForm'

vi.mock('../api', () => ({ setMemberPassword: vi.fn() }))

const renderForm = (member = mia) => render(<MemberForm member={member} onSubmit={vi.fn()} onCancel={vi.fn()} />)

describe('MemberForm', () => {
  beforeEach(() => {
    vi.mocked(setMemberPassword).mockResolvedValue({ message: 'ok' })
  })

  it('saves the profile changes and cancels', async () => {
    const onSubmit = vi.fn()
    const onCancel = vi.fn()
    render(<MemberForm member={mia} onSubmit={onSubmit} onCancel={onCancel} />)
    await userEvent.click(screen.getByRole('button', { name: '💾 Save changes' }))
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ full_name: mia.full_name }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalled()
    expect(setMemberPassword).not.toHaveBeenCalled()
  })

  it('does not offer a new password for a grown-up', () => {
    renderForm(parent)
    expect(screen.queryByText('🔑 Set a new password')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Set password' })).not.toBeInTheDocument()
  })

  it('sets a kid’s new password, says so, and clears the field', async () => {
    renderForm()
    expect(screen.getByRole('heading', { name: '🔑 Set a new password' })).toBeInTheDocument()
    const field = screen.getByLabelText('New password')
    expect(field).toHaveAttribute('type', 'password')
    await userEvent.type(field, 'brand-new-pw')
    await userEvent.click(screen.getByRole('button', { name: 'Set password' }))
    expect(setMemberPassword).toHaveBeenCalledWith(mia.id, 'brand-new-pw')
    expect(await screen.findByRole('status')).toHaveTextContent(`New password saved for ${mia.full_name} 🔑`)
    expect(field).toHaveValue('')
  })

  it('shows and hides the password being typed', async () => {
    renderForm()
    await userEvent.type(screen.getByLabelText('New password'), 'secret-secret')
    await userEvent.click(screen.getByRole('button', { name: 'Show password' }))
    expect(screen.getByLabelText('New password')).toHaveAttribute('type', 'text')
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute('title', 'Hide password')
    await userEvent.click(screen.getByRole('button', { name: 'Hide password' }))
    expect(screen.getByLabelText('New password')).toHaveAttribute('type', 'password')
  })

  it('asks for 8 or more characters and does not call the server for a short one', async () => {
    renderForm()
    await userEvent.type(screen.getByLabelText('New password'), 'short')
    fireEvent.submit(screen.getByRole('form', { name: 'Set a new password' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('The new password needs 8+ characters.')
    expect(setMemberPassword).not.toHaveBeenCalled()
    expect(screen.getByLabelText('New password')).toHaveValue('short')
  })

  it('shows the server’s message and keeps the password when it cannot be saved', async () => {
    vi.mocked(setMemberPassword).mockRejectedValueOnce(new Error("Can't reach the server."))
    renderForm()
    await userEvent.type(screen.getByLabelText('New password'), 'brand-new-pw')
    await userEvent.click(screen.getByRole('button', { name: 'Set password' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server.")
    await waitFor(() => expect(screen.getByLabelText('New password')).toHaveValue('brand-new-pw'))
  })
})
