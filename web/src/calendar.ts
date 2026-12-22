import { useEffect, useState, type CSSProperties } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './api'
import { addDays } from './dates'
import type { CalendarData, CalendarEvent, EventInput, Occurrence } from './types'

export function useCalendar(from: string, to: string) {
  return useQuery({
    queryKey: ['calendar', from, to],
    queryFn: () => api.get<CalendarData>(`/api/calendar?from=${from}&to=${to}`),
    placeholderData: (previous) => previous, // keep the old month on screen while the next one loads
  })
}

export function useEventMutations() {
  const qc = useQueryClient()
  // Settled, not only on success: a 404 means another device changed things, so refresh either way.
  const onSettled = () => Promise.all([
    qc.invalidateQueries({ queryKey: ['calendar'] }),
    qc.invalidateQueries({ queryKey: ['activity'] }),
  ])
  return {
    save: useMutation({
      mutationFn: ({ id, input }: { id?: string; input: EventInput }) =>
        id ? api.put<CalendarEvent>(`/api/calendar/events/${id}`, input) : api.post<CalendarEvent>('/api/calendar/events', input),
      onSettled,
      meta: { inlineErrors: true }, // the event dialog shows them
    }),
    remove: useMutation({ mutationFn: (id: string) => api.del(`/api/calendar/events/${id}`), onSettled, meta: { inlineErrors: true } }),
  }
}

/** The swatches; an event can also have any "#rrggbb" the user picks. */
export const eventColors = ['blue', 'green', 'orange', 'red', 'purple', 'pink', 'gray'] as const

export const isHexColor = (c: string | null): c is string => !!c && /^#[0-9a-f]{6}$/i.test(c)

/**
 * The style that paints something in an event's color: --ev is the color, --ev-fg the text on top of it.
 * Swatches are tuned for light and dark themes; a picked color gets dark or light text, whichever reads better.
 */
export function evStyle(color: string | null): CSSProperties {
  if (isHexColor(color)) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
    return { '--ev': color, '--ev-fg': luminance > 0.6 ? '#1d1d1b' : '#fff' } as CSSProperties
  }
  const preset = (eventColors as readonly string[]).includes(color ?? '') ? color : 'default'
  return { '--ev': `var(--ev-${preset})` } as CSSProperties
}

/** "2026-12-21T09:30:00" → day "2026-12-21", minutes since midnight 570. */
export const dayOf = (t: string) => t.slice(0, 10)
export const minutesOf = (t: string) => Number(t.slice(11, 13)) * 60 + Number(t.slice(14, 16))
export const at = (day: string, minutes: number) =>
  `${day}T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}:00`

export function formatTime(t: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(new Date(`${t.slice(0, 19)}Z`))
}

/** Does this occurrence cover the day? All-day ends are inclusive; a timed event ending at 00:00 does not reach that day. */
export function onDay(o: Occurrence, day: string) {
  const startDay = dayOf(o.start)
  const endDay = dayOf(o.end)
  if (o.event.allDay) return startDay <= day && day <= endDay
  if (startDay === day) return true
  return startDay < day && (endDay > day || (endDay === day && minutesOf(o.end) > 0))
}

/** Shown in the all-day row: all-day events, and timed ones that span whole days in between. */
export function isAllDayOn(o: Occurrence, day: string) {
  return o.event.allDay || (dayOf(o.start) < day && dayOf(o.end) > day)
}

export type Placed = { occurrence: Occurrence; top: number; height: number; left: number; width: number }

/**
 * Lays out one day's timed events in a time grid: minutes from midnight for top/height,
 * side by side (left/width as fractions) where they overlap.
 */
export function layoutDay(occurrences: Occurrence[], day: string): Placed[] {
  const nextDay = addDays(day, 1)
  const segments = occurrences
    .filter((o) => !isAllDayOn(o, day) && !o.event.allDay && onDay(o, day))
    .map((o) => {
      const start = dayOf(o.start) < day ? 0 : minutesOf(o.start)
      const end = dayOf(o.end) >= nextDay ? 1440 : minutesOf(o.end)
      return { occurrence: o, start, end: Math.max(end, start + 15) } // very short events stay clickable
    })
    .sort((a, b) => a.start - b.start || b.end - a.end)

  const placed: Placed[] = []
  let cluster: { seg: (typeof segments)[number]; col: number }[] = []
  let clusterEnd = -1
  const flush = () => {
    const cols = Math.max(0, ...cluster.map((c) => c.col)) + 1
    for (const { seg, col } of cluster) {
      placed.push({ occurrence: seg.occurrence, top: seg.start, height: seg.end - seg.start, left: col / cols, width: 1 / cols })
    }
    cluster = []
  }

  for (const seg of segments) {
    if (seg.start >= clusterEnd) flush()
    // first column whose last event has ended
    let col = 0
    while (cluster.some((c) => c.col === col && c.seg.end > seg.start)) col++
    cluster.push({ seg, col })
    clusterEnd = Math.max(clusterEnd, seg.end)
  }
  flush()
  return placed
}

/** A new event on `day`, starting at `minutes` (or 09:00), one hour long. */
export function newEvent(day: string, minutes = 9 * 60, allDay = false): EventInput {
  const start = Math.min(minutes, 23 * 60)
  return {
    title: '', allDay, start: at(day, start), end: at(day, Math.min(start + 60, 23 * 60 + 59)), location: null, description: null,
    color: null, repeat: 'none', repeatInterval: 1, repeatUntil: null,
  }
}

/** Minutes since midnight in the user's time zone, updated every minute. */
export function useNow(timeZone: string) {
  const read = () => {
    const parts = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: 'numeric', hourCycle: 'h23', timeZone }).format(new Date())
    return minutesOf(`0000-00-00T${parts}`)
  }
  const [now, setNow] = useState(read)
  useEffect(() => {
    const id = setInterval(() => setNow(read()), 60_000)
    return () => clearInterval(id)
  }, [timeZone]) // eslint-disable-line react-hooks/exhaustive-deps
  return now
}
