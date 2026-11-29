import { Loader2 } from 'lucide-react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Toaster } from 'sonner'
import { useAuth } from '@/features/auth/AuthProvider'
import { LoginPage } from '@/features/auth/LoginPage'
import { PeoplePage } from '@/features/people/PeoplePage'
import { ProjectPage } from '@/features/projects/ProjectPage'
import { ProjectsPage } from '@/features/projects/ProjectsPage'
import { ArchivePage } from '@/features/projects/ArchivePage'
import { TrashPage } from '@/features/projects/TrashPage'
import { canSeeEverything, isManagerRole } from '@/lib/permissions'
import { SummaryPage } from '@/features/summary/SummaryPage'
import { DailyPage } from '@/features/summary/DailyPage'
import { WeeklyPage } from '@/features/summary/WeeklyPage'
import { ActivityPage } from '@/features/activity/ActivityPage'
import { RequestsPage } from '@/features/requests/RequestsPage'
import { MyTasksPage } from '@/features/tasks/MyTasksPage'
import { useT } from '@/i18n'
import { Layout } from './Layout'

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
            <Route index element={<MyTasksPage />} />
            <Route path="projects" element={<ProjectsPage />} />
            <Route path="projects/:id" element={<ProjectPage />} />
            <Route path="archive" element={<ArchivePage />} />
            <Route path="requests" element={<RequestsPage />} />
            {isManagerRole(me) && <Route path="summary" element={<SummaryPage />} />}
            {canSeeEverything(me) && <Route path="daily" element={<DailyPage />} />}
            {isManagerRole(me) && <Route path="weekly" element={<WeeklyPage />} />}
            {isManagerRole(me) && <Route path="activity" element={<ActivityPage />} />}
            {isManagerRole(me) && <Route path="trash" element={<TrashPage />} />}
            {me.role === 'admin' && <Route path="people" element={<PeoplePage />} />}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
      </HashRouter>
    )
  }

  return (
    <>
      {body}
      <Toaster position={locale === 'ar' ? 'bottom-left' : 'bottom-right'} theme="system" richColors closeButton dir={locale === 'ar' ? 'rtl' : 'ltr'} />
    </>
  )
}
