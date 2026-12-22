import { useMemo, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../api'
import { useMe } from '../auth'
import { evStyle } from '../calendar'
import { Dialog } from '../components/Dialog'
import { EntryDialog } from '../components/EntryDialog'
import { Field, FormError } from '../components/Field'
import { MoneyChart } from '../components/MoneyChart'
import { NoSuchDate } from '../components/Oops'
import { Swatches } from '../components/Swatches'
import { addDays, displayDay, todayIn } from '../dates'
import { addMonths, byCategory, formatMoney, isMonth, useCategories, useFinanceMutations, useMonth } from '../finance'
import type { FinanceCategory, FinanceEntry, MoneyKind } from '../types'

/** /finance?month=2026-12 */
export function Finance() {
  const me = useMe()
  const [params] = useSearchParams()
  const month = params.get('month')
  if (month !== null && !isMonth(month)) return <NoSuchDate value={month} back="/finance" />
  return <FinancePage month={month ?? todayIn(me.timeZone).slice(0, 7)} />
}

function FinancePage({ month }: { month: string }) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const me = useMe()
  const today = todayIn(me.timeZone)
  const [, setParams] = useSearchParams()
  const [editing, setEditing] = useState<{ entry?: FinanceEntry } | null>(null)
  const [managing, setManaging] = useState(false)
  const { data, isPlaceholderData } = useMonth(month)
  const categories = useCategories()
  const { addDefaults } = useFinanceMutations()

  const go = (m: string) => setParams({ month: m })
  const name = (m: string) => displayDay(`${m}-01`, locale, { month: 'long', year: 'numeric' })
  const thisMonth = today.slice(0, 7)
  // A new entry is for today, or for the nearest day of the month being viewed.
  const newDay = month === thisMonth ? today : month < thisMonth ? addDays(`${addMonths(month, 1)}-01`, -1) : `${month}-01`
  const [previous, current] = data ? data.history.slice(-2) : []
  const money = (n: number) => formatMoney(n, 'RON', locale)

  return (
    <div className="finance-page">
      <header className="cal-head">
        <h1 className="capitalize">{name(month)}</h1>
        <div className="row">
          <div className="btn-group">
            <button className="btn btn-small" onClick={() => go(addMonths(month, -1))} aria-label={t('calendar.previous')}>‹</button>
            <button className="btn btn-small" onClick={() => go(thisMonth)}>{t('finance.thisMonth')}</button>
            <button className="btn btn-small" onClick={() => go(addMonths(month, 1))} aria-label={t('calendar.next')}>›</button>
          </div>
          <button className="btn btn-small" onClick={() => setManaging(true)}>{t('finance.categories')}</button>
          <button className="btn btn-small btn-primary" onClick={() => setEditing({})}>+ {t('finance.newEntry')}</button>
        </div>
      </header>

      {categories.data?.length === 0 && (
        <section className="card starter">
          <p>{t('finance.starter')}</p>
          <button className="btn btn-primary" disabled={addDefaults.isPending} onClick={() => addDefaults.mutate()}>{t('finance.addDefaults')}</button>
        </section>
      )}

      {data && current && (
        <div className={`finance-body ${isPlaceholderData ? 'is-loading' : ''}`}>
          <section className="card tiles">
            <Tile label={t('finance.income')} value={money(current.income)} />
            <Tile label={t('finance.spent')} value={money(current.expense)}
              hint={previous && previous.expense > 0 ? t('finance.versus', { amount: money(previous.expense), month: displayDay(`${previous.month}-01`, locale, { month: 'long' }) }) : undefined} />
            <Tile label={t('finance.left')} value={money(current.income - current.expense)} />
          </section>
          <section className="card">
            <div className="card-head"><h2>{t('finance.whereItWent')}</h2></div>
            <Breakdown entries={data.entries} categories={categories.data ?? []} total={current.expense} />
          </section>
          <section className="card">
            <div className="card-head"><h2>{t('finance.lastYear')}</h2></div>
            <MoneyChart history={data.history} selected={month} onSelect={go} />
          </section>
          <section className="card finance-entries">
            <div className="card-head"><h2>{t('finance.entries')}</h2></div>
            <EntryList entries={data.entries} categories={categories.data ?? []} onOpen={(entry) => setEditing({ entry })} />
          </section>
        </div>
      )}

      {editing && (
        <EntryDialog entry={editing.entry} day={newDay} onClose={() => setEditing(null)}
          onSaved={(day) => day.slice(0, 7) !== month && go(day.slice(0, 7))} />
      )}
      {managing && <CategoriesDialog categories={categories.data ?? []} onClose={() => setManaging(false)} />}
    </div>
  )
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="tile">
      <span className="muted">{label}</span>
      <b>{value}</b>
      {hint && <span className="muted small">{hint}</span>}
    </div>
  )
}

/** Spending by category, biggest first. The name and amount are beside each bar, so the color is only decoration. */
export function Breakdown({ entries, categories, total, limit }: {
  entries: FinanceEntry[]; categories: FinanceCategory[]; total: number; limit?: number
}) {
  const { t, i18n } = useTranslation()
  const rows = useMemo(() => byCategory(entries, 'expense').slice(0, limit), [entries, limit])
  if (!rows.length) return <p className="empty">{t('finance.nothingSpent')}</p>
  return (
    <ul className="breakdown">
      {rows.map(({ id, total: spent }) => {
        const category = categories.find((c) => c.id === id)
        return (
          <li key={id ?? 'none'}>
            <span className="bd-name">{category?.name ?? t('finance.noCategory')}</span>
            <span className="bd-amount">{formatMoney(spent, 'RON', i18n.language)}</span>
            <span className="bd-share muted">{new Intl.NumberFormat(i18n.language, { style: 'percent' }).format(total ? spent / total : 0)}</span>
            <span className="bd-bar" aria-hidden>
              <i style={{ ...evStyle(category ? category.color : 'gray'), width: `${(spent / rows[0].total) * 100}%` }} />
            </span>
          </li>
        )
      })}
    </ul>
  )
}

function EntryList({ entries, categories, onOpen }: {
  entries: FinanceEntry[]; categories: FinanceCategory[]; onOpen: (e: FinanceEntry) => void
}) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  if (!entries.length) return <p className="empty">{t('finance.noEntries')}</p>
  const days = [...new Set(entries.map((e) => e.day))]
  return days.map((day) => (
    <section key={day} className="entry-day">
      <h3 className="capitalize">{displayDay(day, locale, { weekday: 'long', day: 'numeric', month: 'long' })}</h3>
      <ul>
        {entries.filter((e) => e.day === day).map((e) => {
          const category = categories.find((c) => c.id === e.categoryId)
          const sign = e.kind === 'income' ? '+' : '−'
          return (
            <li key={e.id}>
              <button className="entry" onClick={() => onOpen(e)}>
                <i className="entry-dot" style={evStyle(category ? category.color : 'gray')} aria-hidden />
                <span className="entry-text">
                  <span className="entry-note">{e.note ?? category?.name ?? t(`finance.kinds.${e.kind}`)}</span>
                  {e.note && category && category.name !== e.note && <span className="muted small">{category.name}</span>}
                </span>
                <span className={`entry-amount ${e.kind}`}>
                  {sign}{formatMoney(e.ron, 'RON', locale)}
                  {e.currency !== 'RON' && <span className="muted small">{formatMoney(e.amount, e.currency, locale)}</span>}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  ))
}

// ---------------- categories ----------------

function CategoriesDialog({ categories, onClose }: { categories: FinanceCategory[]; onClose: () => void }) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState<{ category?: FinanceCategory; kind: MoneyKind } | null>(null)
  const [last, setLast] = useState('') // back in the list, focus returns to the category that was open
  const edit = (kind: MoneyKind, category?: FinanceCategory) => {
    setLast(category?.id ?? kind)
    setEditing({ category, kind })
  }
  return (
    <Dialog label={t('finance.categories')} onClose={onClose}>
      {(close) =>
        editing ? (
          <CategoryForm key={editing.category?.id ?? 'new'} {...editing} onDone={(deleted) => {
            if (deleted) setLast(editing.kind)
            setEditing(null)
          }} />
        ) : (
          <div className="form">
            <h2>{t('finance.categories')}</h2>
            {(['expense', 'income'] as const).map((kind) => (
              <div key={kind} className="field">
                <span className="field-label">{t(`finance.kinds.${kind}`)}</span>
                <div className="category-chips">
                  {categories.filter((c) => c.kind === kind).map((c) => (
                    <button key={c.id} className="btn btn-small" autoFocus={last === c.id} onClick={() => edit(kind, c)}>
                      <i className="entry-dot" style={evStyle(c.color)} aria-hidden /> {c.name}
                    </button>
                  ))}
                  <button className="btn btn-small" autoFocus={last === kind} onClick={() => edit(kind)}>+ {t('finance.newCategory')}</button>
                </div>
              </div>
            ))}
            <div className="row"><button className="btn" onClick={close}>{t('common.close')}</button></div>
          </div>
        )
      }
    </Dialog>
  )
}

function CategoryForm({ category, kind, onDone }: { category?: FinanceCategory; kind: MoneyKind; onDone: (deleted?: boolean) => void }) {
  const { t } = useTranslation()
  const { saveCategory, removeCategory } = useFinanceMutations()
  const [name, setName] = useState(category?.name ?? '')
  const [color, setColor] = useState(category?.color ?? null)
  const [confirm, setConfirm] = useState(false)
  const ifGone = (error: unknown) => {
    if (error instanceof ApiError && error.status === 404) onDone(true) // deleted on another device: the list shows it
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    saveCategory.mutate({ id: category?.id, input: { name, kind, color } }, { onSuccess: () => onDone(), onError: ifGone })
  }
  return (
    <form className="form" onSubmit={submit}>
      <h2>{category ? t('finance.editCategory') : t('finance.newCategory')} <span className="muted small">{t(`finance.kinds.${kind}`)}</span></h2>
      <Field label={t('finance.categoryName')} name="name" autoFocus required maxLength={50} value={name}
        onChange={(e) => setName(e.target.value)} error={saveCategory.error} />
      <div className="field">
        <span className="field-label">{t('calendar.color')}</span>
        <Swatches value={color} onChange={setColor} />
      </div>
      <FormError error={saveCategory.error ?? removeCategory.error} fields={['name']} />
      {confirm && <p className="muted small">{t('finance.deleteCategoryHint')}</p>}
      <div className="row">
        <button className="btn btn-primary" disabled={saveCategory.isPending}>{t('common.save')}</button>
        <button type="button" className="btn" onClick={() => onDone()}>{t('common.cancel')}</button>
        <span className="spacer" />
        {category && (
          <button type="button" className="btn btn-danger"
            onClick={() => (confirm ? removeCategory.mutate(category.id, { onSuccess: () => onDone(true), onError: ifGone }) : setConfirm(true))}>
            {confirm ? t('common.confirmDelete') : t('common.delete')}
          </button>
        )}
      </div>
    </form>
  )
}
