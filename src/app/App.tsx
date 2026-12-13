import { Loader2 } from 'lucide-react'
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Toaster } from 'sonner'
import { useAuth } from '@/features/auth/AuthProvider'
import { LoginPage } from '@/features/auth/LoginPage'
import { PeoplePage } from '@/features/people/PeoplePage'
import { TeamPage } from '@/features/people/TeamPage'
import { ProjectPage } from '@/features/projects/ProjectPage'
import { ProjectsPage } from '@/features/projects/ProjectsPage'
import { ArchivePage } from '@/features/projects/ArchivePage'
import { TrashPage } from '@/features/projects/TrashPage'
import { isManagerRole } from '@/lib/permissions'
import { DailyPage } from '@/features/summary/DailyPage'
import { WeeklyPage } from '@/features/summary/WeeklyPage'
import { HomePage } from '@/features/tasks/HomePage'
import { MyTasksPage } from '@/features/tasks/MyTasksPage'
import { useT } from '@/i18n'
import { Intro } from './Intro'
import { Layout } from './Layout'

/** Keeps ?task=… so shared task links still open the task. */
function ToToday() {
  const { search } = useLocation()
  return <Navigate to={{ pathname: '/daily', search }} replace />
}

export function App() {
  const { session, me, loading, signOut } = useAuth()
  const { t, locale } = useT()

  let body
  if (loading) {
    body = <div className="flex h-screen h-dvh items-center justify-center text-muted"><Loader2 className="size-6 animate-spin" /></div>
  } else if (!session) {
    body = <LoginPage />
  } else if (!me || !me.active) {
    body = (
      <div className="flex h-screen h-dvh flex-col items-center justify-center gap-3 text-center">
        <p className="text-muted">{t('errors.notAllowed')}</p>
        <button className="text-gold" onClick={signOut}>{t('nav.signOut')}</button>
      </div>
    )
  } else {
    body = (
      // Hash routes work on any static host without server rewrites.
      <HashRouter>
        <Routes>
          <Route element={<Layout />}>
            {/* Managers start the day on Today; members on their own tasks. */}
            <Route index element={isManagerRole(me) ? <ToToday /> : <HomePage />} />
            <Route path="my" element={<MyTasksPage />} />
            <Route path="projects" element={<ProjectsPage />} />
            <Route path="projects/:id" element={<ProjectPage />} />
            <Route path="archive" element={<ArchivePage />} />
            {isManagerRole(me) && <Route path="summary" element={<Navigate to="/daily" replace />} />}
            {isManagerRole(me) && <Route path="daily" element={<DailyPage />} />}
            {isManagerRole(me) && <Route path="weekly" element={<WeeklyPage />} />}
            {isManagerRole(me) && <Route path="trash" element={<TrashPage />} />}
            {me.role === 'admin' && <Route path="people" element={<PeoplePage />} />}
            {isManagerRole(me) && <Route path="team" element={<TeamPage />} />}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </HashRouter>
    )
  }

  return (
    <>
      {body}
      <Intro />
      <Toaster position={locale === 'ar' ? 'bottom-left' : 'bottom-right'} theme="system" richColors closeButton dir={locale === 'ar' ? 'rtl' : 'ltr'} />
    </>
  )
}
