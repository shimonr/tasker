import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createParent, deleteFamilyPhoto, deleteMember, getMe, putFamilyPhoto, regenerateInviteCode, updateMember } from '../api'
import { resizePhoto } from '../lib/photo'
import FamilyPanel, { inviteLink } from './FamilyPanel'
import type { FamilyView, User } from '../types'
import { leo, mia, parent } from '../test/fixtures'

vi.mock('../api', () => ({
  createParent: vi.fn(),
  updateMember: vi.fn(),
  deleteMember: vi.fn(),
  getMe: vi.fn(),
  putFamilyPhoto: vi.fn(),
  deleteFamilyPhoto: vi.fn(),
  regenerateInviteCode: vi.fn(),
}))
vi.mock('../lib/photo', async (importOriginal) => ({ ...(await importOriginal<typeof import('../lib/photo')>()), resizePhoto: vi.fn() }))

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
const family: FamilyView = { id: 1, name: 'The Riveras', invite_code: 'Ab 1/2', owner_id: parent.id, members: [parent, { ...mia, color: '#123456' }, noEmailKid, unverifiedParent] }

const renderPanel = (members = family.members, currentUserId = parent.id) =>
  render(<FamilyPanel family={{ ...family, members }} currentUserId={currentUserId} run={run} onNotify={vi.fn()} onAddKid={onAddKid} />)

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

  it('shows the star champions after the family photo and before the invite link', () => {
    const champion = (child_id: number, name: string, stars: number, spent: number, streak_days: number, avatar?: string) => ({
      child_id,
      name,
      avatar,
      stars,
      spent,
      balance: stars - spent,
      streak_days,
      completed_count: stars,
      badges: [],
    })
    const champions = [champion(2, 'Mia', 9, 0, 2), champion(3, 'leo', 3, 2, 0), champion(5, 'Zoe', 2, 0, 0), champion(6, 'Max', 0, 0, 0, '🦖')]
    render(<FamilyPanel family={family} champions={champions} currentUserId={parent.id} run={run} onNotify={vi.fn()} onAddKid={onAddKid} />)
    const board = screen.getByRole('list', { name: 'Star champions' })
    expect(within(board).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '🥇Miaearned 9 · spent 0⭐ 9🔥 2',
      '🥈leoearned 3 · spent 2⭐ 1🔥 0',
      '🥉Zoeearned 2 · spent 0⭐ 2🔥 0',
      '🦖Maxearned 0 · spent 0⭐ 0🔥 0',
    ])
    expect(screen.getByRole('heading', { name: '⭐ Star champions' })).toBeInTheDocument()
    const photo = screen.getByRole('heading', { name: '📷 Family photo' })
    const invite = screen.getByRole('textbox', { name: 'Invite link' })
    expect(photo.compareDocumentPosition(board) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(board.compareDocumentPosition(invite) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('says stars appear as kids finish tasks when there are no champions yet', () => {
    renderPanel()
    expect(screen.getByText('Stars appear here as kids finish their tasks.')).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: 'Star champions' })).not.toBeInTheDocument()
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

  it('leaves a member’s username out of the save when it did not change', async () => {
    renderPanel()
    await userEvent.click(within(memberRow('Mia')!).getByRole('button', { name: 'Edit Mia' }))
    await userEvent.click(screen.getByRole('button', { name: '💾 Save changes' }))
    expect(vi.mocked(updateMember).mock.calls[0][1]).not.toHaveProperty('username')
  })

  it('sends a username that a member did not have before', async () => {
    renderPanel([parent, { ...mia, username: null }])
    await userEvent.click(within(memberRow('Mia')!).getByRole('button', { name: 'Edit Mia' }))
    await userEvent.type(screen.getByLabelText('Username'), 'mia_r')
    await userEvent.click(screen.getByRole('button', { name: '💾 Save changes' }))
    expect(vi.mocked(updateMember).mock.calls[0][1]).toHaveProperty('username', 'mia_r')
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

describe('FamilyPanel: who may manage whom', () => {
  const buttons = (name: string) => within(memberRow(name)).queryAllByRole('button').map((button) => button.getAttribute('aria-label'))

  it('lets a parent who is not the owner manage the kids and edit themselves, but not the other parents', () => {
    renderPanel(family.members, unverifiedParent.id)
    expect(buttons('Mom Rivera')).toEqual([])
    expect(buttons('Mia')).toEqual(['Edit Mia', 'Remove Mia'])
    expect(buttons('Dad Rivera')).toEqual(['Edit Dad Rivera'])
    expect(screen.queryByRole('button', { name: '🔗 Change invite link' })).not.toBeInTheDocument()
  })

  it('lets the owner manage everyone, except removing themselves', () => {
    renderPanel()
    expect(buttons('Mom Rivera')).toEqual(['Edit Mom Rivera'])
    expect(buttons('Dad Rivera')).toEqual(['Edit Dad Rivera', 'Remove Dad Rivera'])
    expect(buttons('Mia')).toEqual(['Edit Mia', 'Remove Mia'])
  })

  it('treats a family without a known owner like a non-owner', () => {
    render(<FamilyPanel family={{ ...family, owner_id: undefined }} currentUserId={parent.id} run={run} onNotify={vi.fn()} onAddKid={onAddKid} />)
    expect(buttons('Dad Rivera')).toEqual([])
    expect(screen.queryByRole('button', { name: '🔗 Change invite link' })).not.toBeInTheDocument()
  })
})

describe('FamilyPanel: the invite link', () => {
  const linkBox = () => screen.getByRole('textbox', { name: 'Invite link' })
  const confirmDialog = () => screen.getByRole('dialog', { name: 'Change the invite link?' })

  it('asks before changing it, then shows the new link', async () => {
    vi.mocked(regenerateInviteCode).mockResolvedValue({ ...family, invite_code: 'NEWCODE' })
    renderPanel()
    await userEvent.click(screen.getByRole('button', { name: '🔗 Change invite link' }))
    expect(confirmDialog()).toHaveTextContent('The old link stops working. Anyone you invited with it must get the new one.')
    expect(regenerateInviteCode).not.toHaveBeenCalled()
    await userEvent.click(within(confirmDialog()).getByRole('button', { name: '🔗 Change link' }))
    await waitFor(() => expect(linkBox()).toHaveValue(inviteLink('NEWCODE')))
    expect(run).toHaveBeenLastCalledWith(expect.any(Function), 'New invite link ready! 🔗')
    expect(screen.queryByRole('dialog', { name: 'Change the invite link?' })).not.toBeInTheDocument()
  })

  it('keeps the old link when cancelled', async () => {
    renderPanel()
    await userEvent.click(screen.getByRole('button', { name: '🔗 Change invite link' }))
    await userEvent.click(within(confirmDialog()).getByRole('button', { name: 'Keep the old link' }))
    expect(screen.queryByRole('dialog', { name: 'Change the invite link?' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: '🔗 Change invite link' }))
    await userEvent.click(within(confirmDialog()).getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog', { name: 'Change the invite link?' })).not.toBeInTheDocument()
    expect(regenerateInviteCode).not.toHaveBeenCalled()
    expect(linkBox()).toHaveValue(inviteLink('Ab 1/2'))
  })

  it('keeps the old link and the dialog when the change fails', async () => {
    vi.mocked(regenerateInviteCode).mockRejectedValue(new Error('nope'))
    renderPanel()
    await userEvent.click(screen.getByRole('button', { name: '🔗 Change invite link' }))
    await userEvent.click(within(confirmDialog()).getByRole('button', { name: '🔗 Change link' }))
    await waitFor(() => expect(regenerateInviteCode).toHaveBeenCalled())
    expect(linkBox()).toHaveValue(inviteLink('Ab 1/2'))
    expect(confirmDialog()).toBeInTheDocument()
  })

  it('shows the code the page passes in when it changes', () => {
    const { rerender } = renderPanel()
    rerender(<FamilyPanel family={{ ...family, invite_code: 'FRESH' }} currentUserId={parent.id} run={run} onNotify={vi.fn()} onAddKid={onAddKid} />)
    expect(linkBox()).toHaveValue(inviteLink('FRESH'))
  })
})

describe('FamilyPanel: the family photo', () => {
  const photoFile = new File(['pixels'], 'family.png', { type: 'image/png' })
  const withPhoto: FamilyView = { ...family, avatar_photo: 'data:image/jpeg;base64,FAMILY' }
  const signedIn = { ...parent, family_photo: 'data:image/jpeg;base64,RESIZED' } as User
  const panel = (view: FamilyView, onUserChange?: (user: User) => void, onNotify = vi.fn()) => (
    <FamilyPanel family={view} currentUserId={parent.id} run={run} onNotify={onNotify} onAddKid={vi.fn()} onUserChange={onUserChange} />
  )
  const photoBlock = () => screen.getByRole('region', { name: '📷 Family photo' })
  const pictureInput = () => screen.getByLabelText('📸 Upload photo')

  beforeEach(() => {
    vi.mocked(resizePhoto).mockResolvedValue('data:image/jpeg;base64,RESIZED')
    vi.mocked(putFamilyPhoto).mockImplementation(async (dataUrl) => ({ ...family, avatar_photo: dataUrl }))
    vi.mocked(deleteFamilyPhoto).mockResolvedValue({ ...family, avatar_photo: null })
    vi.mocked(getMe).mockResolvedValue(signedIn)
  })

  it('shows a 🏠 placeholder until the family has a photo, with no remove button', () => {
    render(panel(family))
    expect(within(photoBlock()).getByText('🏠')).toBeInTheDocument()
    expect(photoBlock().querySelector('img')).toBeNull()
    expect(within(photoBlock()).queryByRole('button', { name: '🗑️ Remove' })).not.toBeInTheDocument()
  })

  it('shows the family photo, with a way to remove it', () => {
    render(panel(withPhoto))
    expect(photoBlock().querySelector('img')).toHaveAttribute('src', 'data:image/jpeg;base64,FAMILY')
    expect(within(photoBlock()).getByRole('button', { name: '🗑️ Remove' })).toBeInTheDocument()
  })

  it('resizes a picked photo, saves it, and refreshes the signed-in user', async () => {
    const onUserChange = vi.fn()
    const onNotify = vi.fn()
    render(panel(family, onUserChange, onNotify))
    await userEvent.upload(pictureInput(), photoFile)
    expect(resizePhoto).toHaveBeenCalledWith(expect.any(Blob))
    expect(putFamilyPhoto).toHaveBeenCalledWith('data:image/jpeg;base64,RESIZED')
    await waitFor(() => expect(onUserChange).toHaveBeenCalledWith(signedIn))
    expect(getMe).toHaveBeenCalledTimes(1)
    expect(onNotify).toHaveBeenCalledWith('Family photo saved! 📸')
    expect(photoBlock().querySelector('img')).toHaveAttribute('src', 'data:image/jpeg;base64,RESIZED')
  })

  it('does not fetch the signed-in user when the page is not listening for it', async () => {
    const onNotify = vi.fn()
    render(panel(family, undefined, onNotify))
    await userEvent.upload(pictureInput(), photoFile)
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith('Family photo saved! 📸'))
    expect(getMe).not.toHaveBeenCalled()
  })

  it('refuses a file that is not a picture, and saves nothing', () => {
    const onNotify = vi.fn()
    render(panel(family, undefined, onNotify))
    fireEvent.change(pictureInput(), { target: { files: [new File(['hello'], 'notes.txt', { type: 'text/plain' })] } })
    expect(onNotify).toHaveBeenCalledWith("That's not a picture. Pick a JPEG, PNG, WebP or HEIC photo.", 'error')
    expect(putFamilyPhoto).not.toHaveBeenCalled()
  })

  it('does nothing when the picker is closed without a file', () => {
    render(panel(family))
    fireEvent.change(pictureInput(), { target: { files: [] } })
    expect(putFamilyPhoto).not.toHaveBeenCalled()
  })

  it('explains a failed upload and keeps the old photo', async () => {
    vi.mocked(putFamilyPhoto).mockRejectedValueOnce(new Error('The family photo is too big.'))
    const onUserChange = vi.fn()
    const onNotify = vi.fn()
    render(panel(withPhoto, onUserChange, onNotify))
    await userEvent.upload(pictureInput(), photoFile)
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith('The family photo is too big.', 'error'))
    expect(onUserChange).not.toHaveBeenCalled()
    expect(photoBlock().querySelector('img')).toHaveAttribute('src', 'data:image/jpeg;base64,FAMILY')
  })

  it('removes the family photo, goes back to 🏠, and refreshes the signed-in user', async () => {
    vi.mocked(getMe).mockResolvedValue({ ...signedIn, family_photo: null })
    const onUserChange = vi.fn()
    const onNotify = vi.fn()
    render(panel(withPhoto, onUserChange, onNotify))
    await userEvent.click(within(photoBlock()).getByRole('button', { name: '🗑️ Remove' }))
    expect(deleteFamilyPhoto).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith('Family photo removed. 🏠 is back!'))
    expect(onUserChange).toHaveBeenCalledWith(expect.objectContaining({ family_photo: null }))
    expect(within(photoBlock()).getByText('🏠')).toBeInTheDocument()
  })

  it('explains a failed removal and keeps the photo', async () => {
    vi.mocked(deleteFamilyPhoto).mockRejectedValueOnce(new Error("Can't reach the server."))
    const onUserChange = vi.fn()
    const onNotify = vi.fn()
    render(panel(withPhoto, onUserChange, onNotify))
    await userEvent.click(within(photoBlock()).getByRole('button', { name: '🗑️ Remove' }))
    await waitFor(() => expect(onNotify).toHaveBeenCalledWith("Can't reach the server.", 'error'))
    expect(onUserChange).not.toHaveBeenCalled()
    expect(photoBlock().querySelector('img')).toHaveAttribute('src', 'data:image/jpeg;base64,FAMILY')
  })

  it('shows the photo the page passes in when it changes', () => {
    const { rerender } = render(panel(family))
    expect(photoBlock().querySelector('img')).toBeNull()
    rerender(panel(withPhoto))
    expect(photoBlock().querySelector('img')).toHaveAttribute('src', 'data:image/jpeg;base64,FAMILY')
  })
})

