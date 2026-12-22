import { useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '../api'
import { signedIn, signOut, useMe } from '../auth'
import { Field, FormError } from '../components/Field'
import { closeDrafts, flushDrafts } from '../drafts'
import { languages } from '../i18n'
import { notifyError } from '../toast'
import type { User } from '../types'

const languageNames = { en: 'English', ro: 'Română' }

export function Settings() {
  const { t } = useTranslation()
  const me = useMe()
  const leave = async () => {
    await flushDrafts(me.id)
    await signOut()
    closeDrafts()
  }
  return (
    <div className="narrow">
      <header className="page-head"><h1>{t('nav.settings')}</h1></header>
      <Profile />
      <Password />
      {/* On phones the bottom bar has no room for it. */}
      {me.isAdmin && <Link className="btn only-phone" to="/admin">{t('nav.admin')}</Link>}
      <button className="btn" onClick={() => leave().catch(notifyError)}>{t('auth.logout')}</button>
    </div>
  )
}

function Profile() {
  const { t } = useTranslation()
  const me = useMe()
  const [form, setForm] = useState({ displayName: me.displayName, language: me.language, timeZone: me.timeZone })
  const zones = useMemo(() => Intl.supportedValuesOf('timeZone'), [])
  const save = useMutation({ mutationFn: () => api.put<User>('/api/auth/me', form), onSuccess: signedIn, meta: { inlineErrors: true } })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    save.mutate()
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h2>{t('settings.profile')}</h2>
      <Field label={t('auth.displayName')} name="displayName" value={form.displayName} error={save.error}
        onChange={(e) => setForm({ ...form, displayName: e.target.value })} required />
      <Field label={t('settings.language')} name="language" error={save.error}>
        <select value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value as User['language'] })}>
          {languages.map((l) => <option key={l} value={l}>{languageNames[l]}</option>)}
        </select>
      </Field>
      <Field label={t('settings.timeZone')} name="timeZone" error={save.error}>
        <select value={form.timeZone} onChange={(e) => setForm({ ...form, timeZone: e.target.value })}>
          {zones.map((z) => <option key={z} value={z}>{z}</option>)}
        </select>
      </Field>
      <FormError error={save.error} fields={['displayName', 'language', 'timeZone']} />
      <div className="row">
        <button className="btn btn-primary" disabled={save.isPending}>{t('common.save')}</button>
        {save.isSuccess && <span className="muted">{t('common.saved')}</span>}
      </div>
    </form>
  )
}

function Password() {
  const { t } = useTranslation()
  const [form, setForm] = useState({ currentPassword: '', newPassword: '' })
  const change = useMutation({
    meta: { inlineErrors: true },
    mutationFn: () => api.put('/api/auth/password', form),
    onSuccess: () => setForm({ currentPassword: '', newPassword: '' }),
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    change.mutate()
  }

  return (
    <form className="card form" onSubmit={submit}>
      <h2>{t('settings.password')}</h2>
      <Field label={t('settings.currentPassword')} name="currentPassword" type="password" autoComplete="current-password"
        value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })}
        error={change.error} required />
      <Field label={t('settings.newPassword')} name="newPassword" type="password" autoComplete="new-password"
        value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
        error={change.error} hint={t('auth.passwordHint')} required />
      <FormError error={change.error} fields={['currentPassword', 'newPassword']} />
      <div className="row">
        <button className="btn btn-primary" disabled={change.isPending}>{t('common.save')}</button>
      </div>
      {change.isSuccess && <p className="muted">{t('settings.passwordChanged')}</p>}
    </form>
  )
}
