import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { CATALOG, getLayout, layoutSections, resetLayout, saveLayout } from './layout'

describe('layout', () => {
  beforeEach(() => localStorage.clear())

  it('returns the catalog in default order when nothing is saved', () => {
    expect(getLayout('kid')).toEqual(CATALOG.kid.map(({ id }) => ({ id, visible: true, open: true })))
  })

  it('puts the money section right under the rewards, and has no separate star champions section', () => {
    const ids = (view: 'parent' | 'kid') => CATALOG[view].map(({ id }) => id)
    expect(ids('parent').indexOf('parent-money')).toBe(ids('parent').indexOf('parent-shop') + 1)
    expect(ids('kid').indexOf('kid-money')).toBe(ids('kid').indexOf('kid-rewards') + 1)
    expect(ids('parent')).not.toContain('parent-stats')
  })

  it('ignores a saved section that no longer exists', () => {
    localStorage.setItem('layout:parent', JSON.stringify([{ id: 'parent-stats', visible: false, open: false }]))
    expect(getLayout('parent')).toEqual(CATALOG.parent.map(({ id }) => ({ id, visible: true, open: true })))
  })

  it('merges a saved layout with the catalog and drops unknown ids', () => {
    localStorage.setItem(
      'layout:kid',
      JSON.stringify([
        { id: 'kid-rewards', visible: false, open: false },
        { id: 'not-a-section', visible: true, open: true },
        { id: 'kid-gold', visible: true, open: false },
        { id: 'kid-gold', visible: true, open: true },
        { visible: true },
        'kid-shop',
      ]),
    )
    const layout = getLayout('kid')
    expect(layout.map(({ id }) => id)).toEqual(['kid-rewards', 'kid-gold', ...CATALOG.kid.map(({ id }) => id).filter((id) => id !== 'kid-rewards' && id !== 'kid-gold')])
    expect(layout[0]).toEqual({ id: 'kid-rewards', visible: false, open: false })
    expect(layout[1]).toEqual({ id: 'kid-gold', visible: true, open: false })
    expect(layout.slice(2).every((setting) => setting.visible && setting.open)).toBe(true)
  })

  it('falls back to the default when the saved layout is invalid', () => {
    localStorage.setItem('layout:parent', '{not json')
    expect(getLayout('parent')).toEqual(CATALOG.parent.map(({ id }) => ({ id, visible: true, open: true })))

    localStorage.setItem('layout:parent', JSON.stringify({ id: 'parent-stats' }))
    expect(getLayout('parent')).toEqual(CATALOG.parent.map(({ id }) => ({ id, visible: true, open: true })))
  })

  it('treats missing visible and open flags as true', () => {
    localStorage.setItem('layout:admin', JSON.stringify([{ id: 'admin-reset' }]))
    expect(getLayout('admin')[0]).toEqual({ id: 'admin-reset', visible: true, open: true })
  })

  it('saves the layout and clears the stored section-open keys of the view', () => {
    localStorage.setItem('section-open:kid-gold', 'false')
    localStorage.setItem('section-open:admin-reset', 'false')
    const layout = [{ id: 'kid-gold', visible: true, open: false }]
    saveLayout('kid', layout)
    expect(JSON.parse(localStorage.getItem('layout:kid') ?? 'null')).toEqual(layout)
    expect(localStorage.getItem('section-open:kid-gold')).toBeNull()
    expect(localStorage.getItem('section-open:admin-reset')).toBe('false')
  })

  it('resets the saved layout and the section-open keys of the view', () => {
    localStorage.setItem('layout:kid', JSON.stringify([{ id: 'kid-gold', visible: false, open: true }]))
    localStorage.setItem('section-open:kid-missions', 'false')
    resetLayout('kid')
    expect(localStorage.getItem('layout:kid')).toBeNull()
    expect(localStorage.getItem('section-open:kid-missions')).toBeNull()
    expect(getLayout('kid')[0]).toEqual({ id: 'kid-gold', visible: true, open: true })
  })

  describe('layoutSections', () => {
    const sections = (ids: string[]) => ids.map((id) => ({ id, render: (open: boolean) => <p>{`${id} ${open ? 'open' : 'closed'}`}</p> }))

    it('renders the sections in default order when nothing is saved', () => {
      const { container } = render(<>{layoutSections('kid', sections(['kid-missions', 'kid-gold', 'kid-rewards']))}</>)
      expect([...container.querySelectorAll('p')].map((p) => p.textContent)).toEqual([
        'kid-gold open',
        'kid-missions open',
        'kid-rewards open',
      ])
    })

    it('uses the saved order and hides hidden sections', () => {
      saveLayout('kid', [
        { id: 'kid-rewards', visible: true, open: true },
        { id: 'kid-gold', visible: false, open: true },
        { id: 'kid-missions', visible: true, open: false },
      ])
      const { container } = render(<>{layoutSections('kid', sections(['kid-gold', 'kid-missions', 'kid-rewards']))}</>)
      expect([...container.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['kid-rewards open', 'kid-missions closed'])
    })

    it('appends sections the layout does not know, in their given order', () => {
      saveLayout('kid', [{ id: 'kid-rewards', visible: true, open: true }])
      const { container } = render(
        <>{layoutSections('kid', sections(['kid-gold', 'kid-rewards', 'custom-b', 'custom-a']))}</>,
      )
      expect([...container.querySelectorAll('p')].map((p) => p.textContent)).toEqual([
        'kid-rewards open',
        'kid-gold open',
        'custom-b open',
        'custom-a open',
      ])
    })

    it('passes the default open state of the layout to render', () => {
      saveLayout('kid', [{ id: 'kid-gold', visible: true, open: false }])
      const { container } = render(<>{layoutSections('kid', sections(['kid-gold']))}</>)
      expect(container.querySelector('p')?.textContent).toBe('kid-gold closed')
      expect(screen.queryByText('kid-gold open')).not.toBeInTheDocument()
    })
  })
})
