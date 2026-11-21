import { celebrationsEnabled, setCelebrationsEnabled } from './celebrations'

describe('celebrations switch', () => {
  beforeEach(() => localStorage.clear())

  it('is on until someone switches it off on this device', () => {
    expect(celebrationsEnabled()).toBe(true)
    setCelebrationsEnabled(false)
    expect(localStorage.getItem('celebrations')).toBe('false')
    expect(celebrationsEnabled()).toBe(false)
    setCelebrationsEnabled(true)
    expect(celebrationsEnabled()).toBe(true)
  })
})
