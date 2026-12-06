import { useState } from 'react'
import type { MoneyStatus, MoneyTransaction } from '../types'
import { formatMoney } from '../lib/currency'
import { formatDate } from '../lib/tasks'
import { FilterSelect, Pager, pageItems, SCROLL_WINDOW } from './ListTools'
import Modal from './Modal'
import TransactionForm, { type TransactionValue } from './TransactionForm'

const ROWS_PER_PAGE = 10

type StatusFilter = MoneyStatus | 'all'

const FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'pending', label: '⏳ Waiting' },
  { value: 'confirmed', label: '✅ Confirmed' },
  { value: 'declined', label: '❌ Declined' },
]

const STATUS: Record<MoneyStatus, { label: string; className: string }> = {
  pending: { label: '⏳ Waiting for a grown-up', className: 'bg-sunny-100 text-grape-900' },
  confirmed: { label: '✅ Confirmed', className: 'bg-leaf-100 text-leaf-600' },
  declined: { label: '❌ Declined', className: 'bg-rose-100 text-rose-600' },
}

interface CashFlowTabProps {
  viewer: 'parent' | 'kid'
  kidName: string
  currency: string
  transactions: MoneyTransaction[]
  /** Saves a new entry. Resolves true when it worked, so the form can close. */
  onAdd: (value: TransactionValue) => Promise<boolean>
  onDecide: (transaction: MoneyTransaction, approve: boolean) => void
}

/** The add button and the permanent log of who owes whom. Parents decide the entries a kid added. */
export default function CashFlowTab({ viewer, kidName, currency, transactions, onAdd, onDecide }: CashFlowTabProps) {
  const [adding, setAdding] = useState(false)
  const [filter, setFilter] = useState<StatusFilter>('all')
  const [page, setPage] = useState(1)

  const shown = transactions.filter((transaction) => filter === 'all' || transaction.status === filter)
  const current = pageItems(shown, page, ROWS_PER_PAGE)

  const add = async (value: TransactionValue) => {
    if (await onAdd(value)) setAdding(false)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" className="btn-pink" onClick={() => setAdding(true)}>
          ➕ Add entry
        </button>
        <FilterSelect
          label="Show"
          value={filter}
          options={FILTERS}
          onChange={(next) => {
            setFilter(next)
            setPage(1)
          }}
        />
      </div>

      {shown.length === 0 ? (
        <p className="rounded-2xl bg-grape-50 px-4 py-3 text-grape-700">{transactions.length === 0 ? 'No money entries yet.' : 'Nothing here. Try another filter.'}</p>
      ) : (
        <ul aria-label="Cash flow log" className={`space-y-2 ${SCROLL_WINDOW}`}>
          {current.items.map((transaction) => {
            const credit = transaction.amount > 0
            const status = STATUS[transaction.status]
            const automatic = transaction.created_by_role === 'system'
            return (
              <li key={transaction.id} className="flex flex-wrap items-center gap-3 rounded-2xl bg-white px-4 py-3 shadow-chunky">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="break-words font-bold text-grape-900">
                    {automatic && (
                      <span aria-hidden="true" className="mr-1">
                        🪙
                      </span>
                    )}
                    {transaction.reason}
                  </p>
                  <p className="text-sm text-grape-700">
                    {formatDate(transaction.created_at)} · {automatic ? 'Added automatically' : `Added by ${transaction.created_by_name ?? 'someone'}`}
                    {transaction.decided_by_name && ` · Decided by ${transaction.decided_by_name}`}
                  </p>
                </div>
                <span className={`text-lg font-bold ${credit ? 'text-leaf-600' : 'text-rose-600'}`}>
                  {credit && '+'}
                  {formatMoney(transaction.amount, currency)}
                </span>
                <span className={`chip ${status.className}`}>{status.label}</span>
                {viewer === 'parent' && transaction.status === 'pending' && (
                  <div className="flex w-full gap-2 sm:w-auto">
                    <button type="button" className="btn-success btn-sm flex-1" onClick={() => onDecide(transaction, true)}>
                      ✅ Confirm
                    </button>
                    <button type="button" className="btn-ghost btn-sm flex-1" onClick={() => onDecide(transaction, false)}>
                      ✖️ Decline
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
      <Pager page={current.page} pageCount={current.pageCount} onPageChange={setPage} />
      <p className="text-center text-sm font-semibold text-grape-700">This log is kept forever.</p>

      {adding && (
        <Modal title="New money entry" subtitle={viewer === 'parent' ? kidName : 'Cash flow'} onClose={() => setAdding(false)}>
          <TransactionForm viewer={viewer} kidName={kidName} currency={currency} onSubmit={add} onCancel={() => setAdding(false)} />
        </Modal>
      )}
    </div>
  )
}
