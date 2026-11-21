import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import EmojiPicker, { AVATAR_GROUPS, AVATARS, DEFAULT_AVATAR } from './EmojiPicker'
import FormField, { ColorField } from './FormField'

describe('FormField and ColorField', () => {
  it('labels a text input and reports what was typed', async () => {
    const onChange = vi.fn()
    render(<FormField id="nick" label="Nickname" value="" onChange={onChange} maxLength={5} />)
    const input = screen.getByLabelText('Nickname')
    expect(input).toHaveClass('input')
    expect(input).toHaveAttribute('maxLength', '5')
    await userEvent.type(input, 'a')
    expect(onChange).toHaveBeenCalled()
    expect(input).not.toHaveAttribute('aria-describedby')
  })

  it('shows a hint under the input and links it for screen readers', () => {
    render(<FormField id="mail" label="Email" value="" onChange={vi.fn()} hint="Optional, really." />)
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('Optional, really.')
    expect(screen.getByText('Optional, really.')).toHaveAttribute('id', 'mail-hint')
  })

  it('picks a colour', async () => {
    const onChange = vi.fn()
    render(<ColorField id="colour" label="Favourite colour" value="#ff4fa0" onChange={onChange} />)
    const input = screen.getByLabelText('Favourite colour')
    expect(input).toHaveAttribute('type', 'color')
    expect(input).toHaveValue('#ff4fa0')
    fireEvent.change(input, { target: { value: '#000000' } })
    expect(onChange).toHaveBeenCalledWith('#000000')
  })
})

describe('EmojiPicker', () => {
  it('labels the field and its dialog with the given label', async () => {
    render(<EmojiPicker value="🎬" onChange={vi.fn()} label="Emoji" />)
    expect(screen.getByText('Emoji')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Emoji 🎬, tap to change' }))
    expect(screen.getByRole('dialog', { name: 'Pick an emoji' })).toBeInTheDocument()
  })

  it('shows the chosen avatar as one button and reports a new pick from the grid', async () => {
    const onChange = vi.fn()
    render(<EmojiPicker value="🦊" onChange={onChange} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Avatar 🦊, tap to change' }))
    const grid = screen.getByRole('dialog', { name: 'Pick an avatar' })
    expect(within(grid).getByRole('button', { name: '🦊' })).toHaveAttribute('aria-pressed', 'true')
    expect(within(grid).getByRole('button', { name: '🐼' })).toHaveAttribute('aria-pressed', 'false')
    await userEvent.click(within(grid).getByRole('button', { name: '🦄' }))
    expect(onChange).toHaveBeenCalledWith('🦄')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('closes the grid without picking when the close button is tapped', async () => {
    const onChange = vi.fn()
    render(<EmojiPicker value={DEFAULT_AVATAR} onChange={onChange} />)
    await userEvent.click(screen.getByRole('button', { name: /Avatar 🦊/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('offers a large set of avatars, grouped by theme', async () => {
    render(<EmojiPicker value={DEFAULT_AVATAR} onChange={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: /Avatar 🦊/ }))
    expect(AVATAR_GROUPS.map((group) => group.label)).toEqual([
      '🐾 Animals',
      '⚽ Sports',
      '🚀 Space',
      '🍕 Food',
      '🐉 Fantasy',
      '😀 Faces',
      '🎁 Treats',
      '🎵 Music',
      '🚗 Vehicles',
      '🌿 Nature',
      '⛅ Weather',
      '🏫 School',
      '💖 Symbols',
    ])
    expect(AVATARS.length).toBeGreaterThanOrEqual(240)
    expect(new Set(AVATARS).size).toBe(AVATARS.length)
    expect(screen.getByRole('group', { name: '⚽ Sports' })).toBeInTheDocument()
    expect(within(screen.getByRole('dialog')).getAllByRole('button', { pressed: false })).toHaveLength(AVATARS.length - 1)
    expect(screen.getByRole('button', { name: DEFAULT_AVATAR })).toHaveAttribute('aria-pressed', 'true')
  })

  it('keeps each picker separate', async () => {
    const Harness = () => {
      const [value, setValue] = useState('🦊')
      return (
        <>
          <EmojiPicker value={value} onChange={setValue} />
          <EmojiPicker value="🐼" onChange={() => {}} />
          <p data-testid="picked">{value}</p>
        </>
      )
    }
    render(<Harness />)
    const [first, second] = screen.getAllByRole('button', { name: /Avatar/ })
    expect(second).toHaveTextContent('🐼')
    await userEvent.click(first)
    await userEvent.click(screen.getByRole('button', { name: '🐸' }))
    expect(screen.getByTestId('picked')).toHaveTextContent('🐸')
    expect(first).toHaveTextContent('🐸')
    expect(second).toHaveTextContent('🐼')
  })
})
