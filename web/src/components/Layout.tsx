import { NavLink, Outlet, useLocation } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useMe } from '../auth'
import { ErrorBoundary } from './Oops'

type NavItem = { to: string; label: string; icon: string; adminOnly?: boolean }

const items: NavItem[] = [
  { to: '/', label: 'nav.dashboard', icon: '◧' },
  { to: '/tasks', label: 'nav.tasks', icon: '☑' },
  { to: '/calendar', label: 'nav.calendar', icon: '▦' },
  { to: '/finance', label: 'nav.finance', icon: '¤' },
  { to: '/notes', label: 'nav.notes', icon: '✎' },
  { to: '/journal', label: 'nav.journal', icon: '❧' },
  { to: '/settings', label: 'nav.settings', icon: '⚙' },
  { to: '/admin', label: 'nav.admin', icon: '👥', adminOnly: true },
]

export function Layout() {
  const { t } = useTranslation()
  const me = useMe()
  const visible = items.filter((i) => !i.adminOnly || me.isAdmin)
  const { pathname } = useLocation()

  return (
    <div className="shell">
      <nav className="nav" aria-label="Main">
        <div className="brand">ORDER</div>
        {visible.map((i) => (
          <NavLink key={i.to} to={i.to} end={i.to === '/'} className={`nav-link ${i.adminOnly ? 'nav-admin' : ''}`}>
            <span className="nav-icon" aria-hidden>{i.icon}</span>
            <span className="nav-label">{t(i.label)}</span>
          </NavLink>
        ))}
        <div className="nav-user">{me.displayName}</div>
      </nav>
      <main className="main">
        {/* Keyed by page: leaving a crashed page gives the next one a fresh start. Not by the whole path: opening another
            note must not reset the list. */}
        <ErrorBoundary key={pathname.split('/')[1]}>
          <Outlet />
        </ErrorBoundary>
      </main>
    </div>
  )
}
