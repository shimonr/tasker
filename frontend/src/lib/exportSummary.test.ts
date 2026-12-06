import {
  buildCsv,
  buildExcel,
  buildHtml,
  downloadFile,
  exportSummary,
  neutralize,
  readTables,
  summaryFileName,
  type ExportTable,
} from './exportSummary'

const EVIL = '<img src=x onerror=alert(1)>'
const REASON = 'Said "hi", then left\nlater'

const container = () => {
  const root = document.createElement('div')
  root.innerHTML = `
    <table>
      <caption>Kids</caption>
      <thead><tr><th>Kid</th><th>Stars</th></tr></thead>
      <tbody><tr><th>Mia   Ábel</th><td> 5 </td></tr></tbody>
      <tfoot><tr><th>Total</th><td>5</td></tr></tfoot>
    </table>
    <table><tbody><tr><td>no caption</td></tr></tbody></table>`
  return root
}

const tables: ExportTable[] = [
  { title: 'Kids', header: ['Kid', 'Reason'], rows: [[EVIL, REASON]] },
  { title: 'No header', header: [], rows: [['=1+1']] },
]

describe('readTables', () => {
  it('reads captions, header rows and body and footer rows as plain text', () => {
    expect(readTables(container())).toEqual([
      { title: 'Kids', header: ['Kid', 'Stars'], rows: [['Mia Ábel', '5'], ['Total', '5']] },
      { title: '', header: [], rows: [['no caption']] },
    ])
  })
})

describe('neutralize', () => {
  it('stops text from being read as a spreadsheet formula, but keeps plain amounts', () => {
    expect(neutralize('=SUM(A1)')).toBe("'=SUM(A1)")
    expect(neutralize('+1')).toBe("'+1")
    expect(neutralize('@cmd')).toBe("'@cmd")
    expect(neutralize('-cmd|x')).toBe("'-cmd|x")
    expect(neutralize('-1+1')).toBe("'-1+1")
    expect(neutralize('-5 000 Ft')).toBe('-5 000 Ft')
    expect(neutralize('-$5.00')).toBe('-$5.00')
    expect(neutralize('Mia')).toBe('Mia')
  })
})

describe('buildCsv', () => {
  it('writes every table with a title row, separated by a blank line, with a BOM', () => {
    const csv = buildCsv(tables)
    expect(csv.startsWith('\uFEFFKids\r\n')).toBe(true)
    expect(csv).toBe(`\uFEFFKids\r\nKid,Reason\r\n${EVIL},"Said ""hi"", then left\nlater"\r\n\r\nNo header\r\n'=1+1\r\n`)
  })

  it('quotes commas and keeps Hungarian letters and emojis', () => {
    const csv = buildCsv([{ title: 'Árvíztűrő 🎉', header: ['A, B'], rows: [['Ő']] }])
    expect(csv).toBe('\uFEFFÁrvíztűrő 🎉\r\n"A, B"\r\nŐ\r\n')
  })
})

describe('buildHtml', () => {
  const html = buildHtml(`Summary ${EVIL}`, tables)

  it('is a standalone page with inline CSS, a caption per table and no scripts', () => {
    expect(html).toContain('<meta charset="utf-8">')
    expect(html).toContain('<style>')
    expect(html).toContain('<caption>Kids</caption>')
    expect(html).toContain('<thead><tr><th>Kid</th><th>Reason</th></tr></thead>')
    expect(html).not.toMatch(/<script/i)
    expect(html.match(/<table>/g)).toHaveLength(2)
  })

  it('escapes every text, so user-entered names cannot add markup', () => {
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(html).toContain('Said &quot;hi&quot;, then left')
    expect(html).toContain('<h1>Summary &lt;img')
    expect(buildHtml("O'Neil <b>", [])).toContain('O&#39;Neil &lt;b&gt;')
  })
})

describe('buildExcel', () => {
  const xls = buildExcel('Summary', tables)

  it('is an HTML workbook with the title as the first row of each table', () => {
    expect(xls.startsWith('\uFEFF<html xmlns:o=')).toBe(true)
    expect(xls).toContain('urn:schemas-microsoft-com:office:excel')
    expect(xls).toContain('<table border="1"><thead><tr><th colspan="2" style="text-align:left;font-size:14pt">Kids</th></tr><tr><th>Kid</th><th>Reason</th></tr></thead>')
    expect(xls).toContain('<table border="1"><thead><tr><th colspan="1" style="text-align:left;font-size:14pt">No header</th></tr></thead>')
    expect(xls).not.toMatch(/<script/i)
  })

  it('escapes the text and neutralizes formulas', () => {
    expect(xls).not.toContain('<img')
    expect(xls).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(xls).toContain('<td>&#39;=1+1</td>')
  })

  it('works for an empty summary', () => {
    expect(buildExcel('Empty', [{ title: 'T', header: [], rows: [] }])).toContain('colspan="1"')
  })
})

describe('summaryFileName', () => {
  it('uses the generated date and the format', () => {
    expect(summaryFileName('2026-12-06T12:00:00Z', 'html')).toBe('family-summary-2026-12-06.html')
    expect(summaryFileName('2026-12-06T12:00:00Z', 'xls')).toBe('family-summary-2026-12-06.xls')
    expect(summaryFileName('2026-03-09T12:00:00Z', 'csv')).toBe('family-summary-2026-03-09.csv')
  })
})

describe('downloading', () => {
  let anchor: HTMLAnchorElement | undefined
  let blobs: Blob[]

  beforeEach(() => {
    blobs = []
    anchor = undefined
    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      blobs.push(blob as Blob)
      return 'blob:summary'
    })
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      anchor = this
    })
  })

  afterEach(() => vi.restoreAllMocks())

  it('clicks a temporary link with the file name, removes it and frees the URL', () => {
    downloadFile('a.txt', 'hello', 'text/plain')
    expect(anchor?.download).toBe('a.txt')
    expect(anchor?.getAttribute('href')).toBe('blob:summary')
    expect(anchor?.isConnected).toBe(false)
    expect(blobs[0].type).toBe('text/plain')
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:summary')
  })

  it.each([
    ['html', 'text/html;charset=utf-8', 'family-summary-2026-12-06.html', '<!DOCTYPE html>'],
    ['xls', 'application/vnd.ms-excel;charset=utf-8', 'family-summary-2026-12-06.xls', '<html xmlns:o='],
    ['csv', 'text/csv;charset=utf-8', 'family-summary-2026-12-06.csv', 'Kids\r\n'],
  ] as const)('exports the tables of the page as %s', async (format, type, name, start) => {
    exportSummary(format, container(), 'My title', '2026-12-06T12:00:00Z')
    expect(anchor?.download).toBe(name)
    expect(blobs[0].type).toBe(type)
    const text = await blobs[0].text()
    expect(text.replace('\uFEFF', '').startsWith(start)).toBe(true)
    expect(text).toContain('Mia Ábel')
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1)
  })
})
