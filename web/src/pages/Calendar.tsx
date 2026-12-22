import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import { useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useMe } from '../auth'
import { dayOf, evStyle, formatTime, isAllDayOn, layoutDay, newEvent, onDay, useCalendar, useNow } from '../calendar'
import { EventDialog } from '../components/EventDialog'
import { NoSuchDate } from '../components/Oops'
import { addDays, displayDay, isDay, todayIn, weekday } from '../dates'
import { useTaskMutations } from '../todo'
import type { CalendarData, EventInput, Occurrence, TaskDue } from '../types'

const views = ['month', 'week', 'day'] as const
type View = (typeof views)[number]
type Dialog = { occurrence?: Occurrence; initial?: EventInput } | null

const HOUR = 48 // px per hour in the time grid

/** /calendar?view=month&date=2026-12-20; a hand-edited or broken link gets the "no such date" page, not a crash. */
export function Calendar() {
  const me = useMe()
  const [params] = useSearchParams()
  const date = params.get('date')
  const view = params.get('view')
  if (date !== null && !isDay(date)) return <NoSuchDate value={date} />
  if (view !== null && !(views as readonly string[]).includes(view)) return <NoSuchDate value={view} />
  return (
    <CalendarPage date={date ?? todayIn(me.timeZone)}
      view={(view as View | null) ?? (window.matchMedia('(max-width: 760px)').matches ? 'day' : 'month')} />
  )
}

function CalendarPage({ view, date }: { view: View; date: string }) {
  const { t, i18n } = useTranslation()
  const me = useMe()
  const today = todayIn(me.timeZone)
  const [, setParams] = useSearchParams()
  const [dialog, setDialog] = useState<Dialog>(null)

  const go = (next: { view?: View; date?: string }, replace = false) =>
    setParams({ view: next.view ?? view, date: next.date ?? date }, { replace })

  const monday = addDays(date, -weekday(date))
  const monthStart = `${date.slice(0, 7)}-01`
  const range =
    view === 'month'
      ? { from: addDays(monthStart, -weekday(monthStart)), to: addDays(monthStart, -weekday(monthStart) + 41) }
      : view === 'week'
        ? { from: monday, to: addDays(monday, 6) }
        : { from: date, to: date }
  const data = useCalendar(range.from, range.to)

  const step = (dir: 1 | -1) => {
    if (view === 'day') return go({ date: addDays(date, dir) })
    if (view === 'week') return go({ date: addDays(date, 7 * dir) })
    const d = new Date(`${monthStart}T00:00:00Z`)
    d.setUTCMonth(d.getUTCMonth() + dir)
    go({ date: d.toISOString().slice(0, 10) })
  }

  const title =
    view === 'month'
      ? displayDay(monthStart, i18n.language, { month: 'long', year: 'numeric' })
      : view === 'week'
        ? weekTitle(monday, i18n.language)
        : displayDay(date, i18n.language, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

  const open = (o: Occurrence) => setDialog({ occurrence: o })
  const create = (day: string, minutes?: number, allDay = false) => setDialog({ initial: newEvent(day, minutes, allDay) })

  return (
    <div className="calendar-page">
      <header className="cal-head">
        <h1 className="capitalize">{title}</h1>
        <div className="row">
          <div className="btn-group">
            <button className="btn btn-small" onClick={() => step(-1)} aria-label={t('calendar.previous')}>‹</button>
            <button className="btn btn-small" onClick={() => go({ date: today })}>{t('calendar.today')}</button>
            <button className="btn btn-small" onClick={() => step(1)} aria-label={t('calendar.next')}>›</button>
          </div>
          <div className="btn-group" role="tablist">
            {views.map((v) => (
              <button key={v} role="tab" aria-selected={view === v} className={`btn btn-small ${view === v ? 'btn-on' : ''}`}
                onClick={() => go({ view: v })}>
                {t(`calendar.views.${v}`)}
              </button>
            ))}
          </div>
          <button className="btn btn-small btn-primary" onClick={() => create(date)}>
            + {t('calendar.newEvent')}
          </button>
        </div>
      </header>

      {data.data &&
        (view === 'month' ? (
          <MonthView data={data.data} month={monthStart.slice(0, 7)} today={today} selected={date}
            onSelect={(d, byKey) => go({ date: d }, byKey)} onOpen={open} onCreate={(d) => create(d)} />
        ) : (
          <TimeGrid data={data.data} days={view === 'week' ? [0, 1, 2, 3, 4, 5, 6].map((i) => addDays(monday, i)) : [date]}
            today={today} onOpen={open} onCreate={create} onDay={(d) => go({ view: 'day', date: d })} />
        ))}

      {dialog && <EventDialog occurrence={dialog.occurrence} initial={dialog.initial} onClose={() => setDialog(null)} />}
    </div>
  )
}

/** "Dec 14 – 20, 2026"-ish; a week across New Year names both years: "Dec 28, 2026 – Jan 3, 2027". */
function weekTitle(monday: string, locale: string) {
  const sunday = addDays(monday, 6)
  const sameYear = monday.slice(0, 4) === sunday.slice(0, 4)
  const first = displayDay(monday, locale, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })
  return `${first} – ${displayDay(sunday, locale, { day: 'numeric', month: 'short', year: 'numeric' })}`
}

function itemsOn(data: CalendarData, day: string) {
  const events = data.events
    .filter((o) => onDay(o, day))
    .sort((a, b) => Number(isAllDayOn(b, day)) - Number(isAllDayOn(a, day)) || a.start.localeCompare(b.start))
  const tasks = data.tasks.filter((x) => x.dueDate === day)
  return { events, tasks }
}

// ---------------- month ----------------

function MonthView({ data, month, today, selected, onSelect, onOpen, onCreate }: {
  data: CalendarData; month: string; today: string; selected: string
  onSelect: (day: string, byKey?: boolean) => void; onOpen: (o: Occurrence) => void; onCreate: (day: string) => void
}) {
  const { t, i18n } = useTranslation()
  const days = Array.from({ length: 42 }, (_, i) => addDays(data.from, i))
  const weekdays = [0, 1, 2, 3, 4, 5, 6].map((i) => displayDay(addDays('2024-01-01', i), i18n.language, { weekday: 'short' }))
  const grid = useRef<HTMLDivElement>(null)
  const moved = useRef(false)

  // After moving with the keyboard (maybe into the next month), focus follows the selected day.
  useEffect(() => {
    if (!moved.current) return
    // Into another month, the day's button appears only once that month has loaded.
    const button = grid.current?.querySelector<HTMLButtonElement>(`[data-day="${selected}"]`)
    if (!button) return
    moved.current = false
    button.focus()
  }, [selected, data])

  // The latest selection, ahead of rendering: quick key presses add up instead of each starting from the old day.
  const current = useRef(selected)
  useEffect(() => { current.current = selected }, [selected])

  /** Arrows move a day or a week, Home/End to the week's ends. */
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    const day = current.current
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: -weekday(day), End: 6 - weekday(day) }[e.key]
    if (step === undefined) return
    e.preventDefault()
    moved.current = true
    current.current = addDays(day, step)
    onSelect(current.current, true) // no history entry per key press: Back leaves the calendar
  }

  return (
    <>
      <div className="month" ref={grid}>
        {weekdays.map((w) => <div key={w} className="month-weekday" aria-hidden>{w}</div>)}
        {days.map((day) => {
          const { events, tasks } = itemsOn(data, day)
          const items = events.length + tasks.length
          const shown = events.slice(0, 3)
          return (
            <div key={day} onClick={() => onSelect(day)}
              className={`month-day ${day.slice(0, 7) !== month ? 'other-month' : ''} ${day === today ? 'is-today' : ''} ${day === selected ? 'is-selected' : ''}`}>
              {/* One tab stop for the whole grid (the selected day); arrow keys do the rest. */}
              <button type="button" className="month-num" data-day={day} tabIndex={day === selected ? 0 : -1}
                aria-pressed={day === selected} aria-current={day === today ? 'date' : undefined}
                aria-label={`${displayDay(day, i18n.language, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}${items ? ` (${items})` : ''}`}
                onClick={(e) => { e.stopPropagation(); onSelect(day) }} onKeyDown={onKey}>
                {Number(day.slice(8))}
              </button>
              <div className="month-items">
                {shown.map((o) => (
                  <button key={o.event.id + o.start} className={`chip-ev ${isAllDayOn(o, day) ? 'solid' : ''}`} style={evStyle(o.event.color)}
                    tabIndex={day === selected ? 0 : -1} onClick={(e) => { e.stopPropagation(); onOpen(o) }}>
                    {!isAllDayOn(o, day) && dayOf(o.start) === day && <span className="chip-time">{formatTime(o.start, i18n.language)}</span>}
                    {o.event.title}
                  </button>
                ))}
                {tasks.slice(0, Math.max(0, 3 - shown.length)).map((x) => (
                  <div key={x.id} className={`chip-task ${x.status === 'done' ? 'task-done' : ''}`}>☐ <span className="task-title">{x.title}</span></div>
                ))}
                {items > 3 && <span className="month-more">{t('calendar.more', { count: items - 3 })}</span>}
              </div>
              <span className="month-dots" aria-hidden>
                {events.slice(0, 4).map((o) => <i key={o.event.id + o.start} style={evStyle(o.event.color)} />)}
                {tasks.length > 0 && <i className="dot-task" />}
              </span>
            </div>
          )
        })}
      </div>
      <DayAgenda data={data} day={selected} onOpen={onOpen} onCreate={onCreate} />
    </>
  )
}

/** The selected day, under the month grid: the readable list on a phone. */
function DayAgenda({ data, day, onOpen, onCreate }: {
  data: CalendarData; day: string; onOpen: (o: Occurrence) => void; onCreate: (day: string) => void
}) {
  const { t, i18n } = useTranslation()
  const { events, tasks } = itemsOn(data, day)
  return (
    <section className="card agenda">
      <div className="card-head">
        <h2 className="capitalize">{displayDay(day, i18n.language, { weekday: 'long', day: 'numeric', month: 'long' })}</h2>
        <button className="btn btn-small" onClick={() => onCreate(day)}>+ {t('calendar.newEvent')}</button>
      </div>
      {events.length === 0 && tasks.length === 0 && <p className="empty">{t('calendar.nothingThisDay')}</p>}
      <ul className="agenda-list">
        {events.map((o) => <AgendaEvent key={o.event.id + o.start} o={o} day={day} onOpen={onOpen} />)}
        {tasks.map((x) => <AgendaTask key={x.id} task={x} />)}
      </ul>
    </section>
  )
}

export function AgendaEvent({ o, day, onOpen, when }: {
  o: Occurrence; day: string; onOpen: (o: Occurrence) => void; when?: 'past' | 'now' | 'next'
}) {
  const { t, i18n } = useTranslation()
  const allDay = isAllDayOn(o, day)
  return (
    <li>
      <button className={`agenda-item ${when === 'past' ? 'is-past' : ''}`} onClick={() => onOpen(o)}>
        <span className="agenda-bar" style={evStyle(o.event.color)} />
        <span className="agenda-time">
          {allDay ? t('calendar.allDay') : `${dayOf(o.start) === day ? formatTime(o.start, i18n.language) : '…'} – ${dayOf(o.end) === day ? formatTime(o.end, i18n.language) : '…'}`}
        </span>
        <span className="agenda-title">
          {o.event.title} {o.event.repeat !== 'none' && <span className="muted">↻</span>}
          {(when === 'now' || when === 'next') && <span className={`pill pill-${when}`}>{t(when === 'now' ? 'calendar.now' : 'calendar.next_up')}</span>}
          {o.event.location && <span className="muted agenda-loc">{o.event.location}</span>}
        </span>
      </button>
    </li>
  )
}

function AgendaTask({ task }: { task: TaskDue }) {
  const { t } = useTranslation()
  const { toggle } = useTaskMutations()
  const done = task.status === 'done'
  return (
    <li className={`agenda-task ${done ? 'task-done' : ''}`}>
      <button className={`check check-small prio-${task.priority}`} aria-pressed={done} disabled={toggle.isPending}
        aria-label={t(done ? 'tasks.markOpen' : 'tasks.markDone', { title: task.title })} onClick={() => toggle.mutate(task)}>
        {done ? '✓' : ''}
      </button>
      <span className="task-title">{task.title}</span>
    </li>
  )
}

// ---------------- week / day ----------------

function TimeGrid({ data, days, today, onOpen, onCreate, onDay }: {
  data: CalendarData; days: string[]; today: string
  onOpen: (o: Occurrence) => void; onCreate: (day: string, minutes?: number, allDay?: boolean) => void; onDay: (day: string) => void
}) {
  const { t, i18n } = useTranslation()
  const me = useMe()
  const scroller = useRef<HTMLDivElement>(null)
  const now = useNow(me.timeZone)

  // Open at 07:00, like a paper diary.
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 7 * HOUR - 8 // the label sits across the line
  }, [])

  const columns = useMemo(() => days.map((day) => ({ day, placed: layoutDay(data.events, day), ...itemsOn(data, day) })), [data, days])
  const hours = Array.from({ length: 24 }, (_, h) => h)

  const clickSlot = (day: string) => (e: MouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return
    const y = e.nativeEvent.offsetY
    onCreate(day, Math.floor(y / HOUR * 2) * 30)
  }

  return (
    <div className={`timegrid ${days.length === 1 ? 'single' : ''}`} style={{ ['--cols' as string]: days.length }}>
      <div className="tg-head">
        <div className="tg-gutter" />
        {columns.map(({ day }) => (
          <button key={day} className={`tg-day ${day === today ? 'is-today' : ''}`} onClick={() => onDay(day)}>
            <span>{displayDay(day, i18n.language, { weekday: 'short' })}</span>
            <b>{Number(day.slice(8))}</b>
          </button>
        ))}
      </div>
      <div className="tg-allday">
        <div className="tg-gutter" />
        {columns.map(({ day, events, tasks }) => (
          // A click or tap on empty space makes an all-day event; keyboard users have the "New event" button.
          <div key={day} className="tg-allday-col" title={t('calendar.addAllDay')}
            onClick={(e) => e.target === e.currentTarget && onCreate(day, undefined, true)}>
            {events.filter((o) => isAllDayOn(o, day)).map((o) => (
              <button key={o.event.id + o.start} className="chip-ev solid" style={evStyle(o.event.color)} onClick={() => onOpen(o)}>
                {o.event.title}
              </button>
            ))}
            {tasks.map((x) => <AgendaTaskChip key={x.id} task={x} />)}
          </div>
        ))}
      </div>
      <div className="tg-body" ref={scroller}>
        <div className="tg-inner" style={{ height: 24 * HOUR }}>
          <div className="tg-gutter">
            {hours.map((h) => (
              <span key={h} className="tg-hour" style={{ top: h * HOUR }}>
                {h === 0 ? '' : hourLabel(h, i18n.language)}
              </span>
            ))}
          </div>
          {columns.map(({ day, placed }) => (
            <div key={day} className="tg-col" onClick={clickSlot(day)}>
              {day === today && <div className="tg-now" style={{ top: (now / 60) * HOUR }} />}
              {placed.map((p) => (
                <button key={p.occurrence.event.id + p.occurrence.start}
                  className="tg-event"
                  style={{ ...evStyle(p.occurrence.event.color), top: (p.top / 60) * HOUR, height: Math.max(18, (p.height / 60) * HOUR - 2), left: `${p.left * 100}%`, width: `calc(${p.width * 100}% - 3px)` }}
                  onClick={() => onOpen(p.occurrence)}>
                  <b>{p.occurrence.event.title}</b>
                  {p.height >= 45 && (
                    <span>
                      {dayOf(p.occurrence.start) === day ? formatTime(p.occurrence.start, i18n.language) : '…'}
                      {p.occurrence.event.location ? ` · ${p.occurrence.event.location}` : ''}
                    </span>
                  )}
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function AgendaTaskChip({ task }: { task: TaskDue }) {
  const { t } = useTranslation()
  const { toggle } = useTaskMutations()
  const done = task.status === 'done'
  return (
    <button className={`chip-task ${done ? 'task-done' : ''}`} onClick={() => toggle.mutate(task)} aria-pressed={done}
      aria-label={t(done ? 'tasks.markOpen' : 'tasks.markDone', { title: task.title })}>
      {done ? '☑' : '☐'} <span className="task-title">{task.title}</span>
    </button>
  )
}

/** "1 PM" in English, "13" in Romanian: short enough for the time grid's narrow gutter. */
function hourLabel(hour: number, locale: string) {
  return new Intl.DateTimeFormat(locale, { hour: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(2024, 0, 1, hour)))
}
