/** Folders that are not finished, and tracker rows still waiting, each with its button. Nothing to say: shows nothing. */
import { useT } from '@/i18n'
import { Button } from '@/components/ui/button'
import i18n from '@/i18n'
import type { ProjectFolder } from '@/lib/types'
import { useFinishFolder, useProjectFolders, useSyncTracker } from './namerApi'

/** Four minutes without an end: the server was cut off, so it can be finished by hand. */
const cutOff = (r: ProjectFolder) => r.state === 'failed' || (r.state === 'running' && Date.parse(r.created_at) < Date.now() - 4 * 60e3)

export function FolderStatus({ projectId }: { projectId?: string }) {
  const { t } = useT()
  const { data = [] } = useProjectFolders()
  const finish = useFinishFolder()
  const sync = useSyncTracker()
  const rows = data.filter((r) => (!projectId || r.project_id === projectId) && (r.state === 'running' || r.state === 'failed' || (r.state === 'ready' && r.tracker_state === 'waiting')))
  if (!rows.length) return null
  const reason = (r: ProjectFolder) => {
    const word = r.state === 'ready' ? r.tracker_error : r.error
    if (!word || r.state === 'running') return null
    if (r.state === 'failed') return i18n.exists(`namer.err.${word}`) ? t(`namer.err.${word}`) : word
    return i18n.exists(`namer.status.${word}`) ? t(`namer.status.${word}`) : t('namer.status.other', { why: word })
  }
  return (
    <ul className="my-2 divide-y divide-border rounded-xl border border-line bg-raised">
      {rows.map((r) => (
        <li key={r.id} className="flex items-center gap-3 px-3.5 py-2.5 text-sm">
          <span className="min-w-0 flex-1 leading-6">
            <span className="bidi block break-words">{t(`namer.status.${r.state === 'ready' ? 'waiting' : cutOff(r) ? 'failed' : 'running'}`, { name: `\u2068${r.folder_name}\u2069` })}</span>
            {reason(r) && <span className="bidi block text-xs leading-5 text-muted">{reason(r)}</span>}
          </span>
          {r.state === 'ready' ? <Button size="sm" className="min-h-10 md:min-h-0" disabled={sync.isPending} onClick={() => sync.mutate()}>{t('namer.status.tryNow')}</Button>
            : cutOff(r) && <Button size="sm" className="min-h-10 md:min-h-0" disabled={finish.isPending} onClick={() => finish.mutate(r.id)}>{t('namer.status.finish')}</Button>}
        </li>
      ))}
    </ul>
  )
}
