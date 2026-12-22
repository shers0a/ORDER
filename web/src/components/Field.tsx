import { useState, type InputHTMLAttributes, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ApiError } from '../api'

/** A labelled input, showing the API's validation error for `name`, if any. */
export function Field({
  label, hint, name, error, children, ...input
}: {
  label: string
  hint?: string
  name: string
  error?: unknown
  children?: ReactNode
} & InputHTMLAttributes<HTMLInputElement>) {
  const code = error instanceof ApiError ? error.code(name) : undefined
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children ?? <input name={name} aria-invalid={code ? true : undefined} {...input} />}
      {code ? <ErrorText code={code} /> : hint ? <span className="field-hint">{hint}</span> : null}
    </label>
  )
}

export function ErrorText({ code }: { code: string }) {
  const { t } = useTranslation()
  return <span className="field-error">{t(`errors.${code}`, { defaultValue: t('errors.generic') })}</span>
}

/** An error not tied to one field (wrong password, rate limit, server down). */
export function FormError({ error, fields = [] }: { error: unknown; fields?: string[] }) {
  if (!(error instanceof ApiError)) return error ? <ErrorText code="generic" /> : null
  const onAField = fields.some((f) => error.code(f))
  return onAField ? null : <p className="form-error"><ErrorText code={error.code() ?? 'generic'} /></p>
}

/**
 * A whole number you can clear and retype: while the box is empty or out of range the last good value stays,
 * and leaving the box puts it back. (Turning "" into 1 on every keystroke made "delete 1, type 2" read 12.)
 */
export function IntInput({ value, min, max, onValue, ...input }: {
  value: number; min: number; max: number; onValue: (n: number) => void
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'min' | 'max' | 'onChange' | 'type'>) {
  const [text, setText] = useState(String(value))
  return (
    <input {...input} type="number" inputMode="numeric" step={1} min={min} max={max} value={text}
      onChange={(e) => {
        setText(e.target.value)
        const n = Number(e.target.value)
        if (e.target.value.trim() !== '' && Number.isInteger(n) && n >= min && n <= max) onValue(n)
      }}
      onBlur={(e) => {
        setText(String(value))
        input.onBlur?.(e)
      }} />
  )
}
