import { useSyncExternalStore } from 'react'
import i18n from './i18n'
import { ApiError } from './api'

/** Red pop-ups for errors that no form on screen is showing (a failed load, a tick that didn't save). */
export type Toast = { id: number; title: string; message: string }

let toasts: Toast[] = []
let nextId = 1
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function dismiss(id: number) {
  toasts = toasts.filter((t) => t.id !== id)
  emit()
}

export function notify(title: string, message: string) {
  // The same failure twice (a retry, two queries) is one pop-up.
  if (toasts.some((t) => t.title === title && t.message === message)) return
  const id = nextId++
  toasts = [...toasts.slice(-3), { id, title, message }]
  emit()
  setTimeout(() => dismiss(id), 10_000)
}

export function useToasts() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => toasts,
  )
}

/** "Error 400 · Bad request" and what exactly was wrong, in the user's language. */
export function notifyError(error: unknown) {
  const t = i18n.t.bind(i18n)
  if (!(error instanceof ApiError)) {
    notify(t('errors.title'), error instanceof Error ? error.message : t('errors.generic'))
    return
  }
  const name = t(`errors.http.${error.status}`, { defaultValue: '' })
  const title = error.status === 0 ? t('errors.http.0') : [`${t('errors.title')} ${error.status}`, name].filter(Boolean).join(' · ')
  const fieldErrors = Object.entries(error.fields).map(
    ([field, codes]) => `${t(`errors.fields.${field}`, { defaultValue: field })}: ${t(`errors.${codes[0]}`, { defaultValue: t('errors.invalid') })}`,
  )
  notify(title, fieldErrors.length ? fieldErrors.join(' ') : t(`errors.${error.code()}`, { defaultValue: t('errors.generic') }))
}
