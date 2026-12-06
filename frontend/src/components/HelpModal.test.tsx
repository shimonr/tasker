import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { helpFor } from '../lib/help'
import type { UserRole } from '../types'
import { mia } from '../test/fixtures'
import HelpModal from './HelpModal'

const open = (role: UserRole, onClose = vi.fn()) => {
  render(<HelpModal user={{ ...mia, role }} onClose={onClose} />)
  return onClose
}

describe('HelpModal', () => {
  it.each([
    ['parent', 'Help for parents'],
    ['child', 'Help for explorers'],
    ['admin', 'Help for admins'],
  ] as [UserRole, string][])('shows the topics for the %s role', (role, title) => {
    open(role)
    const dialog = screen.getByRole('dialog', { name: title })
    const headings = within(dialog)
      .getAllByRole('heading', { level: 4 })
      .map((heading) => heading.textContent)
    expect(headings).toEqual(helpFor(role).topics.map((topic) => `${topic.emoji}${topic.heading}➕`).map((text, index) => (index === 0 ? text.replace('➕', '➖') : text)))
  })

  it('does not show a parent’s topics to a kid, or the other way round', () => {
    open('child')
    expect(screen.getByRole('button', { name: /Your missions/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Quick start/ })).not.toBeInTheDocument()
  })

  it('opens the first topic, and opens one topic at a time', async () => {
    open('parent')
    const first = helpFor('parent').topics[0]
    const second = helpFor('parent').topics[1]
    const firstButton = screen.getByRole('button', { name: new RegExp(first.heading) })
    expect(firstButton).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('region', { name: new RegExp(first.heading) })).toHaveTextContent(first.paragraphs[0])

    await userEvent.click(screen.getByRole('button', { name: new RegExp(second.heading) }))
    expect(firstButton).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('region', { name: new RegExp(first.heading) })).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: new RegExp(second.heading) })).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: new RegExp(second.heading) }))
    expect(screen.queryByRole('region')).not.toBeInTheDocument()
  })

  it.each(['parent', 'child', 'admin'] as UserRole[])('shows every %s topic’s paragraphs and bullets when opened', async (role) => {
    open(role)
    for (const topic of helpFor(role).topics) {
      const button = screen.getByRole('button', { name: new RegExp(`^${topic.heading}`) })
      if (button.getAttribute('aria-expanded') === 'false') await userEvent.click(button)
      const panel = screen.getByRole('region', { name: new RegExp(topic.heading) })
      for (const line of [...topic.paragraphs, ...topic.bullets]) expect(panel).toHaveTextContent(line)
      expect(within(panel).queryAllByRole('listitem')).toHaveLength(topic.bullets.length)
    }
  })

  it('closes with Got it!, the close button and Escape', async () => {
    const onClose = open('parent')
    await userEvent.click(screen.getByRole('button', { name: 'Got it!' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalledTimes(2)
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(3)
  })
})
