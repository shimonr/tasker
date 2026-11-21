import { FormEvent, useState } from 'react'
import type { AnnouncementAudience, AnnouncementInput, User } from '../types'
import { avatarFor, userName } from '../lib/tasks'
import FormField from './FormField'
import Modal from './Modal'

const AUDIENCES: { value: AnnouncementAudience; label: string }[] = [
  { value: 'all_kids', label: '👧🧒 All kids' },
  { value: 'all_parents', label: '🧑 All parents' },
  { value: 'specific', label: '🎯 Specific people' },
]

const TITLE_MAX = 80
const MESSAGE_MAX = 1000

interface AnnouncementFormProps {
  /** Who can be picked for "Specific people". The sender is left out by the caller. */
  people: User[]
  /** Sends the announcement. Resolves true when it went out; the form then closes. */
  onSubmit: (input: AnnouncementInput) => Promise<boolean>
  onClose: () => void
}

/** A parent's announcement to the kids, the other parents, or picked people. Send stays off until it has a title, a message and someone to get it. */
export default function AnnouncementForm({ people, onSubmit, onClose }: AnnouncementFormProps) {
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [audience, setAudience] = useState<AnnouncementAudience>('all_kids')
  const [recipientIds, setRecipientIds] = useState<number[]>([])
  const [sending, setSending] = useState(false)

  const specific = audience === 'specific'
  const nobodyPicked = specific && recipientIds.length === 0
  const canSend = title.trim() !== '' && message.trim() !== '' && !nobodyPicked && !sending

  const toggleRecipient = (id: number) => setRecipientIds((ids) => (ids.includes(id) ? ids.filter((picked) => picked !== id) : [...ids, id]))

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSending(true)
    const sent = await onSubmit({ title: title.trim(), message: message.trim(), audience, recipient_ids: specific ? recipientIds : [] })
    setSending(false)
    if (sent) onClose()
  }

  return (
    <Modal title="Send an announcement" subtitle="📣 Tell the family" onClose={onClose}>
      <form className="space-y-4" onSubmit={handleSubmit} aria-label="Announcement">
        <FormField
          id="announce-title"
          label="Title"
          required
          maxLength={TITLE_MAX}
          hint={`${title.length}/${TITLE_MAX}`}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <div>
          <label className="label" htmlFor="announce-message">
            Message
          </label>
          <textarea
            id="announce-message"
            required
            rows={4}
            maxLength={MESSAGE_MAX}
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            className="input resize-y"
          />
          <p className="mt-1 text-right text-sm text-grape-700">
            {message.length}/{MESSAGE_MAX}
          </p>
        </div>

        <fieldset>
          <legend className="label">Who hears it?</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {AUDIENCES.map((option) => (
              <label key={option.value} className="choice">
                <input
                  type="radio"
                  name="announce-audience"
                  value={option.value}
                  checked={audience === option.value}
                  onChange={() => setAudience(option.value)}
                  className="sr-only"
                />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>

        {specific && (
          <fieldset>
            <legend className="label">Pick the people</legend>
            {people.length === 0 ? (
              <p className="text-grape-700">No one else is in the family yet.</p>
            ) : (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {people.map((person) => (
                  <label key={person.id} className="choice justify-start">
                    <input type="checkbox" checked={recipientIds.includes(person.id)} onChange={() => toggleRecipient(person.id)} className="sr-only" />
                    <span aria-hidden="true">{avatarFor(person)}</span>
                    {userName(person)}
                  </label>
                ))}
              </div>
            )}
            {nobodyPicked && <p className="mt-2 text-sm font-semibold text-bubble-600">Pick at least one person to send it to.</p>}
          </fieldset>
        )}

        <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-pink" disabled={!canSend}>
            {sending ? '📣 Sending…' : '📣 Send announcement'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
