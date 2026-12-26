import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api } from '../api'
import { useMe } from '../auth'
import type { BackupStatus } from '../types'
import { FormError } from './Field'

const twoDays = 2 * 86_400_000

function fileSize(bytes: number, locale: string) {
  const [value, unit] = bytes < 1_000_000 ? [bytes / 1000, 'kilobyte'] : [bytes / 1_000_000, 'megabyte']
  return new Intl.NumberFormat(locale, { style: 'unit', unit, maximumFractionDigits: unit === 'kilobyte' ? 0 : 1 }).format(value)
}

/** Shows the admin that backups are being made. No download: a backup holds everyone's private data. */
export function BackupCard() {
  const { t, i18n } = useTranslation()
  const me = useMe()
  const qc = useQueryClient()
  const queryKey = ['admin', 'backups']
  const { data, dataUpdatedAt, error } = useQuery({
    queryKey, meta: { inlineErrors: true }, queryFn: () => api.get<BackupStatus>('/api/admin/backups'),
  })
  const create = useMutation({
    meta: { inlineErrors: true },
    mutationFn: () => api.post<BackupStatus>('/api/admin/backups'),
    onSuccess: (status) => qc.setQueryData(queryKey, status),
  })
  if (!data && !error) return null // still loading

  const last = data?.lastAt && new Date(data.lastAt)
  const warning = data?.failed ? 'failed' : last && dataUpdatedAt - last.getTime() > twoDays ? 'old' : null

  return (
    <section className="card backups">
      <div className="card-head">
        <h2>{t('backups.title')}</h2>
        <button className="btn btn-small" disabled={create.isPending} onClick={() => create.mutate()}>
          {create.isPending ? t('backups.working') : t('backups.now')}
        </button>
      </div>
      <p className="muted">{t('backups.intro')}</p>
      <div role="alert">
        {create.error ?? error ? <FormError error={create.error ?? error} /> : warning && <p className="form-error">{t(`backups.${warning}`)}</p>}
      </div>
      <p role="status">{create.isSuccess && !warning && t('backups.made')}</p>
      {data && (last || !data.failed) && <p>
        {t('backups.last')}:{' '}
        <b>{last ? new Intl.DateTimeFormat(i18n.language, { dateStyle: 'long', timeStyle: 'short', timeZone: me.timeZone }).format(last) : t('backups.none')}</b>
        {data.count > 0 && <span className="muted"> · {t('backups.kept', { count: data.count, size: fileSize(data.totalSize, i18n.language) })}</span>}
      </p>}
      {data && <p className="muted">{t('backups.where')}: <code>{data.folder}</code></p>}
      <p className="muted">{t('backups.sameDisk')}</p>
    </section>
  )
}
