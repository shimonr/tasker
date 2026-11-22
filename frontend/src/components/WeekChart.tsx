import { useEffect, useState } from 'react'
import { fetchWeek } from '../api'
import type { WeekView } from '../types'
import { PRIORITY, dayLabel, shiftDate } from '../lib/tasks'
import CollapsibleSection from './CollapsibleSection'
import { StatusPill } from './TaskCard'

interface WeekChartProps {
  /** Bump to reload the current week, e.g. after approvals change the chart. */
  version: number
  /** Tapping a mission in the week opens it in the mission list. */
  onOpenMission: (taskId: number) => void
  /** Passed to the section: whether it starts open. */
  defaultOpen?: boolean
}

const DAY = { weekday: 'short', month: 'short', day: 'numeric' } as const

/** Seven day columns for the week, one row per day when printed. Print CSS prints only this section as a week sheet. */
export default function WeekChart({ version, onOpenMission, defaultOpen }: WeekChartProps) {
  const [week, setWeek] = useState<WeekView | null>(null)
  const [start, setStart] = useState<string | undefined>(undefined)
  const [error, setError] = useState('')

  const missionCount = week ? week.days.reduce((total, day) => total + day.items.length, 0) : 0

  useEffect(() => {
    fetchWeek(start).then(
      (next) => {
        setWeek(next)
        setError('')
      },
      (err: Error) => setError(err.message),
    )
  }, [start, version])

  return (
    <CollapsibleSection id="parent-week" title="📅 Week at a glance" className="card mb-6 border-ocean-200" defaultOpen={defaultOpen}>
      <div id="week-chart">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            {week && (
              <p className="text-sm font-semibold text-grape-700">
                {dayLabel(week.days[0].date, DAY)} – {dayLabel(week.days[6].date, DAY)}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2 print:hidden">
            {week && (
              <>
                <button type="button" className="btn-ghost btn-sm" onClick={() => setStart(shiftDate(week.start, -7))}>
                  ◀ Last week
                </button>
                <button type="button" className="btn-ghost btn-sm" onClick={() => setStart(shiftDate(week.start, 7))}>
                  Next week ▶
                </button>
              </>
            )}
            <button type="button" className="btn-sunny btn-sm" onClick={() => window.print()}>
              🖨️ Print
            </button>
          </div>
        </div>

        {error && (
          <p role="alert" className="rounded-2xl bg-rose-50 px-4 py-2 font-semibold text-rose-600">
            {error}
          </p>
        )}
        {!week && !error && <p className="text-grape-700">Loading the week…</p>}
        {week && missionCount === 0 && <p className="rounded-2xl bg-ocean-50 px-4 py-6 text-center text-lg font-bold text-ocean-600">No missions this week</p>}
        {week && missionCount > 0 && (
          <div className="-mx-2 overflow-x-auto px-2 pb-2 print:m-0 print:overflow-visible print:p-0">
            <ol className="grid min-w-[52rem] grid-cols-7 gap-2 print:min-w-0 print:grid-cols-1 print:gap-1">
              {week.days.map((day) => (
                <li
                  key={day.date}
                  className="flex min-h-[9rem] flex-col rounded-2xl bg-ocean-50/60 p-2 print:min-h-0 print:break-inside-avoid print:rounded-none print:border-b print:border-ocean-200 print:py-1"
                >
                  <h3 className="mb-2 text-center text-sm font-bold text-ocean-600">{dayLabel(day.date, DAY)}</h3>
                  <ul className="flex flex-1 flex-col gap-1.5">
                    {day.items.map((item) => {
                      const stars = PRIORITY[item.priority ?? '']?.stars ?? 0
                      return (
                        <li
                          key={`${item.task_id}-${item.child_id}-${item.occurrence_id}`}
                          className="rounded-xl bg-white text-sm shadow-chunky print:break-inside-avoid print:shadow-none"
                        >
                          <button
                            type="button"
                            onClick={() => onOpenMission(item.task_id)}
                            aria-label={`Open ${item.title} in missions`}
                            className="block w-full rounded-xl p-2 text-left hover:bg-ocean-50 print:p-0"
                          >
                            <p className="break-words font-bold text-grape-900">{item.title}</p>
                            <p className="text-grape-700">{item.child_name}</p>
                            <div className="mt-1 flex flex-wrap gap-1">
                              <StatusPill status={item.status} />
                              {item.awaiting_approval && <span className="chip bg-sunny-200 text-grape-900">⏳ Needs a yes</span>}
                              {stars > 0 && <span className="chip bg-sunny-100 text-grape-900">{'⭐'.repeat(stars)}</span>}
                            </div>
                          </button>
                        </li>
                      )
                    })}
                    {day.items.length === 0 && <li className="text-center text-sm text-grape-400 print:text-left">Free day 🎈</li>}
                  </ul>
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </CollapsibleSection>
  )
}
