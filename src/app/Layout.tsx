import { FolderKanban, Languages, ListTodo, LogOut, Menu as MenuIcon, Moon, Sun, Users, X } from 'lucide-react'
import { useState } from 'react'
import { NavLink, Outlet } from 'react-router-dom'
import logo from '@/assets/logo.png'
import { Avatar } from '@/components/ui/bits'
import { applyTheme, useAuth, useMe } from '@/features/auth/AuthProvider'
import { saveMySettings } from '@/features/people/api'
import { TaskPanelHost } from '@/features/tasks/TaskPanel'
import { applyLocale, useT } from '@/i18n'
import { cn } from '@/lib/cn'

export function Layout() {
  const me = useMe()
  const { signOut } = useAuth()
  const { t, locale } = useT()
  const [open, setOpen] = useState(false)
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))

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

  const links = [
    { to: '/', label: t('nav.myTasks'), icon: <ListTodo />, end: true },
    { to: '/projects', label: t('nav.projects'), icon: <FolderKanban /> },
    ...(me.role === 'admin' ? [{ to: '/people', label: t('nav.people'), icon: <Users /> }] : []),
  ]

  const nav = (
    <nav className="flex flex-1 flex-col gap-0.5">
      {links.map((l) => (
        <NavLink
          key={l.to}
          to={l.to}
          end={l.end}
          onClick={() => setOpen(false)}
          className={({ isActive }) => cn(
            'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-muted transition-colors hover:bg-raised hover:text-fg [&_svg]:size-4',
            isActive && 'bg-raised font-medium text-fg [&_svg]:text-gold',
          )}
        >
          {l.icon}
          {l.label}
        </NavLink>
      ))}
    </nav>
  )

  const footer = (
    <div className="space-y-0.5 border-t border-border pt-3">
      <button onClick={toggleLocale} className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-muted hover:bg-raised hover:text-fg">
        <Languages className="size-4" /> {t('nav.language')}
      </button>
      <button onClick={toggleTheme} className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm text-muted hover:bg-raised hover:text-fg">
        {dark ? <Sun className="size-4" /> : <Moon className="size-4" />} {dark ? t('nav.themeLight') : t('nav.themeDark')}
      </button>
      <div className="flex items-center gap-2.5 px-2.5 py-2">
        <Avatar person={me} size={26} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{me.full_name}</div>
          <div className="text-xs text-muted">{t(`role.${me.role}`)}</div>
        </div>
        <button onClick={signOut} title={t('nav.signOut')} className="rounded p-1.5 text-muted hover:bg-raised hover:text-fg">
          <LogOut className="size-4 rtl:-scale-x-100" />
        </button>
      </div>
    </div>
  )

  return (
    <div className="flex h-screen overflow-hidden">
      {/* Sidebar (desktop) */}
      <aside className="hidden w-60 shrink-0 flex-col gap-4 border-e border-border bg-surface p-3 md:flex">
        <div className="px-2 pt-1"><img src={logo} alt="CVI Arch" className="h-7 w-auto dark:invert" /></div>
        {nav}
        {footer}
      </aside>

      {/* Phone: top bar + slide-down menu */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 items-center justify-between border-b border-border bg-surface px-3 md:hidden">
          <img src={logo} alt="CVI Arch" className="h-6 w-auto dark:invert" />
          <button onClick={() => setOpen(!open)} aria-label={t('nav.menu')} className="rounded p-2 hover:bg-raised">
            {open ? <X className="size-5" /> : <MenuIcon className="size-5" />}
          </button>
        </header>
        {open && <div className="flex flex-col gap-3 border-b border-border bg-surface p-3 md:hidden">{nav}{footer}</div>}

        <main className="scrollbar-thin min-h-0 flex-1 overflow-auto">
          <Outlet />
        </main>
      </div>
      <TaskPanelHost />
    </div>
  )
}
