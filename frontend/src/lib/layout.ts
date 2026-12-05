import { createElement, Fragment, type ReactNode } from 'react'

export type LayoutView = 'parent' | 'kid' | 'admin'

/** Every collapsible section of each view, in default order. The ids are also the localStorage keys. */
export const CATALOG: Record<LayoutView, { id: string; title: string }[]> = {
  parent: [
    { id: 'parent-notifications', title: '🔔 Notifications' },
    { id: 'parent-stats', title: '⭐ Star champions' },
    { id: 'parent-approvals', title: '⏳ Waiting for your OK' },
    { id: 'parent-ideas', title: '💡 Ideas from your kids' },
    { id: 'parent-family', title: '🏠 Family' },
    { id: 'parent-allowance', title: '🪙 Allowance' },
    { id: 'parent-money', title: '💰 Money' },
    { id: 'parent-week', title: '📅 Week at a glance' },
    { id: 'parent-missions', title: '🎯 Missions' },
    { id: 'parent-shop', title: '🎁 Rewards' },
  ],
  kid: [
    { id: 'kid-gold', title: '🪙 Gold coins' },
    { id: 'kid-money', title: '💰 My money' },
    { id: 'kid-notifications', title: '🔔 Notifications' },
    { id: 'kid-missions', title: '📋 My missions' },
    { id: 'kid-shop', title: '🛍️ Reward shop' },
    { id: 'kid-suggest', title: '💡 Reward ideas' },
    { id: 'kid-badges', title: '🏅 My badges' },
    { id: 'kid-rewards', title: '🎁 My rewards' },
  ],
  admin: [
    { id: 'admin-create', title: '➕ Add a family member' },
    { id: 'admin-reset', title: '🔑 Reset a password' },
    { id: 'admin-everyone', title: '👨‍👩‍👧‍👦 Everyone' },
    { id: 'admin-families', title: '🏠 Families' },
  ],
}

export interface SectionSetting {
  id: string
  visible: boolean
  open: boolean
}

export type Layout = SectionSetting[]

const layoutKey = (view: LayoutView) => `layout:${view}`

function defaultLayout(view: LayoutView): Layout {
  return CATALOG[view].map(({ id }) => ({ id, visible: true, open: true }))
}

function clearSectionOpen(view: LayoutView) {
  for (const { id } of CATALOG[view]) localStorage.removeItem(`section-open:${id}`)
}

/** The saved layout for a view, merged with the catalog: unknown ids dropped, missing ones added as visible and open. */
export function getLayout(view: LayoutView): Layout {
  let saved: unknown = null
  try {
    saved = JSON.parse(localStorage.getItem(layoutKey(view)) ?? 'null')
  } catch {
    saved = null
  }
  if (!Array.isArray(saved)) return defaultLayout(view)

  const catalogIds = new Set(CATALOG[view].map(({ id }) => id))
  const seen = new Set<string>()
  const layout: Layout = []
  for (const item of saved) {
    if (typeof item !== 'object' || item === null) continue
    const { id, visible, open } = item as Partial<SectionSetting>
    if (typeof id !== 'string' || !catalogIds.has(id) || seen.has(id)) continue
    seen.add(id)
    layout.push({ id, visible: visible !== false, open: open !== false })
  }
  for (const { id } of CATALOG[view]) {
    if (!seen.has(id)) layout.push({ id, visible: true, open: true })
  }
  return layout
}

/** Saves a view's layout, and clears the per-section open memory so the new default open state applies. */
export function saveLayout(view: LayoutView, layout: Layout): void {
  localStorage.setItem(layoutKey(view), JSON.stringify(layout))
  clearSectionOpen(view)
}

/** Forgets a view's saved layout and its per-section open memory. */
export function resetLayout(view: LayoutView): void {
  localStorage.removeItem(layoutKey(view))
  clearSectionOpen(view)
}

/**
 * Renders the visible sections in the saved order. Sections the layout does not know yet
 * are appended in the order given. `open` is the layout's default open state for the section.
 */
export function layoutSections(view: LayoutView, sections: { id: string; render: (open: boolean) => ReactNode }[]): ReactNode[] {
  const layout = getLayout(view)
  const byId = new Map(sections.map((section) => [section.id, section]))
  const known = new Set(layout.map(({ id }) => id))
  const ordered = [
    ...layout.filter(({ id }) => byId.has(id)).map((setting) => ({ setting, section: byId.get(setting.id)! })),
    ...sections.filter(({ id }) => !known.has(id)).map((section) => ({ setting: { id: section.id, visible: true, open: true }, section })),
  ]
  return ordered
    .filter(({ setting }) => setting.visible)
    .map(({ setting, section }) => createElement(Fragment, { key: section.id }, section.render(setting.open)))
}
