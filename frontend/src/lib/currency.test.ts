import { CURRENCIES, currencyLabel, formatMoney } from './currency'

const plain = (text: string) => text.replace(/\u00a0|\u202f/g, ' ')

describe('currency', () => {
  it('lists the currencies in order, with ILS shown as NIS', () => {
    expect(CURRENCIES).toEqual([
      { code: 'HUF', label: 'HUF (Ft)' },
      { code: 'USD', label: 'USD ($)' },
      { code: 'ILS', label: 'NIS (₪)' },
      { code: 'EUR', label: 'EUR (€)' },
    ])
  })

  it('formats forints without decimals and groups the thousands', () => {
    expect(plain(formatMoney(5000, 'HUF'))).toBe('5 000 Ft')
    expect(plain(formatMoney(1500000, 'HUF'))).toBe('1 500 000 Ft')
  })

  it('formats the other currencies with two decimals', () => {
    expect(formatMoney(5, 'USD')).toBe('$5.00')
    expect(formatMoney(12.5, 'ILS')).toBe('₪12.50')
    expect(formatMoney(1234.5, 'EUR')).toBe('€1,234.50')
  })

  it('shortens ILS to NIS and keeps the other codes', () => {
    expect(currencyLabel('ILS')).toBe('NIS')
    expect(currencyLabel('HUF')).toBe('HUF')
    expect(currencyLabel('USD')).toBe('USD')
  })
})
