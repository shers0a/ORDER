import { useEffect } from 'react'
import { Navigate, Route, Routes } from 'react-router'
import { useTranslation } from 'react-i18next'
import { MeContext, useStatus } from './auth'
import { Layout } from './components/Layout'
import { Toaster } from './components/Oops'
import { useLiveSync } from './live'
import { Admin } from './pages/Admin'
import { AuthPage } from './pages/AuthPage'
import { Calendar } from './pages/Calendar'
import { Dashboard } from './pages/Dashboard'
import { Finance } from './pages/Finance'
import { Journal } from './pages/Journal'
import { Notes } from './pages/Notes'
import { Settings } from './pages/Settings'
import { Tasks } from './pages/Tasks'

export default function App() {
  return (
    <>
      <Main />
      <Toaster />
    </>
  )
}

/** Mounted only while signed in: the stream needs a session. */
function LiveSync() {
  useLiveSync()
  return null
}

function Main() {
  const { t, i18n } = useTranslation()
  const status = useStatus()
  const user = status.data?.user

  // The user's language setting follows them to every device.
  useEffect(() => {
    if (user && i18n.language !== user.language) void i18n.changeLanguage(user.language)
  }, [user, i18n])

  if (status.isPending) return <div className="splash">{t('app.loading')}</div>
  // Only when it's not known who is here. Otherwise the page stays as it is, with whatever is being written on it.
  if (!status.data)
    return (
      <div className="splash">
        <p>{t('app.offline')}</p>
        <button className="btn" onClick={() => void status.refetch()}>{t('app.retry')}</button>
      </div>
    )
  if (status.data.needsSetup) return <AuthPage mode="setup" />
  if (!user) return <AuthPage mode="login" />

  return (
    // Keyed by user: nothing one person had open carries over to the next.
    <MeContext.Provider key={user.id} value={user}>
      <LiveSync />
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="tasks" element={<Tasks />} />
          <Route path="calendar" element={<Calendar />} />
          <Route path="finance" element={<Finance />} />
          <Route path="notes/:id?" element={<Notes />} />
          <Route path="journal" element={<Journal />} />
          <Route path="settings" element={<Settings />} />
          {user.isAdmin && <Route path="admin" element={<Admin />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </MeContext.Provider>
  )
}
