/**
 * Choosing pCloud folders and files inside the app, through the company connection (src/lib/pcloud.ts).
 *   FolderField     a path box you can type into, plus "Choose from pCloud"
 *   FolderPicker    the pCloud window: breadcrumb, folders, files with tick boxes (kept across folders)
 *   PcloudFileList  chosen files: type, size, Copy path, Download (and Remove for the giver)
 * Only the admin ever signs in to pCloud; everyone else just browses.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowDown, ArrowRight, ArrowUp, Box, Check, ChevronLeft, ChevronRight, Copy, Download, File, FileArchive, FileImage, FileSpreadsheet, FileText, FileVideo,
  Folder, FolderOpen, FolderSearch, Layers, Loader2, Palette, Presentation, RefreshCw, Search, Share2, Unplug, X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/features/auth/AuthProvider'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import {
  browse, cachedFolder, cachedFolders, connectCompany, disconnectCompany, downloadLink, fileKind, fileSize, getDrive, isDrawing, isPicture, joinWin, locate, NO_FILTERS, normDrive,
  pcloudConfigured, pcloudStatus, redirectUri, searchItems, setDrive, setTop, sortFiles, testExport, toWinPath,
  type FileKind, type PcloudFile, type PcloudItem, type PcloudPlace, type SearchFilters, type SizeBand, type SortBy,
} from '@/lib/pcloud'
import { MarkButton } from '@/features/markup/pieces'
import { openFetched } from '@/lib/viewport'
import type { PickedFile } from './pcloudFilesApi'

export interface FolderValue { path: string; id: number | null }
export interface PickResult { folder: FolderValue | null; files: PickedFile[] }

export const usePcloudStatus = (enabled = true) =>
  useQuery({ queryKey: ['pcloud-status'], queryFn: pcloudStatus, enabled, staleTime: 60_000 })

export function FolderField({ value, onChange, onPick, onFiles, onBlur, placeholder, className }: {
  value: FolderValue
  /** Typing: the path changes and the pCloud id no longer applies. */
  onChange: (v: FolderValue) => void
  /** A folder picked from pCloud (save right away). */
  onPick?: (v: FolderValue) => void
  /** Files ticked in pCloud. Without it, the window picks folders only. */
  onFiles?: (files: PickedFile[]) => void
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
      <FolderPicker open={open} onOpenChange={setOpen} allowFiles={!!onFiles}
        onPick={({ folder, files }) => { if (folder) { onChange(folder); onPick?.(folder) } if (files.length) onFiles?.(files) }} />
    </div>
  )
}

interface Crumb { id: number; name: string }

/** Is a pCloud path inside the top folder? ('/' = everything.) */
const withinTop = (path: string, top: string) => top === '/' || path === top || path.startsWith(`${top}/`)

/** A small drop-down for one filter (type, size or date). */
function FilterSelect({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: (readonly [string, string])[] }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}
      className={cn('h-9 rounded-md border border-line bg-surface px-2 text-xs md:h-7', value !== 'all' && value !== '0' ? 'border-fg text-fg' : 'text-muted')}>
      {options.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
    </select>
  )
}

export function FolderPicker({ open, onOpenChange, onPick, allowFiles = false, single = false, startAt, viewOnly = false }: {
  open: boolean; onOpenChange: (o: boolean) => void; onPick?: (r: PickResult) => void; allowFiles?: boolean
  /** Only one file: ticking another replaces it. */
  single?: boolean
  /** Open at this place (a file's folder, the file marked) instead of the top. */
  startAt?: PcloudPlace | null
  /** Just to look: no choosing, only Close. */
  viewOnly?: boolean
}) {
  const { t } = useT()
  const { isAdmin } = useAuth()
  const qc = useQueryClient()
  const status = usePcloudStatus(open)
  const [fromRoot, setFromRoot] = useState(false)
  const [trail, setTrail] = useState<Crumb[]>([])
  const [q, setQ] = useState('')
  const [drive, setDriveState] = useState(getDrive())
  const [busy, setBusy] = useState(false)
  const [signInError, setSignInError] = useState<string | null>(null)
  const [picked, setPicked] = useState<Map<number, PickedFile>>(new Map())
  // Files sorted by name (A→Z), size (big first) or date (newest first); a second tap flips it.
  const [sort, setSort] = useState<{ by: SortBy; flip: boolean }>({ by: 'name', flip: false })

  useEffect(() => {
    if (!open) return
    setTrail(startAt && startAt.rel ? [{ id: startAt.folderId, name: startAt.rel }] : [])
    setQ(''); setSignInError(null); setPicked(new Map()); setFromRoot(false)
  }, [open, startAt])

  const [filters, setFilters] = useState<SearchFilters>(NO_FILTERS)
  // The search waits a moment after typing stops.
  const [dq, setDq] = useState('')
  useEffect(() => { const id = setTimeout(() => setDq(q), 250); return () => clearTimeout(id) }, [q])

  const connected = !!status.data?.connected
  const here = trail.length ? trail[trail.length - 1].id : undefined
  const topCloud = fromRoot ? '/' : (status.data?.top_cloud_path || '/')
  const hereId = here ?? (fromRoot ? 0 : status.data?.top_folder_id ?? 0)
  // The folder from the copy in the database: shows at once while pCloud is asked for the latest.
  const cache = useQuery({
    queryKey: ['pcloud-cache', hereId], enabled: open && connected, staleTime: 0, retry: false,
    queryFn: () => cachedFolder(hereId),
  })
  const live = useQuery({
    queryKey: ['pcloud', fromRoot ? 'root' : 'top', here ?? 'start'], enabled: open && connected, staleTime: 60_000, retry: false,
    queryFn: () => browse(here, fromRoot),
  })
  const data = live.data ?? cache.data ?? undefined
  const isFetching = live.isFetching

  // Read the folders inside this one ahead, in one ask, so opening any of them shows at once.
  const childIds = (data?.folders ?? []).map((f) => f.id).slice(0, 300)
  const childKey = childIds.join(',')
  useEffect(() => {
    if (!open || !connected || !childIds.length) return
    const todo = childIds.filter((id) => qc.getQueryData(['pcloud-cache', id]) === undefined)
    if (!todo.length) return
    let gone = false
    cachedFolders(todo).then((m) => {
      if (gone) return
      for (const [id, listing] of m) qc.setQueryData(['pcloud-cache', id], listing)
    }).catch(() => { /* only a head start */ })
    return () => { gone = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [childKey, open, connected])
  const error = live.data || cache.data ? null : live.error
  const errWord = (live.error as Error | null)?.message
  const expired = errWord === 'token-expired' || errWord === 'not-connected'
  const errDetail = (live.error as (Error & { detail?: string }) | null)?.detail || errWord || ''

  // The open folder as a pCloud path (search and filters look here and in every folder below).
  const hereCloud = trail.length
    ? `${topCloud === '/' ? '' : topCloud}/${trail.map((c) => c.name).join('/').replace(/\\/g, '/')}`
    : topCloud
  // Search the copy once two letters are typed, or a type / size / date filter is set.
  const filtered = filters.kind !== 'all' || filters.size !== 'all' || filters.days !== 0
  const searching = dq.trim().length >= 2 || filtered
  const results = useQuery({
    queryKey: ['pcloud-search', dq.trim(), filters, sort, hereCloud], enabled: open && connected && searching, staleTime: 30_000, retry: false,
    queryFn: () => searchItems(dq, filters, sort.by, sort.flip, hereCloud),
  })
  const found = (results.data ?? []).filter((r) => withinTop(r.path, topCloud))

  const base = fromRoot ? (normDrive(drive) || 'P:') : (status.data?.top_path || normDrive(drive) || 'P:')
  const names = trail.map((c) => c.name)
  const herePath = joinWin(base, names)
  const filePath = (name: string) => joinWin(base, [...names, name])
  /** Open a folder found by search: one crumb holding its path below the top. */
  const openFound = (r: PcloudItem) => {
    const rel = r.path.slice(topCloud === '/' ? 1 : topCloud.length + 1).split('/').filter(Boolean)
    setTrail([{ id: r.item_id, name: rel.join('\\') }]); setQ(''); setDq('')
  }

  const signIn = async () => {
    setBusy(true); setSignInError(null)
    try { await connectCompany(); await qc.invalidateQueries({ queryKey: ['pcloud-status'] }); qc.removeQueries({ queryKey: ['pcloud'] }); return true }
    catch (e) { setSignInError((e as Error).message); return false }
    finally { setBusy(false) }
  }
  const signInErrorText = signInError && t(`folder.err.${['popup-blocked', 'closed', 'denied', 'save-failed'].includes(signInError) ? signInError : 'other'}`)
  /** Sign in again while connected: only the key is replaced (the top folder and the search copy stay). */
  const reconnect = async () => { if (await signIn()) toast.success(t('folder.reconnected')) }
  const makeTop = async () => {
    try {
      await setTop(here ?? hereId, here || hereId ? herePath : null, hereCloud)
      toast.success(t('folder.topSet'))
      await qc.invalidateQueries({ queryKey: ['pcloud-status'] }); qc.removeQueries({ queryKey: ['pcloud'] })
      setFromRoot(false); setTrail([])
    } catch { toast.error(t('folder.err.other')) }
  }
  const unplug = async () => {
    if (!confirm(t('folder.disconnectConfirm'))) return
    try { await disconnectCompany(); await qc.invalidateQueries({ queryKey: ['pcloud-status'] }); qc.removeQueries({ queryKey: ['pcloud'] }) }
    catch { toast.error(t('folder.err.other')) }
  }

  const toggle = (f: PcloudFile, path = filePath(f.name)) => setPicked((m) => {
    const n = single && !m.has(f.id) ? new Map<number, PickedFile>() : new Map(m)
    if (n.has(f.id)) n.delete(f.id)
    else n.set(f.id, { file_id: f.id, name: f.name, path, ext: f.ext, size: f.size })
    return n
  })
  const files = [...picked.values()]
  const finish = (withFolder: boolean) => {
    onPick?.({ folder: withFolder ? { path: herePath, id: here ?? (status.data?.top_folder_id || null) } : null, files })
    onOpenChange(false)
  }

  const shown = data?.folders ?? []
  const shownFiles = sortFiles(data?.files ?? [], sort.by, sort.flip)
  const Next = ChevronRight
  const ready = connected && !expired

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('folder.pickTitle')} className="max-w-2xl"
      footer={viewOnly ? <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.close')}</Button> : ready ? <>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
        {allowFiles && <Button onClick={() => finish(false)} disabled={!files.length}>{t('folder.done')}{files.length ? ` (${files.length})` : ''}</Button>}
        <Button variant="primary" onClick={() => finish(true)} disabled={!data}>{t('folder.chooseThis')}</Button>
      </> : <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>}>
      {status.isLoading ? (
        <div className="grid h-40 place-items-center"><Loader2 className="size-5 animate-spin text-muted" /></div>
      ) : !ready ? (
        isAdmin ? (
          !pcloudConfigured ? (
            <div className="space-y-2 text-sm">
              <p>{t('folder.notSetUp')}</p>
              <ol className="list-decimal space-y-1 ps-5 text-muted">
                <li>{t('folder.step1')}</li>
                <li>{t('folder.step2')} <code dir="ltr" className="break-all rounded bg-raised px-1 font-mono text-xs">{redirectUri()}</code></li>
                <li>{t('folder.step3')}</li>
              </ol>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <FolderSearch className="size-8 text-muted" />
              <p className="max-w-sm text-sm text-muted">{t(expired ? 'folder.expiredAdmin' : 'folder.connectNote')}</p>
              {expired && errDetail && <p dir="ltr" className="font-mono text-[11px] text-muted">{errDetail}</p>}
              <Button variant="primary" onClick={signIn} disabled={busy}>{busy && <Loader2 className="animate-spin" />}{t('folder.connect')}</Button>
              {signInErrorText && <p className="text-xs text-accent-ink">{signInErrorText}</p>}
            </div>
          )
        ) : (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <FolderSearch className="size-8 text-muted" />
            <p className="max-w-sm text-sm text-muted">{t(expired ? 'folder.expired' : 'folder.askAdmin')}</p>
          </div>
        )
      ) : (
        <div className="flex flex-col gap-3">
          {/* Back: one step up, or out of the search. Always there, so it is easy to find. */}
          <div className="flex items-start gap-2.5">
          <button type="button" onClick={() => { if (q) { setQ(''); setDq('') } else setTrail(trail.slice(0, -1)) }} disabled={!q && !trail.length}
            className="press inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md bg-fg px-3.5 text-sm font-medium text-bg hover:bg-fg/85 disabled:bg-chip disabled:text-subtle [&_svg]:size-4">
            <ArrowRight className="ltr:rotate-180" />{t('folder.back')}
          </button>
          {/* Where am I */}
          <nav className="flex min-h-9 flex-1 flex-wrap items-center gap-1 text-sm" dir="ltr">
            {[{ id: -1, name: base }, ...trail].map((c, i) => (
              <span key={`${c.id}-${i}`} className="inline-flex items-center gap-1">
                {i > 0 && <Next className="size-3.5 text-subtle" />}
                <button type="button" disabled={i === trail.length} onClick={() => setTrail(trail.slice(0, i))}
                  className={cn('rounded px-1.5 py-0.5', i === trail.length ? 'font-semibold' : 'text-muted hover:bg-raised hover:text-fg')}>
                  {c.name}
                </button>
              </span>
            ))}
            {isFetching && data && <Loader2 className="ms-1 size-3.5 animate-spin text-subtle" aria-label={t('folder.updating')} />}
          </nav>
          </div>
          <div className="flex h-9 items-center gap-2 rounded-md border border-line bg-surface px-3">
            <Search className="size-4 text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('folder.searchAll')} className="h-9 flex-1 bg-transparent text-sm outline-none" />
            {q && <button type="button" aria-label={t('folder.clear')} onClick={() => { setQ(''); setDq('') }} className="text-muted hover:text-fg"><X className="size-4" /></button>}
          </div>
          {/* Type, size and date: narrow the open folder or the search */}
          <div className="-mt-1 flex flex-wrap items-center gap-1.5">
            <FilterSelect value={filters.kind} onChange={(kind) => setFilters((x) => ({ ...x, kind: kind as SearchFilters['kind'] }))}
              options={(['all', 'revit', 'cad', '3d', 'design', 'pdf', 'slides', 'sheet', 'doc', 'image', 'video', 'archive'] as const).map((k) => [k, t(`folder.kind_${k}`)])} />
            <FilterSelect value={filters.size} onChange={(size) => setFilters((x) => ({ ...x, size: size as SizeBand }))}
              options={(['all', 'small', 'mid', 'big'] as const).map((k) => [k, t(`folder.size_${k}`)])} />
            <FilterSelect value={String(filters.days)} onChange={(d) => setFilters((x) => ({ ...x, days: Number(d) as SearchFilters['days'] }))}
              options={(['0', '7', '30', '365'] as const).map((k) => [k, t(`folder.days_${k}`)])} />
            {(filtered || q) && (
              <button type="button" onClick={() => { setFilters(NO_FILTERS); setQ(''); setDq('') }} className="text-xs text-muted hover:text-fg">{t('folder.clearSearch')}</button>
            )}
          </div>
          <div className="-mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
            {allowFiles && <span className="me-auto">{t('folder.tickHint')}</span>}
            <span>{t('folder.sortBy')}</span>
            {(['name', 'size', 'date'] as const).map((by) => (
              <button key={by} type="button" onClick={() => setSort((s) => ({ by, flip: s.by === by ? !s.flip : false }))}
                className={cn('press inline-flex h-9 items-center gap-1 rounded-md px-3 md:h-7 md:px-2', sort.by === by ? 'bg-fg text-bg' : 'bg-raised hover:text-fg')}>
                {t(`folder.sort_${by}`)}
                {sort.by === by && (sort.flip ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
              </button>
            ))}
          </div>
          <div className="scrollbar-thin h-[max(220px,40dvh)] overflow-y-auto rounded-lg border md:h-[340px] border-border">
            {searching ? (
              results.isLoading ? <div className="grid h-full place-items-center"><Loader2 className="size-5 animate-spin text-muted" /></div>
              : results.error ? <p className="p-4 text-sm text-accent-ink">{t('folder.loadFailed')}</p>
              : <>
                <p className="sticky top-0 z-[1] border-b border-border/70 bg-surface/95 px-3 py-1.5 text-xs text-muted">
                  {t('folder.results', { count: found.length })}{!status.data?.indexed_at && <> · {t('folder.indexing')}</>}
                </p>
                {found.length === 0 ? <p className="p-4 text-sm text-muted">{t('folder.noMatch')}</p> : found.map((r) => r.kind === 'folder' ? (
                  <button key={`d${r.item_id}`} type="button" onClick={() => openFound(r)}
                    className="flex w-full items-center gap-2.5 border-b border-border/70 px-3 py-2 text-start text-sm last:border-0 hover:bg-raised">
                    <Folder className="size-4 shrink-0 text-muted" />
                    <span className="min-w-0 flex-1">
                      <span className="bidi block truncate">{r.name}</span>
                      <span dir="ltr" className="block truncate text-start font-mono text-[11px] text-subtle">{toWinPath(r.path, normDrive(drive) || 'P:')}</span>
                    </span>
                    <ChevronLeft className="size-4 text-subtle ltr:hidden" /><ChevronRight className="size-4 text-subtle rtl:hidden" />
                  </button>
                ) : (
                  <FileRow key={`f${r.item_id}`} file={{ id: r.item_id, name: r.name, ext: r.ext, size: r.size, modified: r.modified }}
                    sub={toWinPath(r.path.slice(0, r.path.lastIndexOf('/')) || '/', normDrive(drive) || 'P:')}
                    checked={picked.has(r.item_id)}
                    onToggle={allowFiles ? () => toggle({ id: r.item_id, name: r.name, ext: r.ext, size: r.size, modified: r.modified }, toWinPath(r.path, normDrive(drive) || 'P:')) : undefined} />
                ))}
              </>
            ) : isFetching && !data ? <div className="grid h-full place-items-center"><Loader2 className="size-5 animate-spin text-muted" /></div>
              : error ? <p className="p-4 text-sm text-accent-ink">{t(errWord === 'outside' ? 'folder.outside' : 'folder.loadFailed')}</p>
              : shown.length + shownFiles.length === 0 ? <p className="p-4 text-sm text-muted">{t(q ? 'folder.noMatch' : 'folder.empty')}</p>
              : <>
                {shown.map((f) => (
                  <button key={f.id} type="button" onClick={() => { setTrail([...trail, { id: f.id, name: f.name }]); setQ('') }}
                    className="flex w-full items-center gap-2.5 border-b border-border/70 px-3 py-2.5 text-start text-sm last:border-0 hover:bg-raised">
                    <Folder className="size-4 shrink-0 text-muted" />
                    <span className="bidi flex-1 truncate">{f.name}</span>
                    <ChevronLeft className="size-4 text-subtle ltr:hidden" /><ChevronRight className="size-4 text-subtle rtl:hidden" />
                  </button>
                ))}
                {shownFiles.map((f) => (
                  <FileRow key={`f${f.id}`} file={f} checked={picked.has(f.id)} onToggle={allowFiles && !viewOnly ? () => toggle(f) : undefined}
                    marked={!!startAt?.highlight && startAt.highlight === f.id && hereId === startAt.folderId} />
                ))}
              </>}
          </div>

          {/* The chosen files, from every folder visited */}
          {allowFiles && files.length > 0 && (
            <div className="rounded-lg bg-raised/70 p-2.5">
              <div className="mb-1.5 flex items-center gap-2 text-xs">
                <span className="font-semibold">{t('folder.filesChosen', { count: files.length })}</span>
                <span className="flex-1" />
                <button type="button" onClick={() => setPicked(new Map())} className="text-muted hover:text-fg">{t('folder.clear')}</button>
              </div>
              <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                {files.map((f) => (
                  <span key={f.file_id} title={f.path} className="inline-flex max-w-[240px] items-center gap-1.5 rounded-md bg-surface py-1 pe-1 ps-2 text-xs shadow-[0_0_0_1px_hsl(var(--line))]">
                    <FileBadge ext={f.ext} />
                    <span dir="ltr" className="truncate">{f.name}</span>
                    <button type="button" aria-label={t('folder.remove')} onClick={() => setPicked((m) => { const n = new Map(m); n.delete(f.file_id); return n })}
                      className="grid size-5 place-items-center rounded text-muted hover:bg-chip hover:text-fg"><X className="size-3" /></button>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* The folder, as it will be saved, and the admin's controls */}
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>{t('folder.willSave')}</span>
            <code dir="ltr" className="break-all rounded bg-raised px-1.5 py-0.5 font-mono text-[12px] text-fg">{herePath}</code>
            <span className="flex-1" />
            <label className="inline-flex items-center gap-1.5">{t('folder.drive')}
              <input value={drive} dir="ltr" onChange={(e) => { setDriveState(e.target.value); setDrive(e.target.value) }}
                className="h-7 w-14 rounded border border-line bg-surface px-2 text-center font-mono text-xs" />
            </label>
          </div>
          {isAdmin && (
            <div className="flex flex-wrap items-center gap-3 border-t border-border pt-2.5 text-xs text-muted">
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={fromRoot} onChange={(e) => { setFromRoot(e.target.checked); setTrail([]) }} />
                {t('folder.showAll')}
              </label>
              <button type="button" onClick={makeTop} className="inline-flex items-center gap-1 hover:text-fg"><Layers className="size-3.5" />{t('folder.makeTop')}</button>
              <span className="flex-1" />
              {pcloudConfigured && (
                <button type="button" onClick={reconnect} disabled={busy} title={t('folder.reconnectNote')} className="inline-flex items-center gap-1 hover:text-fg">
                  {busy ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}{t('folder.reconnect')}
                </button>
              )}
              <button type="button" onClick={unplug} className="inline-flex items-center gap-1 hover:text-fg"><Unplug className="size-3.5" />{t('folder.disconnect')}</button>
              {signInErrorText && <p className="w-full text-accent-ink">{signInErrorText}</p>}
              <ExportTestLine />
            </div>
          )}
        </div>
      )}
    </Dialog>
  )
}

/** Admin: one button that tells whether the company connection may export (copy files, make links). */
function ExportTestLine() {
  const { t } = useT()
  const test = useMutation({ mutationFn: testExport })
  const steps = test.data?.steps ?? []
  const word = (test.error as Error | null)?.message
  return (
    <div className="flex w-full flex-col items-start gap-1.5">
      <button type="button" onClick={() => test.mutate()} disabled={test.isPending} className="inline-flex items-center gap-1 hover:text-fg">
        {test.isPending ? <Loader2 className="size-3.5 animate-spin" /> : <Share2 className="size-3.5" />}{t('folder.exportTest')}
      </button>
      {steps.length > 0 && (
        <div className="flex w-full flex-col gap-1 rounded-lg bg-raised/70 p-2.5 text-fg">
          <b className={cn('text-[13px]', steps.some((s) => !s.ok) && 'text-accent-ink')}>{t(steps.every((s) => s.ok) ? 'folder.exportTestOk' : 'folder.exportTestBad')}</b>
          {steps.map((s) => (
            <span key={s.step} className="flex flex-wrap items-center gap-1.5">
              {s.ok ? <Check className="size-3.5 text-[#15803D]" /> : <X className="size-3.5 text-accent-ink" />}{t(`folder.exportStep_${s.step}`)}
              {s.detail && <code dir="ltr" className="font-mono text-[11px] text-muted">{s.detail}</code>}
            </span>
          ))}
          <span className="text-muted">{t('folder.exportTestWhere')} <code dir="ltr" className="font-mono text-[11px]">{test.data!.path}</code></span>
        </div>
      )}
      {/* 'bad-request' = the function on the server is still the old one. */}
      {word && <span className="text-accent-ink">{t(word === 'bad-request' ? 'folder.exportTestOld' : 'folder.err.other')} <code dir="ltr" className="font-mono text-[11px]">{word}</code></span>}
    </div>
  )
}

const ICON: Record<FileKind, typeof File> = {
  revit: Box, cad: File, '3d': Box, design: Palette, pdf: FileText, slides: Presentation, sheet: FileSpreadsheet,
  doc: FileText, image: FileImage, video: FileVideo, archive: FileArchive, other: File,
}

/** The file's type in a small badge; drawings and models are dark. */
export function FileBadge({ ext }: { ext: string }) {
  const drawing = isDrawing(fileKind(ext))
  if (!ext) return null
  return <span className={cn('shrink-0 rounded px-1.5 py-px font-mono text-[10.5px] uppercase', drawing ? 'bg-fg text-bg' : 'bg-chip text-muted')}>{ext}</span>
}

const shortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric' }) : ''

/** A file inside the folder; with onToggle it can be ticked. */
function FileRow({ file, checked, onToggle, sub, marked = false }: { file: PcloudFile; checked: boolean; onToggle?: () => void; sub?: string; marked?: boolean }) {
  const kind = fileKind(file.ext)
  const Icon = ICON[kind]
  const Row = onToggle ? 'button' : 'div'
  // The file someone came here to find: marked and scrolled into view.
  const ref = useRef<HTMLElement | null>(null)
  useEffect(() => { if (marked) ref.current?.scrollIntoView({ block: 'center' }) }, [marked])
  return (
    <Row ref={ref as never} {...(onToggle ? { type: 'button' as const, onClick: onToggle, 'aria-pressed': checked } : {})}
      className={cn('flex w-full items-center gap-2.5 border-b border-border/70 px-3 py-2 text-start text-sm last:border-0',
        onToggle && 'hover:bg-raised', checked && 'bg-raised', marked && 'bg-raised font-semibold ring-1 ring-inset ring-fg')}>
      {onToggle && (
        <span className={cn('grid size-4 shrink-0 place-items-center rounded-[4px] border',
          checked ? 'border-fg bg-fg text-bg' : 'border-line bg-surface')}>{checked && <Check className="size-3" strokeWidth={3} />}</span>
      )}
      <Icon className={cn('size-4 shrink-0', isDrawing(kind) ? 'text-fg' : 'text-subtle')} />
      {sub ? (
        <span className="min-w-0 flex-1">
          <span dir="ltr" className={cn('bidi block truncate text-start', checked ? 'text-fg' : 'text-muted')}>{file.name}</span>
          <span dir="ltr" className="block truncate text-start font-mono text-[11px] text-subtle">{sub}</span>
        </span>
      ) : <span dir="ltr" className={cn('bidi flex-1 truncate text-start', checked ? 'text-fg' : 'text-muted')}>{file.name}</span>}
      <FileBadge ext={file.ext} />
      <span dir="ltr" className="hidden w-16 shrink-0 text-end font-num text-[11.5px] text-subtle md:block">{fileSize(file.size)}</span>
      <span dir="ltr" className="hidden w-[74px] shrink-0 text-end font-num text-[11.5px] text-subtle md:block">{shortDate(file.modified)}</span>
    </Row>
  )
}

/** Files chosen for a task: what the worker needs. Copy the P: path, or download. */
export function PcloudFileList({ files, onRemove, onMarkup, className }: {
  files: (PickedFile & { id?: string })[]; onRemove?: (f: PickedFile & { id?: string }) => void
  /** Pictures get a "draw on it" button. */
  onMarkup?: (f: PickedFile) => void
  className?: string
}) {
  const { t } = useT()
  const [loading, setLoading] = useState<number | null>(null)
  const show = useShowInPcloud()
  const sorted = useMemo(() => [...files].sort((a, b) =>
    Number(isDrawing(fileKind(b.ext))) - Number(isDrawing(fileKind(a.ext))) || a.name.localeCompare(b.name, undefined, { numeric: true })), [files])
  const download = async (f: PickedFile) => {
    setLoading(f.file_id)
    try { await openFetched(async () => (await downloadLink(f.file_id)).url, true) }
    catch { toast.error(t('folder.downloadFailed')) }
    finally { setLoading(null) }
  }
  if (!files.length) return null
  return (
    <ul className={cn('overflow-hidden rounded-lg bg-surface shadow-[0_0_0_1px_hsl(var(--line))]', className)}>
      {sorted.map((f) => {
        const kind = fileKind(f.ext)
        const Icon = ICON[kind]
        return (
          // Phone: the name has the first line to itself, the buttons go under it.
          <li key={f.file_id} className="flex flex-wrap items-center gap-x-2.5 border-b border-border/70 px-3 py-2 last:border-0">
            <Icon className={cn('size-4 shrink-0', isDrawing(kind) ? 'text-fg' : 'text-subtle')} />
            <div className="min-w-0 flex-1">
              <div dir="ltr" className="line-clamp-2 break-words text-start text-sm font-medium md:line-clamp-1 md:break-all">{f.name}</div>
              <div dir="ltr" className="truncate text-start font-mono text-[11px] text-subtle" title={f.path}>{f.path}</div>
            </div>
            <FileBadge ext={f.ext} />
            <span dir="ltr" className="hidden w-14 shrink-0 text-end font-num text-[11.5px] text-subtle md:block">{fileSize(f.size)}</span>
            <div className="flex basis-full flex-wrap items-center justify-end gap-1.5 md:basis-auto md:gap-2.5 [&>button]:size-10 md:[&>button]:size-8">
            {onMarkup && isPicture(f.ext) && <MarkButton onClick={() => onMarkup(f)} className="shrink-0" />}
            <button type="button" title={t('folder.copy')} aria-label={t('folder.copy')}
              onClick={() => navigator.clipboard.writeText(f.path).then(() => toast.success(t('folder.pathCopied')))}
              className="press grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-raised hover:text-fg"><Copy className="size-3.5" /></button>
            <ShowInPcloudButton onClick={() => show.open('file', f.file_id)} busy={show.busy === f.file_id} />
            <button type="button" title={t('folder.download')} aria-label={t('folder.download')} onClick={() => download(f)} disabled={loading === f.file_id}
              className="press grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-raised hover:text-fg">
              {loading === f.file_id ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
            </button>
            {onRemove && (
              <button type="button" title={t('folder.remove')} aria-label={t('folder.remove')} onClick={() => onRemove(f)}
                className="press grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-raised hover:text-accent-ink"><X className="size-3.5" /></button>
            )}
            </div>
          </li>
        )
      })}
      {show.picker}
    </ul>
  )
}

/** "Open file location": the app's own pCloud window at the file's folder, the file marked (works without a pCloud account). */
export function useShowInPcloud() {
  const { t } = useT()
  const status = usePcloudStatus()
  const [place, setPlace] = useState<PcloudPlace | null>(null)
  const [busy, setBusy] = useState<number | null>(null)
  const open = async (kind: 'file' | 'folder', id: number) => {
    setBusy(id)
    try {
      const p = await locate(kind, id, status.data?.top_cloud_path || '/')
      if (p) setPlace(p)
      else toast.error(t('folder.notInCopy'))
    } catch { toast.error(t('folder.loadFailed')) }
    finally { setBusy(null) }
  }
  const picker = <FolderPicker open={!!place} onOpenChange={(o) => { if (!o) setPlace(null) }} startAt={place} viewOnly />
  return { open, busy, picker }
}

export function ShowInPcloudButton({ onClick, busy }: { onClick: () => void; busy?: boolean }) {
  const { t } = useT()
  return (
    <button type="button" title={t('folder.showLocation')} aria-label={t('folder.showLocation')} onClick={onClick} disabled={busy}
      className="press grid size-8 shrink-0 place-items-center rounded-md text-muted hover:bg-raised hover:text-fg">
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : <FolderOpen className="size-3.5" />}
    </button>
  )
}
