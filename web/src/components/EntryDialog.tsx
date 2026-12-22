import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../api'
import { displayDay } from '../dates'
import { eventColors } from '../calendar'
import { currencyCodes, formatMoney, parseAmount, parseRate, useCategories, useFinanceMutations, useRates } from '../finance'
import { notify } from '../toast'
import type { FinanceEntry, MoneyKind } from '../types'
import { Dialog } from './Dialog'
import { ErrorText, Field, FormError } from './Field'

/** Adds money in or out on `day`, or edits `entry`. */
export function EntryDialog({ entry, day: initialDay, onClose, onSaved }: {
  entry?: FinanceEntry; day: string; onClose: () => void; onSaved: (day: string) => void
}) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language
  const categories = useCategories()
  const rates = useRates()
  const { save, remove, saveCategory } = useFinanceMutations()

  const [kind, setKind] = useState<MoneyKind>(entry?.kind ?? 'expense')
  const [amountText, setAmountText] = useState(
    entry ? new Intl.NumberFormat(locale, { minimumFractionDigits: 2, useGrouping: false }).format(entry.amount) : '')
  const [currency, setCurrency] = useState(entry?.currency ?? 'RON')
  const [ownRate, setOwnRate] = useState<string | null>(entry && entry.currency !== 'RON' && !entry.rateDay ? String(entry.rate) : null)
  const [day, setDay] = useState(entry?.day ?? initialDay)
  const [categoryId, setCategoryId] = useState(entry?.categoryId ?? null)
  const [newCategory, setNewCategory] = useState<string | null>(null)
  const [note, setNote] = useState(entry?.note ?? '')
  const [tried, setTried] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const amount = parseAmount(amountText)
  // Same choice the server makes: a typed rate, the entry's own while its currency stays, or the newest one.
  const keepsRate = entry?.currency === currency && entry.rateDay !== null
  const bankRate = keepsRate ? entry.rate : rates.data?.rates[currency]
  const bankDay = keepsRate ? entry.rateDay : rates.data?.day
  const needsRate = currency !== 'RON' && rates.isSuccess && bankRate === undefined
  const rateText = ownRate ?? (needsRate ? '' : null)
  const rate = currency === 'RON' ? 1 : rateText !== null ? parseRate(rateText) : (bankRate ?? null)

  const amountBad = amount === null || amount <= 0
  const rateBad = rateText !== null && currency !== 'RON' && rate === null
  const currencies = [...currencyCodes, ...Object.keys(rates.data?.rates ?? {}).filter((c) => !currencyCodes.includes(c))]
  if (!currencies.includes(currency)) currencies.push(currency)
  const options = categories.data?.filter((c) => c.kind === kind) ?? []
  // Deleted on another device while the form was open: back to none, as the list shows.
  const chosenId = !categories.data || options.some((c) => c.id === categoryId) ? categoryId : null

  const switchKind = (k: MoneyKind) => {
    setKind(k)
    setCategoryId(null) // categories belong to one kind
    setNewCategory(null)
  }

  const submit = (close: () => void) => async (e: FormEvent) => {
    e.preventDefault()
    setTried(true)
    if (amountBad || rateBad) return
    try {
      let category = chosenId
      if (newCategory?.trim()) {
        category = (await saveCategory.mutateAsync({ input: { name: newCategory.trim(), kind, color: eventColors.find((c) => !options.some((o) => o.color === c)) ?? null } })).id
        // Kept even if saving the entry fails next, so a second try doesn't create it twice.
        setCategoryId(category)
        setNewCategory(null)
      }
      await save.mutateAsync({
        id: entry?.id,
        input: { kind, amount, currency, day, note: note || null, categoryId: category, rate: currency !== 'RON' && rateText !== null ? rate : null },
      })
      onSaved(day)
      close()
    } catch (error) {
      if (entry && error instanceof ApiError && error.status === 404) {
        notify(t('finance.goneTitle'), t('calendar.gone'))
        close()
      } // anything else is shown in the form
    }
  }

  const removeEntry = (close: () => void) => {
    if (!confirmDelete) return setConfirmDelete(true)
    remove.mutate(entry!.id, {
      onSuccess: close,
      onError: (error) => error instanceof ApiError && error.status === 404 && close(), // already gone, as asked
    })
  }

  const title = t(entry ? 'finance.editEntry' : 'finance.newEntry')
  return (
    <Dialog label={title} onClose={onClose}>
      {(close) => (
        <form className="form" onSubmit={submit(close)}>
          <h2>{title}</h2>
          <div className="btn-group kind-switch" role="radiogroup" aria-label={t('finance.kind')}>
            {(['expense', 'income'] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} className={`btn ${kind === k ? 'btn-on' : ''}`}
                onClick={() => kind !== k && switchKind(k)}>{t(`finance.kinds.${k}`)}</button>
            ))}
          </div>

          <div className="field">
            <div className="amount-row">
              <label className="field">
                <span className="field-label">{t('finance.amount')}</span>
                <input data-autofocus inputMode="decimal" autoComplete="off" className="amount-input" value={amountText} placeholder="0"
                  aria-invalid={tried && amountBad ? true : undefined} onChange={(e) => setAmountText(e.target.value)} />
              </label>
              <label className="field">
                <span className="field-label">{t('finance.currency')}</span>
                <select value={currency} onChange={(e) => { setCurrency(e.target.value); setOwnRate(null) }}>
                  {currencies.map((c) => <option key={c}>{c}</option>)}
                </select>
              </label>
            </div>
            {tried && amountBad ? <ErrorText code="invalid_amount" /> : save.error instanceof ApiError && save.error.code('amount') && <ErrorText code={save.error.code('amount')!} />}
            {currency !== 'RON' && (
              <div className="rate small">
                {!amountBad && rate !== null && <b>= {formatMoney(amount * rate, 'RON', locale)}</b>}
                {rateText === null ? (
                  bankRate !== undefined && (
                    <span className="muted">
                      {t('finance.bankRate', { currency, rate: bankRate.toLocaleString(locale, { maximumFractionDigits: 6 }), date: bankDay ? displayDay(bankDay, locale) : '' })}{' '}
                      <button type="button" className="text-btn" onClick={() => setOwnRate('')}>{t('finance.ownRate')}</button>
                    </span>
                  )
                ) : (
                  <label className="row">
                    <span>1 {currency} =</span>
                    <input className="num rate-input" inputMode="decimal" autoFocus={!needsRate} value={rateText} onChange={(e) => setOwnRate(e.target.value)}
                      aria-label={t('finance.rate')} aria-invalid={tried && rateBad ? true : undefined} />
                    <span>RON</span>
                    {!needsRate && bankRate !== undefined && (
                      <button type="button" className="text-btn" onClick={() => setOwnRate(null)}>{t('finance.useBankRate')}</button>
                    )}
                  </label>
                )}
                {needsRate && <span className="muted">{t('errors.no_rate')}</span>}
                {tried && rateBad && <ErrorText code="invalid" />}
              </div>
            )}
            {currency === 'RON' && !amountBad && /[.,\s]/.test(amountText.trim()) && (
              <span className="muted small">= {formatMoney(amount, 'RON', locale)}</span>
            )}
          </div>

          <Field label={t('finance.day')} name="day" type="date" required value={day} onChange={(e) => setDay(e.target.value)} error={save.error} />

          <div className="field">
            <span className="field-label">{t('finance.category')}</span>
            {newCategory === null ? (
              <select aria-label={t('finance.category')} value={chosenId ?? ''}
                onChange={(e) => (e.target.value === '+' ? setNewCategory('') : setCategoryId(e.target.value || null))}>
                <option value="">{t('finance.noCategory')}</option>
                {options.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                <option value="+">+ {t('finance.newCategory')}</option>
              </select>
            ) : (
              <div className="row nowrap">
                <input autoFocus maxLength={50} value={newCategory} placeholder={t('finance.categoryName')} aria-label={t('finance.categoryName')}
                  onChange={(e) => setNewCategory(e.target.value)} />
                <button type="button" className="btn" onClick={() => setNewCategory(null)}>{t('common.cancel')}</button>
              </div>
            )}
            {save.error instanceof ApiError && save.error.code('categoryId') && <ErrorText code="category_gone" />}
          </div>

          <Field label={t('finance.note')} name="note" value={note} maxLength={500} placeholder={t('finance.noteHint')}
            onChange={(e) => setNote(e.target.value)} error={save.error} />

          <FormError error={saveCategory.error ?? save.error ?? remove.error} fields={saveCategory.error ? [] : ['amount', 'day', 'note', 'categoryId']} />
          <div className="row">
            <button className="btn btn-primary" disabled={save.isPending || saveCategory.isPending}>{t('common.save')}</button>
            <button type="button" className="btn" onClick={close}>{t('common.cancel')}</button>
            <span className="spacer" />
            {entry && (
              <button type="button" className="btn btn-danger" onClick={() => removeEntry(close)}>
                {confirmDelete ? t('common.confirmDelete') : t('common.delete')}
              </button>
            )}
          </div>
        </form>
      )}
    </Dialog>
  )
}
