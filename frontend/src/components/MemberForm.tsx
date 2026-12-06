import { FormEvent, useState } from 'react'
import { setMemberPassword } from '../api'
import type { ProfileUpdate, User } from '../types'
import { DEFAULT_COLOR, avatarFor, userName } from '../lib/tasks'
import EmojiPicker from './EmojiPicker'
import FormField, { ColorField } from './FormField'
import { useToast } from './Toast'

interface MemberFormProps {
  member: User
  /** Only the fields that changed are sent; the email is sent only when it changed. */
  onSubmit: (update: ProfileUpdate) => Promise<unknown>
  onCancel: () => void
}

/** Edit someone in this family: name, username, email, avatar and colour. */
export default function MemberForm({ member, onSubmit, onCancel }: MemberFormProps) {
  const [fullName, setFullName] = useState(member.full_name ?? '')
  const [username, setUsername] = useState(member.username ?? '')
  const [email, setEmail] = useState(member.email ?? '')
  const [avatar, setAvatar] = useState(avatarFor(member))
  const [color, setColor] = useState(member.color ?? DEFAULT_COLOR)
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const { toast, attempt } = useToast()
  const isParent = member.role === 'parent'

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const update: ProfileUpdate = { full_name: fullName.trim(), avatar, color }
    if (username.trim() && username.trim() !== (member.username ?? '')) update.username = username.trim()
    const newEmail = email.trim() || null
    if (newEmail !== (member.email ?? null)) update.email = newEmail
    return onSubmit(update)
  }

  const handleSetPassword = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    return attempt(async () => {
      if (password.length < 8) throw new Error('The new password needs 8+ characters.')
      await setMemberPassword(member.id, password)
      setPassword('')
    }, `New password saved for ${userName(member)} 🔑`)
  }

  return (
    <>
      {toast}
      <form className="space-y-4" onSubmit={handleSubmit} aria-label="Edit member">
        <FormField id="member-name" label="Full name" required maxLength={100} value={fullName} onChange={(e) => setFullName(e.target.value)} />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="member-username" label="Username" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} />
          <FormField
            id="member-email"
            type="email"
            label={isParent ? 'Email' : 'Email (optional)'}
            required={isParent}
            hint={isParent ? 'A new address gets a verification email and must be confirmed.' : 'Leave it empty for no email.'}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <EmojiPicker value={avatar} onChange={setAvatar} />
        <ColorField id="member-color" label="Favourite colour" value={color} onChange={setColor} />
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button type="button" className="btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="btn-primary">
            💾 Save changes
          </button>
        </div>
      </form>

      {!isParent && (
        <form className="mt-6 space-y-3 border-t-2 border-grape-100 pt-4" onSubmit={handleSetPassword} aria-label="Set a new password">
          <h3 className="text-lg text-grape-900">🔑 Set a new password</h3>
          <div>
            <label className="label" htmlFor="member-new-password">
              New password
            </label>
            <div className="relative">
              <input
                id="member-new-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
                aria-describedby="member-new-password-hint"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input pr-14"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute inset-y-0 right-2 my-auto h-10 w-10 rounded-full text-xl hover:bg-grape-50"
                title={showPassword ? 'Hide password' : 'Show password'}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? '🙈' : '👀'}
              </button>
            </div>
            <p id="member-new-password-hint" className="mt-1 text-sm text-grape-700">
              8+ characters. Tell {userName(member)} the new password. Their old one stops working.
            </p>
          </div>
          <button type="submit" className="btn-sunny w-full sm:w-auto">
            Set password
          </button>
        </form>
      )}
    </>
  )
}
