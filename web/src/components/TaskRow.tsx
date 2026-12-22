import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useMe } from '../auth'
import { daysBetween, displayDay, todayIn } from '../dates'
import { parseQuickAdd, toInput, useLists, useTaskMutations } from '../todo'
import type { ItemInput, Repeat, TodoItem } from '../types'
import { FormError, IntInput } from './Field'

/** A task in a list: tick it off, or open it to edit everything. */
export function TaskRow({ item, compact = false }: { item: TodoItem; compact?: boolean }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const { toggle } = useTaskMutations()
  const done = item.status === 'done'
  const subDone = item.subtasks.filter((s) => s.status === 'done').length

  return (
    <li className={`task ${done ? 'task-done' : ''} ${open ? 'task-open' : ''}`}>
      <div className="task-line">
        <button
          className={`check prio-${item.priority}`}
          aria-label={t(done ? 'tasks.markOpen' : 'tasks.markDone', { title: item.title })}
          aria-pressed={done}
          disabled={toggle.isPending}
          onClick={() => toggle.mutate(item)}
        >
          {done ? '✓' : ''}
        </button>
        <button className="task-main" onClick={() => !compact && setOpen(!open)} disabled={compact}>
          <span className="task-title">{item.title}</span>
          <span className="task-meta">
            {item.status === 'doing' && <span className="pill pill-doing">{t('tasks.statuses.doing')}</span>}
            {item.dueDate && !done && <DueBadge day={item.dueDate} />}
            {item.repeat !== 'none' && <span className="pill" title={t(`tasks.repeats.${item.repeat}`)}>↻</span>}
            {item.subtasks.length > 0 && <span className="pill">{subDone}/{item.subtasks.length}</span>}
            {item.tags.map((tag) => <span key={tag} className="pill pill-tag">#{tag}</span>)}
            {done && item.completedAt && (
              <span className="muted">{t('tasks.completedOn', { date: new Date(item.completedAt).toLocaleDateString() })}</span>
            )}
          </span>
        </button>
      </div>
      {open && <TaskEditor item={item} onClose={() => setOpen(false)} />}
    </li>
  )
}

export function DueBadge({ day }: { day: string }) {
  const { t, i18n } = useTranslation()
  const me = useMe()
  const diff = daysBetween(todayIn(me.timeZone), day)
  const label =
    diff === 0 ? t('tasks.today') : diff === 1 ? t('tasks.tomorrow') : diff === -1 ? t('tasks.yesterday') : displayDay(day, i18n.language)
  return <span className={`pill ${diff < 0 ? 'pill-overdue' : diff === 0 ? 'pill-today' : ''}`}>{label}</span>
}

const repeats: Repeat[] = ['none', 'daily', 'weekly', 'monthly', 'yearly']

function TaskEditor({ item, onClose }: { item: TodoItem; onClose: () => void }) {
  const { t } = useTranslation()
  const lists = useLists()
  const { update, remove, create, toggle } = useTaskMutations()
  const [draft, setDraft] = useState<ItemInput>(toInput(item))
  const [tagText, setTagText] = useState(item.tags.join(', '))
  const [subtask, setSubtask] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const set = <K extends keyof ItemInput>(k: K, v: ItemInput[K]) => setDraft({ ...draft, [k]: v })

  const save = (e: FormEvent) => {
    e.preventDefault()
    const tags = tagText.split(',').map((s) => s.trim()).filter(Boolean)
    update.mutate({ id: item.id, input: { ...draft, tags } }, { onSuccess: onClose })
  }

  const addSubtask = (e: FormEvent) => {
    e.preventDefault()
    if (!subtask.trim()) return
    const { title, tags } = parseQuickAdd(subtask)
    create.mutate({ title, tags, parentId: item.id }, { onSuccess: () => setSubtask('') })
  }

  return (
    <div className="editor">
      <form onSubmit={save} className="editor-grid">
        <label className="field span-2">
          <span className="field-label">{t('tasks.title')}</span>
          <input value={draft.title} onChange={(e) => set('title', e.target.value)} required maxLength={500} />
        </label>
        <label className="field span-2">
          <span className="field-label">{t('tasks.notes')}</span>
          <textarea rows={3} value={draft.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">{t('tasks.due')}</span>
          <input type="date" value={draft.dueDate ?? ''} onChange={(e) => set('dueDate', e.target.value || null)} />
        </label>
        <label className="field">
          <span className="field-label">{t('tasks.priority')}</span>
          <select value={draft.priority} onChange={(e) => set('priority', Number(e.target.value))}>
            {(t('tasks.priorities', { returnObjects: true }) as string[]).map((p, i) => <option key={i} value={i}>{p}</option>)}
          </select>
        </label>
        {!item.parentId && (
          <label className="field">
            <span className="field-label">{t('tasks.list')}</span>
            <select value={draft.listId ?? ''} onChange={(e) => set('listId', e.target.value || null)}>
              <option value="">{t('tasks.inbox')}</option>
              {lists.data?.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </label>
        )}
        {item.status !== 'done' && (
          <label className="field">
            <span className="field-label">{t('tasks.status')}</span>
            <select value={draft.status} onChange={(e) => set('status', e.target.value as ItemInput['status'])}>
              <option value="todo">{t('tasks.statuses.todo')}</option>
              <option value="doing">{t('tasks.statuses.doing')}</option>
            </select>
          </label>
        )}
        <label className="field">
          <span className="field-label">{t('tasks.tags')}</span>
          <input value={tagText} onChange={(e) => setTagText(e.target.value)} placeholder={t('tasks.tagsHint')} />
        </label>
        {!item.parentId && (
          <div className="field">
            <span className="field-label">{t('tasks.repeat')}</span>
            <div className="row">
              <select aria-label={t('tasks.repeat')} value={draft.repeat} onChange={(e) => set('repeat', e.target.value as Repeat)}>
                {repeats.map((r) => <option key={r} value={r}>{t(`tasks.repeats.${r}`)}</option>)}
              </select>
              {draft.repeat !== 'none' && draft.repeat && (
                <>
                  <span className="muted">{t('tasks.every')}</span>
                  <IntInput min={1} max={365} className="num" aria-label={t('tasks.interval')} value={draft.repeatInterval ?? 1}
                    onValue={(n) => set('repeatInterval', n)} />
                  <span className="muted">{t(`tasks.units.${draft.repeat}`, { count: draft.repeatInterval ?? 1 })}</span>
                </>
              )}
            </div>
          </div>
        )}
        <FormError error={update.error} />
        <div className="row span-2 editor-actions">
          <button className="btn btn-primary" disabled={update.isPending}>{t('common.save')}</button>
          <button type="button" className="btn" onClick={onClose}>{t('common.cancel')}</button>
          <span className="spacer" />
          <button type="button" className="btn btn-danger"
            onClick={() => (confirmDelete ? remove.mutate(item.id) : setConfirmDelete(true))}>
            {confirmDelete ? t('common.confirmDelete') : t('common.delete')}
          </button>
        </div>
      </form>

      {!item.parentId && (
        <div className="subtasks">
          <div className="field-label">{t('tasks.subtasks')}</div>
          <ul>
            {item.subtasks.map((s) => (
              <li key={s.id} className={s.status === 'done' ? 'task-done' : ''}>
                <button className="check check-small" aria-pressed={s.status === 'done'} onClick={() => toggle.mutate(s)}
                  aria-label={t(s.status === 'done' ? 'tasks.markOpen' : 'tasks.markDone', { title: s.title })}>
                  {s.status === 'done' ? '✓' : ''}
                </button>
                <span className="task-title">{s.title}</span>
                <button className="link-btn" onClick={() => remove.mutate(s.id)} aria-label={t('common.delete')}>×</button>
              </li>
            ))}
          </ul>
          <form onSubmit={addSubtask}>
            <input value={subtask} onChange={(e) => setSubtask(e.target.value)} placeholder={t('tasks.addSubtask')} />
          </form>
        </div>
      )}
    </div>
  )
}
