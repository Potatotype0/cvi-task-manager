/** Phone, "المزيد": the places used now and then, and this person's settings. */
import { useState } from 'react'
import { Avatar } from '@/components/ui/bits'
import { applyTheme, useAuth, useMe } from '@/features/auth/AuthProvider'
import { useCompanies } from '@/features/companies/api'
import { useDrafts } from '@/features/drafts/api'
import { saveMySettings, usePeople } from '@/features/people/api'
import { pickImage, useSetAvatar } from '@/features/people/avatar'
import { FreeButton } from '@/features/people/FreeButton'
import { PersonDialog } from '@/features/people/PersonDialog'
import { NotifyButton } from '@/features/pwa/NotifyButton'
import { InstallEntry } from '@/features/pwa/InstallApp'
import { builtAt } from '@/features/pwa/update'
import { StorageMeter } from '@/features/tasks/StorageMeter'
import { applyLocale, useT } from '@/i18n'
import { formatDateTime } from '@/lib/dates'
import { isManagerRole } from '@/lib/permissions'
import { Head, MenuLine, PAGE, Top } from './parts'

export function PhoneMore() {
  const { t, locale } = useT()
  const me = useMe()
  const { signOut } = useAuth()
  const { byId } = usePeople()
  const setAvatar = useSetAvatar()
  const { data: companies = [] } = useCompanies()
  const { data: drafts = [] } = useDrafts()
  const [profile, setProfile] = useState(false)
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))
  const mgr = isManagerRole(me)
  const person = byId.get(me.id)
  const theme = () => { const next = dark ? 'light' : 'dark'; applyTheme(next); setDark(!dark); saveMySettings(undefined, next) }
  const language = () => { const next = locale === 'ar' ? 'en' : 'ar'; applyLocale(next); saveMySettings(next) }
  return (
    <>
      <Top title={t('common.more')} />
      <div className={PAGE}>
        <button type="button" onClick={() => setProfile(true)} className="flex w-full items-center gap-3.5 pb-3 pt-1.5 text-start">
          <Avatar person={person ?? me} size={56} />
          <span className="min-w-0"><b className="block truncate text-lg font-bold leading-[1.5]">{me.full_name}</b><span className="text-sm text-muted">{t(`role.${me.role}`)}</span></span>
        </button>
        {mgr && <MenuLine to="/weekly" label={t('nav.weekly')} />}
        <MenuLine to="/companies" label={t('nav.companies')} value={companies.filter((c) => !c.archived_at).length || ''} />
        <MenuLine to="/drafts" label={t('nav.drafts')} value={drafts.length || ''} />
        <MenuLine to="/archive" label={t('nav.archive')} />
        {mgr && <MenuLine to="/trash" label={t('nav.trash')} />}
        {me.role === 'admin' && <MenuLine to="/people" label={t('nav.people')} />}
        <Head>{t('phone.settings')}</Head>
        <InstallEntry line={(start, label) => <MenuLine label={label} onClick={start} />} />
        <div className="border-b border-border [&>button]:!h-14 [&>button]:!px-0 [&>button]:!text-base [&>button]:font-medium [&_svg]:hidden"><NotifyButton variant="row" /></div>
        <MenuLine label={t('avatar.change')} onClick={() => pickImage((file) => setAvatar.mutate({ userId: me.id, file, old: person?.avatar_path }))} />
        <MenuLine label={t('phone.theme')} value={t(dark ? 'phone.dark' : 'phone.light')} onClick={theme} />
        <MenuLine label={t('phone.language')} value={locale === 'ar' ? 'العربية' : 'English'} onClick={language} />
        <MenuLine label={t('update.app')} value={builtAt ? formatDateTime(builtAt, locale) : undefined} onClick={() => window.location.reload()} />
        <MenuLine label={t('nav.signOut')} danger onClick={signOut} />
        {me.role === 'admin' && <div className="-mx-2.5 pt-5"><StorageMeter /></div>}
        <div className="pt-6 [&>button]:h-12 [&>button]:w-full"><FreeButton /></div>
      </div>
      {profile && person && <PersonDialog person={person} isAdmin={me.role === 'admin'} onClose={() => setProfile(false)} />}
    </>
  )
}
