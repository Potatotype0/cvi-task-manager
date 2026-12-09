/**
 * Choosing a pCloud folder inside the app.
 *   FolderField   a path box you can type into, plus "Choose from pCloud"
 *   FolderPicker  the window that opens pCloud: breadcrumb, the sub-folders, "Choose this folder"
 * Picking saves the readable path (P:\...) and the pCloud folder id (for "Open in pCloud").
 */
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, File, FileImage, FileText, FileVideo, Folder, FolderSearch, Loader2, LogOut, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { connect, disconnect, fileSize, getDrive, getSession, listFolders, normDrive, pcloudConfigured, redirectUri, setDrive, toWinPath, type PcloudFile } from '@/lib/pcloud'

export interface FolderValue { path: string; id: number | null }

export function FolderField({ value, onChange, onPick, onBlur, placeholder, className }: {
  value: FolderValue
  /** Typing: the path changes and the pCloud id no longer applies. */
  onChange: (v: FolderValue) => void
  /** A folder picked from pCloud (save right away). */
  onPick?: (v: FolderValue) => void
  onBlur?: () => void
  placeholder?: string
  className?: string
}) {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  return (
    <div className={cn('flex flex-wrap items-center gap-2', className)}>
      <Input dir="ltr" spellCheck={false} value={value.path} placeholder={placeholder}
        onChange={(e) => onChange({ path: e.target.value, id: null })} onBlur={onBlur}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        className="h-9 min-w-[200px] flex-1 font-mono text-[13px]" />
      <Button type="button" onClick={() => setOpen(true)} className="h-9 shrink-0 gap-1.5"><FolderSearch className="size-4" />{t('folder.choose')}</Button>
      <FolderPicker open={open} onOpenChange={setOpen} onPick={(v) => { onChange(v); onPick?.(v) }} />
    </div>
  )
}

interface Crumb { id: number; name: string }

export function FolderPicker({ open, onOpenChange, onPick }: { open: boolean; onOpenChange: (o: boolean) => void; onPick: (v: FolderValue) => void }) {
  const { t } = useT()
  const [connected, setConnected] = useState(() => !!getSession())
  const [trail, setTrail] = useState<Crumb[]>([{ id: 0, name: '/' }])
  const [q, setQ] = useState('')
  const [drive, setDriveState] = useState(getDrive())
  const [busy, setBusy] = useState(false)
  const [signInError, setSignInError] = useState<string | null>(null)
  const here = trail[trail.length - 1]

  useEffect(() => { if (open) { setConnected(!!getSession()); setTrail([{ id: 0, name: '/' }]); setQ(''); setSignInError(null) } }, [open])

  const { data, isFetching, error } = useQuery({
    queryKey: ['pcloud', here.id], enabled: open && connected, staleTime: 60_000, retry: false,
    queryFn: () => listFolders(here.id),
  })
  // An expired token comes back as "not-connected": show the sign-in again.
  useEffect(() => { if ((error as Error | null)?.message === 'not-connected') setConnected(false) }, [error])

  const signIn = async () => {
    setBusy(true); setSignInError(null)
    try { await connect(); setConnected(true) }
    catch (e) { setSignInError((e as Error).message) }
    finally { setBusy(false) }
  }
  const path = data?.path ?? '/'
  const choose = () => { onPick({ path: toWinPath(path, normDrive(drive) || 'P:'), id: here.id || null }); onOpenChange(false) }
  const match = (name: string) => !q.trim() || name.toLowerCase().includes(q.trim().toLowerCase())
  const shown = (data?.folders ?? []).filter((f) => match(f.name))
  const shownFiles = (data?.files ?? []).filter((f) => match(f.name))
  const Next = ChevronRight

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('folder.pickTitle')} className="max-w-xl"
      footer={connected ? <>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
        <Button variant="primary" onClick={choose} disabled={!data}>{t('folder.chooseThis')}</Button>
      </> : <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>}>
      {!pcloudConfigured ? (
        <div className="space-y-2 text-sm">
          <p>{t('folder.notSetUp')}</p>
          <ol className="list-decimal space-y-1 ps-5 text-muted">
            <li>{t('folder.step1')}</li>
            <li>{t('folder.step2')} <code dir="ltr" className="break-all rounded bg-raised px-1 font-mono text-xs">{redirectUri()}</code></li>
            <li>{t('folder.step3')}</li>
          </ol>
          <p className="text-xs text-muted">{t('folder.typeInstead')}</p>
        </div>
      ) : !connected ? (
        <div className="flex flex-col items-center gap-3 py-6 text-center">
          <FolderSearch className="size-8 text-muted" />
          <p className="max-w-sm text-sm text-muted">{t('folder.connectNote')}</p>
          <Button variant="primary" onClick={signIn} disabled={busy}>{busy && <Loader2 className="animate-spin" />}{t('folder.connect')}</Button>
          {signInError && <p className="text-xs text-accent-ink">{t(`folder.err.${['popup-blocked', 'closed', 'denied'].includes(signInError) ? signInError : 'other'}`)}</p>}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {/* Where am I */}
          <nav className="flex flex-wrap items-center gap-1 text-sm" dir="ltr">
            {trail.map((c, i) => (
              <span key={`${c.id}-${i}`} className="inline-flex items-center gap-1">
                {i > 0 && <Next className="size-3.5 text-subtle" />}
                <button type="button" disabled={i === trail.length - 1} onClick={() => setTrail(trail.slice(0, i + 1))}
                  className={cn('rounded px-1.5 py-0.5', i === trail.length - 1 ? 'font-semibold' : 'text-muted hover:bg-raised hover:text-fg')}>
                  {i === 0 ? normDrive(drive) || 'P:' : c.name}
                </button>
              </span>
            ))}
          </nav>
          <div className="flex h-9 items-center gap-2 rounded-md border border-line bg-surface px-3">
            <Search className="size-4 text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('common.search')} className="h-9 flex-1 bg-transparent text-sm outline-none" />
          </div>
          <div className="scrollbar-thin h-[320px] overflow-y-auto rounded-lg border border-border">
            {isFetching && !data ? <div className="grid h-full place-items-center"><Loader2 className="size-5 animate-spin text-muted" /></div>
              : error && (error as Error).message !== 'not-connected' ? <p className="p-4 text-sm text-accent-ink">{t('folder.loadFailed')}</p>
              : shown.length + shownFiles.length === 0 ? <p className="p-4 text-sm text-muted">{t(q ? 'folder.noMatch' : 'folder.empty')}</p>
              : shown.map((f) => (
                <button key={f.id} type="button" onClick={() => { setTrail([...trail, { id: f.id, name: f.name }]); setQ('') }}
                  className="flex w-full items-center gap-2.5 border-b border-border/70 px-3 py-2.5 text-start text-sm last:border-0 hover:bg-raised">
                  <Folder className="size-4 shrink-0 text-muted" />
                  <span className="bidi flex-1 truncate">{f.name}</span>
                  <ChevronLeft className="size-4 text-subtle ltr:hidden" /><ChevronRight className="size-4 text-subtle rtl:hidden" />
                </button>
              )).concat(shownFiles.map((f) => <FileRow key={`f${f.id}-${f.name}`} file={f} />))}
          </div>
          {/* The chosen path, as it will be saved */}
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>{t('folder.willSave')}</span>
            <code dir="ltr" className="break-all rounded bg-raised px-1.5 py-0.5 font-mono text-[12px] text-fg">{toWinPath(path, normDrive(drive) || 'P:')}</code>
            <span className="flex-1" />
            <label className="inline-flex items-center gap-1.5">{t('folder.drive')}
              <input value={drive} dir="ltr" onChange={(e) => { setDriveState(e.target.value); setDrive(e.target.value) }}
                className="h-7 w-14 rounded border border-line bg-surface px-2 text-center font-mono text-xs" />
            </label>
            <button type="button" onClick={() => { disconnect(); setConnected(false) }} className="inline-flex items-center gap-1 hover:text-fg"><LogOut className="size-3.5" />{t('folder.disconnect')}</button>
          </div>
        </div>
      )}
    </Dialog>
  )
}

/** Drawing files stand out; the rest just show their type. */
const KIND: Record<string, 'cad' | 'doc' | 'image' | 'video'> = {
  rvt: 'cad', rfa: 'cad', rte: 'cad', dwg: 'cad', dxf: 'cad', skp: 'cad', ifc: 'cad', nwd: 'cad', '3dm': 'cad', max: 'cad',
  pdf: 'doc', doc: 'doc', docx: 'doc', xls: 'doc', xlsx: 'doc', ppt: 'doc', pptx: 'doc', txt: 'doc',
  jpg: 'image', jpeg: 'image', png: 'image', tif: 'image', tiff: 'image', webp: 'image', psd: 'image',
  mp4: 'video', mov: 'video', avi: 'video', mkv: 'video',
}
const ICON = { cad: File, doc: FileText, image: FileImage, video: FileVideo }

/** A file inside the folder: to see what is there, not to pick. */
function FileRow({ file }: { file: PcloudFile }) {
  const kind = KIND[file.ext]
  const Icon = kind ? ICON[kind] : File
  const date = file.modified ? new Date(file.modified).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }) : ''
  return (
    <div className="flex w-full items-center gap-2.5 border-b border-border/70 px-3 py-2 text-sm last:border-0">
      <Icon className={cn('size-4 shrink-0', kind === 'cad' ? 'text-fg' : 'text-subtle')} />
      <span dir="ltr" className="bidi flex-1 truncate text-start text-muted">{file.name}</span>
      {file.ext && (
        <span className={cn('shrink-0 rounded px-1.5 py-px font-mono text-[10.5px] uppercase',
          kind === 'cad' ? 'bg-fg text-bg' : 'bg-raised text-muted')}>{file.ext}</span>
      )}
      <span dir="ltr" className="hidden w-16 shrink-0 text-end font-num text-[11.5px] text-subtle sm:block">{fileSize(file.size)}</span>
      <span dir="ltr" className="hidden w-[74px] shrink-0 text-end font-num text-[11.5px] text-subtle sm:block">{date}</span>
    </div>
  )
}
