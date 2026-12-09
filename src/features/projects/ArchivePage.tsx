import { Archive, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { EmptyState, Skeleton } from '@/components/ui/bits'
import { Input } from '@/components/ui/input'
import { useT } from '@/i18n'
import { useProjects } from './api'
import { matchesArchive } from './sinceYouLeft'


/** Closed projects, read-only; open one to see its rounds or reopen it. */
export function ArchivePage() {
  const { t, locale } = useT()
  const { data: projects, isLoading } = useProjects()
  const [q, setQ] = useState('')
  const closed = useMemo(() => (projects ?? []).filter((p) => p.status === 'completed' && !p.deleted_at && matchesArchive(p, q)), [projects, q])

  return (
    <div className="mx-auto max-w-4xl px-3 py-6 sm:px-6">
      <h1 className="mb-4 flex items-center gap-2 text-xl font-semibold"><Archive className="size-5" /> {t('nav.archive')}</h1>
      <div className="relative mb-4">
        <Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('projects.archiveSearch')} className="ps-9" dir="auto" />
      </div>
      {isLoading ? <Skeleton className="h-24" /> : closed.length === 0 ? <EmptyState title={t('projects.archiveEmpty')} /> : (
        <ul className="divide-y divide-border rounded-xl bg-surface shadow-[0_0_0_1px_rgb(var(--line))]">
          {closed.map((p) => (
            <li key={p.id}>
              <Link to={`/projects/${p.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-raised">
                <span className="min-w-0 flex-1">
                  <span className="bidi block truncate font-medium">{p.name}</span>
                  <span className="text-xs text-muted">{[p.code, p.client_name].filter(Boolean).join(' · ')}</span>
                </span>
                {p.end_date && <span className="font-num text-xs text-muted">{t('projects.closedOn', { date: new Intl.DateTimeFormat(locale === 'ar' ? 'ar-IQ-u-nu-latn' : 'en-GB', { dateStyle: 'medium' }).format(new Date(`${p.end_date}T12:00:00`)) })}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
