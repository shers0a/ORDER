import { useState, type FormEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '../api'
import { signedIn } from '../auth'
import { Field, FormError } from '../components/Field'
import i18n from '../i18n'
import type { User } from '../types'

/** First run creates the admin account; afterwards this is the sign-in page. */
export function AuthPage({ mode }: { mode: 'setup' | 'login' }) {
  const { t } = useTranslation()
  const [form, setForm] = useState({ username: '', displayName: '', password: '' })
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value })

  const submit = useMutation({
    meta: { inlineErrors: true },
    mutationFn: () =>
      mode === 'setup'
        ? api.post<User>('/api/auth/setup', {
            ...form,
            language: i18n.language,
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          })
        : api.post<User>('/api/auth/login', { username: form.username, password: form.password }),
    onSuccess: signedIn,
  })

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    submit.mutate()
  }

  return (
    <div className="auth">
      <form className="card auth-card" onSubmit={onSubmit}>
        <div className="brand brand-big">ORDER</div>
        <h1>{t(mode === 'setup' ? 'auth.setupTitle' : 'auth.loginTitle')}</h1>
        {mode === 'setup' && <p className="muted">{t('auth.setupIntro')}</p>}

        <Field label={t('auth.username')} name="username" value={form.username} onChange={set('username')}
          autoComplete="username" autoCapitalize="none" required error={submit.error}
          hint={mode === 'setup' ? t('auth.usernameHint') : undefined} />
        {mode === 'setup' && (
          <Field label={t('auth.displayName')} name="displayName" value={form.displayName} onChange={set('displayName')}
            autoComplete="name" required error={submit.error} />
        )}
        <Field label={t('auth.password')} name="password" type="password" value={form.password} onChange={set('password')}
          autoComplete={mode === 'setup' ? 'new-password' : 'current-password'} required error={submit.error}
          hint={mode === 'setup' ? t('auth.passwordHint') : undefined} />

        <FormError error={submit.error} fields={['username', 'displayName', 'password']} />
        <button className="btn btn-primary" disabled={submit.isPending}>
          {t(mode === 'setup' ? 'auth.setupButton' : 'auth.loginButton')}
        </button>
      </form>
    </div>
  )
}
