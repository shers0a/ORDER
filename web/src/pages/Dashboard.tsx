import { useState } from 'react'
import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '../api'
import { useMe } from '../auth'
import { useCalendar } from '../calendar'
import { EventDialog } from '../components/EventDialog'
import { Heatmap } from '../components/Heatmap'
import { TaskRow } from '../components/TaskRow'
import { todayIn } from '../dates'
import { AgendaEvent } from './Calendar'
import { useTasks } from '../todo'
import type { CalendarEvent, Heatmap as HeatmapData, Module } from '../types'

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

        <ActivityCard />
      </div>
    </div>
  )
}

/** Today's events, from the calendar. */
function AgendaCard() {
  const { t } = useTranslation()
  const me = useMe()
  const today = todayIn(me.timeZone)
  const calendar = useCalendar(today, today)
  const [editing, setEditing] = useState<CalendarEvent | null>(null)
  const events = calendar.data?.events ?? []

  return (
    <section className="card">
      <div className="card-head">
        <h2>{t('dashboard.agenda')}</h2>
        <Link to="/calendar" className="muted">{t('dashboard.openCalendar')}</Link>
      </div>
      {events.length ? (
        <ul className="agenda-list">
          {events.map((o) => <AgendaEvent key={o.event.id + o.start} o={o} day={today} onOpen={(x) => setEditing(x.event)} />)}
        </ul>
      ) : (
        <p className="empty">{calendar.isPending ? t('app.loading') : t('dashboard.nothingScheduled')}</p>
      )}
      {editing && <EventDialog event={editing} onClose={() => setEditing(null)} />}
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
