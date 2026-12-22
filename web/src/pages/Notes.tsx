import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useNavigationType, useParams, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ApiError, api } from '../api'
import { useMe } from '../auth'
import { ErrorBoundary, Oops } from '../components/Oops'
import { DraftBanner, SaveStatus, StuckDrafts, WritingArea } from '../components/Writing'
import { docKey, hasDraft, useDraft } from '../drafts'
import { queryClient } from '../queryClient'
import { notifyError } from '../toast'
import type { Note } from '../types'
import { blankNote, noteKind, noteTitle, noteUrl, startNote, useNote, useNotes, useSettled } from '../writing'

/** /notes, /notes/<id>, with ?q= and ?tag= filtering the list. Side by side on wide screens, one at a time on phones. */
export function Notes() {
  const { t } = useTranslation()
  const { id } = useParams()
  return (
    <div className={`notes-page ${id ? 'has-note' : ''}`}>
      <NoteList openId={id} />
      <section className="note-pane">
        {id ? (
          <ErrorBoundary key={id}><NotePane id={id} /></ErrorBoundary>
        ) : (
          <p className="empty note-pick">{t('notes.pick')}</p>
        )}
      </section>
    </div>
  )
}

function NoteList({ openId }: { openId?: string }) {
  const { t, i18n } = useTranslation()
  const me = useMe()
  const navigate = useNavigate()
  const { search, state, key } = useLocation()
  const navigation = useNavigationType()
  const [params, setParams] = useSearchParams()
  const tag = params.get('tag') ?? ''
  const [text, setText] = useState(params.get('q') ?? '')
  const { data, isPending } = useNotes(useSettled(text.trim()), tag)

  const filter = (name: 'q' | 'tag', value: string) =>
    setParams((p) => {
      if (value) p.set(name, value)
      else p.delete(name)
      return p
    }, { replace: true, state: { ...state, typed: true } })
  // Any other way the address changes (the Notes link, Back) sets the search box; typing in it must not be undone.
  useEffect(() => {
    if (navigation === 'POP' || !state?.typed) setText(params.get('q') ?? '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  const day = (at: string) => new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'short', timeZone: me.timeZone }).format(new Date(at))

  return (
    <section className="note-list" aria-label={t('nav.notes')}>
      <header className="cal-head">
        <h1>{t('nav.notes')}</h1>
        <button className="btn btn-small btn-primary" onClick={() => void navigate(`/notes/${startNote()}`, { state: { started: true } })}>+ {t('notes.new')}</button>
      </header>
      <input type="search" value={text} maxLength={200} placeholder={t('notes.search')} aria-label={t('notes.search')}
        onChange={(e) => {
          setText(e.target.value)
          filter('q', e.target.value.trim())
        }} />
      <StuckDrafts except={openId && noteUrl(openId)} />
      {!!data?.tags.length && (
        <div className="tag-filter">
          <button className="pill pill-btn" aria-pressed={!tag} onClick={() => filter('tag', '')}>{t('notes.allTags')}</button>
          {data.tags.map((x) => (
            <button key={x.name} className="pill pill-btn pill-tag" aria-pressed={tag === x.name} onClick={() => filter('tag', tag === x.name ? '' : x.name)}>
              #{x.name} <span className="muted">{x.count}</span>
            </button>
          ))}
        </div>
      )}
      {data?.notes.length ? (
        <ul className="plain-list">
          {data.notes.map((n) => (
            <li key={n.id}>
              <Link className="note-link" to={{ pathname: `/notes/${n.id}`, search }} aria-current={n.id === openId ? 'page' : undefined}>
                <span className="note-link-head">
                  <b className="clamp-1">{noteTitle(n, t)}</b>
                  <span className="muted small">{n.pinned && <span aria-label={t('notes.pinned')}>📌 </span>}{day(n.updatedAt)}</span>
                </span>
                {n.title.trim() && n.excerpt && <span className="muted small clamp-2">{n.excerpt}</span>}
                {n.tags.length > 0 && <span className="task-meta">{n.tags.map((x) => <span key={x} className="pill pill-tag">#{x}</span>)}</span>}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">{isPending ? t('app.loading') : data && (text.trim() || tag) ? t('notes.noMatch') : data ? t('notes.none') : t('errors.generic')}</p>
      )}
    </section>
  )
}

function NotePane({ id }: { id: string }) {
  const { t } = useTranslation()
  const me = useMe()
  const { state } = useLocation() as { state: { started?: boolean } | null }
  const note = useNote(id)
  const missing = note.error instanceof ApiError && [400, 404].includes(note.error.status)

  if (note.data) return <NoteEditor note={note.data} deleted={missing} />
  // Started here and not on the server yet (the page was reloaded), or deleted elsewhere with unsaved text left here.
  if (missing && (state?.started || hasDraft(me.id, noteUrl(id)))) return <NoteEditor note={blankNote(id)} deleted={false} />
  if (missing) return <NoteGone />
  if (note.isPending) return <p className="muted">{t('app.loading')}</p>
  return (
    <div className="empty">
      <p>{t('app.offline')}</p>
      <button className="btn" onClick={() => void note.refetch()}>{t('app.retry')}</button>
    </div>
  )
}

function NoteGone() {
  const { t } = useTranslation()
  return (
    <Oops title={t('notes.goneTitle')} message={t('notes.gone')}>
      <Link className="btn btn-primary" to="/notes">{t('notes.back')}</Link>
    </Oops>
  )
}

function NoteEditor({ note, deleted }: { note: Note; deleted: boolean }) {
  const { t, i18n } = useTranslation()
  const me = useMe()
  const navigate = useNavigate()
  const { search } = useLocation()
  const url = noteUrl(note.id)
  const { draft, ...state } = useDraft(url, noteKind, note)
  const { value, status, error } = state
  const [confirming, setConfirming] = useState(false)
  const title = useRef<HTMLInputElement>(null)
  const body = useRef<HTMLTextAreaElement>(null)
  const isNew = note.version === null
  useEffect(() => {
    if (isNew) title.current?.focus()
    // Only when it opens: the first autosave must not steal the cursor from the text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (deleted && (status === 'clean' || status === 'saved')) return <NoteGone />

  const back = () => navigate({ pathname: '/notes', search }, { replace: true })
  const discard = async () => {
    await draft.drop()
    queryClient.removeQueries({ queryKey: docKey(url) })
    void back()
  }
  const remove = async () => {
    await draft.flush() // a first save still on its way would bring the note back after the delete
    try {
      await api.del(url)
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404)) return notifyError(e) // already gone is fine
    }
    await discard()
    void queryClient.invalidateQueries({ queryKey: ['notes', 'list'] })
  }
  const edited = note.updatedAt
    && new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short', timeZone: me.timeZone }).format(new Date(note.updatedAt))

  return (
    <article className="note-editor">
      <div className="note-bar">
        <Link className="btn btn-small only-narrow" to={{ pathname: '/notes', search }}>{t('notes.back')}</Link>
        <SaveStatus status={status} error={error} />
        <span className="spacer" />
        <button className="btn btn-small" aria-pressed={value.pinned} onClick={() => draft.edit({ pinned: !value.pinned })}>
          📌 {t(value.pinned ? 'notes.unpin' : 'notes.pin')}
        </button>
        <button className="btn btn-small btn-danger" onBlur={() => setConfirming(false)} onClick={() => (confirming ? void remove() : setConfirming(true))}>
          {t(confirming ? 'common.confirmDelete' : 'common.delete')}
        </button>
      </div>
      <DraftBanner draft={draft} state={state} onDiscard={() => void discard()}
        preview={(v) => <><b>{v.title}</b><p>{v.body || t('drafts.emptyText')}</p></>} />
      <input ref={title} className="note-title" value={value.title} maxLength={200} placeholder={t('notes.title')} aria-label={t('notes.title')}
        onChange={(e) => draft.edit({ title: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            body.current?.focus()
          }
        }} />
      <WritingArea ref={body} value={value.body} label={t('notes.body')} placeholder={t('notes.body')} onText={(text) => draft.edit({ body: text })} />
      <Tags tags={value.tags} onTags={(tags) => draft.edit({ tags })} />
      {edited && <p className="muted small">{t('notes.edited', { date: edited })}</p>}
    </article>
  )
}

function Tags({ tags, onTags }: { tags: string[]; onTags: (tags: string[]) => void }) {
  const { t } = useTranslation()
  const { data } = useNotes('', '')
  const [text, setText] = useState('')
  // Cleaned the way the server does it, so what comes back is what was sent.
  const add = (typed: string) => {
    const more = typed.split(',').map((x) => x.trim().replace(/^#+/, '').trim().toLowerCase()).filter(Boolean)
    const next = [...new Set([...tags, ...more])].slice(0, 20)
    if (next.length > tags.length) onTags(next)
    setText('')
  }
  // Leaving the page (browser Back) doesn't blur the box: a tag typed but not entered still counts.
  const leave = useRef(() => {})
  useEffect(() => {
    leave.current = () => {
      if (text.trim()) add(text)
    }
  })
  useEffect(() => () => leave.current(), [])
  return (
    <div className="tag-edit" role="group" aria-label={t('notes.tags')}>
      {tags.map((x) => (
        <span key={x} className="pill pill-tag">
          #{x} <button className="tag-remove" aria-label={t('notes.removeTag', { tag: x })} onClick={() => onTags(tags.filter((y) => y !== x))}>×</button>
        </span>
      ))}
      <input value={text} maxLength={40} list="note-tags" placeholder={t('notes.addTag')} aria-label={t('notes.addTag')}
        onChange={(e) => (e.target.value.includes(',') ? add(e.target.value) : setText(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) add(text)
          else if (e.key === 'Backspace' && !text && tags.length) onTags(tags.slice(0, -1))
        }}
        onBlur={() => add(text)} />
      <datalist id="note-tags">{data?.tags.filter((x) => !tags.includes(x.name)).map((x) => <option key={x.name} value={x.name} />)}</datalist>
    </div>
  )
}
