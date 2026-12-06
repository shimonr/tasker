import type { ReactNode } from 'react'

interface SummaryTableProps {
  title: string
  head: string[]
  /** The body rows: `RowHead` followed by `Cell`s. */
  children: ReactNode
  /** Optional totals or notes rows. */
  foot?: ReactNode
}

/**
 * A compact table with a visible title. It scrolls sideways inside its own box on a phone and keeps its first column in view.
 * The caption repeats the title for screen readers, and the file exports use it as the table's title.
 */
export default function SummaryTable({ title, head, children, foot }: SummaryTableProps) {
  return (
    <section className="summary-block" aria-label={title}>
      <h2 className="mb-1 text-lg text-grape-900">{title}</h2>
      <div className="summary-scroll overflow-x-auto rounded-xl border border-grape-100 bg-white">
        <table className="w-full whitespace-nowrap text-left text-sm">
          <caption className="sr-only">{title}</caption>
          <thead className="bg-grape-50 text-grape-900">
            <tr>
              {head.map((label, index) => (
                <th key={label} scope="col" className={`px-2 py-1 font-semibold ${index === 0 ? 'sticky left-0 z-10 bg-grape-50' : ''}`}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-grape-100">{children}</tbody>
          {foot && <tfoot className="border-t-2 border-grape-200 bg-grape-50/60 font-semibold">{foot}</tfoot>}
        </table>
      </div>
    </section>
  )
}

/** The first cell of a row: it names the row and stays visible while the table scrolls sideways. */
export function RowHead({ children, colSpan }: { children: ReactNode; colSpan?: number }) {
  return (
    <th scope="row" colSpan={colSpan} className="sticky left-0 z-10 bg-white px-2 py-1 text-left font-semibold">
      {children}
    </th>
  )
}

interface CellProps {
  children?: ReactNode
  /** Red or green amounts. They keep their colour on paper. */
  tone?: 'good' | 'bad'
  title?: string
  /** Long text that may wrap. */
  wrap?: boolean
}

export function Cell({ children, tone, title, wrap }: CellProps) {
  const toneClass = tone === 'good' ? 'sum-pos font-bold text-green-700' : tone === 'bad' ? 'sum-neg font-bold text-red-700' : ''
  return (
    <td title={title} className={`px-2 py-1 ${wrap ? 'min-w-[10rem] whitespace-normal' : ''} ${toneClass}`}>
      {children}
    </td>
  )
}

/** A row with one message across the table, such as "Nothing waiting. 🎉". */
export function MessageRow({ columns, children }: { columns: number; children: ReactNode }) {
  return (
    <tr>
      <td colSpan={columns} className="px-2 py-2 text-grape-700">
        {children}
      </td>
    </tr>
  )
}

/** Green when positive, red when negative, plain at zero. */
export const amountTone = (amount: number) => (amount > 0 ? 'good' : amount < 0 ? 'bad' : undefined)
