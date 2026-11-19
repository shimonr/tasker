import { ChangeEvent, FormEvent, useState } from 'react'
import { Link } from 'react-router-dom'
import { removePhoto, updateProfile, uploadPhoto } from '../api'
import type { ProfileUpdate, User, UserRole } from '../types'
import Avatar from '../components/Avatar'
import ChangePasswordCard from '../components/ChangePasswordCard'
import EmojiPicker from '../components/EmojiPicker'
import FormField, { ColorField } from '../components/FormField'
import Navbar from '../components/Navbar'
import { useToast } from '../components/Toast'
import { resizePhoto } from '../lib/photo'
import { DEFAULT_COLOR, avatarFor, homeFor, userName } from '../lib/tasks'

interface AccountPageProps {
  user: User
  onLogout: () => void
  onUserChange: (user: User) => void
  onNewToken: (accessToken: string) => void
}

const ROLE_LABEL: Record<UserRole, string> = { admin: '🛡️ Admin', parent: '🦸 Parent', child: '🌟 Kid' }
const UNVERIFIED = 'Not verified yet. Check your inbox to verify it.'

/** Everyone's own details, avatar and password. Only a parent (or the admin) can change the email. */
export default function AccountPage({ user, onLogout, onUserChange, onNewToken }: AccountPageProps) {
  const [fullName, setFullName] = useState(user.full_name ?? '')
  const [username, setUsername] = useState(user.username ?? '')
  const [email, setEmail] = useState(user.email ?? '')
  const [avatar, setAvatar] = useState(avatarFor(user))
  const [color, setColor] = useState(user.color ?? DEFAULT_COLOR)
  const { toast, attempt, notify } = useToast()
  const canChangeEmail = user.role !== 'child'
  const unverified = Boolean(user.email) && !user.email_verified

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const update: ProfileUpdate = { full_name: fullName.trim(), avatar, color }
    if (username.trim()) update.username = username.trim()
    const newEmail = email.trim()
    const emailChanged = canChangeEmail && newEmail !== (user.email ?? '')
    if (emailChanged) update.email = newEmail
    return attempt(async () => {
      onUserChange(await updateProfile(update))
      notify(emailChanged ? `Saved! Check your inbox to verify ${newEmail}.` : 'Looking good! ✨')
    })
  }

  /** Keeps the signed-in user up to date after a photo change, the same way the profile save does. */
  const changePhoto = (change: () => Promise<User>, success: string) => attempt(async () => onUserChange(await change()), success)

  const sendPhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      notify("That's not a picture. Pick a JPEG, PNG or WebP photo.", 'error')
      return
    }
    return changePhoto(async () => uploadPhoto(await resizePhoto(file)), 'Photo saved! 📸')
  }

  return (
    <div className="mx-auto max-w-2xl px-4 pb-16">
      <Navbar user={user} onLogout={onLogout} />
      {toast}

      <Link to={homeFor(user.role)} className="btn-ghost btn-sm mb-4">
        ⬅️ Back home
      </Link>
      <h1 className="mb-4 text-3xl text-grape-900">👤 My account</h1>

      <section className="card mb-6 flex items-center gap-4 border-grape-100" aria-label="Who I am">
        <Avatar user={user} className="h-16 w-16 text-4xl shadow-chunky" />
        <div className="min-w-0">
          <p className="truncate text-2xl font-bold text-grape-900">{userName(user)}</p>
          <p className="mt-1 flex flex-wrap gap-2">
            <span className="chip bg-white text-grape-700">{ROLE_LABEL[user.role]}</span>
            {user.family_name && <span className="chip bg-white text-grape-700">🏠 {user.family_name}</span>}
          </p>
        </div>
      </section>

      <section className="card mb-6 border-sunny-200" aria-labelledby="photo-heading">
        <h2 id="photo-heading" className="text-2xl text-grape-900">
          📷 My photo
        </h2>
        <p className="mt-1 text-grape-700">Add a picture of you. Without one, your emoji is shown.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <label className="btn-sunny btn-sm cursor-pointer focus-within:ring-4 focus-within:ring-grape-200">
            📷 Take a photo
            <input type="file" accept="image/*" capture="user" className="sr-only" onChange={sendPhoto} />
          </label>
          <label className="btn-ghost btn-sm cursor-pointer focus-within:ring-4 focus-within:ring-grape-200">
            🖼️ Upload a photo
            <input type="file" accept="image/*" className="sr-only" onChange={sendPhoto} />
          </label>
          {user.avatar_photo && (
            <button
              type="button"
              className="btn-danger btn-sm"
              onClick={() => changePhoto(removePhoto, `Photo removed. Your emoji ${avatarFor(user)} is back!`)}
            >
              🗑️ Remove photo
            </button>
          )}
        </div>
      </section>

      <form className="card mb-6 space-y-4 border-bubble-200" onSubmit={handleSubmit} aria-label="My details">
        <h2 className="text-2xl text-grape-900">✏️ My details</h2>
        <FormField id="account-name" label="Full name" required maxLength={100} value={fullName} onChange={(e) => setFullName(e.target.value)} />
        <FormField id="account-username" label="Username" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} />
        {canChangeEmail ? (
          <FormField
            id="account-email"
            type="email"
            label="Email"
            required
            hint={unverified ? UNVERIFIED : undefined}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        ) : (
          <div>
            <p className="label">Email</p>
            <p className="font-semibold text-grape-900">{user.email ?? 'No email'}</p>
            <p className="mt-1 text-sm text-grape-700">{unverified ? UNVERIFIED : 'A grown-up can change a kid’s email.'}</p>
          </div>
        )}
        <EmojiPicker value={avatar} onChange={setAvatar} />
        <ColorField id="account-color" label="My favourite colour" value={color} onChange={setColor} />
        <button type="submit" className="btn-primary w-full">
          💾 Save my details
        </button>
      </form>

      <ChangePasswordCard onNewToken={onNewToken} />
    </div>
  )
}
