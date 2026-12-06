import type { ExportFormat } from '../lib/exportSummary'

interface SummaryExportBarProps {
  onPrint: () => void
  onExport: (format: ExportFormat) => void
}

/** Print, save as PDF (through the print window) or download the tables as a file. */
export default function SummaryExportBar({ onPrint, onExport }: SummaryExportBarProps) {
  return (
    <div className="summary-noprint mb-4" role="group" aria-label="Print and export">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-ghost btn-sm" onClick={onPrint}>
          🖨️ Print
        </button>
        <button type="button" className="btn-ghost btn-sm" onClick={onPrint}>
          📄 Save as PDF
        </button>
        <button type="button" className="btn-ghost btn-sm" onClick={() => onExport('html')}>
          🌐 HTML
        </button>
        <button type="button" className="btn-ghost btn-sm" onClick={() => onExport('xls')}>
          📊 Excel
        </button>
        <button type="button" className="btn-ghost btn-sm" onClick={() => onExport('csv')}>
          📋 CSV
        </button>
      </div>
      <p className="mt-1 text-xs text-grape-700">In the print window choose Save as PDF.</p>
    </div>
  )
}
