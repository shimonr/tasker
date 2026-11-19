import type { Badge } from '../types'
import { takeNewBadges } from './badges'

const badge = (key: string, earned: boolean): Badge => ({ key, title: `Badge ${key}`, emoji: '🏅', earned })

describe('takeNewBadges', () => {
  beforeEach(() => localStorage.clear())

  it('is silent on the first visit and remembers the badges already earned', () => {
    const fresh = takeNewBadges(2, [badge('first_task', true), badge('streak_3', false)])
    expect(fresh).toEqual([])
    expect(localStorage.getItem('badges-seen:2')).toBe(JSON.stringify(['first_task']))
  })

  it('celebrates only the badges earned since the last visit, and then remembers them', () => {
    takeNewBadges(2, [badge('first_task', true), badge('streak_3', false)])
    const fresh = takeNewBadges(2, [badge('first_task', true), badge('streak_3', true)])
    expect(fresh).toEqual([badge('streak_3', true)])
    expect(takeNewBadges(2, [badge('first_task', true), badge('streak_3', true)])).toEqual([])
  })

  it('keeps each kid separate', () => {
    takeNewBadges(2, [badge('first_task', true)])
    expect(takeNewBadges(3, [badge('first_task', true)])).toEqual([])
    expect(localStorage.getItem('badges-seen:3')).toBe(JSON.stringify(['first_task']))
  })

  it('starts again when the stored value is damaged', () => {
    localStorage.setItem('badges-seen:2', '{not json')
    expect(takeNewBadges(2, [badge('first_task', true)])).toEqual([badge('first_task', true)])
    localStorage.setItem('badges-seen:2', '5')
    expect(takeNewBadges(2, [badge('first_task', true)])).toEqual([badge('first_task', true)])
  })

  it('uses the storage it is given', () => {
    const storage = { getItem: vi.fn(() => JSON.stringify(['old'])), setItem: vi.fn() } as unknown as Storage
    expect(takeNewBadges(7, [badge('old', true), badge('new', true)], storage)).toEqual([badge('new', true)])
    expect(storage.setItem).toHaveBeenCalledWith('badges-seen:7', JSON.stringify(['old', 'new']))
  })
})
