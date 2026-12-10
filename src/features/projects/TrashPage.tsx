import { RotateCcw, Trash2 } from 'lucide-react'
import { EmptyState, Skeleton } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { useMe } from '@/features/auth/AuthProvider'
import { useT } from '@/i18n'
import { usePeople } from '@/features/people/api'
import { formatDateTime } from '@/lib/dates'
import { canDeleteForever } from '@/lib/permissions'
import { useDeleteForever, useRestore, useTrash } from './lifecycleApi'
import { daysLeftInTrash } from './sinceYouLeft'

/**
 * Deleted tasks and projects, restorable for 30 days (managers and admin).
 * The admin and the top manager can also delete them for good, one by one or all at once.
 */
export function TrashPage() {
  const { t, locale } = useT()
  const me = useMe()
  const { byId } = usePeople()
  const { data, isLoading } = useTrash()
  const restore = useRestore()
  const purge = useDeleteForever()
  const mayPurge = canDeleteForever(me)
  const rows = [
    ...(data?.tasks ?? []).map((x) => ({ table: 'tasks' as const, id: x.id, title: x.title, deleted_at: x.deleted_at!, by: x.deleted_by, kind: t('trash.tasks') })),
    ...(data?.projects ?? []).map((x) => ({ table: 'projects' as const, id: x.id, title: x.name, deleted_at: x.deleted_at!, by: x.deleted_by, kind: t('trash.projects') })),
  ].sort((a, b) => b.deleted_at.localeCompare(a.deleted_at))

  const deleteOne = (r: (typeof rows)[number]) => {
    if (!confirm(t('trash.confirmOne', { name: r.title }))) return
    purge.mutate(r.table === 'tasks' ? { tasks: [r.id] } : { projects: [r.id] })
  }
  const deleteAll = () => {
    if (!confirm(t('trash.confirmAll', { count: rows.length }))) return
    purge.mutate({ tasks: rows.filter((r) => r.table === 'tasks').map((r) => r.id), projects: rows.filter((r) => r.table === 'projects').map((r) => r.id) })
  }

  return (
    <div className="mx-auto max-w-4xl px-3 py-6 sm:px-6">
      <div className="mb-4 flex items-center gap-2">
        <h1 className="flex flex-1 items-center gap-2 text-xl font-semibold"><Trash2 className="size-5" /> {t('trash.title')}</h1>
        {mayPurge && rows.length > 0 && (
          <Button size="sm" variant="danger" disabled={purge.isPending} onClick={deleteAll}><Trash2 /> {t('trash.emptyTrash')}</Button>
        )}
      </div>
      {isLoading ? <Skeleton className="h-24" /> : rows.length === 0 ? <EmptyState title={t('trash.empty')} /> : (
        <ul className="divide-y divide-border rounded-xl bg-surface shadow-[0_0_0_1px_rgb(var(--line))]">
          {rows.map((r) => (
            <li key={r.table + r.id} className="flex items-center gap-3 px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="bidi block truncate">{r.title}</span>
                <span className="text-xs text-muted">
                  {r.kind}
                  {r.by && <> · {t('trash.deletedBy', { name: byId.get(r.by)?.full_name ?? '—' })} {formatDateTime(r.deleted_at, locale)}</>}
                  {' · '}{t('trash.daysLeft', { n: daysLeftInTrash(r.deleted_at) })}
                </span>
              </span>
              <Button size="sm" onClick={() => restore.mutate({ table: r.table, id: r.id })}><RotateCcw /> {t('trash.restore')}</Button>
              {mayPurge && (
                <Button size="sm" variant="ghost" className="text-accent" disabled={purge.isPending} onClick={() => deleteOne(r)}
                  title={t('trash.deleteForever')} aria-label={t('trash.deleteForever')}><Trash2 /></Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
