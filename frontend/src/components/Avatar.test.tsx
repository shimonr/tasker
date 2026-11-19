import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import Avatar from './Avatar'

describe('Avatar', () => {
  it('shows the photo when there is one', () => {
    const { container } = render(<Avatar user={{ id: 1, avatar: '🦊', avatar_photo: 'data:image/png;base64,AAAA', color: '#fff' }} />)
    expect(container.querySelector('img')).toHaveAttribute('src', 'data:image/png;base64,AAAA')
    expect(container.textContent).toBe('')
  })

  it('uses no background colour when the person has not picked one', () => {
    const { container } = render(<Avatar user={{ id: 1, avatar: '🦊', avatar_photo: null, color: null }} />)
    expect(container.firstElementChild).toHaveTextContent('🦊')
    expect(container.firstElementChild).not.toHaveAttribute('style')
  })

  it('falls back to the emoji on the person colour when there is no photo', () => {
    const { container } = render(<Avatar user={{ id: 1, avatar: '🦄', avatar_photo: null, color: '#123456' }} />)
    expect(container.querySelector('img')).toBeNull()
    expect(container.firstElementChild).toHaveTextContent('🦄')
    expect(container.firstElementChild).toHaveStyle({ backgroundColor: 'rgb(18, 52, 86)' })
  })
})
