import { FormEvent, useEffect, useState } from 'react'
import { createReward, deleteReward, fetchRewardBank, updateReward } from '../api'
import type { Redemption, Reward, RewardIdea, RewardSuggestion } from '../types'
import EmojiPicker from './EmojiPicker'
import Modal from './Modal'
import FormField from './FormField'
import RedemptionList from './RedemptionList'
import RewardIdeaInbox from './RewardIdeaInbox'

interface RewardsManagerProps {
  rewards: Reward[]
  /** Treats kids asked for that a grown-up still has to add to the shop or decline. */
  suggestions: RewardSuggestion[]
  /** Rewards kids asked for, newest first. */
  redemptions: Redemption[]
  run: (action: () => Promise<unknown>, success?: string) => Promise<boolean>
  onDecideIdea: (idea: RewardSuggestion, approve: boolean) => void
  onFulfill: (redemptionId: number) => void
}

const BLANK = { name: '', emoji: '', cost: '10' }

/**
 * The reward segment: the shop (create, edit, pause and remove the treats kids can buy with stars), the reward ideas kids
 * sent in, and the requests waiting for a grown-up to hand a reward over.
 */
export default function RewardsManager({ rewards, suggestions, redemptions, run, onDecideIdea, onFulfill }: RewardsManagerProps) {
  const [draft, setDraft] = useState(BLANK)
  const [editing, setEditing] = useState<Reward | null>(null)
  const [edit, setEdit] = useState(BLANK)
  const [deleting, setDeleting] = useState<Reward | null>(null)
  const [ideas, setIdeas] = useState<RewardIdea[]>([])

  // Starter ideas for the new-reward form. If they cannot be loaded, the ideas row simply stays hidden.
  useEffect(() => {
    fetchRewardBank().then(setIdeas).catch(() => {})
  }, [])

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const created = await run(() => createReward({ name: draft.name, emoji: draft.emoji || undefined, cost: Number(draft.cost) }), 'Reward added! 🎁')
    if (created) setDraft(BLANK)
  }

  const startEdit = (reward: Reward) => {
    setEditing(reward)
    setEdit({ name: reward.name, emoji: reward.emoji ?? '', cost: String(reward.cost) })
  }

  const saveEdit = (reward: Reward) =>
    run(async () => {
      await updateReward(reward.id, { name: edit.name, emoji: edit.emoji, cost: Number(edit.cost) })
      setEditing(null)
    }, 'Reward saved!')

  const toggle = (reward: Reward) =>
    run(() => updateReward(reward.id, { active: !reward.active }), reward.active ? 'Paused. Kids can’t see it for now.' : 'Back on the shop! 🛍️')

  const remove = (reward: Reward) =>
    run(async () => {
      await deleteReward(reward.id)
      setDeleting(null)
    }, 'Reward removed')

  return (
    <div className="space-y-5">
      {rewards.length === 0 ? (
        <p className="rounded-2xl bg-grape-50 px-4 py-3 text-grape-700">No rewards yet. Add a treat below, kids love a prize! 🍦</p>
      ) : (
        <ul className="space-y-3" aria-label="Rewards">
          {rewards.map((reward) =>
            editing?.id === reward.id ? (
              <li key={reward.id} className="rounded-3xl border-2 border-ocean-200 bg-ocean-50/50 p-4">
                <form className="grid gap-3 sm:grid-cols-[1fr_8rem]" aria-label={`Edit ${reward.name}`} onSubmit={(e) => { e.preventDefault(); saveEdit(reward) }}>
                  <input aria-label="Edit name" required maxLength={100} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} className="input py-2" />
                  <input
                    aria-label="Edit cost"
                    type="number"
                    min={1}
                    max={10000}
                    required
                    value={edit.cost}
                    onChange={(e) => setEdit({ ...edit, cost: e.target.value })}
                    className="input py-2"
                  />
                  <div className="sm:col-span-2">
                    <EmojiPicker value={edit.emoji} onChange={(emoji) => setEdit({ ...edit, emoji })} label="Emoji" />
                  </div>
                  <div className="flex gap-2 sm:col-span-2">
                    <button type="submit" className="btn-primary btn-sm">
                      💾 Save
                    </button>
                    <button type="button" className="btn-ghost btn-sm" onClick={() => setEditing(null)}>
                      Cancel
                    </button>
                  </div>
                </form>
              </li>
            ) : (
              <li
                key={reward.id}
                className={`flex flex-wrap items-center gap-3 rounded-3xl border-2 px-4 py-3 ${reward.active ? 'border-grape-50 bg-white' : 'border-dashed border-grape-200 bg-grape-50/60'}`}
              >
                <span className="text-3xl" aria-hidden="true">
                  {reward.emoji || '🎁'}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold text-grape-900">{reward.name}</p>
                  <p className="text-sm text-grape-700">
                    ⭐ {reward.cost} stars{!reward.active && ' · Paused'}
                  </p>
                </div>
                <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                  <button type="button" className="btn-ghost btn-sm" aria-label={`Edit ${reward.name}`} onClick={() => startEdit(reward)}>
                    ✏️ Edit
                  </button>
                  <button type="button" className="btn-sunny btn-sm" onClick={() => toggle(reward)}>
                    {reward.active ? '⏸️ Pause' : '▶️ Activate'}
                  </button>
                  <button type="button" className="btn-ghost btn-sm text-rose-500" aria-label={`Delete ${reward.name}`} onClick={() => setDeleting(reward)}>
                    🗑️
                  </button>
                </div>
              </li>
            ),
          )}
        </ul>
      )}

      <form className="space-y-4 rounded-3xl border-2 border-dashed border-grape-200 p-4" onSubmit={handleCreate} aria-label="New reward">
        {ideas.length > 0 && (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Reward ideas">
            <span className="chip bg-sunny-200 text-grape-900">💡 Ideas</span>
            {ideas.map((idea) => (
              <button
                key={idea.name}
                type="button"
                className="chip bg-white py-2 text-grape-700 shadow-chunky hover:bg-grape-50"
                onClick={() => setDraft({ name: idea.name, emoji: idea.emoji, cost: String(idea.cost) })}
              >
                {idea.emoji} {idea.name} · ⭐ {idea.cost}
              </button>
            ))}
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-[1fr_8rem] sm:items-end">
          <FormField id="reward-name" label="Reward name" required maxLength={100} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="e.g. Pizza night 🍕" />
          <FormField
            id="reward-cost"
            label="Cost in stars"
            hint="⭐ 1 to 10,000 stars"
            type="number"
            min={1}
            max={10000}
            required
            value={draft.cost}
            onChange={(e) => setDraft({ ...draft, cost: e.target.value })}
          />
        </div>
        <EmojiPicker value={draft.emoji} onChange={(emoji) => setDraft({ ...draft, emoji })} label="Emoji" />
        <button type="submit" className="btn-success w-full sm:w-auto">
          🎁 Add reward
        </button>
      </form>

      <RewardIdeaInbox suggestions={suggestions} onDecide={onDecideIdea} />

      <section aria-labelledby="reward-requests-heading" className="rounded-3xl bg-bubble-50 p-4">
        <h3 id="reward-requests-heading" className="mb-1 text-xl text-grape-900">
          🙋 Requests
        </h3>
        <p className="mb-3 text-grape-700">When a kid asks for a reward, hand it over here and tap Fulfill.</p>
        <RedemptionList redemptions={redemptions} emptyText="No requests yet. They show up here when a kid spends stars." onFulfill={onFulfill} />
      </section>

      {deleting && (
        <Modal title={`Remove “${deleting.name}”?`} subtitle="Are you sure?" onClose={() => setDeleting(null)}>
          <p className="text-grape-700">Kids won’t see it in the shop any more. Stars they already spent stay spent.</p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-ghost" onClick={() => setDeleting(null)}>
              Keep it
            </button>
            <button type="button" className="btn-danger" onClick={() => remove(deleting)}>
              🗑️ Remove
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
