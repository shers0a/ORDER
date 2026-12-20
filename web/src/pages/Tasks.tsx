import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useMe } from '../auth'
import { FormError } from '../components/Field'
import { TaskRow } from '../components/TaskRow'
import { todayIn } from '../dates'
import { parseQuickAdd, useListMutations, useLists, useTaskMutations, useTasks } from '../todo'
import type { TaskView } from '../types'

const views: TaskView[] = ['today', 'upcoming', 'inbox', 'all', 'done']

/** /tasks?view=today, or /tasks?list=<id> for one list. */
export function Tasks() {
  const { t } = useTranslation()
  const me = useMe()
  const [params, setParams] = useSearchParams()
  const listId = params.get('list') ?? undefined
  const view: TaskView = listId ? 'all' : ((params.get('view') as TaskView) ?? 'today')

  const lists = useLists()
  const tasks = useTasks(view, listId)
  const { create } = useTaskMutations()
  const [text, setText] = useState('')
  const currentList = lists.data?.find((l) => l.id === listId)

  const add = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    const { title, tags } = parseQuickAdd(text)
    create.mutate(
      {
        title,
        tags,
        listId: listId ?? null,
        dueDate: view === 'today' ? todayIn(me.timeZone) : null,
      },
      { onSuccess: () => setText('') },
    )
  }

  return (
    <div className="tasks-page">
      <aside className="tasks-side">
        <div className="chips">
          {views.map((v) => (
            <button key={v} className={`chip ${!listId && view === v ? 'chip-on' : ''}`} onClick={() => setParams({ view: v })}>
              {t(`tasks.views.${v}`)}
            </button>
          ))}
        </div>
        <div className="side-title">{t('tasks.lists')}</div>
        <div className="chips">
          {lists.data?.map((l) => (
            <button key={l.id} className={`chip ${listId === l.id ? 'chip-on' : ''}`} onClick={() => setParams({ list: l.id })}>
              {l.name} {l.openCount > 0 && <span className="count">{l.openCount}</span>}
            </button>
          ))}
          <NewList />
        </div>
      </aside>

      <section className="tasks-main">
        <header className="page-head">
          <h1>{currentList ? currentList.name : t(`tasks.views.${view}`)}</h1>
          {currentList && <ListActions id={currentList.id} onDeleted={() => setParams({ view: 'inbox' })} />}
        </header>

        {view !== 'done' && (
          <form onSubmit={add} className="quick-add">
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('tasks.quickAdd')} />
            <button className="btn btn-primary" disabled={create.isPending}>{t('common.add')}</button>
          </form>
        )}
        <FormError error={create.error} />

        {tasks.isPending ? (
          <p className="muted">{t('app.loading')}</p>
        ) : tasks.data?.length ? (
          <ul className="task-list">{tasks.data.map((item) => <TaskRow key={item.id} item={item} />)}</ul>
        ) : (
          <p className="empty">{t('tasks.empty')}</p>
        )}
      </section>
    </div>
  )
}

function NewList() {
  const { t } = useTranslation()
  const [, setParams] = useSearchParams()
  const [name, setName] = useState<string | null>(null)
  const { create } = useListMutations()

  if (name === null) return <button className="chip chip-add" onClick={() => setName('')}>+ {t('tasks.newList')}</button>

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return setName(null)
    create.mutate(name.trim(), {
      onSuccess: (list) => {
        setName(null)
        setParams({ list: list.id })
      },
    })
  }
  return (
    <form onSubmit={submit} className="new-list">
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onBlur={submit} placeholder={t('tasks.listName')} />
    </form>
  )
}

function ListActions({ id, onDeleted }: { id: string; onDeleted: () => void }) {
  const { t } = useTranslation()
  const { remove } = useListMutations()
  const [confirm, setConfirm] = useState(false)
  return (
    <button
      className="btn btn-danger btn-small"
      title={t('tasks.deleteListHint')}
      onClick={() => (confirm ? remove.mutate(id, { onSuccess: onDeleted }) : setConfirm(true))}
    >
      {confirm ? `${t('common.confirmDelete')} ${t('tasks.deleteListHint')}` : t('tasks.deleteList')}
    </button>
  )
}
