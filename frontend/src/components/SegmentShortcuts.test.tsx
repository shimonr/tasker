import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CATALOG } from '../lib/layout'
import SegmentShortcuts from './SegmentShortcuts'

const revealed = () => {
  const heard = vi.fn()
  const listener = (event: Event) => heard((event as CustomEvent<string>).detail)
  window.addEventListener('tasker:reveal', listener)
  return { heard, stop: () => window.removeEventListener('tasker:reveal', listener) }
}

describe('SegmentShortcuts', () => {
  beforeEach(() => localStorage.clear())

  it('has one round button per segment in catalog order, named without the emoji', () => {
    render(<SegmentShortcuts view="kid" />)
    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual(CATALOG.kid.map(({ title }) => title.split(' ').slice(1).join(' ')))
    expect(buttons[0]).toHaveAttribute('title', 'Gold coins')
    expect(buttons[0]).toHaveTextContent('🪙')
    expect(buttons[0]).toHaveClass('h-9', 'w-9', 'rounded-full')
    expect(screen.getByRole('button', { name: 'Reward shop' })).toHaveTextContent('🛍️')
    expect(screen.getByRole('button', { name: 'Notifications' })).toHaveAttribute('title', 'Notifications')
  })

  it('keeps the whole family emoji of a title with several words', () => {
    render(<SegmentShortcuts view="admin" />)
    expect(screen.getByRole('button', { name: 'Add a family member' })).toHaveTextContent('➕')
    expect(screen.getByRole('button', { name: 'Everyone' })).toHaveTextContent('👨‍👩‍👧‍👦')
  })

  it('follows the saved order and leaves out hidden segments', () => {
    localStorage.setItem(
      'layout:parent',
      JSON.stringify([
        { id: 'parent-shop', visible: true, open: true },
        { id: 'parent-notifications', visible: false, open: true },
        { id: 'parent-missions', visible: true, open: true },
      ]),
    )
    render(<SegmentShortcuts view="parent" />)
    const names = screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))
    expect(names.slice(0, 2)).toEqual(['Rewards', 'Missions'])
    expect(names).not.toContain('Notifications')
    expect(names).toHaveLength(CATALOG.parent.length - 1)
  })

  it('asks the segment to open and scroll when tapped', async () => {
    const { heard, stop } = revealed()
    render(<SegmentShortcuts view="parent" />)
    await userEvent.click(screen.getByRole('button', { name: 'Rewards' }))
    expect(heard).toHaveBeenCalledTimes(1)
    expect(heard).toHaveBeenCalledWith('parent-shop')
    stop()
  })

  it('scrolls sideways with hidden scrollbars when it does not fit', () => {
    render(<SegmentShortcuts view="kid" />)
    const row = screen.getByRole('navigation', { name: 'Jump to a segment' })
    expect(row).toHaveClass('overflow-x-auto')
    expect(row.firstElementChild).toHaveClass('mx-auto', 'w-max')
  })
})
