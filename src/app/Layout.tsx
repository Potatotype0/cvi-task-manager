import { Building2, ChevronsLeft, ChevronsRight, CircleCheck, Languages, LogOut, Menu as MenuIcon, Moon, Sun, Users, X, Archive, Trash2, Activity, Sunrise, CalendarRange, Ellipsis, ChevronDown } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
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
import { applyLocale, useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { assigneeIds } from '@/lib/types'

const COLLAPSE_KEY = 'cvi-sidebar-collapsed'

export function Layout() {
  const me = useMe()
  const { signOut } = useAuth()
  const { t, locale } = useT()
  const { data: projects = [] } = useProjects()
  const { data: tasks = [] } = useTasks()
  const [open, setOpen] = useState(false)
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem(COLLAPSE_KEY) === '1' } catch { return false } })
  useEffect(() => { try { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0') } catch { /* private mode */ } }, [collapsed])

  // "[" toggles the sidebar, like the hint says.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.key === '[' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) && !el.isContentEditable) setCollapsed((c) => !c)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const openCount = useMemo(() => tasks.filter((x) => x.status !== 'done' && assigneeIds(x).includes(me.id)).length, [tasks, me.id])
  const pinned = projects.filter((p) => !p.archived_at).slice(0, 6)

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
  const [moreOpen, setMoreOpen] = useState(false)
  const { pathname } = useLocation()
  // The five things people use every day.
  const links = [
    ...(isMgr ? [{ to: '/daily', label: t('nav.daily'), icon: <Sunrise /> }] : []),
    { to: '/', label: t('nav.myTasks'), icon: <CircleCheck />, end: true, count: openCount },
    { to: '/projects', label: t('nav.projects'), icon: <Building2 /> },
    ...(isMgr ? [{ to: '/weekly', label: t('nav.weekly'), icon: <CalendarRange /> }] : []),
  ]
  // Used now and then: folded under "More" (open while you are on one of them).
  const moreLinks = [
    ...(isMgr ? [{ to: '/activity', label: t('nav.activity'), icon: <Activity /> }] : []),
    { to: '/archive', label: t('nav.archive'), icon: <Archive /> },
    ...(isMgr ? [{ to: '/trash', label: t('nav.trash'), icon: <Trash2 /> }] : []),
    ...(me.role === 'admin' ? [{ to: '/people', label: t('nav.people'), icon: <Users /> }] : []),
  ]

  const inMore = moreLinks.some((l) => pathname.startsWith(l.to))

  const navItem = (isActive: boolean, collapsed: boolean) => cn(
    'press flex h-11 items-center gap-3 rounded-lg px-3 text-sm text-muted transition-colors hover:bg-raised hover:text-fg [&_svg]:size-5 [&_svg]:shrink-0',
    isActive && 'bg-sand font-semibold text-fg',
    collapsed && 'justify-center px-0',
  )

  // The phone menu always shows labels; only the desktop sidebar collapses.
  const renderSidebar = (collapsed: boolean) => (
    <div className="flex h-full flex-col gap-6">
      <div className={cn('flex items-center gap-2.5 px-2 pt-1', collapsed && 'justify-center px-0')}>
        <img src={logo} alt="CVI Arch" className={cn('w-auto dark:invert', collapsed ? 'h-5' : 'h-6')} />
        {!collapsed && <span className="text-sm font-semibold text-muted">| {t('app.short')}</span>}
      </div>

      <nav className="flex flex-col gap-1">
        {links.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} onClick={() => setOpen(false)} title={collapsed ? l.label : undefined}
            className={({ isActive }) => navItem(isActive, collapsed)}>
            {l.icon}
            {!collapsed && <span className="flex-1">{l.label}</span>}
            {!collapsed && l.count ? <span className="rounded-full bg-fg px-2 py-px font-num text-xs font-bold text-bg">{l.count}</span> : null}
          </NavLink>
        ))}
        <button onClick={() => setMoreOpen(!moreOpen)} aria-expanded={moreOpen} title={collapsed ? t('common.more') : undefined}
          className={cn(navItem(false, collapsed), 'w-full')}>
          <Ellipsis />
          {!collapsed && <><span className="flex-1 text-start">{t('common.more')}</span><ChevronDown className={cn('!size-4 transition-transform', moreOpen && 'rotate-180')} /></>}
        </button>
        {(moreOpen || inMore) && moreLinks.map((l) => (
          <NavLink key={l.to} to={l.to} onClick={() => setOpen(false)} title={collapsed ? l.label : undefined}
            className={({ isActive }) => cn(navItem(isActive, collapsed), !collapsed && 'ms-4 h-10')}>
            {l.icon}
            {!collapsed && <span className="flex-1">{l.label}</span>}
          </NavLink>
        ))}
      </nav>

      {pinned.length > 0 && (
        <div className="flex min-h-0 flex-col gap-0.5">
          {!collapsed && <div className="px-3 pb-1.5 text-xs font-semibold text-muted">{t('nav.pinned')}</div>}
          <div className="scrollbar-thin flex flex-col gap-0.5 overflow-y-auto">
            {pinned.map((p) => (
              <NavLink key={p.id} to={`/projects/${p.id}`} onClick={() => setOpen(false)} title={p.name}
                className={({ isActive }) => cn('flex min-h-[46px] items-center gap-3 rounded-lg px-3 py-1.5 hover:bg-raised', isActive && 'bg-sand', collapsed && 'justify-center px-0')}>
                <span className="size-3 shrink-0 rounded-[4px]" style={{ background: projectTint(p.id) }} />
                {!collapsed && (
                  <span className="flex min-w-0 flex-col">
                    <span className="bidi truncate text-[13px] font-medium leading-5">{p.name}</span>
                    {p.code && <span dir="ltr" className="text-start font-num text-[11px] font-semibold tracking-wide text-subtle">{p.code}</span>}
                  </span>
                )}
              </NavLink>
            ))}
          </div>
        </div>
      )}

      <div className="mt-auto flex flex-col gap-2">
        <button onClick={() => setCollapsed((c) => !c)} title={t('nav.collapse')}
          className={cn('hidden h-10 items-center gap-2 rounded-md bg-raised px-3 text-xs text-muted hover:text-fg md:flex', collapsed && 'justify-center px-0')}>
          {collapsed === (locale === 'ar') ? <ChevronsLeft className="size-4" /> : <ChevronsRight className="size-4" />}
          {!collapsed && <><span className="flex-1 text-start">{t('nav.collapse')}</span><span className="kbd" dir="ltr">[</span></>}
        </button>
        <Menu align="start" trigger={
          <button className={cn('flex items-center gap-2.5 rounded-lg border-t border-border p-2 pt-3 text-start hover:bg-raised', collapsed && 'justify-center')}>
            <Avatar person={me} size={34} />
            {!collapsed && (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold">{me.full_name}</span>
                <span className="block truncate text-xs text-muted">{t(`role.${me.role}`)}</span>
              </span>
            )}
          </button>
        }>
          <MenuItem onSelect={toggleLocale}><Languages /> {t('nav.language')}</MenuItem>
          <MenuItem onSelect={toggleTheme}>{dark ? <Sun /> : <Moon />} {dark ? t('nav.themeLight') : t('nav.themeDark')}</MenuItem>
          <MenuSeparator />
          <MenuItem danger onSelect={signOut}><LogOut className="rtl:-scale-x-100" /> {t('nav.signOut')}</MenuItem>
        </Menu>
      </div>
    </div>
  )

  return (
    <div className="flex h-screen h-dvh overflow-hidden bg-bg">
      {/* Sidebar card (desktop): right in Arabic, left in English */}
      <aside className={cn('hidden shrink-0 p-4 pe-0 md:block', collapsed ? 'w-[92px]' : 'w-[264px]')}>
        <div className="card h-full p-3.5">{renderSidebar(collapsed)}</div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Phone: top bar + slide-down menu */}
        <header className="flex h-14 items-center justify-between border-b border-border bg-surface px-4 md:hidden">
          <img src={logo} alt="CVI Arch" className="h-5 w-auto dark:invert" />
          <button onClick={() => setOpen(!open)} aria-label={t('nav.menu')} className="rounded-md p-2 hover:bg-raised">
            {open ? <X className="size-5" /> : <MenuIcon className="size-5" />}
          </button>
        </header>
        {open && <div className="max-h-[70vh] border-b border-border bg-surface p-4 md:hidden">{renderSidebar(false)}</div>}

        <OfflineBadge />
        <PushBar />
        <main className="scrollbar-thin min-h-0 flex-1 overflow-auto">
          <Outlet />
        </main>
      </div>
      <TaskPanelHost />
      <InstallGuide />
      <NotifyPrompt />
    </div>
  )
}
