import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { fetchChildSummary, fetchHealth, fetchParentSummary } from '../api'
import type { User } from '../types'
import { mia, parent } from '../test/fixtures'
import { childSummary, kidRow, parentSummary } from '../test/summaryFixtures'
import SummaryPage from './SummaryPage'

vi.mock('../api', () => ({
  fetchParentSummary: vi.fn(),
  fetchChildSummary: vi.fn(),
  fetchHealth: vi.fn().mockRejectedValue(new Error('offline')),
}))

const renderPage = (user: User = parent) =>
  render(
    <MemoryRouter>
      <SummaryPage user={user} onLogout={vi.fn()} />
    </MemoryRouter>,
  )

const table = (name: string) => screen.getByRole('table', { name })
const rowOf = (name: string, text: string) => within(table(name)).getByText(text).closest('tr') as HTMLElement

describe('SummaryPage', () => {
  let files: Blob[]
  let names: string[]

  beforeEach(() => {
    vi.mocked(fetchParentSummary).mockResolvedValue(parentSummary())
    vi.mocked(fetchChildSummary).mockResolvedValue(childSummary())
    files = []
    names = []
    URL.createObjectURL = vi.fn((blob: Blob | MediaSource) => {
      files.push(blob as Blob)
      return 'blob:summary'
    })
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download)
    })
    window.print = vi.fn()
  })

  afterEach(() => vi.restoreAllMocks())

  it('shows the parent summary tables with a back link, the title and the time it was made', async () => {
    renderPage()
    expect(screen.getByRole('status', { name: 'Loading the summary' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: '👧🧒 Kids at a glance' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '📊 Summary' })).toBeInTheDocument()
    expect(screen.getByText(/^Generated Dec 6, 2026, /)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '⬅️ Back home' })).toHaveAttribute('href', '/parent')
    expect(fetchChildSummary).not.toHaveBeenCalled()
    expect(screen.getByText('Family Task Adventure · Summary for The Riveras · Dec 6, 2026')).toBeInTheDocument()
    for (const name of ['👧🧒 Kids at a glance', '🎯 Missions by kid', '⏳ Needs your attention', '📅 Last 7 days', '📈 Investments']) {
      expect(table(name)).toBeInTheDocument()
    }
    expect(within(table('👧🧒 Kids at a glance')).getAllByRole('columnheader')[0]).toHaveAttribute('scope', 'col')
    expect(rowOf('🎯 Missions by kid', 'Mia').querySelector('th')).toHaveAttribute('scope', 'row')
  })

  it('shows money in green or red with a tooltip, and the totals', async () => {
    renderPage()
    await screen.findByRole('table', { name: '👧🧒 Kids at a glance' })
    const mia = rowOf('👧🧒 Kids at a glance', 'Mia')
    expect(within(mia).getByText(/2\s500/)).toHaveAttribute('title', 'Owed to the kid')
    expect(within(mia).getByText(/2\s500/)).toHaveClass('text-green-700')
    expect(within(mia).getByText('6/10 per week')).toBeInTheDocument()
    const leo = rowOf('👧🧒 Kids at a glance', 'Leo')
    expect(within(leo).getByText(/-300/)).toHaveAttribute('title', 'The kid owes')
    expect(within(leo).getByText(/-300/)).toHaveClass('text-red-700')
    expect(within(leo).getByText('no target')).toBeInTheDocument()
    expect(within(rowOf('👧🧒 Kids at a glance', 'Total')).getByText(/2\s200/)).toBeInTheDocument()
    expect(within(rowOf('🎯 Missions by kid', 'Total')).getAllByRole('cell')[4]).toHaveClass('text-red-700')
  })

  it('lists what needs attention and the last seven days', async () => {
    renderPage()
    await screen.findByRole('table', { name: '⏳ Needs your attention' })
    expect(within(rowOf('⏳ Needs your attention', '✅ Approval')).getByText('Tidy room')).toBeInTheDocument()
    expect(within(rowOf('⏳ Needs your attention', '🎁 Reward')).getByText('Movie night')).toBeInTheDocument()
    expect(within(rowOf('⏳ Needs your attention', '💸 Money')).getByText('Lent "cash", thanks')).toBeInTheDocument()
    expect(screen.getByText('💡 Ideas to look at: 2 mission ideas, 1 reward idea')).toBeInTheDocument()
    expect(within(rowOf('📅 Last 7 days', 'Total')).getByText('7')).toBeInTheDocument()
  })

  it('says nothing is waiting, and leaves out the investments table, when there is nothing', async () => {
    vi.mocked(fetchParentSummary).mockResolvedValue(
      parentSummary({
        kids: [kidRow()],
        attention: { approvals: [], reward_requests: [], money_requests: [], mission_ideas: 0, reward_ideas: 0 },
        completed_last_7_days: [],
        investments: [],
      }),
    )
    renderPage()
    expect(await screen.findByText('Nothing waiting. 🎉')).toBeInTheDocument()
    expect(screen.queryByRole('table', { name: '📈 Investments' })).not.toBeInTheDocument()
    expect(screen.getByText('No missions done yet.')).toBeInTheDocument()
    expect(within(table('👧🧒 Kids at a glance')).queryByText('Total')).not.toBeInTheDocument()
  })

  it('shows the kid summary to a kid', async () => {
    renderPage(mia)
    expect(await screen.findByRole('heading', { name: '⭐ My stars' })).toBeInTheDocument()
    expect(fetchParentSummary).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: '⬅️ Back home' })).toHaveAttribute('href', '/child')
    expect(screen.getByText('Family Task Adventure · Summary for Mia · Dec 6, 2026')).toBeInTheDocument()
    expect(screen.getByRole('table', { name: '🎁 Rewards' })).toBeInTheDocument()
  })

  it('shows a friendly message with Try again when the summary cannot be loaded', async () => {
    vi.mocked(fetchParentSummary).mockRejectedValueOnce(new Error('Server is asleep'))
    renderPage()
    expect(await screen.findByRole('alert')).toHaveTextContent('We could not load the summary.')
    expect(screen.getByRole('alert')).toHaveTextContent('Server is asleep')
    expect(screen.queryByRole('status', { name: 'Loading the summary' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '📄 Save as PDF' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('table', { name: '🎯 Missions by kid' })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('refreshes the numbers and keeps showing the old ones meanwhile', async () => {
    renderPage()
    await screen.findByRole('table', { name: '🎯 Missions by kid' })
    vi.mocked(fetchParentSummary).mockResolvedValueOnce(parentSummary({ kids: [kidRow({ name: 'Zed' })] }))
    await userEvent.click(screen.getByRole('button', { name: '🔄 Refresh' }))
    expect((await screen.findAllByText('Zed')).length).toBeGreaterThan(0)
    expect(fetchParentSummary).toHaveBeenCalledTimes(2)
  })

  it('prints with the Print button and with Save as PDF, with a hint', async () => {
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: '🖨️ Print' }))
    await userEvent.click(screen.getByRole('button', { name: '📄 Save as PDF' }))
    expect(window.print).toHaveBeenCalledTimes(2)
    expect(screen.getByText('In the print window choose Save as PDF.')).toBeInTheDocument()
  })

  it.each([
    ['🌐 HTML', 'family-summary-2026-12-06.html', 'text/html;charset=utf-8'],
    ['📊 Excel', 'family-summary-2026-12-06.xls', 'application/vnd.ms-excel;charset=utf-8'],
    ['📋 CSV', 'family-summary-2026-12-06.csv', 'text/csv;charset=utf-8'],
  ])('downloads %s', async (button, name, type) => {
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: button }))
    expect(names).toEqual([name])
    expect(files[0].type).toBe(type)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:summary')
    expect(await screen.findByRole('status')).toHaveTextContent('Your file is downloading')
    const text = await files[0].text()
    expect(text).toContain('Kids at a glance')
    expect(text).toContain('Tidy room')
  })

  it('writes user-entered names as text in the files, never as markup', async () => {
    const evil = '<img src=x onerror=alert(1)>'
    vi.mocked(fetchParentSummary).mockResolvedValue(parentSummary({ kids: [kidRow({ name: evil })] }))
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: '🌐 HTML' }))
    const html = await files[0].text()
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
    expect(screen.getAllByText(evil).length).toBeGreaterThan(0)
  })
})
