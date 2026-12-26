import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '../api'
import { useMe } from '../auth'
import { BackupCard } from '../components/BackupCard'
import { Field, FormError } from '../components/Field'
import type { User } from '../types'

const emptyForm = { username: '', displayName: '', password: '', isAdmin: false }

/** The admin creates every other account: there is no sign-up page. */
export function Admin() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const users = useQuery({ queryKey: ['admin', 'users'], queryFn: () => api.get<User[]>('/api/admin/users') })
  const [form, setForm] = useState(emptyForm)
  const create = useMutation({
    meta: { inlineErrors: true },
    mutationFn: () => api.post<User>('/api/admin/users', form),
    onSuccess: () => {
      setForm(emptyForm)
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] })
    },
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    create.mutate()
  }

  return (
    <div className="narrow">
      <header className="page-head">
        <h1>{t('admin.title')}</h1>
      </header>

      <BackupCard />

      <div className="users-head">
        <h2>{t('admin.users')}</h2>
        <p className="muted">{t('admin.intro')}</p>
      </div>

      <ul className="card user-list">
        {users.data?.map((u) => <UserRow key={u.id} user={u} />)}
      </ul>

      <form className="card form" onSubmit={submit}>
        <h2>{t('admin.create')}</h2>
        <Field label={t('auth.username')} name="username" value={form.username} hint={t('auth.usernameHint')}
          onChange={(e) => setForm({ ...form, username: e.target.value })} autoCapitalize="none" required error={create.error} />
        <Field label={t('auth.displayName')} name="displayName" value={form.displayName}
          onChange={(e) => setForm({ ...form, displayName: e.target.value })} required error={create.error} />
        <Field label={t('auth.password')} name="password" type="password" autoComplete="new-password" value={form.password}
          hint={t('auth.passwordHint')} onChange={(e) => setForm({ ...form, password: e.target.value })} required error={create.error} />
        <label className="check-row">
          <input type="checkbox" checked={form.isAdmin} onChange={(e) => setForm({ ...form, isAdmin: e.target.checked })} />
          {t('admin.isAdmin')}
        </label>
        <FormError error={create.error} fields={['username', 'displayName', 'password']} />
        <div className="row"><button className="btn btn-primary" disabled={create.isPending}>{t('admin.create')}</button></div>
      </form>
    </div>
  )
}

function UserRow({ user }: { user: User }) {
  const { t } = useTranslation()
  const me = useMe()
  const qc = useQueryClient()
  const [password, setPassword] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)

  const reset = useMutation({
    meta: { inlineErrors: true },
    mutationFn: () => api.post(`/api/admin/users/${user.id}/password`, { password }),
    onSuccess: () => setPassword(null),
  })
  const remove = useMutation({
    meta: { inlineErrors: true },
    mutationFn: () => api.del(`/api/admin/users/${user.id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'users'] }),
  })

  const submitReset = (e: FormEvent) => {
    e.preventDefault()
    reset.mutate()
  }

  return (
    <li className="user-row">
      <div className="user-info">
        <b>{user.displayName}</b> <span className="muted">@{user.username}</span>
        {user.isAdmin && <span className="pill">{t('admin.isAdmin')}</span>}
        {user.id === me.id && <span className="pill">{t('admin.you')}</span>}
      </div>
      <div className="row">
        {password === null ? (
          <button className="btn btn-small" onClick={() => setPassword('')}>{t('admin.resetPassword')}</button>
        ) : (
          <form onSubmit={submitReset} className="row">
            <input type="password" autoComplete="new-password" placeholder={t('admin.newPassword')} value={password}
              onChange={(e) => setPassword(e.target.value)} autoFocus />
            <button className="btn btn-small btn-primary" disabled={reset.isPending}>{t('common.save')}</button>
            <button type="button" className="btn btn-small" onClick={() => setPassword(null)}>{t('common.cancel')}</button>
          </form>
        )}
        {user.id !== me.id && (
          <button className="btn btn-small btn-danger" onClick={() => (confirm ? remove.mutate() : setConfirm(true))}>
            {confirm ? t('common.confirmDelete') : t('common.delete')}
          </button>
        )}
      </div>
      <FormError error={reset.error ?? remove.error} />
    </li>
  )
}
