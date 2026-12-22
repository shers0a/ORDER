import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { dismiss, useToasts } from '../toast'

/** The page for things that are not there or went wrong: a confused little calendar, and a way back. */
export function Oops({ title, message, children, details }: {
  title: string; message: ReactNode; children?: ReactNode; details?: string
}) {
  const { t } = useTranslation()
  return (
    <section className="oops" role="alert">
      <div className="oops-art" aria-hidden>
        <div className="oops-page">
          <span className="oops-rings"><i /><i /></span>
          <b>??</b>
        </div>
      </div>
      <h1>{title}</h1>
      <p className="muted">{message}</p>
      <div className="row oops-actions">{children}</div>
      {details && (
        <details className="oops-details">
          <summary>{t('oops.details')}</summary>
          <pre>{details}</pre>
        </details>
      )}
    </section>
  )
}

const backLabels = { '/calendar': 'oops.backToCalendar', '/finance': 'oops.backToFinance', '/journal': 'oops.backToJournal' }

/** /calendar?date=garbage, /finance?month=garbage, /journal?day=garbage */
export function NoSuchDate({ value, back = '/calendar' }: { value: string; back?: keyof typeof backLabels }) {
  const { t } = useTranslation()
  return (
    <Oops title={t('oops.noDateTitle')} message={t(back === '/finance' ? 'oops.noMonth' : 'oops.noDate', { value })}>
      <Link className="btn btn-primary" to={back}>{t(backLabels[back])}</Link>
    </Oops>
  )
}

function Crashed({ error, reset }: { error: Error; reset: () => void }) {
  const { t } = useTranslation()
  return (
    <Oops title={t('oops.crashTitle')} message={t('oops.crash')} details={error.stack ?? error.message}>
      <button className="btn btn-primary" onClick={reset}>{t('oops.tryAgain')}</button>
      <Link className="btn" to="/" onClick={reset}>{t('oops.home')}</Link>
    </Oops>
  )
}

/**
 * Without this, one component that throws while drawing takes the whole app down to a blank page,
 * navigation included. With it, only the broken page is replaced, by Crashed.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error('Page crashed', error, info.componentStack)
  }

  render() {
    if (this.state.error) return <Crashed error={this.state.error} reset={() => this.setState({ error: null })} />
    return this.props.children
  }
}

export function Toaster() {
  const toasts = useToasts()
  const { t } = useTranslation()
  return (
    <div className="toasts" aria-live="assertive">
      {toasts.map((toast) => (
        <div key={toast.id} className="toast" role="alert">
          <div>
            <b>{toast.title}</b>
            <p>{toast.message}</p>
          </div>
          <button className="toast-close" onClick={() => dismiss(toast.id)} aria-label={t('common.close')}>×</button>
        </div>
      ))}
    </div>
  )
}
