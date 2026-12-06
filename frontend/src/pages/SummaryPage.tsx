import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchChildSummary, fetchParentSummary } from '../api'
import type { ChildSummary, ParentSummary, User } from '../types'
import KidSummaryTables from '../components/KidSummary'
import Navbar from '../components/Navbar'
import ParentSummaryTables from '../components/ParentSummary'
import SummaryExportBar from '../components/SummaryExportBar'
import { useToast } from '../components/Toast'
import { exportSummary, type ExportFormat } from '../lib/exportSummary'
import { formatDate, homeFor } from '../lib/tasks'

interface SummaryPageProps {
  user: User
  onLogout: () => void
}

/** A one-page summary of the family (parent) or of me (kid), with print and file export. Everything is read-only. */
export default function SummaryPage({ user, onLogout }: SummaryPageProps) {
  const child = user.role === 'child'
  const [summary, setSummary] = useState<ParentSummary | ChildSummary | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const tables = useRef<HTMLDivElement>(null)
  const { toast, notify } = useToast()

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      setSummary(await (child ? fetchChildSummary() : fetchParentSummary()))
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setLoading(false)
    }
  }, [child])

  useEffect(() => {
    load()
  }, [load])

  const who = summary && (child ? (summary as ChildSummary).name : (summary as ParentSummary).family_name)
  const generated = summary && `${formatDate(summary.generated_at)}, ${new Date(summary.generated_at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`
  const title = summary && `Family Task Adventure · Summary for ${who} · ${formatDate(summary.generated_at)}`

  const download = (format: ExportFormat) => {
    exportSummary(format, tables.current as HTMLElement, title as string, (summary as ChildSummary).generated_at)
    notify('Your file is downloading 📥')
  }

  return (
    <div id="summary-page" className="mx-auto max-w-5xl px-4 pb-16">
      <Navbar user={user} onLogout={onLogout} />
      {toast}

      <Link to={homeFor(user.role)} className="summary-noprint btn-ghost btn-sm mb-3">
        ⬅️ Back home
      </Link>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl text-grape-900">📊 Summary</h1>
          {generated && <p className="text-sm text-grape-700">Generated {generated}</p>}
        </div>
        <button type="button" className="summary-noprint btn-ghost btn-sm" onClick={load} disabled={loading}>
          🔄 Refresh
        </button>
      </div>

      {error && (
        <div role="alert" className="card mb-4 border-rose-200 text-center">
          <p className="text-lg font-bold text-grape-900">🙈 We could not load the summary.</p>
          <p className="mt-1 text-grape-700">{error}</p>
          <button type="button" className="btn-primary btn-sm mt-3" onClick={load}>
            Try again
          </button>
        </div>
      )}
      {loading && !summary && (
        <div role="status" aria-label="Loading the summary" className="h-5 w-2/3 animate-pulse rounded-full bg-grape-100" />
      )}

      {summary && (
        <>
          <SummaryExportBar onPrint={() => window.print()} onExport={download} />
          <p className="summary-print-header">{title}</p>
          <div ref={tables} className="space-y-4">
            {child ? <KidSummaryTables summary={summary as ChildSummary} /> : <ParentSummaryTables summary={summary as ParentSummary} />}
          </div>
        </>
      )}
    </div>
  )
}
