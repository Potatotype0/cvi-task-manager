import { Loader2 } from 'lucide-react'
import { HashRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { Toaster } from 'sonner'
import { useAuth } from '@/features/auth/AuthProvider'
import { LoginPage } from '@/features/auth/LoginPage'
import { PeoplePage } from '@/features/people/PeoplePage'
import { ProjectPage } from '@/features/projects/ProjectPage'
import { ProjectsPage } from '@/features/projects/ProjectsPage'
import { ArchivePage } from '@/features/projects/ArchivePage'
import { TrashPage } from '@/features/projects/TrashPage'
import { isManagerRole } from '@/lib/permissions'
import { DailyPage } from '@/features/summary/DailyPage'
import { WeeklyPage } from '@/features/summary/WeeklyPage'
import { MyTasksPage } from '@/features/tasks/MyTasksPage'
import { DonePage } from '@/features/tasks/DonePage'
import { CompaniesPage } from '@/features/companies/CompaniesPage'
import { CompanyPage } from '@/features/companies/CompanyPage'
import { DraftsPage } from '@/features/drafts/DraftsPage'
import { useT } from '@/i18n'
import { usePhone } from '@/lib/viewport'
import { PhoneHome } from '@/features/phone/PhoneHome'
import { PhoneMore } from '@/features/phone/PhoneMore'
import { PhoneTasks } from '@/features/phone/PhoneTasks'
import { Intro } from './Intro'
import { Layout } from './Layout'

/** Keeps ?task=… so shared task links still open the task. */
function Landing({ to }: { to: string }) {
  const { search } = useLocation()
  return <Navigate to={{ pathname: to, search }} replace />
}

export function App() {
  // The phone has its own first screens; the computer's pages stay as they are.
  const phone = usePhone()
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
            <Route index element={<Landing to={isManagerRole(me) ? '/daily' : '/my'} />} />
            <Route path="my" element={!phone ? <MyTasksPage /> : isManagerRole(me) ? <Landing to="/tasks" /> : <PhoneHome />} />
            <Route path="tasks" element={phone ? <PhoneTasks /> : <Landing to="/my" />} />
            <Route path="more" element={phone ? <PhoneMore /> : <Landing to="/" />} />
            <Route path="projects" element={<ProjectsPage />} />
            <Route path="projects/:id" element={<ProjectPage />} />
            <Route path="archive" element={<ArchivePage />} />
            <Route path="done" element={phone ? <Navigate to="/tasks?view=done" replace /> : <DonePage />} />
            <Route path="companies" element={<CompaniesPage />} />
            <Route path="companies/:id" element={<CompanyPage />} />
            <Route path="drafts" element={<DraftsPage />} />
            {isManagerRole(me) && <Route path="summary" element={<Navigate to="/daily" replace />} />}
            {isManagerRole(me) && <Route path="daily" element={<DailyPage />} />}
            {isManagerRole(me) && <Route path="weekly" element={<WeeklyPage />} />}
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
      <Intro />
      <Toaster position={locale === 'ar' ? 'bottom-left' : 'bottom-right'} theme="system" richColors closeButton dir={locale === 'ar' ? 'rtl' : 'ltr'} />
    </>
  )
}
