import { FormEvent, useState } from 'react'
import type { NewParent } from '../types'
import EmojiPicker, { DEFAULT_AVATAR } from './EmojiPicker'
import FormField from './FormField'

interface AddParentFormProps {
  onSubmit: (parent: NewParent) => Promise<unknown>
  onCancel: () => void
}

/** Add another grown-up to this family. They confirm their email before they can sign in. Remount to start again. */
export default function AddParentForm({ onSubmit, onCancel }: AddParentFormProps) {
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [avatar, setAvatar] = useState(DEFAULT_AVATAR)
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSaving(true)
    await onSubmit({ full_name: fullName, email, username: username || undefined, password, avatar })
    setSaving(false)
  }

  return (
    <form className="space-y-4" onSubmit={handleSubmit} aria-label="Add a parent">
      <FormField id="parent-name" label="Full name" required maxLength={100} value={fullName} onChange={(e) => setFullName(e.target.value)} />
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField
          id="parent-email"
          type="email"
          label="Email"
          required
          hint="They get an email to confirm this address."
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <FormField id="parent-username" label="Username (optional)" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} />
      </div>
      <FormField
        id="parent-password"
        type="password"
        label="Password (8+ characters)"
        autoComplete="new-password"
        minLength={8}
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <EmojiPicker value={avatar} onChange={setAvatar} />
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="submit" disabled={saving} className="btn-success flex-1">
          ✨ Add parent
        </button>
        <button type="button" className="btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
