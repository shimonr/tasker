import { useState } from 'react'
import { createParent, deleteMember, updateMember } from '../api'
import type { FamilyView, NewParent, ProfileUpdate, User } from '../types'
import { userName } from '../lib/tasks'
import Avatar from './Avatar'
import AddParentForm from './AddParentForm'
import CollapsibleSection from './CollapsibleSection'
import MemberForm from './MemberForm'
import Modal from './Modal'

interface FamilyPanelProps {
  family: FamilyView
  currentUserId: number
  run: (action: () => Promise<unknown>, success?: string) => Promise<boolean>
  onNotify: (text: string, kind?: 'success' | 'error') => void
  /** Opens the add-a-kid form. The page owns it, so it still opens when this section is minimized. */
  onAddKid: () => void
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

/** Everyone in the family, the shared invite link, and the parent's tools: add a kid or a parent, edit or remove a member. */
export default function FamilyPanel({ family, currentUserId, run, onNotify, onAddKid }: FamilyPanelProps) {
  const link = inviteLink(family.invite_code)
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<User | null>(null)
  const [removing, setRemoving] = useState<User | null>(null)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      onNotify('Invite link copied! 📋')
    } catch {
      onNotify("Couldn't copy it. Select the link and copy it yourself.", 'error')
    }
  }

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
    <CollapsibleSection id="parent-family" title={`🏠 ${family.name}`} className="card border-leaf-200">
      <p className="text-grape-700">Invite another grown-up or a kid with this link. Anyone who has it can join.</p>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <input readOnly aria-label="Invite link" value={link} className="input min-w-0 py-2 text-sm" />
        <button type="button" className="btn-primary btn-sm" onClick={copy}>
          📋 Copy link
        </button>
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
                <button type="button" className="btn-ghost btn-sm flex-1" onClick={() => setEditing(member)} aria-label={`Edit ${userName(member)}`}>
                  ✏️ Edit
                </button>
                {member.id !== currentUserId && (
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
