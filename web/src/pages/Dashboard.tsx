import { useState } from 'react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '../api'
import { useMe } from '../auth'
import { at, isAllDayOn, onDay, useCalendar, useNow } from '../calendar'
import { EventDialog } from '../components/EventDialog'
import { Heatmap } from '../components/Heatmap'
import { TaskRow } from '../components/TaskRow'
import { addDays, displayDay, todayIn } from '../dates'
import { AgendaEvent } from './Calendar'
import { formatMoney, useCategories, useMonth } from '../finance'
import { Breakdown } from './Finance'
import { useTasks } from '../todo'
import type { Heatmap as HeatmapData, Module, Occurrence } from '../types'

const modules: Module[] = ['todo', 'calendar', 'finance', 'notes', 'journal']

export function Dashboard() {
  const { t, i18n } = useTranslation()
  const me = useMe()
  const today = useTasks('today')
  const upcoming = useTasks('upcoming')

  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: me.timeZone }).format(new Date()))
  const greeting = hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening'
  const date = new Intl.DateTimeFormat(i18n.language, { weekday: 'long', day: 'numeric', month: 'long', timeZone: me.timeZone }).format(new Date())

  return (
    <div className="dashboard">
      <header className="page-head">
        <div>
          <h1>{t(`dashboard.${greeting}`, { name: me.displayName })}</h1>
          <p className="muted capitalize">{date}</p>
        </div>
      </header>

      <div className="grid">
        <AgendaCard />

        <section className="card">
          <div className="card-head">
            <h2>{t('dashboard.today')}</h2>
            <Link to="/tasks?view=today" className="muted">{t('dashboard.allTasks')}</Link>
          </div>
          {today.data?.length ? (
            <ul className="task-list">{today.data.slice(0, 8).map((i) => <TaskRow key={i.id} item={i} compact />)}</ul>
          ) : (
            <p className="empty">{today.isPending ? t('app.loading') : t('dashboard.nothingToday')}</p>
          )}
        </section>

        <section className="card">
          <div className="card-head">
            <h2>{t('dashboard.upcoming')}</h2>
            <Link to="/tasks?view=upcoming" className="muted">{t('dashboard.allTasks')}</Link>
          </div>
          {upcoming.data?.length ? (
            <ul className="task-list">{upcoming.data.slice(0, 5).map((i) => <TaskRow key={i.id} item={i} compact />)}</ul>
          ) : (
            <p className="empty">{upcoming.isPending ? t('app.loading') : t('dashboard.nothingUpcoming')}</p>
          )}
        </section>

        <FinanceCard />
        <ActivityCard />
      </div>
    </div>
  )
}

/** Today's events, from the calendar: what's over is dimmed, what's on or next stands out; then a look at tomorrow. */
function AgendaCard() {
  const { t, i18n } = useTranslation()
  const me = useMe()
  const minutes = useNow(me.timeZone)
  const today = todayIn(me.timeZone)
  const tomorrow = addDays(today, 1)
  const calendar = useCalendar(today, tomorrow)
  const [editing, setEditing] = useState<Occurrence | null>(null)

  const now = at(today, minutes)
  const all = calendar.data?.events ?? []
  const events = all.filter((o) => onDay(o, today))
  const isOver = (o: Occurrence) => !isAllDayOn(o, today) && o.end <= now
  const next = events.find((o) => !isAllDayOn(o, today) && o.start > now)
  const when = (o: Occurrence) =>
    isOver(o) ? 'past' : o === next ? 'next' : !isAllDayOn(o, today) && o.start <= now ? 'now' : undefined
  const dayIsDone = events.every(isOver)
  const tomorrowFirst = dayIsDone ? all.find((o) => onDay(o, tomorrow)) : undefined

  return (
    <section className="card">
      <div className="card-head">
        <h2>{t('dashboard.agenda')}</h2>
        <Link to="/calendar" className="muted">{t('dashboard.openCalendar')}</Link>
      </div>
      {events.length ? (
        <ul className="agenda-list">
          {events.map((o) => <AgendaEvent key={o.event.id + o.start} o={o} day={today} onOpen={setEditing} when={when(o)} />)}
        </ul>
      ) : (
        <p className="empty">{calendar.isPending ? t('app.loading') : t('dashboard.nothingScheduled')}</p>
      )}
      {tomorrowFirst && (
        <>
          <h3 className="agenda-tomorrow">
            {t('tasks.tomorrow')} <span className="muted">{displayDay(tomorrow, i18n.language)}</span>
          </h3>
          <ul className="agenda-list"><AgendaEvent o={tomorrowFirst} day={tomorrow} onOpen={setEditing} /></ul>
        </>
      )}
      {editing && <EventDialog occurrence={editing} onClose={() => setEditing(null)} />}
    </section>
  )
}

/** This month's money at a glance. */
function FinanceCard() {
  const { t, i18n } = useTranslation()
  const me = useMe()
  const month = todayIn(me.timeZone).slice(0, 7)
  const { data, isPending } = useMonth(month)
  const categories = useCategories()
  const totals = data?.history.at(-1)
  const money = (n: number) => formatMoney(n, 'RON', i18n.language, 0)
  return (
    <section className="card">
      <div className="card-head">
        <h2 className="capitalize">{t('dashboard.money', { month: displayDay(`${month}-01`, i18n.language, { month: 'long' }) })}</h2>
        <Link to="/finance" className="muted">{t('dashboard.openFinance')}</Link>
      </div>
      {data && totals && data.entries.length > 0 ? (
        <>
          <div className="stats money-stats">
            <span>{t('finance.income')} <b>{money(totals.income)}</b></span>
            <span>{t('finance.spent')} <b>{money(totals.expense)}</b></span>
            <span>{t('finance.left')} <b>{money(totals.income - totals.expense)}</b></span>
          </div>
          <Breakdown entries={data.entries} categories={categories.data ?? []} total={totals.expense} limit={3} />
        </>
      ) : (
        <p className="empty">{isPending ? t('app.loading') : t('finance.noEntries')}</p>
      )}
    </section>
  )
}

function ActivityCard() {
  const { t } = useTranslation()
  const [module, setModule] = useState<Module | ''>('')
  const heatmap = useQuery({
    queryKey: ['activity', 'heatmap', module],
    queryFn: () => api.get<HeatmapData>(`/api/activity/heatmap${module ? `?module=${module}` : ''}`),
  })

  return (
    <section className="card card-wide">
      <div className="card-head">
        <h2>{t('dashboard.activity')}</h2>
        <select value={module} onChange={(e) => setModule(e.target.value as Module | '')}>
          <option value="">{t('heatmap.allModules')}</option>
          {modules.map((m) => <option key={m} value={m}>{t(`modules.${m}`)}</option>)}
        </select>
      </div>
      {heatmap.data && (
        <>
          <Heatmap data={heatmap.data} />
          <div className="stats">
            <span>{t('heatmap.total', { count: heatmap.data.total })}</span>
            <span>{t('heatmap.currentStreak')}: <b>{t('heatmap.days', { count: heatmap.data.currentStreak })}</b></span>
            <span>{t('heatmap.longestStreak')}: <b>{t('heatmap.days', { count: heatmap.data.longestStreak })}</b></span>
          </div>
        </>
      )}
    </section>
  )
}
