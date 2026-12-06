/** Saving the summary page as a file. The files are built from the text of the rendered tables, so they match what is on screen. */

export interface ExportTable {
  title: string
  header: string[]
  rows: string[][]
}

export type ExportFormat = 'html' | 'xls' | 'csv'

const BOM = '\uFEFF'

const FORMATS: Record<ExportFormat, { type: string; extension: string }> = {
  html: { type: 'text/html;charset=utf-8', extension: 'html' },
  xls: { type: 'application/vnd.ms-excel;charset=utf-8', extension: 'xls' },
  csv: { type: 'text/csv;charset=utf-8', extension: 'csv' },
}

const clean = (text: string) => text.replace(/\s+/g, ' ').trim()

/** Reads every table inside the container: the caption is the title, the header row and the body and footer rows are the lines. */
export function readTables(container: Element): ExportTable[] {
  return Array.from(container.querySelectorAll('table')).map((table) => {
    const cells = (row: HTMLTableRowElement) => Array.from(row.cells).map((cell) => clean(cell.textContent as string))
    const head = table.tHead ? Array.from(table.tHead.rows) : []
    const rows = Array.from(table.rows).filter((row) => !head.includes(row))
    return { title: clean(table.caption?.textContent ?? ''), header: head.length ? cells(head[0]) : [], rows: rows.map(cells) }
  })
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] as string)

/** A plain amount such as "-5 000 Ft" or "-$5.00" is fine. Anything else that starts like a spreadsheet formula gets a leading apostrophe. */
const SAFE_NEGATIVE = /^-[$€₪]?\d[\d\s.,\u00a0\u202f]*(\s?[A-Za-z$€₪]{1,3})?$/
export function neutralize(text: string): string {
  const formula = /^[=+@\t\r]/.test(text) || (text.startsWith('-') && !SAFE_NEGATIVE.test(text))
  return formula ? `'${text}` : text
}

const csvCell = (text: string) => {
  const value = neutralize(text)
  return /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
}

const csvLine = (cells: string[]) => cells.map(csvCell).join(',')

/** One CSV with all tables one after another: a title row, the header, the rows, then a blank line. UTF-8 with a BOM so Excel reads emojis. */
export function buildCsv(tables: ExportTable[]): string {
  const blocks = tables.map(({ title, header, rows }) => [csvLine([title]), ...(header.length ? [csvLine(header)] : []), ...rows.map(csvLine)].join('\r\n'))
  return `${BOM}${blocks.join('\r\n\r\n')}\r\n`
}

const STYLE = `body{font-family:Arial,Helvetica,sans-serif;color:#111;margin:16px}
h1{font-size:18px;margin:0 0 12px}
table{border-collapse:collapse;margin:0 0 16px;font-size:13px}
caption{text-align:left;font-weight:bold;padding:4px 0}
th,td{border:1px solid #999;padding:3px 8px;text-align:left}
th{background:#eee}`

/** `caption` goes before the header (a real <caption>), `titleRow` is a first header row for Excel. */
const tableHtml = ({ header, rows }: ExportTable, caption: string, titleRow = '') => {
  // The Excel version (with a title row) also neutralizes formulas, because Excel runs them when it opens the file.
  const text = (cell: string) => escapeHtml(titleRow ? neutralize(cell) : cell)
  const row = (cells: string[], tag: 'td' | 'th') => `<tr>${cells.map((cell) => `<${tag}>${text(cell)}</${tag}>`).join('')}</tr>`
  const head = titleRow || header.length ? `<thead>${titleRow}${header.length ? row(header, 'th') : ''}</thead>` : ''
  return `<table${titleRow ? ' border="1"' : ''}>${caption}${head}<tbody>${rows.map((cells) => row(cells, 'td')).join('')}</tbody></table>`
}

/** A standalone page: inline CSS, no scripts, only the title and the tables. */
export function buildHtml(title: string, tables: ExportTable[]): string {
  const body = tables.map((table) => tableHtml(table, `<caption>${escapeHtml(table.title)}</caption>`)).join('\n')
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<h1>${escapeHtml(title)}</h1>
${body}
</body>
</html>
`
}

/** An HTML document that Excel opens as a worksheet. Excel ignores <caption>, so each table starts with its title as a row. */
export function buildExcel(title: string, tables: ExportTable[]): string {
  const body = tables
    .map((table) => {
      const width = Math.max(table.header.length, ...table.rows.map((cells) => cells.length), 1)
      const titleRow = `<tr><th colspan="${width}" style="text-align:left;font-size:14pt">${escapeHtml(table.title)}</th></tr>`
      return tableHtml(table, '', titleRow)
    })
    .join('\n<br>\n')
  return `${BOM}<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40">
<head>
<meta http-equiv="Content-Type" content="text/html; charset=utf-8">
<title>${escapeHtml(title)}</title>
<!--[if gte mso 9]><xml><x:ExcelWorkbook><x:ExcelWorksheets><x:ExcelWorksheet><x:Name>Summary</x:Name><x:WorksheetOptions><x:DisplayGridlines/></x:WorksheetOptions></x:ExcelWorksheet></x:ExcelWorksheets></x:ExcelWorkbook></xml><![endif]-->
</head>
<body>
${body}
</body>
</html>
`
}

/** "family-summary-2026-12-06.html": the date the summary was generated. */
export function summaryFileName(generatedAt: string, format: ExportFormat): string {
  const date = new Date(generatedAt)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `family-summary-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.${FORMATS[format].extension}`
}

/** Hands a file to the browser's download with a temporary link, then frees the object URL. */
export function downloadFile(name: string, content: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

/** Builds the file for the format from the tables inside the container and downloads it. */
export function exportSummary(format: ExportFormat, container: Element, title: string, generatedAt: string): void {
  const tables = readTables(container)
  const content = { html: () => buildHtml(title, tables), xls: () => buildExcel(title, tables), csv: () => buildCsv(tables) }[format]()
  downloadFile(summaryFileName(generatedAt, format), content, FORMATS[format].type)
}
