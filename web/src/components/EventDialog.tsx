import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../api'
import { dayOf, eventColors, evStyle, isHexColor, useEventMutations } from '../calendar'
import { addDays, daysBetween, displayDay } from '../dates'
import { notify } from '../toast'
import type { EventInput, Occurrence, Repeat } from '../types'
import { Field, FormError, IntInput } from './Field'

const repeats: Repeat[] = ['none', 'daily', 'weekly', 'monthly', 'yearly']

/** Form state: dates and times edited separately, as the inputs need them. */
type Draft = {
  title: string
  allDay: boolean
  startDay: string
  startTime: string
  endDay: string
  endTime: string
  location: string
  description: string
  color: string | null
  repeat: Repeat
  repeatInterval: number
  repeatUntil: string
}

const hhmm = (t: string) => t.slice(11, 16)

function toDraft(e: EventInput): Draft {
  return {
    title: e.title,
    allDay: e.allDay,
    startDay: dayOf(e.start),
    startTime: hhmm(e.start),
    endDay: dayOf(e.end),
    endTime: hhmm(e.end),
    location: e.location ?? '',
    description: e.description ?? '',
    color: e.color,
    repeat: e.repeat,
    repeatInterval: e.repeatInterval,
    repeatUntil: e.repeatUntil ?? '',
  }
}

function toInput(d: Draft): EventInput {
  return {
    title: d.title,
    allDay: d.allDay,
    start: d.allDay ? `${d.startDay}T00:00:00` : `${d.startDay}T${d.startTime}:00`,
    end: d.allDay ? `${d.endDay}T00:00:00` : `${d.endDay}T${d.endTime}:00`,
    location: d.location || null,
    description: d.description || null,
    color: d.color,
    repeat: d.repeat,
    repeatInterval: d.repeatInterval,
    repeatUntil: d.repeat !== 'none' && d.repeatUntil ? d.repeatUntil : null,
  }
}

/** Edits the event behind `occurrence`, or creates one from `initial`. */
export function EventDialog({ occurrence, initial, onClose }: { occurrence?: Occurrence; initial?: EventInput; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const event = occurrence?.event
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState<Draft>(() => toDraft(event ?? initial!))
  const [confirmDelete, setConfirmDelete] = useState(false)
  const { save, remove } = useEventMutations()
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }))
  // A repeating event is edited as a whole, but opened from one of its days. Its form shows that day, with the dates
  // locked: changing them would move every occurrence, so that takes a deliberate click, which shows the first dates.
  const isSeries = !!event && event.repeat !== 'none'
  const [datesLocked, setDatesLocked] = useState(isSeries)
  const offset = datesLocked && occurrence ? daysBetween(dayOf(occurrence.event.start), dayOf(occurrence.start)) : 0
  const shown = (day: string) => (offset && day ? addDays(day, offset) : day)
  // Where focus goes back to when the dialog closes: the chip or button that opened it.
  const [opener] = useState(() => document.activeElement as HTMLElement | null)

  useEffect(() => {
    dialog.current?.showModal()
    // showModal focuses the first control, which for a repeating event is the "move the series" link.
    dialog.current?.querySelector<HTMLInputElement>('input[name=title]')?.focus()
  }, [])

  /** Closing goes through the <dialog> itself, so Escape, Cancel and Save all end up in onDialogClose. */
  const close = () => dialog.current?.close()
  const onDialogClose = () => {
    onClose()
    if (opener?.isConnected) opener.focus()
  }

  /** Deleted on another device meanwhile: say so and get out of the way, there is nothing left to edit. */
  const onError = (error: unknown) => {
    if (error instanceof ApiError && error.status === 404) {
      notify(t('calendar.goneTitle'), t('calendar.gone'))
      close()
    }
  }

  /** Deleting what another device already deleted: it's gone, as asked. */
  const closeIfGone = (error: unknown) => {
    if (error instanceof ApiError && error.status === 404) close()
  }

  /** The link that unlocks the dates disappears with the click, so focus moves on to the first date. */
  const unlockDates = () => {
    setDatesLocked(false)
    requestAnimationFrame(() => dialog.current?.querySelector<HTMLInputElement>('input[type=date]')?.focus())
  }

  /** Moving the start moves the end with it, keeping the length. */
  const moveStart = (day: string, time: string) => {
    setDraft((d) => {
      const oldStart = new Date(`${d.startDay}T${d.startTime}:00Z`).getTime()
      const oldEnd = new Date(`${d.endDay}T${d.endTime}:00Z`).getTime()
      const newStart = new Date(`${day}T${time}:00Z`).getTime()
      if (Number.isNaN(newStart) || Number.isNaN(oldStart) || Number.isNaN(oldEnd)) return { ...d, startDay: day, startTime: time }
      const end = new Date(newStart + Math.max(0, oldEnd - oldStart)).toISOString()
      return { ...d, startDay: day, startTime: time, endDay: end.slice(0, 10), endTime: end.slice(11, 16) }
    })
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    // No longer repeating, and the dates never touched: the one event left is the day on screen, not the series' first.
    const final = draft.repeat === 'none' ? { ...draft, startDay: shown(draft.startDay), endDay: shown(draft.endDay) } : draft
    save.mutate({ id: event?.id, input: toInput(final) }, { onSuccess: close, onError })
  }

  return (
    <dialog ref={dialog} className="dialog" onClose={onDialogClose}>
      <form onSubmit={submit} className="form">
        <h2>{event ? t('calendar.editEvent') : t('calendar.newEvent')}</h2>
        {event && isSeries && (
          <div className="series-note small">
            <p>
              ↻ {t('calendar.repeatsSince', {
                how: event.repeatInterval === 1
                  ? t(`tasks.repeats.${event.repeat}`).toLowerCase()
                  : `${t('tasks.every')} ${event.repeatInterval} ${t(`tasks.units.${event.repeat}`, { count: event.repeatInterval })}`,
                date: displayDay(dayOf(event.start), i18n.language, { day: 'numeric', month: 'short', year: 'numeric' }),
              })}
            </p>
            <p className="muted">{t(draft.repeat === 'none' ? 'calendar.seriesEndsNote' : datesLocked ? 'calendar.seriesNote' : 'calendar.seriesDatesNote')}</p>
            {datesLocked && (
              <button type="button" className="link-btn" onClick={unlockDates}>{t('calendar.moveSeries')}</button>
            )}
          </div>
        )}

        <Field label={t('calendar.title')} name="title" value={draft.title} onChange={(e) => set('title', e.target.value)}
          required maxLength={200} autoFocus error={save.error} />

        <label className="check-row">
          <input type="checkbox" checked={draft.allDay} onChange={(e) => set('allDay', e.target.checked)} />
          {t('calendar.allDay')}
        </label>

        <div className="two-col">
          <Field label={t('calendar.start')} name="start" error={save.error}>
            <div className="datetime">
              <input type="date" required disabled={datesLocked} value={shown(draft.startDay)} aria-label={`${t('calendar.start')}: ${t('calendar.date')}`}
                onChange={(e) => moveStart(e.target.value, draft.startTime)} />
              {!draft.allDay && (
                <input type="time" required value={draft.startTime} aria-label={`${t('calendar.start')}: ${t('calendar.time')}`}
                  onChange={(e) => moveStart(draft.startDay, e.target.value)} />
              )}
            </div>
          </Field>
          <Field label={t('calendar.end')} name="end" error={save.error}>
            <div className="datetime">
              <input type="date" required disabled={datesLocked} value={shown(draft.endDay)} min={shown(draft.startDay)} aria-label={`${t('calendar.end')}: ${t('calendar.date')}`}
                onChange={(e) => set('endDay', e.target.value)} />
              {!draft.allDay && (
                <input type="time" required value={draft.endTime} aria-label={`${t('calendar.end')}: ${t('calendar.time')}`}
                  onChange={(e) => set('endTime', e.target.value)} />
              )}
            </div>
          </Field>
        </div>

        <Field label={t('calendar.location')} name="location" value={draft.location} maxLength={200}
          onChange={(e) => set('location', e.target.value)} error={save.error} />

        <label className="field">
          <span className="field-label">{t('calendar.description')}</span>
          <textarea rows={3} value={draft.description} onChange={(e) => set('description', e.target.value)} />
        </label>

        <div className="field">
          <span className="field-label">{t('calendar.color')}</span>
          <div className="swatches" role="radiogroup" aria-label={t('calendar.color')}>
            {[null, ...eventColors].map((c) => (
              <button key={c ?? 'default'} type="button" role="radio" aria-checked={draft.color === c}
                aria-label={t(`calendar.colors.${c ?? 'default'}`)} title={t(`calendar.colors.${c ?? 'default'}`)}
                className="swatch" style={evStyle(c)} onClick={() => set('color', c)} />
            ))}
            {/* Any other color: the system color picker, under a rainbow swatch until one is picked. */}
            <label className={`swatch swatch-custom ${isHexColor(draft.color) ? 'is-picked' : ''}`} title={t('calendar.colors.custom')}
              style={isHexColor(draft.color) ? evStyle(draft.color) : undefined}>
              <input type="color" aria-label={t('calendar.colors.custom')}
                value={isHexColor(draft.color) ? draft.color.toLowerCase() : '#3b7dd8'} onChange={(e) => set('color', e.target.value)} />
            </label>
          </div>
        </div>

        <div className="field">
          <span className="field-label">{t('tasks.repeat')}</span>
          <div className="row">
            <select aria-label={t('tasks.repeat')} value={draft.repeat} onChange={(e) => set('repeat', e.target.value as Repeat)}>
              {repeats.map((r) => <option key={r} value={r}>{t(`tasks.repeats.${r}`)}</option>)}
            </select>
            {draft.repeat !== 'none' && (
              <>
                <span className="muted">{t('tasks.every')}</span>
                <IntInput min={1} max={365} className="num" aria-label={t('tasks.interval')} value={draft.repeatInterval}
                  onValue={(n) => set('repeatInterval', n)} />
                <span className="muted">{t(`tasks.units.${draft.repeat}`, { count: draft.repeatInterval })}</span>
              </>
            )}
          </div>
          {draft.repeat !== 'none' && (
            <label className="row">
              <span className="muted">{t('calendar.repeatUntil')}</span>
              <input type="date" className="auto" value={draft.repeatUntil} min={draft.startDay}
                onChange={(e) => set('repeatUntil', e.target.value)} />
              {!draft.repeatUntil && <span className="muted">({t('calendar.forever')})</span>}
            </label>
          )}
        </div>

        <FormError error={save.error ?? remove.error} fields={['title', 'start', 'end', 'location']} />
        <div className="row">
          <button className="btn btn-primary" disabled={save.isPending}>{t('common.save')}</button>
          <button type="button" className="btn" onClick={close}>{t('common.cancel')}</button>
          <span className="spacer" />
          {event && (
            <button type="button" className="btn btn-danger"
              onClick={() => (confirmDelete ? remove.mutate(event.id, { onSuccess: close, onError: closeIfGone }) : setConfirmDelete(true))}>
              {confirmDelete ? t('common.confirmDelete') : t('common.delete')}
            </button>
          )}
        </div>
      </form>
    </dialog>
  )
}
