import { RotateCcw, Trash2 } from 'lucide-react'
import { EmptyState, Skeleton } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n'
import { usePeople } from '@/features/people/api'
import { formatDateTime } from '@/lib/dates'
import { useRestore, useTrash } from './lifecycleApi'
import { daysLeftInTrash } from './sinceYouLeft'

/** Deleted tasks and projects, restorable for 30 days (managers and admin). */
export function TrashPage() {
  const { t, locale } = useT()
  const { byId } = usePeople()
  const { data, isLoading } = useTrash()
  const restore = useRestore()
  const rows = [
    ...(data?.tasks ?? []).map((x) => ({ table: 'tasks' as const, id: x.id, title: x.title, deleted_at: x.deleted_at!, by: x.deleted_by, kind: t('trash.tasks') })),
    ...(data?.projects ?? []).map((x) => ({ table: 'projects' as const, id: x.id, title: x.name, deleted_at: x.deleted_at!, by: x.deleted_by, kind: t('trash.projects') })),
  ].sort((a, b) => b.deleted_at.localeCompare(a.deleted_at))

  return (
    <div className="mx-auto max-w-4xl px-3 py-6 sm:px-6">
      <h1 className="mb-4 flex items-center gap-2 text-xl font-semibold"><Trash2 className="size-5" /> {t('trash.title')}</h1>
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
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
