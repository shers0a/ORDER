import { useLayoutEffect, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { addDays, displayDay, weekday } from '../dates'
import type { Heatmap as HeatmapData } from '../types'

const CELL = 11
const GAP = 3
const STEP = CELL + GAP
const LEFT = 28 // room for weekday labels
const TOP = 16 // room for month labels

/** GitHub-style activity grid: one column per week (Monday on top), one cell per day. */
export function Heatmap({ data }: { data: HeatmapData }) {
  const { t, i18n } = useTranslation()
  const scroller = useRef<HTMLDivElement>(null)

  const { cells, weeks, months, max } = useMemo(() => {
    const counts = new Map(data.days.map((d) => [d.day, d.count]))
    const start = addDays(data.from, -weekday(data.from)) // back to that week's Monday
    const cells: { day: string; count: number; x: number; y: number }[] = []
    const months: { x: number; label: string }[] = []
    let week = 0
    for (let day = start; day <= data.to; day = addDays(day, 1)) {
      const wd = weekday(day)
      if (wd === 0 && day !== start) week++
      if (day >= data.from) cells.push({ day, count: counts.get(day) ?? 0, x: LEFT + week * STEP, y: TOP + wd * STEP })
      if (day.endsWith('-01') || (day === data.from && Number(day.slice(8)) < 20)) {
        months.push({ x: LEFT + week * STEP, label: displayDay(day, i18n.language, { month: 'short' }) })
      }
    }
    return { cells, weeks: week + 1, months, max: Math.max(0, ...cells.map((c) => c.count)) }
  }, [data, i18n.language])

  // On a narrow screen show the most recent weeks first.
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth
  }, [cells])

  const level = (count: number) => (count === 0 ? 0 : Math.min(4, Math.ceil((count / max) * 4)))
  const width = LEFT + weeks * STEP
  const height = TOP + 7 * STEP
  const weekdayLabel = (i: number) => displayDay(addDays('2024-01-01', i), i18n.language, { weekday: 'short' }) // a Monday

  return (
    <div className="heatmap">
      <div className="heatmap-scroll" ref={scroller}>
        <svg width={width} height={height} role="img" aria-label={t('heatmap.total', { count: data.total })}>
          {months.map((m) => (
            <text key={`${m.x}-${m.label}`} x={m.x} y={10} className="heatmap-label">{m.label}</text>
          ))}
          {[0, 2, 4].map((i) => (
            <text key={i} x={0} y={TOP + i * STEP + CELL - 1} className="heatmap-label">{weekdayLabel(i)}</text>
          ))}
          {cells.map((c) => (
            <rect key={c.day} x={c.x} y={c.y} width={CELL} height={CELL} rx={2} className={`heat-${level(c.count)}`}>
              <title>{t('heatmap.cell', { count: c.count, date: displayDay(c.day, i18n.language, { dateStyle: 'medium' }) })}</title>
            </rect>
          ))}
        </svg>
      </div>
      <div className="heatmap-legend">
        <span>{t('heatmap.less')}</span>
        {[0, 1, 2, 3, 4].map((l) => (
          <svg key={l} width={CELL} height={CELL} aria-hidden><rect width={CELL} height={CELL} rx={2} className={`heat-${l}`} /></svg>
        ))}
        <span>{t('heatmap.more')}</span>
      </div>
    </div>
  )
}
