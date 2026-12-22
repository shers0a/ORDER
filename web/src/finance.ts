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
  return `${n} ${currency}`
}

/**
 * An amount as people type it, in either language: "12.5", "12,50", "1.234,50", "1,234.50", "1 234". Null if it isn't
 * one. With only one kind of separator, exactly three digits after it mean thousands: "1.234" is 1234.
 */
export function parseAmount(text: string): number | null {
  const s = text.replace(/\s/g, '')
  if (!/^\d[\d.,]*$/.test(s)) return null
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','))
  if (last < 0) return Number(s)
  const separators = s.match(/[.,]/g)!
  const mixed = new Set(separators).size > 1
  const thousands = !mixed && (separators.length > 1 || s.length - last - 1 === 3)
  const whole = (thousands ? s : s.slice(0, last)).replace(/[.,]/g, '')
  const cents = thousands ? '' : s.slice(last + 1)
  return cents.length > 2 ? null : Number(`${whole}.${cents || '0'}`)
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
