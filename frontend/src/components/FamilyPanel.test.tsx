import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createParent, deleteMember, updateMember } from '../api'
import FamilyPanel, { inviteLink } from './FamilyPanel'
import type { FamilyView, User } from '../types'
import { leo, mia, parent } from '../test/fixtures'

vi.mock('../api', () => ({ createParent: vi.fn(), updateMember: vi.fn(), deleteMember: vi.fn() }))

/** Runs the action like the page's refreshAfter(): true on success, false on failure. */
const run = vi.fn(async (action: () => Promise<unknown>) => {
  try {
    await action()
    return true
  } catch {
    return false
  }
})

const onAddKid = vi.fn()

const unverifiedParent: User = { ...parent, id: 4, full_name: 'Dad Rivera', email: 'dad@example.com', email_verified: false }
const noEmailKid: User = { ...leo, email: null }
const family: FamilyView = { id: 1, name: 'The Riveras', invite_code: 'Ab 1/2', members: [parent, { ...mia, color: '#123456' }, noEmailKid, unverifiedParent] }

const renderPanel = (members = family.members) => render(<FamilyPanel family={{ ...family, members }} currentUserId={parent.id} run={run} onNotify={vi.fn()} onAddKid={onAddKid} />)

const memberRow = (name: string) =>
  within(screen.getByRole('list', { name: 'Family members' }))
    .getByText(name)
    .closest('li')!

describe('FamilyPanel', () => {
  beforeEach(() => {
    vi.mocked(createParent).mockResolvedValue({} as User)
    vi.mocked(updateMember).mockResolvedValue({} as User)
    vi.mocked(deleteMember).mockResolvedValue({ message: 'gone' })
  })

  it('builds a join link from the invite code', () => {
    expect(inviteLink('Ab 1/2')).toBe(`${window.location.origin}/join?code=Ab%201%2F2`)
  })

  it('shows the family, its link and everyone in it with their email status', () => {
    renderPanel()
    expect(screen.getByRole('button', { name: /🏠 The Riveras/ })).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Invite link' })).toHaveValue(inviteLink('Ab 1/2'))
    expect(screen.getByRole('heading', { name: 'Family members (4)' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /invite code/i })).not.toBeInTheDocument()
    const members = within(screen.getByRole('list', { name: 'Family members' })).getAllByRole('listitem')
    expect(members[0]).toHaveTextContent('Mom Rivera')
    expect(members[0]).toHaveTextContent('✅ Verified')
    expect(members[1]).toHaveTextContent('Mia')
    expect(members[1]).toHaveTextContent('🌟 Kid')
    expect(members[1].querySelector('span[aria-hidden]')).toHaveStyle({ backgroundColor: 'rgb(18, 52, 86)' })
    expect(members[2].querySelector('span[aria-hidden]')).not.toHaveStyle({ backgroundColor: 'rgb(18, 52, 86)' })
    expect(members[2]).toHaveTextContent('No email')
    expect(members[3]).toHaveTextContent('⏳ Not verified')
  })

  it('shows each member’s photo when they have one, and their emoji otherwise', () => {
    renderPanel([parent, { ...mia, avatar_photo: 'data:image/png;base64,AAAA' }])
    expect(memberRow('Mia')!.querySelector('img')).toHaveAttribute('src', 'data:image/png;base64,AAAA')
    expect(memberRow('Mom Rivera')!.querySelector('img')).not.toBeInTheDocument()
    expect(memberRow('Mom Rivera')!.querySelector('span[aria-hidden]')).toHaveTextContent('🐼')
  })

  it('opens the add-a-kid form from beside the add-a-parent button', async () => {
    renderPanel()
    await userEvent.click(screen.getByRole('button', { name: '➕ Add a kid' }))
    expect(onAddKid).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('copies the link and says so, or explains when the browser refuses', async () => {
    const onNotify = vi.fn()
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('no'))
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    render(<FamilyPanel family={family} currentUserId={parent.id} run={run} onNotify={onNotify} onAddKid={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: '📋 Copy link' }))
    expect(writeText).toHaveBeenCalledWith(inviteLink('Ab 1/2'))
    expect(onNotify).toHaveBeenLastCalledWith('Invite link copied! 📋')
    await userEvent.click(screen.getByRole('button', { name: '📋 Copy link' }))
    expect(onNotify).toHaveBeenLastCalledWith("Couldn't copy it. Select the link and copy it yourself.", 'error')
  })

  it('adds another parent, who gets a verification email, then closes the form', async () => {
    renderPanel()
    await userEvent.click(screen.getByRole('button', { name: '➕ Add a parent' }))
    const dialog = screen.getByRole('dialog', { name: 'Add a parent' })
    await userEvent.type(within(dialog).getByLabelText('Full name'), 'Sam Rivera')
    await userEvent.type(within(dialog).getByLabelText('Email'), 'sam@example.com')
    await userEvent.type(within(dialog).getByLabelText('Password (8+ characters)'), 'long-password')
    await userEvent.click(within(dialog).getByRole('button', { name: /Avatar/ }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Pick an avatar' })).getByRole('button', { name: '🦄' }))
    await userEvent.click(within(dialog).getByRole('button', { name: '✨ Add parent' }))
    expect(createParent).toHaveBeenCalledWith({
      full_name: 'Sam Rivera',
      email: 'sam@example.com',
      username: undefined,
      password: 'long-password',
      avatar: '🦄',
    })
    expect(run).toHaveBeenCalledWith(expect.any(Function), 'Verification email sent to sam@example.com')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the form open with what was typed when adding a parent fails', async () => {
    vi.mocked(createParent).mockRejectedValueOnce(new Error('Email taken'))
    renderPanel()
    await userEvent.click(screen.getByRole('button', { name: '➕ Add a parent' }))
    const dialog = screen.getByRole('dialog', { name: 'Add a parent' })
    await userEvent.type(within(dialog).getByLabelText('Full name'), 'Sam')
    await userEvent.type(within(dialog).getByLabelText('Email'), 'sam@example.com')
    await userEvent.type(within(dialog).getByLabelText('Username (optional)'), 'sam')
    await userEvent.type(within(dialog).getByLabelText('Password (8+ characters)'), 'long-password')
    await userEvent.click(within(dialog).getByRole('button', { name: '✨ Add parent' }))
    expect(createParent).toHaveBeenCalledWith(expect.objectContaining({ username: 'sam' }))
    expect(screen.getByRole('dialog', { name: 'Add a parent' })).toBeInTheDocument()
    expect(within(screen.getByRole('dialog')).getByLabelText('Full name')).toHaveValue('Sam')
  })

  it('cancels adding a parent without saving', async () => {
    renderPanel()
    await userEvent.click(screen.getByRole('button', { name: '➕ Add a parent' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(createParent).not.toHaveBeenCalled()
  })

  it('edits a parent and tells them a verification email was sent when the email changed', async () => {
    renderPanel()
    await userEvent.click(within(memberRow('Mom Rivera')!).getByRole('button', { name: 'Edit Mom Rivera' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit Mom Rivera' })
    const email = within(dialog).getByLabelText('Email')
    expect(email).toBeRequired()
    await userEvent.clear(email)
    await userEvent.type(email, 'new-mom@example.com')
    await userEvent.clear(within(dialog).getByLabelText('Username'))
    await userEvent.click(within(dialog).getByRole('button', { name: '💾 Save changes' }))
    expect(updateMember).toHaveBeenCalledWith(parent.id, { full_name: 'Mom Rivera', avatar: '🐼', color: '#ff4fa0', email: 'new-mom@example.com' })
    expect(run).toHaveBeenCalledWith(expect.any(Function), 'Saved! A verification email was sent to new-mom@example.com.')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('edits a kid without touching an email they do not have', async () => {
    renderPanel()
    await userEvent.click(within(memberRow('Mia')!).getByRole('button', { name: 'Edit Mia' }))
    const dialog = screen.getByRole('dialog', { name: 'Edit Mia' })
    expect(within(dialog).getByLabelText('Email (optional)')).not.toBeRequired()
    await userEvent.clear(within(dialog).getByLabelText('Full name'))
    await userEvent.type(within(dialog).getByLabelText('Full name'), 'Mia Rivera')
    await userEvent.type(within(dialog).getByLabelText('Username'), '2')
    await userEvent.click(within(dialog).getByRole('button', { name: '💾 Save changes' }))
    expect(updateMember).toHaveBeenCalledWith(mia.id, { full_name: 'Mia Rivera', username: 'mia2', avatar: '🐸', color: '#123456' })
    expect(run).toHaveBeenCalledWith(expect.any(Function), 'Saved!')
  })

  it('gives a kid without an email one, and says nothing special about it', async () => {
    renderPanel()
    await userEvent.click(within(memberRow('leo')!).getByRole('button', { name: 'Edit leo' }))
    await userEvent.type(screen.getByLabelText('Full name'), 'Leo')
    await userEvent.type(screen.getByLabelText('Email (optional)'), 'leo@example.com')
    await userEvent.click(screen.getByRole('button', { name: '💾 Save changes' }))
    expect(updateMember).toHaveBeenLastCalledWith(leo.id, expect.objectContaining({ email: 'leo@example.com' }))
    expect(run).toHaveBeenLastCalledWith(expect.any(Function), 'Saved!')
  })

  it('clears a kid’s email when it is emptied', async () => {
    renderPanel()
    await userEvent.click(within(memberRow('Mia')!).getByRole('button', { name: 'Edit Mia' }))
    await userEvent.clear(screen.getByLabelText('Email (optional)'))
    await userEvent.click(screen.getByRole('button', { name: '💾 Save changes' }))
    expect(updateMember).toHaveBeenCalledWith(mia.id, expect.objectContaining({ email: null }))
  })

  it('edits a member who has no username, and leaves it blank', async () => {
    renderPanel([parent, { ...mia, username: null }])
    await userEvent.click(within(memberRow('Mia')!).getByRole('button', { name: 'Edit Mia' }))
    expect(within(screen.getByRole('dialog')).getByLabelText('Username')).toHaveValue('')
    await userEvent.click(screen.getByRole('button', { name: '💾 Save changes' }))
    expect(updateMember).toHaveBeenCalledWith(mia.id, { full_name: 'Mia', avatar: '🐸', color: '#ff4fa0' })
  })

  it('closes the edit form without saving', async () => {
    renderPanel()
    await userEvent.click(within(memberRow('Mia')!).getByRole('button', { name: 'Edit Mia' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(updateMember).not.toHaveBeenCalled()
  })

  it('removes a kid only after a confirmation that names them', async () => {
    renderPanel()
    expect(screen.queryByRole('button', { name: 'Remove Mom Rivera' })).not.toBeInTheDocument()
    await userEvent.click(within(memberRow('Mia')!).getByRole('button', { name: 'Remove Mia' }))
    const dialog = screen.getByRole('dialog', { name: 'Remove Mia?' })
    expect(dialog).toHaveTextContent('This permanently deletes Mia’s account')
    expect(dialog).toHaveTextContent('It cannot be undone.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep them' }))
    expect(deleteMember).not.toHaveBeenCalled()
    await userEvent.click(within(memberRow('Mia')!).getByRole('button', { name: 'Remove Mia' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '🗑️ Remove' }))
    expect(deleteMember).toHaveBeenCalledWith(mia.id)
    expect(run).toHaveBeenLastCalledWith(expect.any(Function), 'Mia was removed.')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('closes each dialog with its close button, without saving anything', async () => {
    renderPanel()
    await userEvent.click(screen.getByRole('button', { name: '➕ Add a parent' }))
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    await userEvent.click(within(memberRow('Mia')!).getByRole('button', { name: 'Edit Mia' }))
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    await userEvent.click(within(memberRow('Mia')!).getByRole('button', { name: 'Remove Mia' }))
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(createParent).not.toHaveBeenCalled()
    expect(updateMember).not.toHaveBeenCalled()
    expect(deleteMember).not.toHaveBeenCalled()
  })

  it('removes a parent too, but never yourself', async () => {
    renderPanel()
    await userEvent.click(within(memberRow('Dad Rivera')!).getByRole('button', { name: 'Remove Dad Rivera' }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '🗑️ Remove' }))
    expect(deleteMember).toHaveBeenCalledWith(unverifiedParent.id)
  })
})
