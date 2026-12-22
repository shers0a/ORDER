import { NavLink, Outlet, useLocation } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useMe } from '../auth'
import { ErrorBoundary } from './Oops'

type NavItem = { to: string; label: string; icon: string; adminOnly?: boolean }

// Notes and journal get their entries as they are built.
const items: NavItem[] = [
  { to: '/', label: 'nav.dashboard', icon: '◧' },
  { to: '/tasks', label: 'nav.tasks', icon: '☑' },
  { to: '/calendar', label: 'nav.calendar', icon: '▦' },
  { to: '/finance', label: 'nav.finance', icon: '¤' },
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
          <NavLink key={i.to} to={i.to} end={i.to === '/'} className="nav-link">
            <span className="nav-icon" aria-hidden>{i.icon}</span>
            <span className="nav-label">{t(i.label)}</span>
          </NavLink>
        ))}
        <div className="nav-user">{me.displayName}</div>
      </nav>
      <main className="main">
        {/* Keyed by page: leaving a crashed page gives the next one a fresh start. */}
        <ErrorBoundary key={pathname}>
          <Outlet />
        </ErrorBoundary>
      </main>
    </div>
  )
}
