import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useMe } from '../auth'
import { NoSuchDate, Oops } from '../components/Oops'
import { DraftBanner, MoodPicker, SaveStatus, StuckDrafts, WritingArea } from '../components/Writing'
import { addDays, daysBetween, displayDay, isDay, todayIn, weekday } from '../dates'
import { useToday } from '../today'
import { useDraft } from '../drafts'
import { addMonths } from '../finance'
import type { JournalPage, JournalSummary } from '../types'
import { moodFaces, pageKind, pageUrl, useEarlierYears, useJournalSearch, usePage, useSettled, useWrittenDays } from '../writing'

/** /journal is today's page; /journal?day=2026-12-01 another day's. */
export function Journal() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const today = useToday()
  const current = useCurrentPage(today)
  const day = params.get('day') ?? current
  if (!isDay(day)) return <NoSuchDate value={day} back="/journal" />
  if (day > today)
    return (
      <Oops title={t('oops.futureTitle')} message={t('oops.future')}>
        <Link className="btn btn-primary" to="/journal">{t('oops.backToJournal')}</Link>
      </Oops>
    )
  return (
    <div className="journal-page">
      <Day day={day} today={today} />
      <aside className="journal-side">
        <StuckDrafts except={pageUrl(day)} />
        <Month key={day.slice(0, 7)} day={day} today={today} />
        <Search />
      </aside>
    </div>
  )
}

/**
 * Today, except that midnight doesn't take the page away in the middle of a sentence: it turns once the writer leaves
 * the box, or comes back to the app (the phone slept with the cursor still in it).
 */
function useCurrentPage(today: string) {
  const { timeZone } = useMe()
  const [day, setDay] = useState(today)
  useEffect(() => {
    const back = () => {
      if (!document.hidden) setDay(todayIn(timeZone))
    }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [timeZone])
  useEffect(() => {
    if (day === today) return
    const turn = () => {
      if (!document.activeElement?.matches('.writing')) setDay(today)
    }
    const afterFocus = () => window.setTimeout(turn)
    afterFocus()
    document.addEventListener('focusout', afterFocus)
    return () => document.removeEventListener('focusout', afterFocus)
  }, [day, today])
  return day
}

const link = (day: string) => `/journal?day=${day}`

function Day({ day, today }: { day: string; today: string }) {
  const { t, i18n } = useTranslation()
  const page = usePage(day)
  const earlier = useEarlierYears(day)
  return (
    <section className="journal-day">
      <header className="cal-head">
        <h1 className="capitalize">
          {displayDay(day, i18n.language, { weekday: 'long', day: 'numeric', month: 'long', ...(day.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }) })}
        </h1>
        <nav className="btn-group" aria-label={t('nav.journal')}>
          <Link className="btn btn-small" to={link(addDays(day, -1))} aria-label={t('journal.previousDay')}>‹</Link>
          <Link className="btn btn-small" to="/journal">{t('journal.today')}</Link>
          {day < today
            ? <Link className="btn btn-small" to={link(addDays(day, 1))} aria-label={t('journal.nextDay')}>›</Link>
            : <button className="btn btn-small" disabled aria-label={t('journal.nextDay')}>›</button>}
        </nav>
      </header>
      {page.data ? <Page key={day} page={page.data} isToday={day === today} />
        : page.isPending ? <p className="muted">{t('app.loading')}</p>
        : (
          <div className="empty">
            <p>{t('app.offline')}</p>
            <button className="btn" onClick={() => void page.refetch()}>{t('app.retry')}</button>
          </div>
        )}
      {!!earlier.data?.length && (
        <section className="card">
          <h2>{t('journal.earlier')}</h2>
          <Pages pages={earlier.data} />
        </section>
      )}
    </section>
  )
}

function Page({ page, isToday }: { page: JournalPage; isToday: boolean }) {
  const { t } = useTranslation()
  const { draft, ...state } = useDraft(pageUrl(page.day), pageKind, page)
  const { value, status, error } = state
  return (
    <>
      <div className="note-bar">
        <MoodPicker mood={value.mood} onMood={(mood) => draft.edit({ mood })} />
        <span className="spacer" />
        <SaveStatus status={status} error={error} />
      </div>
      <DraftBanner draft={draft} state={state} onDiscard={() => void draft.takeTheirs()}
        preview={(v) => <p>{v.mood && moodFaces[v.mood - 1]} {v.body || t('drafts.emptyText')}</p>} />
      <WritingArea value={value.body} label={t('nav.journal')} placeholder={t(isToday ? 'journal.placeholder' : 'journal.pastPlaceholder')}
        onText={(body) => draft.edit({ body })} />
    </>
  )
}

/** A small month: the days with a page show their mood, or a dot. */
function Month({ day, today }: { day: string; today: string }) {
  const { t, i18n } = useTranslation()
  const [month, setMonth] = useState(day.slice(0, 7))
  const first = `${month}-01`
  const last = addDays(`${addMonths(month, 1)}-01`, -1)
  const start = addDays(first, -weekday(first))
  const days = Array.from({ length: daysBetween(start, last) + 1 }, (_, i) => addDays(start, i))
  const written = useWrittenDays(first, last)
  const pages = new Map(written.data?.map((p) => [p.day, p]))
  const moods = t('journal.moods', { returnObjects: true }) as string[]

  return (
    <section className="card">
      <div className="card-head">
        <h2 className="capitalize">{displayDay(first, i18n.language, { month: 'long', year: 'numeric' })}</h2>
        <div className="btn-group">
          <button className="btn btn-small" onClick={() => setMonth(addMonths(month, -1))} aria-label={t('journal.previousMonth')}>‹</button>
          <button className="btn btn-small" disabled={month >= today.slice(0, 7)} onClick={() => setMonth(addMonths(month, 1))} aria-label={t('journal.nextMonth')}>›</button>
        </div>
      </div>
      <div className="mini-month">
        {days.slice(0, 7).map((d) => <span key={d} className="mini-weekday" aria-hidden>{displayDay(d, i18n.language, { weekday: 'narrow' })}</span>)}
        {days.map((d) => {
          if (d.slice(0, 7) !== month) return <span key={d} />
          const page = pages.get(d)
          const label = [displayDay(d, i18n.language, { day: 'numeric', month: 'long' }), page && (page.mood ? moods[page.mood - 1] : t('journal.written'))].filter(Boolean).join(', ')
          const content = <>{Number(d.slice(8))}<i aria-hidden>{page && (page.mood ? moodFaces[page.mood - 1] : '•')}</i></>
          if (d > today) return <span key={d} className="mini-day is-future">{content}</span>
          return (
            <Link key={d} to={link(d)} aria-label={label} aria-current={d === day ? 'date' : undefined} className={`mini-day ${d === today ? 'is-today' : ''}`}>
              {content}
            </Link>
          )
        })}
      </div>
    </section>
  )
}

function Search() {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const q = useSettled(text.trim())
  const found = useJournalSearch(q)
  return (
    <section className="card">
      <input type="search" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} placeholder={t('journal.search')} aria-label={t('journal.search')} />
      {q && text.trim() && found.data && (found.data.length ? <Pages pages={found.data} /> : <p className="empty">{t('journal.noMatch')}</p>)}
    </section>
  )
}

function Pages({ pages }: { pages: JournalSummary[] }) {
  const { i18n } = useTranslation()
  return (
    <ul className="plain-list">
      {pages.map((p) => (
        <li key={p.day}>
          <Link className="note-link" to={link(p.day)}>
            <b>{p.mood && moodFaces[p.mood - 1]} {displayDay(p.day, i18n.language, { day: 'numeric', month: 'short', year: 'numeric' })}</b>
            {p.excerpt && <span className="muted small">{p.excerpt}</span>}
          </Link>
        </li>
      ))}
    </ul>
  )
}
