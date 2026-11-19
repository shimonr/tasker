import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { changePassword, fetchHealth, removePhoto, updateProfile, uploadPhoto } from '../api'
import { resizePhoto } from '../lib/photo'
import AccountPage from './AccountPage'
import type { User } from '../types'
import { mia, parent } from '../test/fixtures'

vi.mock('../api', () => ({
  updateProfile: vi.fn(),
  changePassword: vi.fn(),
  uploadPhoto: vi.fn(),
  removePhoto: vi.fn(),
  fetchHealth: vi.fn().mockRejectedValue(new Error('offline')),
}))
vi.mock('../lib/photo', () => ({ resizePhoto: vi.fn() }))

const renderPage = (user: User) => {
  const handlers = { onLogout: vi.fn(), onUserChange: vi.fn(), onNewToken: vi.fn() }
  render(
    <MemoryRouter>
      <AccountPage user={user} {...handlers} />
    </MemoryRouter>,
  )
  return handlers
}

const details = () => screen.getByRole('form', { name: 'My details' })
const picture = new File(['pixels'], 'me.png', { type: 'image/png' })
const withPhoto = { ...parent, avatar_photo: 'data:image/jpeg;base64,PHOTO' }

describe('AccountPage', () => {
  beforeEach(() => {
    vi.mocked(updateProfile).mockImplementation(async (profile) => ({ ...parent, ...profile }) as User)
    vi.mocked(resizePhoto).mockResolvedValue('data:image/jpeg;base64,RESIZED')
    vi.mocked(uploadPhoto).mockImplementation(async (dataUrl) => ({ ...parent, avatar_photo: dataUrl }))
    vi.mocked(removePhoto).mockResolvedValue({ ...parent, avatar_photo: null })
  })

  it('shows who I am, my family and my details, with a way back home', () => {
    renderPage({ ...parent, family_name: 'The Riveras' })
    expect(screen.getByRole('heading', { name: '👤 My account' })).toBeInTheDocument()
    const who = screen.getByRole('region', { name: 'Who I am' })
    expect(who).toHaveTextContent('Mom Rivera')
    expect(who).toHaveTextContent('🦸 Parent')
    expect(who).toHaveTextContent('🏠 The Riveras')
    expect(screen.getByRole('link', { name: '⬅️ Back home' })).toHaveAttribute('href', '/parent')
    expect(within(details()).getByLabelText('Full name')).toHaveValue('Mom Rivera')
    expect(within(details()).getByLabelText('Username')).toHaveValue('mom')
    expect(within(details()).getByLabelText('Email')).toHaveValue('mom@example.com')
    expect(screen.queryByText(/Check your inbox/)).not.toBeInTheDocument()
  })

  it('asks a parent to check their inbox while the email is not verified', () => {
    renderPage({ ...parent, email_verified: false })
    expect(within(details()).getByLabelText('Email')).toHaveAccessibleDescription('Not verified yet. Check your inbox to verify it.')
  })

  it('saves a new avatar, colour and email, then says to check the inbox', async () => {
    const { onUserChange } = renderPage(parent)
    await userEvent.click(within(details()).getByRole('button', { name: 'Avatar 🐼, tap to change' }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Pick an avatar' })).getByRole('button', { name: '🦄' }))
    const email = within(details()).getByLabelText('Email')
    await userEvent.clear(email)
    await userEvent.type(email, 'new-mom@example.com')
    await userEvent.clear(within(details()).getByLabelText('Username'))
    await userEvent.click(within(details()).getByRole('button', { name: '💾 Save my details' }))
    expect(updateProfile).toHaveBeenCalledWith({
      full_name: 'Mom Rivera',
      email: 'new-mom@example.com',
      avatar: '🦄',
      color: '#ff4fa0',
    })
    expect(onUserChange).toHaveBeenCalledWith(expect.objectContaining({ email: 'new-mom@example.com', avatar: '🦄' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Saved! Check your inbox to verify new-mom@example.com.')
  })

  it('saves a kid’s name, username and look without an email of their own', async () => {
    const { onUserChange } = renderPage({ ...mia, email: null, full_name: null, username: null, color: '#123456' })
    expect(screen.getByText('No email')).toBeInTheDocument()
    expect(screen.getByText('A grown-up can change a kid’s email.')).toBeInTheDocument()
    expect(within(details()).queryByLabelText('Email')).not.toBeInTheDocument()
    await userEvent.type(within(details()).getByLabelText('Full name'), 'Mia Rivera')
    await userEvent.type(within(details()).getByLabelText('Username'), 'mia_r')
    await userEvent.click(within(details()).getByRole('button', { name: '💾 Save my details' }))
    expect(updateProfile).toHaveBeenCalledWith({ full_name: 'Mia Rivera', username: 'mia_r', avatar: '🐸', color: '#123456' })
    expect(onUserChange).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('status')).toHaveTextContent('Looking good! ✨')
  })

  it('shows a kid’s unverified email with the same note and keeps it as it is', async () => {
    renderPage({ ...mia, email_verified: false })
    expect(screen.getByText('Not verified yet. Check your inbox to verify it.')).toBeInTheDocument()
    await userEvent.click(within(details()).getByRole('button', { name: '💾 Save my details' }))
    expect(updateProfile).toHaveBeenCalledWith(expect.not.objectContaining({ email: expect.anything() }))
  })

  it('adds an email to a parent who has none yet, and says to check it', async () => {
    const { onUserChange } = renderPage({ ...parent, email: null })
    expect(within(details()).getByLabelText('Email')).toHaveValue('')
    await userEvent.type(within(details()).getByLabelText('Email'), 'mom@example.com')
    await userEvent.click(within(details()).getByRole('button', { name: '💾 Save my details' }))
    expect(updateProfile).toHaveBeenCalledWith(expect.objectContaining({ email: 'mom@example.com' }))
    expect(onUserChange).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('status')).toHaveTextContent('Check your inbox to verify mom@example.com.')
  })

  it('explains when the details cannot be saved', async () => {
    vi.mocked(updateProfile).mockRejectedValueOnce(new Error('Username is taken'))
    const { onUserChange } = renderPage(parent)
    await userEvent.click(within(details()).getByRole('button', { name: '💾 Save my details' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Username is taken')
    expect(onUserChange).not.toHaveBeenCalled()
  })

  it('keeps this browser signed in with the fresh token after a password change', async () => {
    vi.mocked(changePassword).mockResolvedValue({ access_token: 'fresh', token_type: 'bearer' })
    const { onNewToken } = renderPage(parent)
    const card = screen.getByRole('form', { name: 'Change my password' })
    await userEvent.type(within(card).getByLabelText('Current password'), 'old-password')
    await userEvent.type(within(card).getByLabelText('New password'), 'brand-new-pass')
    await userEvent.type(within(card).getByLabelText('Repeat new password'), 'brand-new-pass')
    await userEvent.click(within(card).getByRole('button', { name: '💾 Change password' }))
    expect(changePassword).toHaveBeenCalledWith('old-password', 'brand-new-pass')
    expect(onNewToken).toHaveBeenCalledWith('fresh')
    expect(await screen.findByRole('status')).toHaveTextContent('Password changed!')
  })

  it('shows my photo at the top of the page, in place of my emoji', () => {
    renderPage(withPhoto)
    const who = screen.getByRole('region', { name: 'Who I am' })
    expect(who.querySelector('img')).toHaveAttribute('src', 'data:image/jpeg;base64,PHOTO')
    expect(screen.getByRole('button', { name: '🗑️ Remove photo' })).toBeInTheDocument()
  })

  it('offers to take or upload a photo, and no remove button until there is one', () => {
    renderPage(parent)
    expect(screen.getByLabelText('📷 Take a photo')).toHaveAttribute('capture', 'user')
    expect(screen.getByLabelText('📷 Take a photo')).toHaveAttribute('accept', 'image/*')
    expect(screen.getByLabelText('🖼️ Upload a photo')).not.toHaveAttribute('capture')
    expect(screen.queryByRole('button', { name: '🗑️ Remove photo' })).not.toBeInTheDocument()
  })

  it('resizes a picked photo, saves it and updates the signed-in user', async () => {
    const { onUserChange } = renderPage(parent)
    await userEvent.upload(screen.getByLabelText('🖼️ Upload a photo'), picture)
    expect(resizePhoto).toHaveBeenCalledWith(picture)
    expect(uploadPhoto).toHaveBeenCalledWith('data:image/jpeg;base64,RESIZED')
    expect(onUserChange).toHaveBeenCalledWith(expect.objectContaining({ avatar_photo: 'data:image/jpeg;base64,RESIZED' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Photo saved! 📸')
  })

  it('takes a photo with the camera the same way', async () => {
    const { onUserChange } = renderPage(parent)
    await userEvent.upload(screen.getByLabelText('📷 Take a photo'), picture)
    expect(uploadPhoto).toHaveBeenCalledTimes(1)
    expect(onUserChange).toHaveBeenCalledTimes(1)
  })

  it('tells me when the file is not a picture, and sends nothing', async () => {
    const { onUserChange } = renderPage(parent)
    fireEvent.change(screen.getByLabelText('🖼️ Upload a photo'), { target: { files: [new File(['hi'], 'notes.txt', { type: 'text/plain' })] } })
    expect(await screen.findByRole('alert')).toHaveTextContent("That's not a picture. Pick a JPEG, PNG or WebP photo.")
    expect(resizePhoto).not.toHaveBeenCalled()
    expect(uploadPhoto).not.toHaveBeenCalled()
    expect(onUserChange).not.toHaveBeenCalled()
  })

  it('ignores a pick that has no file', () => {
    renderPage(parent)
    fireEvent.change(screen.getByLabelText('🖼️ Upload a photo'), { target: { files: null } })
    expect(resizePhoto).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('explains when the picture cannot be read', async () => {
    vi.mocked(resizePhoto).mockRejectedValueOnce(new Error("Couldn't read that picture. Try a different one."))
    const { onUserChange } = renderPage(parent)
    await userEvent.upload(screen.getByLabelText('🖼️ Upload a photo'), picture)
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't read that picture. Try a different one.")
    expect(uploadPhoto).not.toHaveBeenCalled()
    expect(onUserChange).not.toHaveBeenCalled()
  })

  it('explains when the photo cannot be saved, and keeps the old one', async () => {
    vi.mocked(uploadPhoto).mockRejectedValueOnce(new Error('Upload a JPEG, PNG or WebP picture.'))
    const { onUserChange } = renderPage(withPhoto)
    await userEvent.upload(screen.getByLabelText('📷 Take a photo'), picture)
    expect(await screen.findByRole('alert')).toHaveTextContent('Upload a JPEG, PNG or WebP picture.')
    expect(onUserChange).not.toHaveBeenCalled()
    expect(screen.getByLabelText('📷 Take a photo')).not.toBeDisabled()
  })

  it('removes my photo and goes back to my emoji', async () => {
    const { onUserChange } = renderPage(withPhoto)
    await userEvent.click(screen.getByRole('button', { name: '🗑️ Remove photo' }))
    expect(removePhoto).toHaveBeenCalledTimes(1)
    expect(onUserChange).toHaveBeenCalledWith(expect.objectContaining({ avatar_photo: null }))
    expect(await screen.findByRole('status')).toHaveTextContent('Photo removed. Your emoji 🐼 is back!')
  })

  it('shows a friendly message when the photo cannot be removed', async () => {
    vi.mocked(removePhoto).mockRejectedValueOnce(new Error("Can't reach the server."))
    const { onUserChange } = renderPage(withPhoto)
    await userEvent.click(screen.getByRole('button', { name: '🗑️ Remove photo' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Can't reach the server.")
    expect(onUserChange).not.toHaveBeenCalled()
  })
})
