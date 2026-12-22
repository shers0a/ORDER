import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api'
import { isDay } from './dates'
import type { EntryInput, FinanceCategory, FinanceEntry, FinanceMonth, MoneyKind, Rates } from './types'

export function useMonth(month: string) {
  return useQuery({
    queryKey: ['finance', 'month', month],
    queryFn: () => api.get<FinanceMonth>(`/api/finance/month?month=${month}`),
    placeholderData: (previous) => previous,
  })
}

export function useCategories() {
  return useQuery({ queryKey: ['finance', 'categories'], queryFn: () => api.get<FinanceCategory[]>('/api/finance/categories') })
}

export function useRates() {
  return useQuery({ queryKey: ['finance', 'rates'], queryFn: () => api.get<Rates>('/api/finance/rates') })
}

/** What the central bank publishes, for when no rates have arrived yet: any of these can be entered with a typed rate. */
export const currencyCodes = [
  'RON', 'EUR', 'USD', 'GBP', 'AED', 'AUD', 'BRL', 'CAD', 'CHF', 'CNY', 'CZK', 'DKK', 'EGP', 'HKD', 'HUF', 'IDR', 'ILS', 'INR',
  'ISK', 'JPY', 'KRW', 'MDL', 'MXN', 'MYR', 'NOK', 'NZD', 'PHP', 'PLN', 'RSD', 'RUB', 'SEK', 'SGD', 'THB', 'TRY', 'UAH', 'ZAR',
]

export type CategoryInput = Pick<FinanceCategory, 'name' | 'kind' | 'color'>

export function useFinanceMutations() {
  const qc = useQueryClient()
  // Settled, not only on success: a 404 means another device changed things, so refresh either way.
  const onSettled = () => Promise.all([
    qc.invalidateQueries({ queryKey: ['finance'] }),
    qc.invalidateQueries({ queryKey: ['activity'] }),
  ])
  const meta = { inlineErrors: true } // the dialogs show them
  return {
    save: useMutation({
      mutationFn: ({ id, input }: { id?: string; input: EntryInput }) =>
        id ? api.put<FinanceEntry>(`/api/finance/entries/${id}`, input) : api.post<FinanceEntry>('/api/finance/entries', input),
      onSettled, meta,
    }),
    remove: useMutation({ mutationFn: (id: string) => api.del(`/api/finance/entries/${id}`), onSettled, meta }),
    saveCategory: useMutation({
      mutationFn: ({ id, input }: { id?: string; input: CategoryInput }) =>
        id ? api.put<FinanceCategory>(`/api/finance/categories/${id}`, input) : api.post<FinanceCategory>('/api/finance/categories', input),
      onSettled, meta,
    }),
    removeCategory: useMutation({ mutationFn: (id: string) => api.del(`/api/finance/categories/${id}`), onSettled, meta }),
    addDefaults: useMutation({ mutationFn: () => api.post<FinanceCategory[]>('/api/finance/categories/defaults'), onSettled }),
  }
}

/** "1,234.50 RON" in English, "1.234,50 RON" in Romanian. */
export function formatMoney(amount: number, currency: string, locale: string, decimals = 2) {
  const n = new Intl.NumberFormat(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: 'always' }).format(amount)
  return `${n.replace('-', '−')} ${currency}`
}

/**
 * An amount as people type it, in either language: "12.5", "12,50", "1.234,50", "1,234.50", "1 234". Null if it isn't
 * clearly one. A separator before exactly three digits means thousands, so "1.234" is 1234; but "0.500" and
 * "1.234.5" are typos, not guesses to make with someone's money.
 */
export function parseAmount(text: string): number | null {
  const s = text.trim().replace(/(?<=\d)\s(?=\d{3}(?!\d))/g, '')
  const m = /^(\d+|[1-9]\d{0,2}(?:\.\d{3})+)(?:,(\d{0,2}))?$/.exec(s) // 1.234,50
    ?? /^(\d+|[1-9]\d{0,2}(?:,\d{3})+)(?:\.(\d{0,2}))?$/.exec(s) // 1,234.50
  return m && Number(`${m[1].replace(/[.,]/g, '')}.${m[2] || '0'}`)
}

/** An exchange rate: always a plain decimal, with a point or a comma. */
export function parseRate(text: string): number | null {
  const s = text.trim().replace(',', '.')
  return /^\d+(\.\d+)?$/.test(s) && Number(s) > 0 ? Number(s) : null
}

export const isMonth = (s: string | null): s is string => !!s && /^\d{4}-\d{2}$/.test(s) && isDay(`${s}-01`)

export function addMonths(month: string, n: number) {
  const d = new Date(`${month}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + n)
  return d.toISOString().slice(0, 7)
}

/** What each category adds up to, biggest first; entries without one are under null. */
export function byCategory(entries: FinanceEntry[], kind: MoneyKind) {
  const cents = new Map<string | null, number>()
  for (const e of entries) {
    if (e.kind === kind) cents.set(e.categoryId, (cents.get(e.categoryId) ?? 0) + Math.round(e.ron * 100))
  }
  return [...cents].map(([id, c]) => ({ id, total: c / 100 })).sort((a, b) => b.total - a.total)
}
