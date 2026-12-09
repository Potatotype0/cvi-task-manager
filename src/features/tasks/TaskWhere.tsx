/**
 * "Where is this?" block under a task's title: which project it belongs to (and phase), and where its
 * files are in pCloud. The folder is a path like  P:\Meow City\03 Design  or a pCloud share link.
 * The giver / a manager edits it; the person doing the task sees it with Copy (and Open for a link).
 */
import { Building2, Copy, ExternalLink, FolderOpen, Paperclip } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { FolderField, PcloudFileList } from './FolderField'
import { useAddPcloudFiles, useRemovePcloudFile, useTaskPcloudFiles } from './pcloudFilesApi'
import { useUploadAttachments } from './api'
import { MarkupEditor, type MarkupSource } from '@/features/markup/MarkupEditor'
import { projectTint } from '@/components/ui/bits'
import { useT } from '@/i18n'
import { pcloudImage, webUrl } from '@/lib/pcloud'
import type { Phase, Project, Task } from '@/lib/types'

export const isLink = (s: string) => /^https?:\/\//i.test(s.trim())

export function copyText(text: string, done: string) {
  navigator.clipboard.writeText(text).then(() => toast.success(done))
}

export function TaskWhere({ task, project, phase, manage, projectField, onSave }: {
  task: Task; project?: Project | null; phase?: Phase | null; manage: boolean
  /** The project picker, shown when the task has no project yet (managers only). */
  projectField: ReactNode
  onSave: (folder: string | null, folderId: number | null) => void
}) {
  const { t, locale } = useT()
  const [value, setValue] = useState(task.folder_path ?? '')
  useEffect(() => setValue(task.folder_path ?? ''), [task.folder_path])
  const folder = (task.folder_path ?? '').trim()
  const projectFolder = (project?.folder_path ?? '').trim()
  const commit = () => { const v = value.trim(); if (v !== folder) onSave(v || null, null) }
  const { data: files = [] } = useTaskPcloudFiles(task.id)
  const addFiles = useAddPcloudFiles(task.id)
  const removeFile = useRemovePcloudFile(task.id)
  // Drawing on a pCloud picture saves the marked copy to the task's files (pCloud is read-only for now).
  const upload = useUploadAttachments(task.id)
  const [marking, setMarking] = useState<MarkupSource | null>(null)

  return (
    <section className="flex flex-col gap-3 rounded-[10px] bg-raised/70 p-3.5 shadow-[0_0_0_1px_hsl(var(--line))]">
      {/* Which project */}
      <div className="flex items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-md bg-surface text-muted"><Building2 className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] text-muted">{t('task.project')}</div>
          {project ? (
            <Link to={`/projects/${project.id}`} className="flex min-w-0 items-center gap-2 hover:underline">
              <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: projectTint(project.id) }} />
              <span className="bidi truncate text-[15px] font-semibold">{project.name}</span>
              {project.code && <span dir="ltr" className="font-num text-xs text-muted">{project.code}</span>}
              {phase && <span className="truncate text-xs text-muted">· {locale === 'ar' ? phase.name_ar : phase.name_en}</span>}
            </Link>
          ) : manage ? <div className="mt-0.5">{projectField}</div> : <span className="text-sm text-muted">{t('task.noProject')}</span>}
        </div>
      </div>

      {/* Where are the files */}
      <div className="flex items-start gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-md bg-surface text-muted"><FolderOpen className="size-4" /></span>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] text-muted">{t('folder.label')}</div>
          {manage ? (
            <div className="mt-0.5 flex flex-wrap items-center gap-2">
              <FolderField className="w-full" value={{ path: value, id: task.folder_id ?? null }} placeholder={t('folder.placeholder')}
                onChange={(v) => setValue(v.path)} onPick={(v) => onSave(v.path, v.id)} onBlur={commit}
                onFiles={(picked) => addFiles.mutate(picked)} />
              {!folder && projectFolder && (
                <button type="button" onClick={() => onSave(projectFolder, project?.folder_id ?? null)} className="press h-9 rounded-md bg-surface px-3 text-xs font-medium hover:bg-chip">
                  {t('folder.useProject')}
                </button>
              )}
            </div>
          ) : folder ? (
            <code dir="ltr" className="mt-0.5 block break-all text-start font-mono text-[13px]">{folder}</code>
          ) : (
            <span className="text-sm text-muted">{t('folder.none')}</span>
          )}
        </div>
        {folder && (
          <div className="flex shrink-0 items-center gap-1.5 pt-3.5">
            <button type="button" onClick={() => copyText(folder, t('folder.copied'))}
              className="press inline-flex h-8 items-center gap-1.5 rounded-md bg-surface px-2.5 text-xs font-medium hover:bg-chip [&_svg]:size-3.5">
              <Copy />{t('folder.copy')}
            </button>
            {(isLink(folder) || task.folder_id) && (
              <a href={isLink(folder) ? folder : webUrl(task.folder_id!)} target="_blank" rel="noreferrer"
                className="press inline-flex h-8 items-center gap-1.5 rounded-md bg-fg px-2.5 text-xs font-medium text-bg [&_svg]:size-3.5">
                <ExternalLink />{t('folder.open')}
              </a>
            )}
          </div>
        )}
      </div>

      {/* The files the giver chose: the worker copies the P: path or downloads */}
      {files.length > 0 && (
        <div className="flex items-start gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-md bg-surface text-muted"><Paperclip className="size-4" /></span>
          <div className="min-w-0 flex-1">
            <div className="mb-1 text-[11px] text-muted">{t('folder.taskFiles')} · <span className="font-num">{files.length}</span></div>
            <PcloudFileList files={files} onRemove={manage ? (f) => f.id && removeFile.mutate(f.id) : undefined}
              onMarkup={(f) => setMarking({ image: () => pcloudImage(f.file_id), name: f.name })} />
          </div>
        </div>
      )}
      <MarkupEditor source={marking} onClose={() => setMarking(null)}
        onSave={(file) => upload.mutateAsync([file]).then(() => { toast.success(t('markup.savedToFiles')) })} />
    </section>
  )
}
