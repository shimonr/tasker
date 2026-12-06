import { ChangeEvent, useEffect, useState } from 'react'
import { createParent, deleteFamilyPhoto, deleteMember, getMe, putFamilyPhoto, regenerateInviteCode, updateMember } from '../api'
import type { FamilyView, LeaderboardEntry, NewParent, ProfileUpdate, User } from '../types'
import { isPicture, resizePhoto } from '../lib/photo'
import { avatarFor, userName } from '../lib/tasks'
import Avatar from './Avatar'
import AddParentForm from './AddParentForm'
import CollapsibleSection from './CollapsibleSection'
import MemberForm from './MemberForm'
import Modal from './Modal'

const MEDALS = ['🥇', '🥈', '🥉']

interface FamilyPanelProps {
  /** Open unless the layout says otherwise. */
  defaultOpen?: boolean
  family: FamilyView
  /** The kids ranked by stars, for the Star champions block. */
  champions?: LeaderboardEntry[]
  currentUserId: number
  run: (action: () => Promise<unknown>, success?: string) => Promise<boolean>
  onNotify: (text: string, kind?: 'success' | 'error') => void
  /** Opens the add-a-kid form. The page owns it, so it still opens when this section is minimized. */
  onAddKid: () => void
  /** Called with the signed-in user after the family photo changes, so the top bar shows it straight away. */
  onUserChange?: (user: User) => void
}

/** The link another grown-up or a kid opens to join this family. */
export const inviteLink = (code: string) => `${window.location.origin}${import.meta.env.BASE_URL}join?code=${encodeURIComponent(code)}`

/** Says whether a member's email is verified, or that there is none. */
const emailStatus = (member: User) => {
  if (!member.email) return { text: 'No email', className: 'bg-white text-grape-400' }
  return member.email_verified
    ? { text: '✅ Verified', className: 'bg-leaf-100 text-leaf-600' }
    : { text: '⏳ Not verified', className: 'bg-sunny-100 text-sunny-500' }
}

/** Everyone in the family, the shared invite link, and the parent's tools: add a kid or a parent, edit or remove a member.
 * Only the family owner can change the invite link or edit and remove the other parents. */
export default function FamilyPanel({ family, champions = [], currentUserId, run, onNotify, onAddKid, onUserChange, defaultOpen }: FamilyPanelProps) {
  const isOwner = family.owner_id === currentUserId
  const [inviteCode, setInviteCode] = useState(family.invite_code)
  const link = inviteLink(inviteCode)
  const [adding, setAdding] = useState(false)
  const [changingLink, setChangingLink] = useState(false)
  const [editing, setEditing] = useState<User | null>(null)
  const [removing, setRemoving] = useState<User | null>(null)
  const [photo, setPhoto] = useState<string | null>(family.avatar_photo ?? null)
  const [photoBusy, setPhotoBusy] = useState(false)

  useEffect(() => setPhoto(family.avatar_photo ?? null), [family.avatar_photo])
  useEffect(() => setInviteCode(family.invite_code), [family.invite_code])

  /** Saves a new family photo (or removes it), then refreshes the signed-in user, whose top bar shows the photo. */
  const changePhoto = async (change: () => Promise<FamilyView>, success: string) => {
    setPhotoBusy(true)
    try {
      const updated = await change()
      setPhoto(updated.avatar_photo ?? null)
      if (onUserChange) onUserChange(await getMe())
      onNotify(success)
    } catch (error) {
      onNotify((error as Error).message, 'error')
    } finally {
      setPhotoBusy(false)
    }
  }

  const sendPhoto = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target
    const file = input.files?.[0]
    if (!file) return
    if (!isPicture(file)) {
      input.value = ''
      onNotify("That's not a picture. Pick a JPEG, PNG, WebP or HEIC photo.", 'error')
      return
    }
    return changePhoto(async () => {
      // Read the picture into memory before clearing the picker, so the reset does not cut off a file picked from disk.
      const picture = new File([await file.arrayBuffer()], file.name, { type: file.type })
      input.value = ''
      return putFamilyPhoto(await resizePhoto(picture))
    }, 'Family photo saved! 📸')
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      onNotify('Invite link copied! 📋')
    } catch {
      onNotify("Couldn't copy it. Select the link and copy it yourself.", 'error')
    }
  }

  const changeLink = () =>
    run(async () => {
      setInviteCode((await regenerateInviteCode()).invite_code)
      setChangingLink(false)
    }, 'New invite link ready! 🔗')

  const addParent = async (parent: NewParent) => {
    if (await run(() => createParent(parent), `Verification email sent to ${parent.email}`)) setAdding(false)
  }

  const saveMember = (member: User, update: ProfileUpdate) =>
    run(
      async () => {
        await updateMember(member.id, update)
        setEditing(null)
      },
      update.email && member.role === 'parent' ? `Saved! A verification email was sent to ${update.email}.` : 'Saved!',
    )

  const removeMember = (member: User) =>
    run(
      async () => {
        await deleteMember(member.id)
        setRemoving(null)
      },
      `${userName(member)} was removed.`,
    )

  return (
    <CollapsibleSection id="parent-family" title={`🏠 ${family.name}`} className="card border-leaf-200" defaultOpen={defaultOpen}>
      <section aria-labelledby="family-photo-heading" className="mb-5 flex flex-wrap items-center gap-4 rounded-3xl bg-sunny-50 p-4">
        <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white text-4xl shadow-chunky" aria-hidden="true">
          {photo ? <img src={photo} alt="" className="h-full w-full object-cover" /> : '🏠'}
        </div>
        <div className="min-w-[10rem] flex-1">
          <h3 id="family-photo-heading" className="text-lg text-grape-900">
            📷 Family photo
          </h3>
          <p className="text-sm text-grape-700">Shown in the top bar for everyone in the family.</p>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <label className="btn-sunny btn-sm cursor-pointer focus-within:ring-4 focus-within:ring-grape-200">
            📸 Upload photo
            <input type="file" accept="image/*" className="sr-only" onChange={sendPhoto} disabled={photoBusy} />
          </label>
          {photo && (
            <button type="button" className="btn-ghost btn-sm text-rose-500" onClick={() => changePhoto(deleteFamilyPhoto, 'Family photo removed. 🏠 is back!')} disabled={photoBusy}>
              🗑️ Remove
            </button>
          )}
        </div>
      </section>
      <section aria-labelledby="family-champions-heading" className="mb-5">
        <h3 id="family-champions-heading" className="mb-2 text-lg text-grape-900">
          ⭐ Star champions
        </h3>
        {champions.length > 0 ? (
          <ol aria-label="Star champions" className="space-y-2">
            {champions.map((entry, index) => (
              <li key={entry.child_id} className="flex items-center gap-3 rounded-2xl bg-sunny-50 px-3 py-2">
                <span className="w-8 text-center text-2xl" aria-hidden="true">
                  {MEDALS[index] ?? avatarFor({ id: entry.child_id, avatar: entry.avatar })}
                </span>
                <span className="min-w-0 flex-1 font-semibold">
                  <span className="block truncate">{entry.name}</span>
                  <span className="block text-xs font-normal text-grape-700">
                    earned {entry.stars} · spent {entry.spent}
                  </span>
                </span>
                <span className="chip bg-sunny-200 text-grape-900" title="Stars to spend: earned minus spent on rewards">
                  ⭐ {entry.balance}
                </span>
                <span className="chip bg-tangy-100 text-tangy-600" title="Day streak">
                  🔥 {entry.streak_days}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-grape-700">Stars appear here as kids finish their tasks.</p>
        )}
      </section>
      <p className="text-grape-700">Invite another grown-up or a kid with this link. Anyone who has it can join.</p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <input readOnly aria-label="Invite link" value={link} className="input min-w-0 py-2 text-sm" />
        <button type="button" className="btn-primary btn-sm" onClick={copy}>
          📋 Copy link
        </button>
        {isOwner && (
          <button type="button" className="btn-ghost btn-sm" onClick={() => setChangingLink(true)}>
            🔗 Change invite link
          </button>
        )}
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg text-grape-900">Family members ({family.members.length})</h3>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-success btn-sm" onClick={onAddKid}>
            ➕ Add a kid
          </button>
          <button type="button" className="btn-success btn-sm" onClick={() => setAdding(true)}>
            ➕ Add a parent
          </button>
        </div>
      </div>
      <ul aria-label="Family members" className="mt-2 space-y-2">
        {family.members.map((member) => {
          const status = emailStatus(member)
          // Only the owner manages the other parents; everyone can still manage the kids and edit themselves.
          const manageable = isOwner || member.role !== 'parent' || member.id === currentUserId
          return (
            <li key={member.id} className="flex flex-col gap-2 rounded-2xl bg-grape-50 px-3 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <Avatar user={member} />
                <div className="min-w-0 flex-1">
                  <p className="break-words font-semibold">{userName(member)}</p>
                  {member.email && <p className="break-all text-sm text-grape-700">{member.email}</p>}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <span className="chip bg-white text-grape-700">{member.role === 'child' ? '🌟 Kid' : '🦸 Parent'}</span>
                <span className={`chip ${status.className}`}>{status.text}</span>
              </div>
              <div className="flex w-full gap-2">
                {manageable && (
                  <button type="button" className="btn-ghost btn-sm flex-1" onClick={() => setEditing(member)} aria-label={`Edit ${userName(member)}`}>
                    ✏️ Edit
                  </button>
                )}
                {manageable && member.id !== currentUserId && (
                  <button
                    type="button"
                    className="btn-ghost btn-sm flex-1 text-rose-500"
                    onClick={() => setRemoving(member)}
                    aria-label={`Remove ${userName(member)}`}
                  >
                    🗑️ Remove
                  </button>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      {adding && (
        <Modal title="Add a parent" subtitle="Another grown-up" onClose={() => setAdding(false)}>
          <AddParentForm onSubmit={addParent} onCancel={() => setAdding(false)} />
        </Modal>
      )}

      {changingLink && (
        <Modal title="Change the invite link?" subtitle="Careful!" onClose={() => setChangingLink(false)}>
          <p className="text-grape-700">The old link stops working. Anyone you invited with it must get the new one.</p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-ghost" onClick={() => setChangingLink(false)}>
              Keep the old link
            </button>
            <button type="button" className="btn-danger" onClick={changeLink}>
              🔗 Change link
            </button>
          </div>
        </Modal>
      )}

      {editing && (
        <Modal title={`Edit ${userName(editing)}`} subtitle="Family member" onClose={() => setEditing(null)}>
          <MemberForm key={editing.id} member={editing} onSubmit={(update) => saveMember(editing, update)} onCancel={() => setEditing(null)} />
        </Modal>
      )}

      {removing && (
        <Modal title={`Remove ${userName(removing)}?`} subtitle="Careful!" onClose={() => setRemoving(null)}>
          <p className="text-grape-700">This permanently deletes {userName(removing)}’s account, along with their missions and stars. It cannot be undone.</p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-ghost" onClick={() => setRemoving(null)}>
              Keep them
            </button>
            <button type="button" className="btn-danger" onClick={() => removeMember(removing)}>
              🗑️ Remove
            </button>
          </div>
        </Modal>
      )}
    </CollapsibleSection>
  )
}
