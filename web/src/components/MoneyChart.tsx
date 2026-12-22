import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { displayDay } from '../dates'
import { formatMoney } from '../finance'
import type { MonthTotals } from '../types'

const HEIGHT = 130

/** Money in and out over 12 months, side by side on one scale. Each month is a button that opens it. */
export function MoneyChart({ history, selected, onSelect }: { history: MonthTotals[]; selected: string; onSelect: (month: string) => void }) {
  const { t, i18n } = useTranslation()
  const [hover, setHover] = useState<string | null>(null)
  const top = niceCeiling(Math.max(...history.flatMap((m) => [m.income, m.expense])))
  const shown = history.find((m) => m.month === hover) ?? history.find((m) => m.month === selected) ?? history[history.length - 1]
  const name = (month: string, opts: Intl.DateTimeFormatOptions) => displayDay(`${month}-01`, i18n.language, opts)
  const money = (n: number) => formatMoney(n, 'RON', i18n.language, 0)
  const axis = (n: number) => new Intl.NumberFormat(i18n.language, { notation: n >= 10_000 ? 'compact' : 'standard', maximumFractionDigits: 1 }).format(n)

  return (
    <div className="money-chart">
      {/* The readout doubles as the legend: the month under the pointer, or the one being viewed. */}
      <div className="mc-readout">
        <b className="capitalize">{name(shown.month, { month: 'long', year: 'numeric' })}</b>
        <span><i className="key key-income" /> {t('finance.income')} <b>{money(shown.income)}</b></span>
        <span><i className="key key-expense" /> {t('finance.spent')} <b>{money(shown.expense)}</b></span>
      </div>
      <div className="mc-plot" onPointerLeave={() => setHover(null)}>
        <div className="mc-axis" style={{ height: HEIGHT }} aria-hidden>
          {[top, top / 2, 0].map((v) => <span key={v}>{axis(v)}</span>)}
        </div>
        <div className="mc-columns">
          <div className="mc-grid" style={{ height: HEIGHT }} aria-hidden><i /><i /><i /></div>
          {history.map((m) => (
            <button key={m.month} type="button" className={`mc-month ${m.month === selected ? 'is-selected' : ''}`} aria-current={m.month === selected || undefined}
              aria-label={`${name(m.month, { month: 'long', year: 'numeric' })}: ${t('finance.income')} ${money(m.income)}, ${t('finance.spent')} ${money(m.expense)}`}
              onPointerEnter={() => setHover(m.month)} onFocus={() => setHover(m.month)} onBlur={() => setHover(null)} onClick={() => onSelect(m.month)}>
              <span className="mc-bars" style={{ height: HEIGHT }}>
                <i className="key-income" style={{ height: `${(m.income / top) * 100}%` }} />
                <i className="key-expense" style={{ height: `${(m.expense / top) * 100}%` }} />
              </span>
              <span className="mc-label">{name(m.month, { month: 'short' }).replace('.', '')}</span>
            </button>
          ))}
        </div>
      </div>
      <details className="mc-table">
        <summary>{t('finance.asTable')}</summary>
        <table>
          <thead><tr><th>{t('finance.month')}</th><th>{t('finance.income')}</th><th>{t('finance.spent')}</th><th>{t('finance.left')}</th></tr></thead>
          <tbody>
            {[...history].reverse().map((m) => (
              <tr key={m.month}>
                <th scope="row" className="capitalize">{name(m.month, { month: 'short', year: 'numeric' })}</th>
                <td>{money(m.income)}</td><td>{money(m.expense)}</td><td>{money(m.income - m.expense)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}

/** A round top for the scale, whose half is round too: 1, 2, 4, 5 or 10 times a power of ten. */
function niceCeiling(max: number) {
  if (max <= 0) return 100
  const power = 10 ** Math.floor(Math.log10(max))
  return [1, 2, 4, 5, 10].map((n) => n * power).find((n) => n >= max)!
}
