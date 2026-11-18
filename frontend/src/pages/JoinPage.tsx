import { ChangeEvent, FormEvent, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { joinFamily } from '../api'
import AuthLayout from '../components/AuthLayout'
import CheckInbox from '../components/CheckInbox'
import EmojiPicker, { DEFAULT_AVATAR } from '../components/EmojiPicker'
import FormField from '../components/FormField'
import type { JoinInput } from '../types'
import { kidEmailHint } from '../lib/tasks'

const ROLES: { value: JoinInput['role']; label: string }[] = [
  { value: 'parent', label: '🦸 Parent' },
  { value: 'child', label: '🌟 Kid' },
]

/** Join an existing family with its invite code, as a parent or a kid. The account signs in after its email is confirmed. */
export default function JoinPage() {
  const [params] = useSearchParams()
  const [form, setForm] = useState<Omit<JoinInput, 'email'> & { email: string }>({
    invite_code: params.get('code') ?? '',
    role: 'parent',
    full_name: '',
    email: '',
    username: '',
    password: '',
  })
  const [avatar, setAvatar] = useState(DEFAULT_AVATAR)
  /** Set once the account exists: the email to confirm, or null for a kid without email, who is ready to sign in. */
  const [joined, setJoined] = useState<{ email: string | null } | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const update = (key: 'invite_code' | 'full_name' | 'email' | 'username' | 'password') => (event: ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [key]: event.target.value })

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setError('')
    setLoading(true)
    const email = form.email || null
    try {
      await joinFamily({ ...form, email, username: form.username || undefined, avatar })
      setJoined({ email })
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthLayout title="Join the family 🎟️" subtitle="Use the invite link from a grown-up in your family.">
      {joined ? (
        joined.email ? (
          <CheckInbox email={joined.email} />
        ) : (
          <div role="status" className="mt-6 space-y-3 rounded-3xl bg-leaf-50 px-5 py-6 text-center">
            <p className="text-5xl" aria-hidden="true">
              🎉
            </p>
            <h2 className="text-2xl text-grape-900">You're in!</h2>
            <p className="font-semibold text-leaf-600">Your account is ready. Sign in to start your missions.</p>
          </div>
        )
      ) : (
        <>
          <form className="mt-6 space-y-4" onSubmit={handleSubmit} aria-label="Join a family">
            <fieldset>
              <legend className="label">I'm joining as</legend>
              <div className="grid grid-cols-2 gap-2">
                {ROLES.map((role) => (
                  <label key={role.value} className="choice">
                    <input
                      type="radio"
                      name="join-role"
                      className="sr-only"
                      checked={form.role === role.value}
                      onChange={() => setForm({ ...form, role: role.value })}
                    />
                    {role.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <FormField
              id="invite-code"
              label="Invite code"
              required
              autoCapitalize="characters"
              autoComplete="off"
              value={form.invite_code}
              onChange={update('invite_code')}
            />
            <FormField id="join-full-name" label="Your name" required maxLength={100} value={form.full_name} onChange={update('full_name')} />
            <FormField
              id="join-email"
              type="email"
              autoComplete="email"
              label="Email"
              required={form.role === 'parent'}
              hint={form.role === 'child' ? kidEmailHint() : undefined}
              value={form.email}
              onChange={update('email')}
            />
            <FormField
              id="join-username"
              label="Username (optional)"
              autoComplete="username"
              autoCapitalize="none"
              value={form.username}
              onChange={update('username')}
            />
            <EmojiPicker value={avatar} onChange={setAvatar} />
            <FormField
              id="join-password"
              type="password"
              label="Password (8+ characters)"
              autoComplete="new-password"
              minLength={8}
              maxLength={128}
              required
              value={form.password}
              onChange={update('password')}
            />
            {error && (
              <p role="alert" className="rounded-2xl bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-600">
                {error}
              </p>
            )}
            <button type="submit" disabled={loading} className="btn-primary w-full text-lg">
              {loading ? '🚀 Joining…' : '🎟️ Join the family'}
            </button>
          </form>
          <p className="mt-4 text-center text-grape-700">
            No invite? <Link to="/signup" className="font-semibold text-grape-600 underline underline-offset-4">Start a new family</Link>
          </p>
        </>
      )}
      <p className="mt-2 text-center">
        <Link to="/login" className="font-semibold text-grape-600 underline underline-offset-4">
          Back to sign in
        </Link>
      </p>
    </AuthLayout>
  )
}
