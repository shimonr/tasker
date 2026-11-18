import { FormEvent, useState } from 'react'
import { changePassword } from '../api'
import FormField from './FormField'
import { useToast } from './Toast'

const blankPasswords = { current: '', next: '', repeat: '' }

interface ChangePasswordCardProps {
  /** Keeps this browser signed in with the fresh token; the other devices are signed out. */
  onNewToken: (accessToken: string) => void
}

/** Change my own password. Used by the account page and the admin page. */
export default function ChangePasswordCard({ onNewToken }: ChangePasswordCardProps) {
  const [passwords, setPasswords] = useState(blankPasswords)
  const { toast, attempt } = useToast()

  const handleChangePassword = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    return attempt(async () => {
      if (passwords.next !== passwords.repeat) throw new Error("The new passwords don't match.")
      if (passwords.next.length < 8) throw new Error('Your new password needs 8+ characters.')
      const { access_token } = await changePassword(passwords.current, passwords.next)
      onNewToken(access_token)
      setPasswords(blankPasswords)
    }, 'Password changed! Your other devices were signed out.')
  }

  return (
    <>
      {toast}
      <form className="card space-y-3 border-sunny-300" onSubmit={handleChangePassword} aria-label="Change my password">
        <h2 className="text-2xl text-grape-900">🔐 Change my password</h2>
        <FormField
          id="my-current-password"
          type="password"
          label="Current password"
          autoComplete="current-password"
          required
          value={passwords.current}
          onChange={(e) => setPasswords({ ...passwords, current: e.target.value })}
        />
        <FormField
          id="my-new-password"
          type="password"
          label="New password"
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          required
          value={passwords.next}
          onChange={(e) => setPasswords({ ...passwords, next: e.target.value })}
        />
        <FormField
          id="my-repeat-password"
          type="password"
          label="Repeat new password"
          autoComplete="new-password"
          minLength={8}
          maxLength={128}
          required
          value={passwords.repeat}
          onChange={(e) => setPasswords({ ...passwords, repeat: e.target.value })}
        />
        <button type="submit" className="btn-sunny w-full">
          💾 Change password
        </button>
      </form>
    </>
  )
}
