import { FormEvent, useEffect, useState, type ReactNode } from 'react'
import { createReward, deleteReward, fetchRewardBank, updateReward } from '../api'
import type { Redemption, Reward, RewardIdea, RewardSuggestion } from '../types'
import EmojiPicker from './EmojiPicker'
import Modal from './Modal'
import FormField from './FormField'
import RedemptionList from './RedemptionList'
import RewardIdeaInbox from './RewardIdeaInbox'
import { FilterSelect, Pager, PAGE_SIZE, SCROLL_WINDOW, SortSelect, pageItems, useFocusFlash, type Focus } from './ListTools'

interface RewardsManagerProps {
  rewards: Reward[]
  /** Treats kids asked for that a grown-up still has to add to the shop or decline. */
  suggestions: RewardSuggestion[]
  /** Rewards kids asked for, newest first. */
  redemptions: Redemption[]
  run: (action: () => Promise<unknown>, success?: string) => Promise<boolean>
  onDecideIdea: (idea: RewardSuggestion, approve: boolean) => void
  onFulfill: (redemptionId: number) => void
  /** A notification's request to show a reward ("reward-<id>") or a segment ("rewards-requests", "rewards-ideas"). */
  focus?: Focus | null
}

const BLANK = { name: '', emoji: '', cost: '10' }

type ShopSort = 'name' | 'cost-low' | 'cost-high'
type ShopFilter = 'all' | 'active' | 'paused'
type RequestStatus = 'all' | 'waiting' | 'fulfilled'

const SHOP_SORTS: { value: ShopSort; label: string }[] = [
  { value: 'name', label: 'Name A–Z' },
  { value: 'cost-low', label: 'Cost: low to high' },
  { value: 'cost-high', label: 'Cost: high to low' },
]
const SHOP_FILTERS: { value: ShopFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'active', label: '🛍️ Active' },
  { value: 'paused', label: '⏸️ Paused' },
]
const REQUEST_STATUSES: { value: RequestStatus; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'waiting', label: '⏳ Waiting' },
  { value: 'fulfilled', label: '🎉 Fulfilled' },
]
const REQUEST_SORTS: { value: 'newest' | 'oldest'; label: string }[] = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
]

const sortShop = (list: Reward[], sort: ShopSort) =>
  [...list].sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name) : sort === 'cost-low' ? a.cost - b.cost : b.cost - a.cost))

/** One segment of the reward page. Every segment has the same card and a heading with an icon. */
function Segment({ id, title, count, flashing, children }: { id: string; title: string; count?: number; flashing: boolean; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className={`scroll-mt-24 rounded-3xl border-2 border-grape-100 bg-white p-4 ${flashing ? 'mission-flash' : ''}`}>
      <h3 id={`${id}-heading`} className="mb-3 flex flex-wrap items-center gap-2 text-xl text-grape-900">
        {title}
        {count !== undefined && <span className="chip bg-grape-50 text-grape-700">{count}</span>}
      </h3>
      {children}
    </section>
  )
}

/**
 * The reward segment: the shop (create, edit, pause and remove the treats kids can buy with stars), the reward ideas kids
 * sent in, and the requests waiting for a grown-up to hand a reward over.
 */
export default function RewardsManager({ rewards, suggestions, redemptions, run, onDecideIdea, onFulfill, focus }: RewardsManagerProps) {
  const [draft, setDraft] = useState(BLANK)
  const [editing, setEditing] = useState<Reward | null>(null)
  const [edit, setEdit] = useState(BLANK)
  const [deleting, setDeleting] = useState<Reward | null>(null)
  const [ideas, setIdeas] = useState<RewardIdea[]>([])
  const [shopSort, setShopSort] = useState<ShopSort>('name')
  const [shopFilter, setShopFilter] = useState<ShopFilter>('all')
  const [shopPage, setShopPage] = useState(1)
  const [kidFilter, setKidFilter] = useState('all')
  const [requestStatus, setRequestStatus] = useState<RequestStatus>('all')
  const [requestSort, setRequestSort] = useState<'newest' | 'oldest'>('newest')
  const [requestPage, setRequestPage] = useState(1)
  const [ideaPage, setIdeaPage] = useState(1)
  const flashing = useFocusFlash(focus)

  // Starter ideas for the new-reward form. If they cannot be loaded, the ideas row simply stays hidden.
  useEffect(() => {
    fetchRewardBank().then(setIdeas).catch(() => {})
  }, [])

  // A reward a notification points at may be on another page, or hidden by the filter: show the whole shop, on the page it is on.
  useEffect(() => {
    if (!focus?.anchor.startsWith('reward-')) return
    const index = sortShop(rewards, shopSort).findIndex((reward) => `reward-${reward.id}` === focus.anchor)
    if (index < 0) return
    setShopFilter('all')
    setShopPage(Math.floor(index / PAGE_SIZE) + 1)
    // Keyed on the request only: a reload must not reset what the parent is looking at.
  }, [focus])

  const shopRows = sortShop(
    rewards.filter((reward) => shopFilter === 'all' || reward.active === (shopFilter === 'active')),
    shopSort,
  )
  const shop = pageItems(shopRows, shopPage)

  const kidOptions = [
    { value: 'all', label: '🌈 All kids' },
    ...Array.from(new Map(redemptions.map((r) => [String(r.child_id), r.child_name])), ([value, label]) => ({ value, label })),
  ]
  const requestRows = redemptions
    .filter((r) => (kidFilter === 'all' || String(r.child_id) === kidFilter) && (requestStatus === 'all' || r.status === (requestStatus === 'waiting' ? 'requested' : 'fulfilled')))
    .sort((a, b) => (requestSort === 'newest' ? -1 : 1) * (Date.parse(a.created_at) - Date.parse(b.created_at)))
  const requests = pageItems(requestRows, requestPage)
  const ideaList = pageItems(suggestions, ideaPage)

  // Changing a filter starts the list again from its first page.
  const changeShopFilter = (value: ShopFilter) => {
    setShopFilter(value)
    setShopPage(1)
  }
  const changeKidFilter = (value: string) => {
    setKidFilter(value)
    setRequestPage(1)
  }
  const changeRequestStatus = (value: RequestStatus) => {
    setRequestStatus(value)
    setRequestPage(1)
  }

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
      <Segment id="rewards-shop" title="🛍️ Reward shop inventory" count={rewards.length} flashing={flashing === 'rewards-shop'}>
        {rewards.length === 0 ? (
          <p className="rounded-2xl bg-grape-50 px-4 py-3 text-grape-700">No rewards yet. Add a treat below, kids love a prize! 🍦</p>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap gap-3">
              <SortSelect value={shopSort} options={SHOP_SORTS} onChange={setShopSort} />
              <FilterSelect label="Show" value={shopFilter} options={SHOP_FILTERS} onChange={changeShopFilter} />
            </div>
            {shop.items.length === 0 ? (
              <p className="rounded-2xl bg-grape-50 px-4 py-3 text-grape-700">No rewards match this filter.</p>
            ) : (
              <div className={SCROLL_WINDOW}>
                <ul className="space-y-3" aria-label="Rewards">
                  {shop.items.map((reward) =>
                    editing?.id === reward.id ? (
                      <li key={reward.id} id={`reward-${reward.id}`} className="scroll-mt-24 rounded-3xl border-2 border-ocean-200 bg-ocean-50/50 p-4">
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
                        id={`reward-${reward.id}`}
                        className={`scroll-mt-24 flex flex-wrap items-center gap-3 rounded-3xl border-2 px-4 py-3 ${reward.active ? 'border-grape-50 bg-white' : 'border-dashed border-grape-200 bg-grape-50/60'} ${flashing === `reward-${reward.id}` ? 'mission-flash' : ''}`}
                      >
                        <span className="text-3xl" aria-hidden="true">
                          {reward.emoji || '🎁'}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-bold text-grape-900">{reward.name}</p>
                          <p className="text-sm text-grape-700">
                            ⭐ {reward.cost} stars
                            <span className={`chip ml-2 py-0 text-xs ${reward.active ? 'bg-leaf-100 text-leaf-600' : 'bg-grape-50 text-grape-700'}`}>
                              {reward.active ? '🛍️ Active' : '⏸️ Paused'}
                            </span>
                          </p>
                        </div>
                        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                          <button type="button" className="btn-ghost btn-sm" aria-label={`Edit ${reward.name}`} title="Edit" onClick={() => startEdit(reward)}>
                            ✏️ Edit
                          </button>
                          <button type="button" className="btn-sunny btn-sm" title={reward.active ? 'Pause this reward' : 'Put it back in the shop'} onClick={() => toggle(reward)}>
                            {reward.active ? '⏸️ Pause' : '▶️ Activate'}
                          </button>
                          <button
                            type="button"
                            className="btn-ghost btn-sm text-rose-500"
                            aria-label={`Delete ${reward.name}`}
                            title="Delete"
                            onClick={() => setDeleting(reward)}
                          >
                            🗑️
                          </button>
                        </div>
                      </li>
                    ),
                  )}
                </ul>
              </div>
            )}
            <Pager page={shop.page} pageCount={shop.pageCount} onPageChange={setShopPage} />
          </>
        )}
      </Segment>

      <Segment id="rewards-add" title="➕ Add a new reward" flashing={flashing === 'rewards-add'}>
        <form className="space-y-4" onSubmit={handleCreate} aria-label="New reward">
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
      </Segment>

      <Segment id="rewards-requests" title="🙋 Kids' reward requests" count={redemptions.length} flashing={flashing === 'rewards-requests'}>
        <p className="mb-3 text-grape-700">When a kid asks for a reward, hand it over here and tap Fulfill.</p>
        <div className="mb-3 flex flex-wrap gap-3">
          <FilterSelect label="Kid" value={kidFilter} options={kidOptions} onChange={changeKidFilter} />
          <FilterSelect label="Status" value={requestStatus} options={REQUEST_STATUSES} onChange={changeRequestStatus} />
          <SortSelect label="Order" value={requestSort} options={REQUEST_SORTS} onChange={setRequestSort} />
        </div>
        <div className={SCROLL_WINDOW}>
          <RedemptionList
            redemptions={requests.items}
            emptyText={redemptions.length === 0 ? 'Nobody has asked for a reward yet. When a kid spends stars, their request lands here.' : 'No requests match these filters.'}
            onFulfill={onFulfill}
          />
        </div>
        <Pager page={requests.page} pageCount={requests.pageCount} onPageChange={setRequestPage} />
      </Segment>

      <Segment id="rewards-ideas" title="💡 Ideas from kids" count={suggestions.length} flashing={flashing === 'rewards-ideas'}>
        {suggestions.length === 0 ? (
          <p className="rounded-2xl bg-grape-50 px-4 py-3 text-grape-700">No ideas from kids right now. When a kid suggests a treat, it shows up here.</p>
        ) : (
          <>
            <div className={SCROLL_WINDOW}>
              <RewardIdeaInbox suggestions={ideaList.items} onDecide={onDecideIdea} />
            </div>
            <Pager page={ideaList.page} pageCount={ideaList.pageCount} onPageChange={setIdeaPage} />
          </>
        )}
      </Segment>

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
