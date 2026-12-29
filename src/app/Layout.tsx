import { Building2, ChevronsLeft, ChevronsRight, CircleCheck, Languages, LogOut, ListChecks, Menu as MenuIcon, Moon, Plus, Sun, Users, Archive, Trash2, Sunrise, CalendarRange, Ellipsis, ChevronDown, CheckCheck, Briefcase, EyeOff, Camera, ImageOff, UserRound } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { isManagerRole } from '@/lib/permissions'
import { InstallGuide, NotifyPrompt, PushBar } from '@/features/pwa/PhoneSetup'
import { InstallBar, useInstallBar } from '@/features/pwa/InstallApp'
import { OfflineBadge } from '@/features/offline/OfflineBadge'
import logo from '@/assets/logo.png'
import { Avatar, projectTint } from '@/components/ui/bits'
import { Menu, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { applyTheme, useAuth, useMe } from '@/features/auth/AuthProvider'
import { saveMySettings } from '@/features/people/api'
import { useProjects } from '@/features/projects/api'
import { useTrackerCare } from '@/features/projects/namerApi'
import { useTasks } from '@/features/tasks/api'
import { besideList } from '@/features/phone/logic'
import { TaskPanel, TaskPanelHost, useTaskPanel } from '@/features/tasks/TaskPanel'
import { NewTaskDialog } from '@/features/tasks/NewTaskDialog'
import { FreeButton } from '@/features/people/FreeButton'
import { ImageViewer } from '@/components/ImageViewer'
import { NotifyButton } from '@/features/pwa/NotifyButton'
import { StorageMeter } from '@/features/tasks/StorageMeter'
import { mb, useStorageUsage, WARN_AT } from '@/features/tasks/storageUsage'
import { useDrafts } from '@/features/drafts/api'
import { useRecoverUnsent } from '@/features/drafts/useUnsent'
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
import { useFold } from '@/lib/viewport'

const COLLAPSE_KEY = 'cvi-sidebar-collapsed'

export function Layout() {
  const me = useMe()
  const { byId } = usePeople()
  const setAvatar = useSetAvatar()
  const { signOut } = useAuth()
  const { t, locale } = useT()
  const { data: projects = [] } = useProjects()
  useTrackerCare()
  const { data: tasks = [] } = useTasks()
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
  useRecoverUnsent()
  const draftCount = drafts.length
  const [moreOpen, setMoreOpen] = useState(false)
  const { pathname } = useLocation()
  const { openId: openTask } = useTaskPanel()
  const fold = useFold()
  const beside = fold && !!openTask && besideList(pathname)
  const install = useInstallBar()
  // Every page opens at its top, not where the last one was scrolled to.
  const main = useRef<HTMLElement>(null)
  useEffect(() => { main.current?.scrollTo(0, 0) }, [pathname])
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

  // Phone: now (what needs me), all tasks, a new task, projects, the rest.
  const nowTo = isMgr ? '/daily' : '/my'
  const at = (...paths: string[]) => paths.some((x) => pathname === x || pathname.startsWith(`${x}/`))
  const onProject = /^\/projects\/([^/]+)/.exec(pathname)?.[1]
  const inMore = moreLinks.some((l) => pathname.startsWith(l.to))

  const navItem = (isActive: boolean, collapsed: boolean) => cn(
    'flex h-11 items-center gap-2.5 rounded-md px-2.5 text-sm text-fg md:h-9 transition-colors hover:bg-black/[.04] dark:hover:bg-white/[.06] [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted',
    isActive && 'bg-black/[.07] font-semibold dark:bg-white/[.10] [&_svg]:text-fg',
    collapsed && 'justify-center px-0',
  )

  const renderSidebar = (collapsed: boolean) => (
    <div className="flex h-full flex-col gap-4">
      <div className={cn('flex items-center justify-between gap-2.5 px-2 pt-1', collapsed && 'justify-center px-0')}>
        <img src={logo} alt="CVI Arch" className={cn('w-auto dark:invert', collapsed ? 'h-4' : 'h-[18px]')} />
        {!collapsed && <span className="text-[13px] text-muted">{t('app.short')}</span>}
      </div>
      <button onClick={() => setNewTask(true)} title={collapsed ? t('task.new') : undefined}
        className={cn('press flex h-11 shrink-0 items-center gap-2 rounded-md bg-fg px-3 text-sm font-medium text-bg hover:bg-fg/85 [&_svg]:size-4', collapsed && 'justify-center px-0')}>
        <Plus />
        {!collapsed && <><span className="flex-1 text-start">{t('task.new')}</span><span dir="ltr" className="hidden font-num text-[11px] opacity-70 md:inline">N</span></>}
      </button>

      {/* On a short screen the places scroll here, and the options under them stay where they are.
          On a tall one nothing scrolls but the project list. */}
      <div className="scrollbar-thin -mx-1 flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overflow-x-hidden px-1">
      <nav className="flex shrink-0 flex-col gap-1">
        {links.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} title={collapsed ? l.label : undefined}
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
          <NavLink key={l.to} to={l.to} title={collapsed ? l.label : undefined}
            className={({ isActive }) => cn(navItem(isActive, collapsed), !collapsed && 'ps-4 text-[13px] md:h-8')}>
            {l.icon}
            {!collapsed && <span className="flex-1">{l.label}</span>}
          </NavLink>
        ))}
      </nav>

      {/* Members get just their tasks and the Projects link; the project list is for managers. */}
      {isMgr && (
        <div className="flex min-h-[132px] flex-1 basis-0 flex-col gap-0.5">
          {!collapsed && <div className="px-2.5 pb-1 text-xs text-muted">{t('nav.pinned')}</div>}
          <div className="scrollbar-thin flex flex-col gap-0.5 overflow-y-auto">
            {pinned.map((p) => (
              <NavLink key={p.id} to={`/projects/${p.id}`} title={p.name}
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
              <NavLink to="/projects?scope=all" className="flex h-8 items-center px-2.5 text-[12px] text-info hover:underline">
                {t('nav.allProjects')}
              </NavLink>
            )}
          </div>
        </div>
      )}
      </div>

      <div className="flex shrink-0 flex-col gap-2 border-t border-border pt-2">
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
        <div className="top-bars shrink-0">
          <OfflineBadge />
          {/* One request at a time: install first, notifications after. */}
          {install.show && <InstallBar onLater={install.hide} />}
          <PushBar quiet={install.show} />
          {isMgr && <StorageBar />}
        </div>
        {/* The notch is cleared once, here, for every page; the pages inside then add nothing. */}
        <div className="flex min-h-0 flex-1 pt-[var(--sat)] [&>*]:[--sat:0px]">
          <main ref={main} className={cn('scrollbar-thin min-h-0 min-w-0 overflow-auto', beside ? 'w-[300px] shrink-0 border-e border-border' : 'flex-1')}>
            <Outlet />
          </main>
          {/* An open folding phone: the task stands beside its list. */}
          {beside && <div className="min-h-0 min-w-0 flex-1"><TaskPanel key={openTask} id={openTask} pane /></div>}
        </div>
        {/* Phone: the places used all day, a big + for a new task, and the rest of the menu. */}
        <nav aria-label={t('nav.menu')} className="relative z-40 grid shrink-0 grid-cols-5 items-stretch border-t border-border bg-surface pb-[var(--sab)] md:hidden">
          <TabLink to={nowTo} on={at(nowTo)} label={t('phone.now')} icon={<NowIcon />} count={isMgr ? toApprove : lateCount} />
          <TabLink to="/tasks" on={at('/tasks', '/done') || (isMgr && at('/my'))} label={t('phone.tasks')} icon={<ListChecks />} count={isMgr ? lateCount : 0} />
          <button type="button" onClick={() => { setNewDefaults(onProject ? { projectId: onProject } : {}); setNewTask(true) }} aria-label={t('task.new')} className="press grid place-items-center">
            <span className="grid size-[52px] place-items-center rounded-[14px] bg-fg text-bg [@media(max-height:479px)]:size-10"><Plus className="size-6" strokeWidth={2.4} /></span>
          </button>
          <TabLink to="/projects" on={at('/projects')} label={t('nav.projects')} icon={<Building2 />} count={0} />
          <TabLink to="/more" on={at('/more', '/weekly', '/companies', '/drafts', '/archive', '/trash', '/people')} label={t('common.more')} icon={<MenuIcon />} count={0} />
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

function TabLink({ to, label, icon, count, on }: { to: string; label: string; icon: React.ReactNode; count: number; on: boolean }) {
  return (
    <NavLink to={to} aria-current={on ? 'page' : undefined}
      className={cn('press relative flex min-h-[64px] min-w-0 flex-col items-center justify-center gap-1 text-xs [&_svg]:size-[23px] [@media(max-height:479px)]:min-h-12 [@media(max-height:479px)]:gap-0', on ? 'font-bold text-fg [&_svg]:stroke-[2.3]' : 'font-medium text-muted')}>
      <span className="relative">
        {icon}
        {count > 0 && <span className="absolute -top-1.5 start-3.5 min-w-[18px] rounded-full bg-accent px-1 text-center text-[11px] font-bold leading-[18px] text-white tabular-nums">{count}</span>}
      </span>
      <span className="max-w-full truncate px-0.5">{label}</span>
    </NavLink>
  )
}

/** The level mark of a section drawing: here, now. */
const NowIcon = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M3 13h18" /><path d="M12 13L8 7h8z" /></svg>
