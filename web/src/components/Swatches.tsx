import { useTranslation } from 'react-i18next'
import { eventColors, evStyle, isHexColor } from '../calendar'

/** The preset colors, plus any other through the system color picker (a rainbow swatch until one is picked). */
export function Swatches({ value, onChange }: { value: string | null; onChange: (color: string | null) => void }) {
  const { t } = useTranslation()
  return (
    <div className="swatches" role="radiogroup" aria-label={t('calendar.color')}>
      {[null, ...eventColors].map((c) => (
        <button key={c ?? 'default'} type="button" role="radio" aria-checked={value === c}
          aria-label={t(`calendar.colors.${c ?? 'default'}`)} title={t(`calendar.colors.${c ?? 'default'}`)}
          className="swatch" style={evStyle(c)} onClick={() => onChange(c)} />
      ))}
      <label className={`swatch swatch-custom ${isHexColor(value) ? 'is-picked' : ''}`} title={t('calendar.colors.custom')}
        style={isHexColor(value) ? evStyle(value) : undefined}>
        <input type="color" aria-label={t('calendar.colors.custom')}
          value={isHexColor(value) ? value.toLowerCase() : '#3b7dd8'} onChange={(e) => onChange(e.target.value)} />
      </label>
    </div>
  )
}
