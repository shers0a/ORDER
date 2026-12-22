import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { TFunction } from 'i18next'
import { api } from './api'
import { docKey } from './drafts'
import type { JournalPage, JournalSummary, Note, NoteSummary, NoteText, NotesData, PageText } from './types'

export const noteUrl = (id: string) => `/api/notes/${id}`
export const pageUrl = (day: string) => `/api/journal/${day}`

/** What a mood of 1 to 5 looks like. */
export const moodFaces = ['😞', '🙁', '😐', '🙂', '😄']

/** A note without a title goes by its first words. */
export const noteTitle = (n: Pick<NoteSummary, 'title' | 'excerpt'>, t: TFunction) => n.title.trim() || n.excerpt || t('notes.untitled')

export const noteKind = {
  pick: ({ title, body, tags, pinned }: NoteText): NoteText => ({ title, body, tags, pinned }),
  isEmpty: (n: NoteText) => !n.title.trim() && !n.body.trim() && n.tags.length === 0,
}
export const pageKind = {
  pick: ({ body, mood }: PageText): PageText => ({ body, mood }),
  isEmpty: (p: PageText) => !p.body.trim() && p.mood === null,
}

export function useNotes(q: string, tag: string) {
  const query = new URLSearchParams({ ...(q && { q }), ...(tag && { tag }) }).toString()
  return useQuery({
    queryKey: ['notes', 'list', q, tag],
    queryFn: () => api.get<NotesData>(`/api/notes${query && `?${query}`}`),
    placeholderData: (previous) => previous,
  })
}

/** Notes started in this tab: the server hasn't heard of them until the first words are saved. */
const started = new Set<string>()

export function startNote(): string {
  // Not crypto.randomUUID: browsers offer that only over https or localhost, and a VPN address is neither.
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const id = [...b].map((x) => x.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
  started.add(id)
  return id
}

export const blankNote = (id: string): Note => ({ id, title: '', body: '', tags: [], pinned: false, updatedAt: '', version: null })

export function useNote(id: string) {
  return useQuery({
    queryKey: docKey(noteUrl(id)),
    queryFn: () => api.get<Note>(noteUrl(id)),
    // Never fetched while it only exists here; the first save puts it in the cache.
    initialData: () => (started.has(id) ? blankNote(id) : undefined),
    enabled: (query) => query.state.data?.version !== null,
    meta: { inlineErrors: true },
  })
}

export function usePage(day: string) {
  return useQuery({ queryKey: docKey(pageUrl(day)), queryFn: () => api.get<JournalPage>(pageUrl(day)) })
}

export function useWrittenDays(from: string, to: string) {
  return useQuery({
    queryKey: ['journal', 'list', from, to],
    queryFn: () => api.get<JournalSummary[]>(`/api/journal?from=${from}&to=${to}`),
    placeholderData: (previous) => previous,
  })
}

export function useJournalSearch(q: string) {
  return useQuery({
    queryKey: ['journal', 'list', 'search', q],
    queryFn: () => api.get<JournalSummary[]>(`/api/journal/search?${new URLSearchParams({ q })}`),
    enabled: q !== '',
    placeholderData: (previous) => previous,
  })
}

export function useEarlierYears(day: string) {
  return useQuery({ queryKey: ['journal', 'list', 'earlier', day], queryFn: () => api.get<JournalSummary[]>(`/api/journal/${day}/earlier`) })
}

/** The value, once it has stopped changing for a moment: one search per pause, not per key. */
export function useSettled<T>(value: T, delay = 250): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), delay)
    return () => window.clearTimeout(timer)
  }, [value, delay])
  return settled
}
