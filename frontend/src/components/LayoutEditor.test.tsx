import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CATALOG, getLayout } from '../lib/layout'
import { admin, mia, parent } from '../test/fixtures'
import LayoutEditor from './LayoutEditor'

/** The section titles in the order they are listed on screen. */
const shownTitles = () => within(screen.getByRole('list', { name: 'Sections in order' })).getAllByRole('listitem').map((row) => row.querySelector('.font-bold')!.textContent)
const saved = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null')
const row = (title: string) => screen.getByText(title, { selector: '.font-bold' }).closest('li') as HTMLElement

const renderEditor = (user = parent) => {
  const onClose = vi.fn()
  render(<LayoutEditor user={user} onClose={onClose} />)
  return { onClose }
}

const PARENT_TITLES = CATALOG.parent.map(({ title }) => title)

describe('LayoutEditor', () => {
  beforeEach(() => localStorage.clear())

  it('lists every section of the parent page in the standard order, all shown and open', () => {
    renderEditor()
    expect(screen.getByRole('dialog', { name: '🧩 Layout' })).toBeInTheDocument()
    expect(shownTitles()).toEqual(PARENT_TITLES)
    expect(within(row('🔔 Notifications')).getByRole('button', { name: 'Hide 🔔 Notifications' })).toBeInTheDocument()
    expect(within(row('🔔 Notifications')).getByRole('button', { name: '📂 Open by default' })).toBeInTheDocument()
    expect(shownTitles().slice(-2)).toEqual(['🎁 Rewards', '💰 Money'])
    expect(shownTitles()).not.toContain('⭐ Star champions')
  })

  it('uses the kid and admin sections for those users', () => {
    const { unmount } = render(<LayoutEditor user={mia} onClose={vi.fn()} />)
    expect(shownTitles()).toEqual(CATALOG.kid.map(({ title }) => title))
    unmount()
    render(<LayoutEditor user={admin} onClose={vi.fn()} />)
    expect(shownTitles()).toEqual(CATALOG.admin.map(({ title }) => title))
  })

  it('starts from the layout saved for this view', () => {
    localStorage.setItem('layout:parent', JSON.stringify([{ id: 'parent-shop', visible: false, open: false }]))
    renderEditor()
    expect(shownTitles()[0]).toBe('🎁 Rewards')
    expect(shownTitles()[1]).toBe('🔔 Notifications')
    expect(within(row('🎁 Rewards')).getByRole('button', { name: 'Show 🎁 Rewards' })).toBeInTheDocument()
    expect(within(row('🎁 Rewards')).getByRole('button', { name: '📁 Closed by default' })).toBeInTheDocument()
  })

  it('moves a section up and down with the buttons, and the ends cannot move further', async () => {
    renderEditor()
    expect(within(row('🔔 Notifications')).getByRole('button', { name: 'Move 🔔 Notifications up' })).toBeDisabled()
    expect(within(row('💰 Money')).getByRole('button', { name: 'Move 💰 Money down' })).toBeDisabled()
    await userEvent.click(within(row('🏠 Family')).getByRole('button', { name: 'Move 🏠 Family up' }))
    expect(shownTitles().slice(2, 4)).toEqual(['🏠 Family', '💡 Ideas from your kids'])
    await userEvent.click(within(row('🏠 Family')).getByRole('button', { name: 'Move 🏠 Family down' }))
    expect(shownTitles()).toEqual(PARENT_TITLES)
  })

  it('drags a section by its title row with the pointer, and stops following once released', () => {
    const rects = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const rows = Array.from(document.querySelectorAll('[data-section]'))
      const top = rows.indexOf(this) * 100
      return { top, bottom: top + 100, height: 100, left: 0, right: 0, width: 0, x: 0, y: top, toJSON: () => ({}) } as DOMRect
    })
    renderEditor()
    const handle = row('🔔 Notifications').firstElementChild as HTMLElement
    fireEvent.pointerDown(handle, { clientY: 50, pointerId: 1 })
    expect(row('🔔 Notifications')).toHaveClass('shadow-pop')
    fireEvent.pointerMove(window, { clientY: 260, pointerId: 1 })
    expect(shownTitles().slice(0, 3)).toEqual(['⏳ Waiting for your OK', '💡 Ideas from your kids', '🔔 Notifications'])
    fireEvent.pointerUp(window, { pointerId: 1 })
    expect(row('🔔 Notifications')).not.toHaveClass('shadow-pop')
    fireEvent.pointerMove(window, { clientY: 0, pointerId: 1 })
    expect(shownTitles()[2]).toBe('🔔 Notifications')
    rects.mockRestore()
  })

  it('moves a dragged section back up, and cancels a drag the browser takes over', () => {
    const rects = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const top = Array.from(document.querySelectorAll('[data-section]')).indexOf(this) * 100
      return { top, height: 100 } as DOMRect
    })
    renderEditor()
    fireEvent.pointerDown(row('🏠 Family').firstElementChild as HTMLElement, { clientY: 350, pointerId: 2 })
    fireEvent.pointerMove(window, { clientY: 10, pointerId: 2 })
    expect(shownTitles()[0]).toBe('🏠 Family')
    fireEvent.pointerCancel(window, { pointerId: 2 })
    fireEvent.pointerMove(window, { clientY: 700, pointerId: 2 })
    expect(shownTitles()[0]).toBe('🏠 Family')
    rects.mockRestore()
  })

  it('hides and shows a section with the eye button', async () => {
    renderEditor()
    await userEvent.click(within(row('🪙 Allowance')).getByRole('button', { name: 'Hide 🪙 Allowance' }))
    const hidden = within(row('🪙 Allowance')).getByRole('button', { name: 'Show 🪙 Allowance' })
    expect(hidden).toHaveTextContent('🙈')
    await userEvent.click(hidden)
    expect(within(row('🪙 Allowance')).getByRole('button', { name: 'Hide 🪙 Allowance' })).toHaveTextContent('👁️')
  })

  it('switches a section between open and closed by default', async () => {
    renderEditor()
    await userEvent.click(within(row('🎯 Missions')).getByRole('button', { name: '📂 Open by default' }))
    expect(within(row('🎯 Missions')).getByRole('button', { name: '📁 Closed by default' })).toBeInTheDocument()
  })

  it('saves the layout, and says so', async () => {
    renderEditor()
    await userEvent.click(within(row('🎁 Rewards')).getByRole('button', { name: 'Move 🎁 Rewards up' }))
    await userEvent.click(within(row('🎯 Missions')).getByRole('button', { name: 'Hide 🎯 Missions' }))
    await userEvent.click(within(row('🔔 Notifications')).getByRole('button', { name: '📂 Open by default' }))
    await userEvent.click(screen.getByRole('button', { name: '💾 Save layout' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Layout saved! 🧩')
    const layout = saved('layout:parent')
    expect(layout.slice(6, 8)).toEqual([
      { id: 'parent-shop', visible: true, open: true },
      { id: 'parent-missions', visible: false, open: true },
    ])
    expect(layout[0]).toEqual({ id: 'parent-notifications', visible: true, open: false })
    expect(layout[8]).toEqual({ id: 'parent-money', visible: true, open: true })
    expect(getLayout('parent')).toEqual(layout)
  })

  it('goes back to the standard layout with Reset, and says so', async () => {
    localStorage.setItem('layout:parent', JSON.stringify([{ id: 'parent-shop', visible: false, open: false }]))
    localStorage.setItem('section-open:parent-shop', 'false')
    renderEditor()
    await userEvent.click(screen.getByRole('button', { name: '↩️ Reset to standard' }))
    expect(shownTitles()).toEqual(PARENT_TITLES)
    expect(within(row('🎁 Rewards')).getByRole('button', { name: 'Hide 🎁 Rewards' })).toBeInTheDocument()
    expect(localStorage.getItem('layout:parent')).toBeNull()
    expect(localStorage.getItem('section-open:parent-shop')).toBeNull()
    expect(await screen.findByRole('status')).toHaveTextContent('Back to the standard layout ↩️')
  })

  it('closes with its close button', async () => {
    const { onClose } = renderEditor()
    await userEvent.click(within(screen.getByRole('dialog', { name: '🧩 Layout' })).getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
