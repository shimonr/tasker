import type { ParentSummary as ParentSummaryData, ParentSummaryKid, SummaryAllowance, SummaryInvestment } from '../types'
import { formatMoney } from '../lib/currency'
import { dayLabel, formatDate } from '../lib/tasks'
import Avatar from './Avatar'
import SummaryTable, { Cell, MessageRow, RowHead, amountTone } from './SummaryTable'

const sum = (kids: ParentSummaryKid[], pick: (kid: ParentSummaryKid) => number) => kids.reduce((total, kid) => total + pick(kid), 0)

const INVESTMENT_STATUS = { upcoming: 'Upcoming', running: 'Running', matured: 'Matured' }

/** A calendar day (yyyy-mm-dd) without shifting it into the viewer's timezone. */
const investmentDay = (date: string) => dayLabel(date, { month: 'short', day: 'numeric', year: 'numeric' })

const coinsText = ({ target, period, coins }: SummaryAllowance) => (target === null ? 'no target' : `${coins}/${target}${period ? ` per ${period}` : ''}`)

function allowanceText({ amount, earned, period }: SummaryAllowance, currency: string) {
  if (amount === null && !earned) return '—'
  return (
    <>
      {amount !== null && formatMoney(amount, currency)}
      {earned && <span title={`Earned this ${period ?? 'period'}`}> ✅</span>}
    </>
  )
}

const balanceTitle = (balance: number) => (balance > 0 ? 'Owed to the kid' : balance < 0 ? 'The kid owes' : 'All square')

function KidsAtAGlance({ kids }: { kids: ParentSummaryKid[] }) {
  const currencies = new Set(kids.map((kid) => kid.currency))
  const single = kids.length > 1 && currencies.size === 1
  return (
    <SummaryTable
      title="👧🧒 Kids at a glance"
      head={['Kid', '⭐ Balance', 'Earned', 'Spent', '🔥 Streak', '🏅 Badges', '🪙 Coins', '💵 Allowance', '💰 Money balance', '📈 Investments worth today']}
      foot={
        kids.length > 1 && (
          <tr>
            <RowHead>Total</RowHead>
            <Cell>{sum(kids, (kid) => kid.stars_balance)}</Cell>
            <Cell>{sum(kids, (kid) => kid.stars_earned)}</Cell>
            <Cell>{sum(kids, (kid) => kid.stars_spent)}</Cell>
            <Cell>—</Cell>
            <Cell>{sum(kids, (kid) => kid.badges_earned)}</Cell>
            <Cell>—</Cell>
            <Cell>—</Cell>
            <Cell>{single ? formatMoney(sum(kids, (kid) => kid.money_balance), kids[0].currency) : '—'}</Cell>
            <Cell>{single ? formatMoney(sum(kids, (kid) => kid.investments_current_value), kids[0].currency) : '—'}</Cell>
          </tr>
        )
      }
    >
      {kids.length === 0 && <MessageRow columns={10}>No kids in the family yet.</MessageRow>}
      {kids.map((kid) => (
        <tr key={kid.child_id}>
          <RowHead>
            <span className="flex items-center gap-2">
              <Avatar user={{ id: kid.child_id, avatar: kid.avatar, avatar_photo: null, color: null }} className="h-6 w-6 text-base" />
              {kid.name}
            </span>
          </RowHead>
          <Cell>{kid.stars_balance}</Cell>
          <Cell>{kid.stars_earned}</Cell>
          <Cell>{kid.stars_spent}</Cell>
          <Cell>{kid.streak_days}</Cell>
          <Cell>{kid.badges_earned}</Cell>
          <Cell>{coinsText(kid.allowance)}</Cell>
          <Cell>{allowanceText(kid.allowance, kid.currency)}</Cell>
          <Cell tone={amountTone(kid.money_balance)} title={balanceTitle(kid.money_balance)}>
            {formatMoney(kid.money_balance, kid.currency)}
          </Cell>
          <Cell>{formatMoney(kid.investments_current_value, kid.currency)}</Cell>
        </tr>
      ))}
    </SummaryTable>
  )
}

function MissionsByKid({ kids }: { kids: ParentSummaryKid[] }) {
  const columns = ['todo', 'working', 'waiting', 'done', 'overdue', 'due_today'] as const
  return (
    <SummaryTable
      title="🎯 Missions by kid"
      head={['Kid', 'To do', 'Working', 'Waiting for OK', 'Done', 'Overdue', 'Due today']}
      foot={
        kids.length > 1 && (
          <tr>
            <RowHead>Total</RowHead>
            {columns.map((column) => {
              const total = sum(kids, (kid) => kid.missions[column])
              return <Cell key={column} tone={column === 'overdue' && total > 0 ? 'bad' : undefined}>{total}</Cell>
            })}
          </tr>
        )
      }
    >
      {kids.length === 0 && <MessageRow columns={7}>No kids in the family yet.</MessageRow>}
      {kids.map((kid) => (
        <tr key={kid.child_id}>
          <RowHead>{kid.name}</RowHead>
          {columns.map((column) => (
            <Cell key={column} tone={column === 'overdue' && kid.missions.overdue > 0 ? 'bad' : undefined}>
              {kid.missions[column]}
            </Cell>
          ))}
        </tr>
      ))}
    </SummaryTable>
  )
}

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

function Attention({ summary }: { summary: ParentSummaryData }) {
  const { approvals, reward_requests: rewards, money_requests: money, mission_ideas: missionIdeas, reward_ideas: rewardIdeas } = summary.attention
  const currencyOf = (name: string) => summary.kids.find((kid) => kid.name === name)?.currency ?? summary.kids[0]?.currency ?? 'HUF'
  const empty = approvals.length + rewards.length + money.length + missionIdeas + rewardIdeas === 0
  const ideas = missionIdeas + rewardIdeas > 0
  return (
    <SummaryTable
      title="⏳ Needs your attention"
      head={['What', 'Kid', 'Details', 'Amount', 'Date']}
      foot={
        ideas && (
          <tr>
            <RowHead colSpan={5}>
              💡 Ideas to look at: {plural(missionIdeas, 'mission idea')}, {plural(rewardIdeas, 'reward idea')}
            </RowHead>
          </tr>
        )
      }
    >
      {empty && <MessageRow columns={5}>Nothing waiting. 🎉</MessageRow>}
      {approvals.map((item) => (
        <tr key={`a${item.task_id}-${item.child_name}`}>
          <RowHead>✅ Approval</RowHead>
          <Cell>{item.child_name}</Cell>
          <Cell wrap>{item.mission_title}</Cell>
          <Cell>—</Cell>
          <Cell>—</Cell>
        </tr>
      ))}
      {rewards.map((item, index) => (
        <tr key={`r${index}`}>
          <RowHead>🎁 Reward</RowHead>
          <Cell>{item.child_name}</Cell>
          <Cell wrap>{item.reward_name}</Cell>
          <Cell>—</Cell>
          <Cell>{formatDate(item.created_at)}</Cell>
        </tr>
      ))}
      {money.map((item, index) => (
        <tr key={`m${index}`}>
          <RowHead>💸 Money</RowHead>
          <Cell>{item.child_name}</Cell>
          <Cell wrap>{item.reason}</Cell>
          <Cell tone={amountTone(item.amount)}>{formatMoney(item.amount, currencyOf(item.child_name))}</Cell>
          <Cell>{formatDate(item.created_at)}</Cell>
        </tr>
      ))}
    </SummaryTable>
  )
}

function LastWeek({ rows }: { rows: ParentSummaryData['completed_last_7_days'] }) {
  return (
    <SummaryTable
      title="📅 Last 7 days"
      head={['Kid', 'Missions done']}
      foot={
        rows.length > 1 && (
          <tr>
            <RowHead>Total</RowHead>
            <Cell>{rows.reduce((total, row) => total + row.count, 0)}</Cell>
          </tr>
        )
      }
    >
      {rows.length === 0 && <MessageRow columns={2}>No missions done yet.</MessageRow>}
      {rows.map((row, index) => (
        <tr key={index}>
          <RowHead>{row.child_name}</RowHead>
          <Cell>{row.count}</Cell>
        </tr>
      ))}
    </SummaryTable>
  )
}

export function investmentCells(investment: SummaryInvestment) {
  const { currency } = investment
  return (
    <>
      <Cell>{formatMoney(investment.principal, currency)}</Cell>
      <Cell>{investmentDay(investment.start_date)}</Cell>
      <Cell>{investmentDay(investment.end_date)}</Cell>
      <Cell>{investment.annual_rate}%</Cell>
      <Cell>{formatMoney(investment.earned, currency)}</Cell>
      <Cell>{formatMoney(investment.current_value, currency)}</Cell>
      <Cell>{formatMoney(investment.final_value, currency)}</Cell>
      <Cell>{INVESTMENT_STATUS[investment.status]}</Cell>
    </>
  )
}

export const INVESTMENT_HEAD = ['Sum', 'Start', 'End', 'Rate / year', 'Earned so far', 'Worth today', 'At the end', 'Status']

/** The parent's one-pager: kids, missions, what waits for them, the last week and the investments. */
export default function ParentSummaryTables({ summary }: { summary: ParentSummaryData }) {
  return (
    <>
      <KidsAtAGlance kids={summary.kids} />
      <MissionsByKid kids={summary.kids} />
      <Attention summary={summary} />
      <LastWeek rows={summary.completed_last_7_days} />
      {summary.investments.length > 0 && (
        <SummaryTable title="📈 Investments" head={['Child', 'Name', ...INVESTMENT_HEAD]}>
          {summary.investments.map((investment, index) => (
            <tr key={index}>
              <RowHead>{investment.child_name}</RowHead>
              <Cell wrap>{investment.name}</Cell>
              {investmentCells(investment)}
            </tr>
          ))}
        </SummaryTable>
      )}
    </>
  )
}
