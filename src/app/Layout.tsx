import { Building2, ChevronsLeft, ChevronsRight, CircleCheck, Languages, LogOut, Menu as MenuIcon, Moon, Plus, Sun, Users, X, Archive, Trash2, Sunrise, CalendarRange, Ellipsis, ChevronDown, CheckCheck, Briefcase, EyeOff, Camera, ImageOff, UserRound } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { isManagerRole } from '@/lib/permissions'
import { InstallGuide, NotifyPrompt, PushBar } from '@/features/pwa/PhoneSetup'
import { OfflineBadge } from '@/features/offline/OfflineBadge'
import logo from '@/assets/logo.png'
import { Avatar, projectTint } from '@/components/ui/bits'
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { applyTheme, useAuth, useMe } from '@/features/auth/AuthProvider'
import { saveMySettings } from '@/features/people/api'
import { useProjects } from '@/features/projects/api'
import { useTasks } from '@/features/tasks/api'
import { TaskPanelHost } from '@/features/tasks/TaskPanel'
import { NewTaskDialog } from '@/features/tasks/NewTaskDialog'
import { FreeButton } from '@/features/people/FreeButton'
import { ImageViewer } from '@/components/ImageViewer'
import { NotifyButton } from '@/features/pwa/NotifyButton'
import { StorageMeter } from '@/features/tasks/StorageMeter'
import { mb, useStorageUsage, WARN_AT } from '@/features/tasks/storageUsage'
import { useDrafts } from '@/features/drafts/api'
import { pickImage, useSetAvatar } from '@/features/people/avatar'
import { PersonDialog } from '@/features/people/PersonDialog'
import { usePeople } from '@/features/people/api'
import { applyLocale, useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { assigneeIds, ownerIds } from '@/lib/types'
import { isMine, usePins } from '@/features/projects/pins'
import { sortProjects, useProjectDir } from '@/features/projects/projectOrder'
import { onOpenNewTask } from '@/features/tasks/newTaskBus'
import type { NewTaskDefaults } from '@/features/tasks/NewTaskDialog'
import { isPastDue } from '@/lib/dates'
import { useNow } from '@/lib/useNow'

const COLLAPSE_KEY = 'cvi-sidebar-collapsed'

export function Layout() {
  const me = useMe()
  const { byId } = usePeople()
  const setAvatar = useSetAvatar()
  const { signOut } = useAuth()
  const { t, locale } = useT()
  const { data: projects = [] } = useProjects()
  const { data: tasks = [] } = useTasks()
  const [open, setOpen] = useState(false)
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem(COLLAPSE_KEY) === '1' } catch { return false } })
  useEffect(() => { try { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0') } catch { /* private mode */ } }, [collapsed])

  const [newTask, setNewTask] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)
  const [newDefaults, setNewDefaults] = useState<NewTaskDefaults>({})
  // Other screens open the form with things filled in (e.g. Today's "Give task").
  useEffect(() => onOpenNewTask((d) => { setNewDefaults(d); setNewTask(true) }), [])
  // "[" toggles the sidebar, "N" opens a new task, like the hints say.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable || e.ctrlKey || e.metaKey || e.altKey) return
      if (document.querySelector('[role="dialog"]')) return
      if (e.key === '[') setCollapsed((c) => !c)
      if (e.key === 'n' || e.key === 'N' || e.key === 'ى') { e.preventDefault(); setNewDefaults({}); setNewTask(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const openCount = useMemo(() => tasks.filter((x) => x.status !== 'done' && assigneeIds(x).includes(me.id)).length, [tasks, me.id])
  const pins = usePins()
  // Sidebar list: projects I run or starred (a manager sees every project, so all of them would be too long).
  const [projectDir] = useProjectDir()
  const pinned = sortProjects(projects.filter((p) => !p.archived_at && !p.deleted_at && p.status !== 'completed' && isMine(me, p, pins)), projectDir)
  const now = useNow()
  const lateCount = useMemo(() => tasks.filter((x) => x.status !== 'done' && assigneeIds(x).includes(me.id) && isPastDue(x, now)).length, [tasks, me.id, now])
  const toApprove = useMemo(() => tasks.filter((x) => x.status === 'in_review' && (ownerIds(x).includes(me.id) || x.reviewer_id === me.id) && !assigneeIds(x).includes(me.id)).length, [tasks, me.id])

  const toggleLocale = () => {
    const next = locale === 'ar' ? 'en' : 'ar'
    applyLocale(next)
    saveMySettings(next)
  }
  const toggleTheme = () => {
    const next = dark ? 'light' : 'dark'
    applyTheme(next)
    setDark(!dark)
    saveMySettings(undefined, next)
  }

  const isMgr = isManagerRole(me)
  const { data: drafts = [] } = useDrafts()
  const draftCount = drafts.length
  const [moreOpen, setMoreOpen] = useState(false)
  const { pathname } = useLocation()
  // Every page opens at its top, not where the last one was scrolled to.
  const main = useRef<HTMLElement>(null)
  useEffect(() => { main.current?.scrollTo(0, 0) }, [pathname])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  // The things people use every day.
  const links = [
    ...(isMgr ? [{ to: '/daily', label: t('nav.daily'), icon: <Sunrise />, count: toApprove, tone: 'info' as const, hint: t('daily.toApprove') }] : []),
    { to: '/my', label: t('nav.myTasks'), icon: <CircleCheck />, end: true, count: lateCount || openCount,
      tone: lateCount ? ('late' as const) : undefined, hint: lateCount ? t('daily.late') : undefined },
    { to: '/done', label: t('nav.done'), icon: <CheckCheck /> },
    { to: '/projects', label: t('nav.projects'), icon: <Building2 /> },
    { to: '/companies', label: t('nav.companies'), icon: <Briefcase /> },
    ...(isMgr ? [{ to: '/drafts', label: t('nav.drafts'), icon: <EyeOff />, count: draftCount }] : []),
    ...(isMgr ? [{ to: '/weekly', label: t('nav.weekly'), icon: <CalendarRange /> }] : []),
  ]
  // Used now and then: folded under "More" (open while you are on one of them).
  const moreLinks = [
    ...(!isMgr ? [{ to: '/drafts', label: t('nav.drafts'), icon: <EyeOff /> }] : []),
    { to: '/archive', label: t('nav.archive'), icon: <Archive /> },
    ...(isMgr ? [{ to: '/trash', label: t('nav.trash'), icon: <Trash2 /> }] : []),
    ...(me.role === 'admin' ? [{ to: '/people', label: t('nav.people'), icon: <Users /> }] : []),
  ]

  // Phone tab bar: today (managers), my tasks, projects, finished.
  const tabs = [
    ...(isMgr ? [{ to: '/daily', label: t('nav.daily'), icon: <Sunrise />, count: toApprove, end: false }] : []),
    { to: '/my', label: t('nav.myTasks'), icon: <CircleCheck />, count: lateCount, end: true },
    { to: '/projects', label: t('nav.projects'), icon: <Building2 />, count: 0, end: false },
    { to: '/done', label: t('nav.done'), icon: <CheckCheck />, count: 0, end: false },
  ]
  const inMore = moreLinks.some((l) => pathname.startsWith(l.to))

  const navItem = (isActive: boolean, collapsed: boolean) => cn(
    'flex h-11 items-center gap-2.5 rounded-md px-2.5 text-sm text-fg md:h-9 transition-colors hover:bg-black/[.04] dark:hover:bg-white/[.06] [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted',
    isActive && 'bg-black/[.07] font-semibold dark:bg-white/[.10] [&_svg]:text-fg',
    collapsed && 'justify-center px-0',
  )

  // The phone menu always shows labels; only the desktop sidebar collapses.
  const renderSidebar = (collapsed: boolean) => (
    <div className="flex h-full flex-col gap-4">
      <div className={cn('flex items-center justify-between gap-2.5 px-2 pt-1', collapsed && 'justify-center px-0')}>
        <img src={logo} alt="CVI Arch" className={cn('w-auto dark:invert', collapsed ? 'h-4' : 'h-[18px]')} />
        {!collapsed && <span className="text-[13px] text-muted">{t('app.short')}</span>}
      </div>
      <button onClick={() => { setOpen(false); setNewTask(true) }} title={collapsed ? t('task.new') : undefined}
        className={cn('press flex h-11 shrink-0 items-center gap-2 rounded-md bg-fg px-3 text-sm font-medium text-bg hover:bg-fg/85 [&_svg]:size-4', collapsed && 'justify-center px-0')}>
        <Plus />
        {!collapsed && <><span className="flex-1 text-start">{t('task.new')}</span><span dir="ltr" className="hidden font-num text-[11px] opacity-70 md:inline">N</span></>}
      </button>

      <nav className="flex flex-col gap-1">
        {links.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} onClick={() => setOpen(false)} title={collapsed ? l.label : undefined}
            className={({ isActive }) => navItem(isActive, collapsed)}>
            {l.icon}
            {!collapsed && <span className="flex-1">{l.label}</span>}
            {!collapsed && l.count ? (
              <span title={l.hint} className={cn('font-num text-xs', l.tone ? 'min-w-5 rounded-full px-1.5 text-center leading-5 text-white' : 'text-muted',
                l.tone === 'late' && 'bg-accent', l.tone === 'info' && 'bg-info')}>{l.count}</span>
            ) : null}
          </NavLink>
        ))}
        <button onClick={() => setMoreOpen(!moreOpen)} aria-expanded={moreOpen} title={collapsed ? t('common.more') : undefined}
          className={cn(navItem(false, collapsed), 'w-full')}>
          <Ellipsis />
          {!collapsed && <><span className="flex-1 text-start">{t('common.more')}</span><ChevronDown className={cn('!size-4 transition-transform', moreOpen && 'rotate-180')} /></>}
        </button>
        {(moreOpen || inMore) && moreLinks.map((l) => (
          <NavLink key={l.to} to={l.to} onClick={() => setOpen(false)} title={collapsed ? l.label : undefined}
            className={({ isActive }) => cn(navItem(isActive, collapsed), !collapsed && 'ps-4 text-[13px] md:h-8')}>
            {l.icon}
            {!collapsed && <span className="flex-1">{l.label}</span>}
          </NavLink>
        ))}
      </nav>

      {/* Members get just their tasks and the Projects link; the project list is for managers. */}
      {isMgr && (
        <div className="flex min-h-0 flex-col gap-0.5">
          {!collapsed && <div className="px-2.5 pb-1 text-xs text-muted">{t('nav.pinned')}</div>}
          <div className="scrollbar-thin flex flex-col gap-0.5 overflow-y-auto">
            {pinned.map((p) => (
              <NavLink key={p.id} to={`/projects/${p.id}`} onClick={() => setOpen(false)} title={p.name}
                className={({ isActive }) => cn('flex h-10 shrink-0 items-center gap-2 rounded-md px-2.5 text-[13px] hover:bg-black/[.04] md:h-8 dark:hover:bg-white/[.06]', isActive && 'bg-black/[.07] font-medium dark:bg-white/[.10]', collapsed && 'justify-center px-0')}>
                {collapsed
                  ? <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: projectTint(p.id) }} />
                  : <>
                      <span dir="ltr" className="w-8 shrink-0 font-num text-[11px] text-muted">{p.code ? p.code.slice(0, 3) : '·'}</span>
                      <span className="bidi min-w-0 flex-1 truncate">{p.name}</span>
                    </>}
              </NavLink>
            ))}
            {!collapsed && isMgr && (
              <NavLink to="/projects?scope=all" onClick={() => setOpen(false)} className="flex h-8 items-center px-2.5 text-[12px] text-info hover:underline">
                {t('nav.allProjects')}
              </NavLink>
            )}
          </div>
        </div>
      )}

      <div className="mt-auto flex flex-col gap-2">
        {!collapsed && me.role === 'admin' && <StorageMeter />}
        {!collapsed && <div className="hidden md:block"><NotifyButton variant="row" /></div>}
        {!collapsed && <div className="hidden md:block [&>button]:w-full"><FreeButton /></div>}
        <button onClick={() => setCollapsed((c) => !c)} title={t('nav.collapse')}
          className={cn('hidden h-8 items-center gap-2 rounded-md px-2.5 text-xs text-muted hover:text-fg md:flex', collapsed && 'justify-center px-0')}>
          {collapsed === (locale === 'ar') ? <ChevronsLeft className="size-4" /> : <ChevronsRight className="size-4" />}
          {!collapsed && <><span className="flex-1 text-start">{t('nav.collapse')}</span><span className="kbd" dir="ltr">[</span></>}
        </button>
        <Menu align="start" trigger={
          <button className={cn('flex items-center gap-2.5 rounded-[10px] border border-border bg-surface p-2 text-start hover:bg-raised', collapsed && 'justify-center border-0 bg-transparent')}>
            <Avatar person={byId.get(me.id) ?? me} size={36} />
            {!collapsed && (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold">{me.full_name}</span>
                <span className="block truncate text-xs text-muted">{t(`role.${me.role}`)}</span>
              </span>
            )}
          </button>
        }>
          <MenuItem onSelect={() => setProfileOpen(true)}><UserRound /> {t('profile.mine')}</MenuItem>
          <MenuItem onSelect={() => pickImage((file) => setAvatar.mutate({ userId: me.id, file, old: byId.get(me.id)?.avatar_path }))}><Camera /> {t('avatar.change')}</MenuItem>
          {byId.get(me.id)?.avatar_path && <MenuItem onSelect={() => setAvatar.mutate({ userId: me.id, file: null, old: byId.get(me.id)?.avatar_path })}><ImageOff /> {t('avatar.remove')}</MenuItem>}
          <MenuSeparator />
          <MenuItem onSelect={toggleLocale}><Languages /> {t('nav.language')}</MenuItem>
          <MenuItem onSelect={toggleTheme}>{dark ? <Sun /> : <Moon />} {dark ? t('nav.themeLight') : t('nav.themeDark')}</MenuItem>
          <MenuSeparator />
          <MenuItem danger onSelect={signOut}><LogOut className="rtl:-scale-x-100" /> {t('nav.signOut')}</MenuItem>
        </Menu>
      </div>
    </div>
  )

  return (
    <div className="safe-x flex h-screen h-dvh overflow-hidden bg-bg">
      {/* Sidebar card (desktop): right in Arabic, left in English */}
      <aside className={cn('hidden shrink-0 border-e border-border bg-side px-3 py-4 md:block', collapsed ? 'w-[68px]' : 'w-[240px]')}>
        {renderSidebar(collapsed)}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Phone: top bar (thin when the phone is turned sideways) */}
        <header className="flex h-14 shrink-0 items-center [@media(max-height:479px)]:h-11 justify-between border-b border-border bg-surface px-4 md:hidden">
          <img src={logo} alt="CVI Arch" className="h-5 w-auto dark:invert" />
          <span className="flex-1" />
          <NotifyButton variant="icon" />
        </header>

        <OfflineBadge />
        <PushBar />
        {isMgr && <StorageBar />}
        <main ref={main} className="scrollbar-thin min-h-0 flex-1 overflow-auto">
          <Outlet />
        </main>
        {/* Phone: the places used all day, a big + for a new task, and the rest of the menu. */}
        {/* The menu rises from the tab bar, by the thumb that opened it. */}
        {open && <div aria-hidden onClick={() => setOpen(false)} className="fixed inset-0 z-30 bg-black/30 md:hidden" />}
        <nav aria-label={t('nav.menu')} className="relative z-40 grid shrink-0 grid-flow-col auto-cols-fr items-stretch border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">
          {open && (
            <div className="scrollbar-thin absolute inset-x-0 bottom-full max-h-[calc(100dvh-140px)] overflow-y-auto overscroll-contain rounded-t-2xl border-t border-border bg-side p-4 shadow-[0_-12px_32px_rgba(0,0,0,.14)] animate-in slide-in-from-bottom-4 fade-in-0 motion-reduce:animate-none [@media(max-height:479px)]:max-h-[calc(100dvh-60px)]">
              {renderSidebar(false)}
            </div>
          )}
          {tabs.slice(0, 2).map((l) => <TabLink key={l.to} {...l} onNavigate={() => setOpen(false)} />)}
          <button onClick={() => { setOpen(false); setNewDefaults({}); setNewTask(true) }} aria-label={t('task.new')} className="press grid place-items-center">
            <span className="grid size-11 place-items-center rounded-full bg-fg text-bg shadow-md"><Plus className="size-5" /></span>
          </button>
          {tabs.slice(2).map((l) => <TabLink key={l.to} {...l} onNavigate={() => setOpen(false)} />)}
          <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label={t('nav.menu')}
            className={cn('press flex min-h-14 min-w-0 flex-col items-center justify-center gap-0.5 text-[11px] text-muted [&_svg]:size-5 [@media(max-height:479px)]:min-h-11', open && 'text-fg')}>
            {open ? <X /> : <MenuIcon />}<span>{t('common.more')}</span>
          </button>
        </nav>
      </div>
      <TaskPanelHost />
      <NewTaskDialog open={newTask} onOpenChange={setNewTask} defaults={newDefaults} />
      {profileOpen && byId.get(me.id) && (
        <PersonDialog person={byId.get(me.id)!} isAdmin={me.role === 'admin'} onClose={() => setProfileOpen(false)} />
      )}
      <ImageViewer />
      <InstallGuide />
      <NotifyPrompt />
    </div>
  )
}

/** Managers: a thin warning once the 1 GB of files is 80 % full, before uploads have to stop. */
function StorageBar() {
  const { t } = useT()
  const { data } = useStorageUsage()
  if (!data || data.used < data.limit * WARN_AT) return null
  return (
    <div className="border-b border-accent/30 bg-accent-soft px-4 py-2 text-[13px] text-accent-ink">
      {t('errors.storageWarn', { used: mb(data.used), limit: mb(data.limit) })}
    </div>
  )
}

function TabLink({ to, label, icon, count, end, onNavigate }: { to: string; label: string; icon: React.ReactNode; count: number; end: boolean; onNavigate: () => void }) {
  return (
    <NavLink to={to} end={end} onClick={onNavigate}
      className={({ isActive }) => cn('press relative flex min-h-14 min-w-0 flex-col [@media(max-height:479px)]:min-h-11 items-center justify-center gap-0.5 text-[11px] text-muted [&_svg]:size-5', isActive && 'font-semibold text-fg')}>
      <span className="relative">
        {icon}
        {count > 0 && <span className="absolute -top-1 start-3 min-w-4 rounded-full bg-accent px-1 text-center font-num text-[10px] leading-4 text-white">{count}</span>}
      </span>
      <span className="max-w-full truncate px-0.5">{label}</span>
    </NavLink>
  )
}
