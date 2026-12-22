import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { displayDay } from '../dates'
import { useStuckDrafts, type Draft, type DraftState, type DraftStatus } from '../drafts'
import { moodFaces, noteTitle } from '../writing'
import { ErrorText } from './Field'

/** Five faces; picking the chosen one again clears it. */
export function MoodPicker({ mood, onMood }: { mood: number | null; onMood: (mood: number | null) => void }) {
  const { t } = useTranslation()
  const names = t('journal.moods', { returnObjects: true }) as string[]
  return (
    <div className="moods" role="group" aria-label={t('journal.mood')}>
      {moodFaces.map((face, i) => (
        <button key={face} type="button" className="mood" aria-pressed={mood === i + 1} aria-label={names[i]} title={names[i]}
          onClick={() => onMood(mood === i + 1 ? null : i + 1)}>
          {face}
        </button>
      ))}
    </div>
  )
}

/** "Saving…", "Saved", or why not. */
export function SaveStatus({ status, error }: { status: DraftStatus; error?: string }) {
  const { t } = useTranslation()
  return (
    <span className="save-status" role="status">
      {status === 'invalid' ? <ErrorText code={error ?? 'generic'} />
        : status === 'offline' ? <span className="save-offline">{t('drafts.offline')}</span>
        : status === 'saving' || status === 'dirty' ? t('drafts.saving')
        : status === 'saved' ? t('drafts.saved') : null}
    </span>
  )
}

/** When another device changed or deleted what's being written here: the user decides, nothing is overwritten unseen. */
export function DraftBanner<V extends object>({ draft, state, preview, onDiscard }: {
  draft: Draft<V>; state: DraftState<V>; preview: (value: V) => ReactNode; onDiscard: () => void
}) {
  const { t } = useTranslation()
  if (state.status === 'gone')
    return (
      <div className="draft-banner" role="alert">
        <p>{t('drafts.gone')}</p>
        <div className="row">
          <button className="btn btn-small btn-primary" onClick={() => void draft.restore()}>{t('drafts.restore')}</button>
          <button className="btn btn-small" onClick={onDiscard}>{t('drafts.discard')}</button>
        </div>
      </div>
    )
  if (state.status !== 'conflict' || !state.theirs) return null
  return (
    <div className="draft-banner" role="alert">
      <p>{t('drafts.conflict')}</p>
      <details>
        <summary>{t('drafts.showTheirs')}</summary>
        <div className="draft-theirs">{preview(state.theirs)}</div>
      </details>
      <div className="row">
        <button className="btn btn-small btn-primary" onClick={() => void draft.keepMine()}>{t('drafts.keepMine')}</button>
        <button className="btn btn-small" onClick={() => void draft.takeTheirs()}>{t('drafts.takeTheirs')}</button>
      </div>
    </div>
  )
}

/** Texts that were never saved and need a decision, wherever they are: otherwise nobody would know to open them. */
export function StuckDrafts({ except }: { except?: string }) {
  const { t, i18n } = useTranslation()
  const stuck = useStuckDrafts().filter((d) => d.url !== except)
  if (!stuck.length) return null
  return (
    <div className="draft-banner stuck-drafts" role="status">
      <p>{t('drafts.stuck')}</p>
      <ul className="plain-list">
        {stuck.map(({ url, value }) => {
          const [, , module, id] = url.split('/')
          return (
            <li key={url}>
              {module === 'journal'
                ? <Link to={`/journal?day=${id}`}>{t('nav.journal')}, {displayDay(id, i18n.language, { day: 'numeric', month: 'short', year: 'numeric' })}</Link>
                : <Link to={`/notes/${id}`} className="clamp-1">{noteTitle({ title: String(value.title), excerpt: String(value.body).trim().slice(0, 80) }, t)}</Link>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** The big text box. When another device's change arrives, the cursor stays where it was instead of jumping to the end. */
export function WritingArea({ ref, value, label, placeholder, onText }: {
  ref?: Ref<HTMLTextAreaElement>; value: string; label: string; placeholder: string; onText: (text: string) => void
}) {
  const box = useRef<HTMLTextAreaElement>(null)
  useImperativeHandle(ref, () => box.current!)
  const typed = useRef(value)
  const cursor = useRef<[number, number]>([0, 0])
  useEffect(() => {
    const remember = () => {
      const el = box.current
      if (el && document.activeElement === el) cursor.current = [el.selectionStart, el.selectionEnd]
    }
    document.addEventListener('selectionchange', remember)
    return () => document.removeEventListener('selectionchange', remember)
  }, [])
  useLayoutEffect(() => {
    if (value === typed.current) return
    typed.current = value
    if (document.activeElement === box.current) box.current?.setSelectionRange(...cursor.current)
  }, [value])
  return (
    <textarea ref={box} className="writing" value={value} aria-label={label} placeholder={placeholder}
      onChange={(e) => {
        typed.current = e.target.value
        cursor.current = [e.target.selectionStart, e.target.selectionEnd]
        onText(e.target.value)
      }} />
  )
}
