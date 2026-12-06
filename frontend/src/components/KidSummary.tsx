import type { ChildSummary } from '../types'
import { formatMoney } from '../lib/currency'
import { formatDate } from '../lib/tasks'
import { INVESTMENT_HEAD, investmentCells } from './ParentSummary'
import SummaryTable, { Cell, MessageRow, RowHead, amountTone } from './SummaryTable'

const KIND = { one_time: 'One time', repeating: 'Repeating', turns: 'Turns' }
const OPEN_STATUS = { todo: 'To do', working: 'Working', waiting: 'Waiting for OK', overdue: 'Overdue' }
const MONEY_STATUS = { pending: '⏳ Waiting for OK', confirmed: 'Confirmed', declined: 'Declined' }

/** How many open missions the table lists. The API sends up to 50. */
export const OPEN_SHOWN = 15
const API_LIMIT = 50

function balanceSentence(balance: number, amount: string) {
  if (balance > 0) return `The grown-ups owe you ${amount}.`
  if (balance < 0) return `You owe the grown-ups ${amount}.`
  return 'All square. Nobody owes anything.'
}

function Stars({ stars }: { stars: ChildSummary['stars'] }) {
  const facts: [string, string | number][] = [
    ['⭐ Balance', stars.balance],
    ['Earned', stars.earned],
    ['Spent', stars.spent],
    ['🔥 Streak (days)', stars.streak_days],
    ['🏅 Badges', `${stars.badges_earned} of ${stars.badges_total}`],
  ]
  return (
    <SummaryTable title="⭐ My stars" head={['Stars', 'Now']}>
      {facts.map(([label, value]) => (
        <tr key={label}>
          <RowHead>{label}</RowHead>
          <Cell>{value}</Cell>
        </tr>
      ))}
    </SummaryTable>
  )
}

function Missions({ missions }: { missions: ChildSummary['missions'] }) {
  const { counts, open } = missions
  const shown = open.slice(0, OPEN_SHOWN)
  const more = open.length - shown.length
  return (
    <>
      <SummaryTable title="📋 My missions" head={['Missions', 'To do', 'Working', 'Waiting for OK', 'Done', 'Overdue', 'Due today']}>
        <tr>
          <RowHead>Count</RowHead>
          <Cell>{counts.todo}</Cell>
          <Cell>{counts.working}</Cell>
          <Cell>{counts.waiting}</Cell>
          <Cell>{counts.done}</Cell>
          <Cell tone={counts.overdue > 0 ? 'bad' : undefined}>{counts.overdue}</Cell>
          <Cell>{counts.due_today}</Cell>
        </tr>
      </SummaryTable>
      <SummaryTable
        title="📋 Open missions"
        head={['Mission', 'Kind', 'Due', 'Status']}
        foot={more > 0 && <MessageRow columns={4}>and {open.length >= API_LIMIT ? `${more}+` : more} more</MessageRow>}
      >
        {open.length === 0 && <MessageRow columns={4}>No open missions. 🎉</MessageRow>}
        {shown.map((mission) => (
          <tr key={mission.task_id}>
            <RowHead>{mission.title}</RowHead>
            <Cell>{KIND[mission.kind]}</Cell>
            <Cell tone={mission.status === 'overdue' ? 'bad' : undefined}>{mission.due_date ? formatDate(mission.due_date) : '—'}</Cell>
            <Cell tone={mission.status === 'overdue' ? 'bad' : undefined}>{OPEN_STATUS[mission.status]}</Cell>
          </tr>
        ))}
      </SummaryTable>
    </>
  )
}

function Coins({ allowance, currency }: { allowance: ChildSummary['allowance']; currency: string }) {
  const { target, period, coins, earned, amount } = allowance
  const status = earned ? '✅ Earned!' : target === null ? '—' : `${Math.max(target - coins, 0)} to go`
  const facts: [string, string | number][] = [
    ['🪙 Coins', coins],
    ['Target', target ?? 'no target'],
    ['Period', period ?? '—'],
    ['💵 Allowance', amount === null ? '—' : formatMoney(amount, currency)],
    ['Allowance status', status],
  ]
  return (
    <SummaryTable title="🪙 Gold coins" head={['Coins', 'Now']}>
      {facts.map(([label, value]) => (
        <tr key={label}>
          <RowHead>{label}</RowHead>
          <Cell>{value}</Cell>
        </tr>
      ))}
    </SummaryTable>
  )
}

function Money({ money, currency }: { money: ChildSummary['money']; currency: string }) {
  const amount = formatMoney(Math.abs(money.balance), currency)
  return (
    <>
      <SummaryTable title="💰 My money" head={['Money', 'Now']}>
        <tr>
          <RowHead>Balance</RowHead>
          <Cell tone={amountTone(money.balance)}>{formatMoney(money.balance, currency)}</Cell>
        </tr>
        <tr>
          <RowHead>What it means</RowHead>
          <Cell>{balanceSentence(money.balance, amount)}</Cell>
        </tr>
        <tr>
          <RowHead>Waiting for OK</RowHead>
          <Cell>{money.pending_count}</Cell>
        </tr>
      </SummaryTable>
      <SummaryTable title="💰 Recent money entries" head={['Date', 'What', 'Amount', 'Status']}>
        {money.recent.length === 0 && <MessageRow columns={4}>No entries yet.</MessageRow>}
        {money.recent.map((entry) => (
          <tr key={entry.id}>
            <RowHead>{formatDate(entry.created_at)}</RowHead>
            <Cell wrap>{entry.reason}</Cell>
            <Cell tone={amountTone(entry.amount)}>{formatMoney(entry.amount, currency)}</Cell>
            <Cell>{MONEY_STATUS[entry.status]}</Cell>
          </tr>
        ))}
      </SummaryTable>
    </>
  )
}

/** The kid's one-pager: stars, missions, coins, money, investments and rewards. */
export default function KidSummaryTables({ summary }: { summary: ChildSummary }) {
  return (
    <>
      <Stars stars={summary.stars} />
      <Missions missions={summary.missions} />
      <Coins allowance={summary.allowance} currency={summary.currency} />
      <Money money={summary.money} currency={summary.currency} />
      {summary.investments.length > 0 && (
        <SummaryTable title="📈 My investments" head={['Name', ...INVESTMENT_HEAD]}>
          {summary.investments.map((investment, index) => (
            <tr key={index}>
              <RowHead>{investment.name}</RowHead>
              {investmentCells(investment)}
            </tr>
          ))}
        </SummaryTable>
      )}
      <SummaryTable
        title="🎁 Rewards"
        head={['Reward', 'Asked on']}
        foot={
          <tr>
            <RowHead>Redeemed so far</RowHead>
            <Cell>{summary.rewards.redeemed_count}</Cell>
          </tr>
        }
      >
        {summary.rewards.waiting.length === 0 && <MessageRow columns={2}>No requests waiting.</MessageRow>}
        {summary.rewards.waiting.map((request, index) => (
          <tr key={index}>
            <RowHead>{request.reward_name}</RowHead>
            <Cell>{formatDate(request.created_at)}</Cell>
          </tr>
        ))}
      </SummaryTable>
    </>
  )
}
