import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { dayOf, eventColors, useEventMutations } from '../calendar'
import type { CalendarEvent, EventInput, Repeat } from '../types'
import { Field, FormError } from './Field'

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

export function EventDialog({ event, initial, onClose }: { event?: CalendarEvent; initial?: EventInput; onClose: () => void }) {
  const { t } = useTranslation()
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState<Draft>(() => toDraft(event ?? initial!))
  const [confirmDelete, setConfirmDelete] = useState(false)
  const { save, remove } = useEventMutations()
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }))

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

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
    save.mutate({ id: event?.id, input: toInput(draft) }, { onSuccess: onClose })
  }

  return (
    <dialog ref={dialog} className="dialog" onClose={onClose} onCancel={onClose}>
      <form onSubmit={submit} className="form">
        <h2>{event ? t('calendar.editEvent') : t('calendar.newEvent')}</h2>
        {event && event.repeat !== 'none' && <p className="muted small">{t('calendar.seriesNote')}</p>}

        <Field label={t('calendar.title')} name="title" value={draft.title} onChange={(e) => set('title', e.target.value)}
          required maxLength={200} autoFocus error={save.error} />

        <label className="check-row">
          <input type="checkbox" checked={draft.allDay} onChange={(e) => set('allDay', e.target.checked)} />
          {t('calendar.allDay')}
        </label>

        <div className="two-col">
          <Field label={t('calendar.start')} name="start" error={save.error}>
            <div className="datetime">
              <input type="date" required value={draft.startDay} onChange={(e) => moveStart(e.target.value, draft.startTime)} />
              {!draft.allDay && (
                <input type="time" required value={draft.startTime} onChange={(e) => moveStart(draft.startDay, e.target.value)} />
              )}
            </div>
          </Field>
          <Field label={t('calendar.end')} name="end" error={save.error}>
            <div className="datetime">
              <input type="date" required value={draft.endDay} min={draft.startDay} onChange={(e) => set('endDay', e.target.value)} />
              {!draft.allDay && <input type="time" required value={draft.endTime} onChange={(e) => set('endTime', e.target.value)} />}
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
              <button key={c ?? 'default'} type="button" role="radio" aria-checked={draft.color === c} aria-label={c ?? 'default'}
                className={`swatch ev-${c ?? 'default'}`} onClick={() => set('color', c)} />
            ))}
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
                <input type="number" min={1} max={365} className="num" aria-label={t('tasks.every')} value={draft.repeatInterval}
                  onChange={(e) => set('repeatInterval', Math.max(1, Number(e.target.value)))} />
                <span className="muted">{t(`tasks.units.${draft.repeat}`)}</span>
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
          <button type="button" className="btn" onClick={onClose}>{t('common.cancel')}</button>
          <span className="spacer" />
          {event && (
            <button type="button" className="btn btn-danger"
              onClick={() => (confirmDelete ? remove.mutate(event.id, { onSuccess: onClose }) : setConfirmDelete(true))}>
              {confirmDelete ? t('common.confirmDelete') : t('common.delete')}
            </button>
          )}
        </div>
      </form>
    </dialog>
  )
}
