import { useState } from 'react'
import { addCoinChange, deleteCoinChange, setAllowanceTarget } from '../api'
import type { Allowance, AllowanceTargetInput, CoinChange, CoinChangeInput, User } from '../types'
import { avatarFor, userName } from '../lib/tasks'
import AllowanceTargetForm from './AllowanceTargetForm'
import CoinChangeForm from './CoinChangeForm'
import CoinChangeList from './CoinChangeList'
import CoinProgress from './CoinProgress'
import CollapsibleSection from './CollapsibleSection'
import Modal from './Modal'

interface AllowanceCardProps {
  kids: User[]
  /** Each kid's allowance for the current period, keyed by kid id. */
  allowances: Record<number, Allowance>
  run: (action: () => Promise<unknown>, success?: string) => Promise<boolean>
  /** Passed to the section: a new value opens it. */
  reveal?: number
  /** Passed to the section: whether it starts open. */
  defaultOpen?: boolean
}

/** Every kid's gold coin progress, plus the parent's tools: set the target and add or undo coin changes. */
export default function AllowanceCard({ kids, allowances, run, reveal, defaultOpen }: AllowanceCardProps) {
  const [targeting, setTargeting] = useState<User | null>(null)
  const [giving, setGiving] = useState<User | null>(null)

  const saveTarget = async (kid: User, input: AllowanceTargetInput) => {
    if (await run(() => setAllowanceTarget(kid.id, input), 'Allowance saved! 🎯')) setTargeting(null)
  }

  const addChange = async (kid: User, change: CoinChangeInput) => {
    if (await run(() => addCoinChange(kid.id, change), 'Coins updated 🪙')) setGiving(null)
  }

  const undo = (change: CoinChange) => run(() => deleteCoinChange(change.id), 'Coin change removed')

  return (
    <CollapsibleSection id="parent-allowance" title="🪙 Allowance" className="card mb-6 border-sunny-200" reveal={reveal} defaultOpen={defaultOpen}>
      <p className="mb-4 text-grape-700">Every star a kid earns is one gold coin. Reach the target before the period resets to earn the allowance.</p>
      {kids.length === 0 ? (
        <p className="rounded-2xl bg-grape-50 px-4 py-3 text-grape-700">🌱 Add a kid and their gold coin allowance shows up here.</p>
      ) : (
        <ul aria-label="Kids' allowances" className="grid gap-4 lg:grid-cols-2">
          {kids.map((kid) => {
            const allowance = allowances[kid.id]
            return (
              <li key={kid.id} className="space-y-4 rounded-3xl border-2 border-sunny-100 bg-sunny-50/60 p-4">
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-2xl"
                    style={{ backgroundColor: kid.color ?? undefined }}
                    aria-hidden="true"
                  >
                    {avatarFor(kid)}
                  </span>
                  <h3 className="min-w-0 flex-1 truncate text-lg text-grape-900">{userName(kid)}</h3>
                </div>
                <CoinProgress allowance={allowance} viewer="parent" />
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-sunny btn-sm" onClick={() => setTargeting(kid)}>
                    🎯 Set target
                  </button>
                  <button type="button" className="btn-success btn-sm" onClick={() => setGiving(kid)}>
                    ➕ Coin change
                  </button>
                </div>
                <div>
                  <h4 className="mb-2 text-sm font-semibold uppercase tracking-wide text-grape-700">Coin changes this period</h4>
                  <CoinChangeList changes={allowance.changes} onDelete={undo} />
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {targeting && (
        <Modal title={`Allowance for ${userName(targeting)}`} subtitle="Set a target" onClose={() => setTargeting(null)}>
          <AllowanceTargetForm
            key={targeting.id}
            allowance={allowances[targeting.id]}
            onSubmit={(input) => saveTarget(targeting, input)}
            onCancel={() => setTargeting(null)}
          />
        </Modal>
      )}

      {giving && (
        <Modal title={`Coin change for ${userName(giving)}`} subtitle="Gold coins" onClose={() => setGiving(null)}>
          <CoinChangeForm onSubmit={(change) => addChange(giving, change)} onCancel={() => setGiving(null)} />
        </Modal>
      )}
    </CollapsibleSection>
  )
}
