export type CurrencyCode = 'HUF' | 'USD' | 'ILS' | 'EUR'

/** The currencies a family can pick, in the order they are listed. ILS shows as NIS. */
export const CURRENCIES: { code: CurrencyCode; label: string }[] = [
  { code: 'HUF', label: 'HUF (Ft)' },
  { code: 'USD', label: 'USD ($)' },
  { code: 'ILS', label: 'NIS (₪)' },
  { code: 'EUR', label: 'EUR (€)' },
]

/** The short name shown for a currency: "NIS" for ILS, otherwise its code. */
export function currencyLabel(code: string): string {
  return code === 'ILS' ? 'NIS' : code
}

/** An amount of money such as "5 000 Ft" or "$5.00": no decimals for HUF, two for the others. */
export function formatMoney(amount: number, currency: string): string {
  const huf = currency === 'HUF'
  return new Intl.NumberFormat(huf ? 'hu-HU' : 'en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: huf ? 0 : 2,
    maximumFractionDigits: huf ? 0 : 2,
    // 'always' keeps the thousands apart in four-digit forint amounts; older typings only know booleans.
    useGrouping: 'always',
  } as unknown as Intl.NumberFormatOptions).format(amount)
}
