import { useState } from 'react'
import type { Investment, InvestmentInput, InvestmentStatus, InvestmentsView } from '../types'
import { formatMoney } from '../lib/currency'
import { dayLabel } from '../lib/tasks'
import InvestmentForm from './InvestmentForm'
import Modal from './Modal'

const STATUS: Record<InvestmentStatus, { label: string; className: string }> = {
  upcoming: { label: '🕒 Upcoming', className: 'bg-ocean-100 text-ocean-600' },
  running: { label: '🌱 Running', className: 'bg-leaf-100 text-leaf-600' },
  matured: { label: '🎉 Matured', className: 'bg-sunny-100 text-grape-900' },
}

const day = (date: string) => dayLabel(date, { month: 'short', day: 'numeric', year: 'numeric' })

interface InvestmentsTabProps {
  viewer: 'parent' | 'kid'
  view: InvestmentsView
  /** Saves a new investment, or the changes to `editing`. Resolves true when it worked, so the form can close. */
  onSave: (input: InvestmentInput, editing: Investment | null) => Promise<boolean>
  onDelete: (investment: Investment) => Promise<boolean>
}

/** Investments as cards on phones and a table on wide screens, with a totals row. Only parents can add, change or delete. */
export default function InvestmentsTab({ viewer, view, onSave, onDelete }: InvestmentsTabProps) {
  /** `null` is the form for a new investment, an investment is the form for changing it. */
  const [form, setForm] = useState<Investment | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<Investment | null>(null)
  const parent = viewer === 'parent'
  const { currency, items, totals } = view
  const money = (amount: number) => formatMoney(amount, currency)

  const save = async (input: InvestmentInput) => {
    if (await onSave(input, form ?? null)) setForm(undefined)
  }

  const remove = async (investment: Investment) => {
    if (await onDelete(investment)) setDeleting(null)
  }

  const actions = (investment: Investment) => (
    <div className="flex gap-2">
      <button type="button" className="btn-ghost btn-sm" title={`Edit ${investment.name}`} aria-label={`Edit ${investment.name}`} onClick={() => setForm(investment)}>
        ✏️
      </button>
      <button
        type="button"
        className="btn-ghost btn-sm"
        title={`Delete ${investment.name}`}
        aria-label={`Delete ${investment.name}`}
        onClick={() => setDeleting(investment)}
      >
        🗑️
      </button>
    </div>
  )

  return (
    <div className="space-y-4">
      {parent && (
        <button type="button" className="btn-pink" onClick={() => setForm(null)}>
          ➕ Add investment
        </button>
      )}

      {items.length === 0 ? (
        <div className="rounded-2xl bg-grape-50 px-4 py-3 text-grape-700">
          <p className="font-bold">No investments yet.</p>
          {parent && <p>Add one to start growing money 🌱</p>}
        </div>
      ) : (
        <>
          <ul aria-label="Investment cards" className="space-y-3 md:hidden">
            {items.map((investment) => (
              <li key={investment.id} className="space-y-3 rounded-2xl bg-white px-4 py-3 shadow-chunky">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="break-words text-lg font-bold text-grape-900">{investment.name}</h4>
                    <p className="text-sm text-grape-700">
                      {day(investment.start_date)} → {day(investment.end_date)}
                    </p>
                  </div>
                  <span className={`chip shrink-0 ${STATUS[investment.status].className}`}>{STATUS[investment.status].label}</span>
                </div>
                <dl className="grid grid-cols-2 gap-2 text-sm">
                  <Figure label="Sum" value={money(investment.principal)} />
                  <Figure label="Yearly interest" value={`${investment.annual_rate}%`} />
                  <Figure label="Earned so far" value={money(investment.earned)} />
                  <Figure label="Worth today" value={money(investment.current_value)} />
                  <Figure label="At the end" value={money(investment.final_value)} />
                </dl>
                {parent && actions(investment)}
              </li>
            ))}
            <li className="rounded-2xl bg-grape-50 px-4 py-3">
              <h4 className="font-bold text-grape-900">Total</h4>
              <dl className="mt-1 grid grid-cols-2 gap-2 text-sm">
                <Figure label="Sum" value={money(totals.principal)} />
                <Figure label="Worth today" value={money(totals.current_value)} />
                <Figure label="At the end" value={money(totals.final_value)} />
              </dl>
            </li>
          </ul>

          <div className="hidden overflow-x-auto md:block">
            <table aria-label="Investments" className="w-full text-left">
              <thead>
                <tr className="border-b-2 border-grape-100 text-sm text-grape-700">
                  <th className="px-2 py-2">Name</th>
                  <th className="px-2 py-2">Sum</th>
                  <th className="px-2 py-2">Dates</th>
                  <th className="px-2 py-2">Yearly interest</th>
                  <th className="px-2 py-2">Status</th>
                  <th className="px-2 py-2">Earned so far</th>
                  <th className="px-2 py-2">Worth today</th>
                  <th className="px-2 py-2">At the end</th>
                  {parent && (
                    <th className="px-2 py-2">
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {items.map((investment) => (
                  <tr key={investment.id} className="border-b border-grape-50">
                    <th scope="row" className="px-2 py-2 font-bold text-grape-900">
                      {investment.name}
                    </th>
                    <td className="px-2 py-2">{money(investment.principal)}</td>
                    <td className="px-2 py-2 text-sm">
                      {day(investment.start_date)} → {day(investment.end_date)}
                    </td>
                    <td className="px-2 py-2">{investment.annual_rate}%</td>
                    <td className="px-2 py-2">
                      <span className={`chip ${STATUS[investment.status].className}`}>{STATUS[investment.status].label}</span>
                    </td>
                    <td className="px-2 py-2">{money(investment.earned)}</td>
                    <td className="px-2 py-2">{money(investment.current_value)}</td>
                    <td className="px-2 py-2">{money(investment.final_value)}</td>
                    {parent && <td className="px-2 py-2">{actions(investment)}</td>}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-grape-50 font-bold text-grape-900">
                  <th scope="row" className="px-2 py-2">
                    Total
                  </th>
                  <td className="px-2 py-2">{money(totals.principal)}</td>
                  <td colSpan={3} />
                  <td className="px-2 py-2">
                    {money(totals.current_value - totals.principal)}
                  </td>
                  <td className="px-2 py-2">{money(totals.current_value)}</td>
                  <td className="px-2 py-2">{money(totals.final_value)}</td>
                  {parent && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}

      {form !== undefined && (
        <Modal title={form ? 'Change investment' : 'New investment'} subtitle="Growing money" onClose={() => setForm(undefined)}>
          <InvestmentForm key={form?.id ?? 'new'} editing={form} currency={currency} onSubmit={save} onCancel={() => setForm(undefined)} />
        </Modal>
      )}

      {deleting && (
        <Modal title={`Delete “${deleting.name}”?`} subtitle="Are you sure?" onClose={() => setDeleting(null)}>
          <p className="text-grape-700">This removes the investment for everyone.</p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-end">
            <button type="button" className="btn-ghost" onClick={() => setDeleting(null)}>
              Keep it
            </button>
            <button type="button" className="btn-danger" onClick={() => remove(deleting)}>
              🗑️ Delete
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-grape-50 px-3 py-2">
      <dt className="text-xs font-semibold uppercase tracking-wide text-grape-700">{label}</dt>
      <dd className="font-bold text-grape-900">{value}</dd>
    </div>
  )
}
