import { useCallback, useEffect, useRef, useState } from 'react'
import {
  addChildMoneyTransaction,
  addMoneyTransaction,
  createInvestment,
  decideMoneyTransaction,
  deleteInvestment,
  fetchChildInvestments,
  fetchChildMoney,
  fetchKidInvestments,
  fetchKidMoney,
  setKidCurrency,
  updateInvestment,
  type ApiError,
} from '../api'
import type { Investment, InvestmentInput, InvestmentsView, MoneyTransaction, MoneyView, User } from '../types'
import { CURRENCIES, formatMoney } from '../lib/currency'
import { userName } from '../lib/tasks'
import Avatar from './Avatar'
import CashFlowTab from './CashFlowTab'
import CollapsibleSection from './CollapsibleSection'
import InvestmentsTab from './InvestmentsTab'
import type { TransactionValue } from './TransactionForm'
import { useToast } from './Toast'

type Tab = 'cash' | 'investments'

const TAB_KEY = 'money-tab'

const TABS: { value: Tab; label: string }[] = [
  { value: 'cash', label: '💸 Cash flow' },
  { value: 'investments', label: '📈 Investments' },
]

interface MoneySectionProps {
  id: string
  viewer: 'parent' | 'kid'
  /** Parent view: the family's kids. */
  kids?: User[]
  /** The dashboard raises this when it reloads: the section loads its data again. */
  version?: number
  defaultOpen?: boolean
  /** A new value opens the section. */
  reveal?: number
}

/** What was loaded, and for which kid (a kid id of 0 is the signed-in kid). */
interface Loaded {
  kidId: number
  money: MoneyView
  investments: InvestmentsView
}

/** The sentence under the balance. */
function balanceSentence(viewer: 'parent' | 'kid', name: string, balance: number, currency: string) {
  const amount = formatMoney(Math.abs(balance), currency)
  if (balance === 0) return viewer === 'parent' ? 'All square! 🤝' : 'All square 🤝'
  if (viewer === 'parent') return balance > 0 ? `Parents owe ${name} ${amount}` : `${name} owes the parents ${amount}`
  return balance > 0 ? `You are owed ${amount}` : `You owe ${amount}`
}

/** A kid's cash flow (who owes whom) and investments. Parents choose a kid and change things; a kid sees their own and can add pending entries. */
export default function MoneySection({ id, viewer, kids = [], version = 0, defaultOpen, reveal }: MoneySectionProps) {
  const parent = viewer === 'parent'
  const [kidId, setKidId] = useState<number | null>(null)
  const kid = parent ? (kids.find((candidate) => candidate.id === kidId) ?? kids[0]) : undefined
  const subject = kid?.id ?? 0
  const name = kid ? userName(kid) : 'You'
  const [tab, setTab] = useState<Tab>(() => (localStorage.getItem(TAB_KEY) === 'investments' ? 'investments' : 'cash'))
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState(false)
  const wanted = useRef(subject)
  const { toast, notify, attempt } = useToast()
  const hasKid = !parent || kid !== undefined

  const load = useCallback(async () => {
    wanted.current = subject
    setFailed(false)
    try {
      const [money, investments] = await Promise.all(
        parent ? [fetchKidMoney(subject), fetchKidInvestments(subject)] : [fetchChildMoney(), fetchChildInvestments()],
      )
      if (wanted.current !== subject) return
      setLoaded({ kidId: subject, money: money as MoneyView, investments: investments as InvestmentsView })
    } catch (error) {
      if (wanted.current !== subject) return
      setFailed(true)
      notify((error as Error).message, 'error')
    }
  }, [parent, subject, notify])

  useEffect(() => {
    if (hasKid) void load()
  }, [hasKid, load, version])

  const chooseTab = (next: Tab) => {
    setTab(next)
    localStorage.setItem(TAB_KEY, next)
  }

  /** Runs an action, then loads again so the log and the totals are right. */
  const act = (action: () => Promise<unknown>, success: string) =>
    attempt(async () => {
      await action()
      await load()
    }, success)

  const addEntry = ({ direction, amount, reason }: TransactionValue) =>
    parent
      ? act(() => addMoneyTransaction(subject, { amount: direction === 'claim' ? amount : -amount, reason }), 'Entry saved 💸')
      : act(() => addChildMoneyTransaction({ direction, amount, reason }), 'Sent! A grown-up will confirm it 📬')

  const decide = async (transaction: MoneyTransaction, approve: boolean) => {
    try {
      await decideMoneyTransaction(transaction.id, approve)
      notify(approve ? 'Confirmed! ✅' : 'Declined')
    } catch (error) {
      notify((error as ApiError).status === 409 ? 'Someone already handled this.' : (error as Error).message, 'error')
    }
    await load()
  }

  const saveInvestment = (input: InvestmentInput, editing: Investment | null) =>
    editing
      ? act(() => updateInvestment(editing.id, input), 'Investment updated 📈')
      : act(() => createInvestment(subject, input), 'Investment added 🌱')

  const removeInvestment = (investment: Investment) => act(() => deleteInvestment(investment.id), 'Investment deleted')

  const changeCurrency = (currency: string) => act(() => setKidCurrency(subject, currency), 'Currency changed 💱')

  const data = loaded?.kidId === subject ? loaded : null

  return (
    <CollapsibleSection id={id} title={parent ? '💰 Money' : '💰 My money'} className="card mb-6 scroll-mt-24 border-sunny-200" defaultOpen={defaultOpen} reveal={reveal}>
      {toast}
      {!hasKid ? (
        <p className="rounded-2xl bg-grape-50 px-4 py-3 text-grape-700">Add a kid to start tracking money.</p>
      ) : (
        <div className="space-y-4">
          {parent && kids.length > 1 && (
            <div role="group" aria-label="Whose money" className="flex flex-wrap gap-2">
              {kids.map((candidate) => (
                <button
                  key={candidate.id}
                  type="button"
                  aria-pressed={candidate.id === kid!.id}
                  onClick={() => setKidId(candidate.id)}
                  className={`${candidate.id === kid!.id ? 'btn-primary' : 'btn-ghost'} btn-sm`}
                >
                  <Avatar user={candidate} className="h-6 w-6 text-base" />
                  {userName(candidate)}
                </button>
              ))}
            </div>
          )}

          {data ? (
            <>
              <div className="rounded-3xl bg-sunny-50 px-4 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold uppercase tracking-wide text-grape-700">{parent ? `${name}'s balance` : 'My balance'}</p>
                    <p
                      aria-label="Balance"
                      className={`text-4xl font-bold ${data.money.balance > 0 ? 'text-leaf-600' : data.money.balance < 0 ? 'text-rose-600' : 'text-grape-900'}`}
                    >
                      {formatMoney(data.money.balance, data.money.currency)}
                    </p>
                    <p className="mt-1 font-semibold text-grape-900">{balanceSentence(viewer, name, data.money.balance, data.money.currency)}</p>
                  </div>
                  {parent && (
                    <div>
                      <label className="label" htmlFor={`${id}-currency`}>
                        Currency
                      </label>
                      <select
                        id={`${id}-currency`}
                        className="input w-auto py-1.5 text-sm"
                        value={data.money.currency}
                        onChange={(e) => changeCurrency(e.target.value)}
                      >
                        {CURRENCIES.map((currency) => (
                          <option key={currency.code} value={currency.code}>
                            {currency.label}
                          </option>
                        ))}
                      </select>
                      <p className="mt-1 max-w-[16rem] text-xs text-grape-700">Changing the currency only changes the label.</p>
                    </div>
                  )}
                </div>
              </div>

              <div role="tablist" aria-label="Money" className="grid grid-cols-2 gap-2">
                {TABS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="tab"
                    id={`${id}-tab-${option.value}`}
                    aria-selected={tab === option.value}
                    aria-controls={`${id}-panel`}
                    onClick={() => chooseTab(option.value)}
                    className={tab === option.value ? 'btn-primary' : 'btn-ghost'}
                  >
                    {option.label}
                  </button>
                ))}
              </div>

              <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${tab}`}>
                {tab === 'cash' ? (
                  <CashFlowTab
                    key={subject}
                    viewer={viewer}
                    kidName={name}
                    currency={data.money.currency}
                    transactions={data.money.transactions}
                    onAdd={addEntry}
                    onDecide={decide}
                  />
                ) : (
                  <InvestmentsTab key={subject} viewer={viewer} view={data.investments} onSave={saveInvestment} onDelete={removeInvestment} />
                )}
              </div>
            </>
          ) : failed ? (
            <div className="rounded-2xl bg-rose-50 px-4 py-3 text-grape-900">
              <p className="font-semibold">🙈 The money could not load right now.</p>
              <button type="button" className="btn-ghost btn-sm mt-2" onClick={() => void load()}>
                🔄 Try again
              </button>
            </div>
          ) : (
            <p className="text-grape-700">Counting the coins… 🪙</p>
          )}
        </div>
      )}
    </CollapsibleSection>
  )
}
