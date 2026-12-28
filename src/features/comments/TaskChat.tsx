/**
 * The chat in every task (replaces the comment thread).
 *   - messages in time order, mine on one side; a day line between days
 *   - reply to a message: it shows as a quote, tap the quote to jump to it
 *   - @people (only people on the task; a manager can bring someone in) and #files (the task's files and pCloud files)
 *   - pictures from the phone or camera, with drawing before sending; draw on a picture in the chat to answer it
 *   - drag files from the computer onto the chat (or paste them) to send them
 *   - reactions, take back my own message; live; works on a phone
 */
import { AtSign, Camera, CornerUpLeft, FileText, Hash, ImagePlus, Loader2, Paperclip, Send, SmilePlus, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Avatar } from '@/components/ui/bits'
import { DropOverlay, uploadable, useFileDrop } from '@/components/ui/drop'
import { Popover } from '@/components/ui/menu'
import { useMe } from '@/features/auth/AuthProvider'
import { MarkupEditor, type MarkupSource } from '@/features/markup/MarkupEditor'
import { isImageFile, MarkButton } from '@/features/markup/pieces'
import { usePeople } from '@/features/people/api'
import { useAttachments, useSignedUrls } from '@/features/tasks/api'
import { useTaskPcloudFiles } from '@/features/tasks/pcloudFilesApi'
import { useDeliverables } from '@/features/tasks/workApi'
import i18n, { useT } from '@/i18n'
import { openFetched } from '@/lib/viewport'
import { cn } from '@/lib/cn'
import { TIME_ZONE } from '@/lib/dates'
import { downloadLink } from '@/lib/pcloud'
import { isManagerRole } from '@/lib/permissions'
import { FILES_BUCKET, supabase } from '@/lib/supabase'
import { assigneeIds, ownerIds, taggedIds, type Comment, type FileRef, type Profile, type Task } from '@/lib/types'
import { openImages } from '@/components/ImageViewer'
import { findMentions, useComments, useDeleteMessage, useSendMessage, useToggleReaction } from './api'

const EMOJIS = ['👍', '👎', '✅', '👀', '❤️', '🎉', '🙏', '😡']
const PAGE = 60
/** Messages closer than this from the same person sit together without repeating the name. */
const GROUP_MS = 5 * 60_000
const TOKEN = /@([a-z0-9._-]+)|#\[([^\]\n]{1,200})\]/gi

const dayKey = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(new Date(iso))
const clock = (iso: string, locale: string) =>
  new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { timeZone: TIME_ZONE, hour: 'numeric', minute: '2-digit' }).format(new Date(iso))

/** Open a tagged file: the app's own files by a short link, pCloud files by a download link. */
async function openRef(ref: FileRef) {
  try {
    if (ref.kind === 'attachment') {
      if (!ref.path) return
      const path = ref.path
      const signed = async () => {
        const { data } = await supabase.storage.from(FILES_BUCKET).createSignedUrl(path, 3600)
        if (!data?.signedUrl) throw new Error('no link')
        return data.signedUrl
      }
      if (/\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i.test(ref.name)) openImages([{ url: await signed(), name: ref.name }])
      else await openFetched(signed)
    } else {
      await openFetched(async () => (await downloadLink(Number(ref.id))).url, true)
    }
  } catch { toast.error(i18n.t('folder.downloadFailed')) }
}

/** Every file a message can tag: the task's files (chat pictures included) and its pCloud files. */
function useTaskFiles(taskId: string): FileRef[] {
  const { data: attachments = [] } = useAttachments(taskId)
  const { data: cloud = [] } = useTaskPcloudFiles(taskId)
  const { data: handed = [] } = useDeliverables(taskId)
  return useMemo(() => {
    const out: FileRef[] = [
      ...attachments.map((a) => ({ kind: 'attachment' as const, id: a.id, name: a.name, path: a.path })),
      ...cloud.map((f) => ({ kind: 'pcloud' as const, id: f.file_id, name: f.name, path: f.path })),
      ...handed.filter((d) => d.pcloud_id != null && !d.pcloud_is_folder)
        .map((d) => ({ kind: 'pcloud' as const, id: Number(d.pcloud_id), name: d.name ?? '', path: d.path ?? '' })),
    ]
    return out.filter((f, i) => f.name && out.findIndex((o) => o.kind === f.kind && String(o.id) === String(f.id)) === i)
  }, [attachments, cloud, handed])
}

export function TaskChat({ task }: { task: Task }) {
  const { t, locale } = useT()
  const me = useMe()
  const { data: messages = [] } = useComments(task.id)
  const [replyTo, setReplyTo] = useState<Comment | null>(null)
  const [flash, setFlash] = useState<string | null>(null)
  const [shown, setShown] = useState(PAGE)
  const [pending, setPending] = useState<File[]>([])
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages])
  const list = messages.slice(-shown)
  const photoPaths = useMemo(() => list.flatMap((m) => (m.deleted_at ? [] : (m.attachments ?? []).map((a) => a.path))), [list])
  const urls = useSignedUrls(photoPaths)
  const [marking, setMarking] = useState<MarkupSource | null>(null)
  const markFor = useRef<Comment | null>(null)
  // Files dragged onto the chat wait in the message box, like pictures picked from the phone.
  const { over, dropProps } = useFileDrop((files) => setPending((p) => [...p, ...files]))

  const jump = (id: string) => {
    const el = document.getElementById(`msg-${id}`)
    if (!el) { setShown(messages.length); requestAnimationFrame(() => document.getElementById(`msg-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })) }
    else el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    setFlash(id); setTimeout(() => setFlash(null), 1600)
  }

  let lastDay = ''
  return (
    <section className="relative flex flex-col gap-1" {...dropProps}>
      <DropOverlay show={over} label={t('drop.chat')} className="items-end pb-24" />
      {messages.length > shown && (
        <button type="button" onClick={() => setShown((n) => n + PAGE)} className="mx-auto mb-2 rounded-full bg-raised px-3 py-1 text-xs text-muted hover:text-fg">
          {t('chat.earlier', { count: messages.length - shown })}
        </button>
      )}
      {!messages.length && <p className="py-6 text-center text-sm text-muted">{t('chat.empty')}</p>}
      {list.map((m, i) => {
        const day = dayKey(m.created_at)
        const newDay = day !== lastDay
        lastDay = day
        const prev = list[i - 1]
        const grouped = !newDay && prev && prev.author_id === m.author_id && !prev.deleted_at
          && Date.parse(m.created_at) - Date.parse(prev.created_at) < GROUP_MS
        return (
          <div key={m.id}>
            {newDay && <DayLine iso={m.created_at} />}
            <Message m={m} task={task} mine={m.author_id === me.id} grouped={!!grouped} flash={flash === m.id}
              parent={m.parent_id ? byId.get(m.parent_id) : undefined} urls={urls.data ?? {}} locale={locale}
              onReply={() => setReplyTo(m)} onJump={jump}
              onDraw={(a, url) => { markFor.current = m; setMarking({ image: url, name: a.name }) }} />
          </div>
        )
      })}
      {/* Phone: the message box stays in reach while the messages scroll. */}
      <div className="sticky bottom-0 z-10 -mx-1 bg-surface px-1 pb-2 pt-1 md:static md:mx-0 md:p-0">
      <Composer task={task} replyTo={replyTo} onCancelReply={() => setReplyTo(null)} pending={pending} setPending={setPending}
        onSent={() => setReplyTo(null)} />
      </div>
      {/* Drawing on a picture in the chat: the marked copy goes into the message box as an answer to it. */}
      <MarkupEditor source={marking} onClose={() => setMarking(null)}
        onSave={(f) => { setPending((p) => [...p, f]); if (markFor.current) setReplyTo(markFor.current) }} />
    </section>
  )
}

function DayLine({ iso }: { iso: string }) {
  const { t, locale } = useT()
  const today = dayKey(new Date().toISOString())
  const yesterday = dayKey(new Date(Date.now() - 864e5).toISOString())
  const d = dayKey(iso)
  const label = d === today ? t('chat.today') : d === yesterday ? t('chat.yesterday')
    : new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { timeZone: TIME_ZONE, weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(iso))
  return (
    <div className="my-3 flex items-center gap-3 text-[11px] text-muted">
      <span className="h-px flex-1 bg-border" /><span>{label}</span><span className="h-px flex-1 bg-border" />
    </div>
  )
}

/** Text with @people as names and #[file] as chips that open the file. */
function Body({ text, refs, mine }: { text: string; refs: FileRef[]; mine: boolean }) {
  const { byUsername } = usePeople()
  const parts: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(TOKEN)) {
    const at = m.index ?? 0
    if (m[1]) {
      const p = byUsername.get(m[1].toLowerCase())
      if (!p) continue
      parts.push(text.slice(last, at))
      parts.push(<span key={at} className={cn('rounded px-1 font-semibold', mine ? 'bg-bg/15' : 'bg-sand text-fg')}>@{p.full_name}</span>)
    } else {
      const ref = refs.find((r) => r.name === m[2])
      parts.push(text.slice(last, at))
      parts.push(ref ? (
        <button key={at} type="button" onClick={() => openRef(ref)} title={ref.path ?? ref.name}
          className={cn('mx-0.5 inline-flex max-w-full items-center gap-1 rounded-md px-1.5 align-baseline text-[13px] font-medium underline-offset-2 hover:underline',
            mine ? 'bg-bg/15' : 'bg-surface shadow-[0_0_0_1px_hsl(var(--line))]')}>
          <FileText className="size-3.5 shrink-0" /><span dir="ltr" className="truncate">{ref.name}</span>
        </button>
      ) : <span key={at}>#{m[2]}</span>)
    }
    last = at + m[0].length
  }
  parts.push(text.slice(last))
  return <p className="bidi whitespace-pre-wrap break-words text-sm leading-6" dir="auto">{parts}</p>
}

function Message({ m, task, mine, grouped, flash, parent, urls, locale, onReply, onJump, onDraw }: {
  m: Comment; task: Task; mine: boolean; grouped: boolean; flash: boolean; parent?: Comment; urls: Record<string, string>; locale: string
  onReply: () => void; onJump: (id: string) => void; onDraw: (a: { name: string }, url: string) => void
}) {
  const { t } = useT()
  const me = useMe()
  const { byId } = usePeople()
  const react = useToggleReaction(task.id)
  const remove = useDeleteMessage(task.id)
  const author = byId.get(m.author_id)
  const reactions = useMemo(() => {
    const g = new Map<string, string[]>()
    for (const r of m.comment_reactions ?? []) g.set(r.emoji, [...(g.get(r.emoji) ?? []), r.user_id])
    return [...g.entries()]
  }, [m.comment_reactions])
  const pics = m.deleted_at ? [] : (m.attachments ?? []).filter(isImageFile)
  const others = m.deleted_at ? [] : (m.attachments ?? []).filter((a) => !isImageFile(a))

  return (
    <div id={`msg-${m.id}`} className={cn('group flex gap-2 rounded-xl transition-colors', mine && 'flex-row-reverse', grouped ? 'mt-0.5' : 'mt-3', flash && 'bg-info-soft')}>
      <div className="w-9 shrink-0">{!mine && !grouped && <Avatar person={author} size={28} />}</div>
      <div className={cn('flex min-w-0 max-w-[85%] flex-col md:max-w-[72%]', mine ? 'items-end' : 'items-start')}>
        {!mine && !grouped && <span className="mb-0.5 px-1 text-xs font-medium text-muted">{author?.full_name ?? '—'}</span>}
        <div className={cn('min-w-0 max-w-full overflow-hidden rounded-2xl px-3 py-2',
          mine ? 'rounded-se-[4px] bg-fg text-bg' : 'rounded-ss-[4px] bg-raised', m.deleted_at && 'bg-transparent text-muted shadow-[0_0_0_1px_hsl(var(--line))]')}>
          {parent && !m.deleted_at && (
            <button type="button" onClick={() => onJump(parent.id)}
              className={cn('mb-1.5 flex w-full min-w-0 flex-col rounded-lg border-s-[3px] px-2 py-1 text-start text-xs',
                mine ? 'border-bg/60 bg-bg/10' : 'border-fg/40 bg-surface')}>
              <span className="font-semibold">{byId.get(parent.author_id)?.full_name ?? '—'}</span>
              <span className="bidi truncate opacity-80" dir="auto">
                {parent.deleted_at ? t('chat.deleted') : parent.body.replace(TOKEN, (_s, u: string, f: string) => (u ? `@${u}` : f)) || t('chat.picture')}
              </span>
            </button>
          )}
          {pics.length > 0 && (
            <div className={cn('mb-1 grid gap-1', pics.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
              {pics.map((a) => (
                <span key={a.id} className="relative block">
                  <a href={urls[a.path]} onClick={(e) => { e.preventDefault(); openImages(pics.filter((p) => urls[p.path]).map((p) => ({ url: urls[p.path], name: p.name })), pics.filter((p) => urls[p.path]).findIndex((p) => p.id === a.id)) }}
                    className="block cursor-zoom-in overflow-hidden rounded-lg bg-surface">
                    {urls[a.path] ? <img src={urls[a.path]} alt={a.name} loading="lazy" className="max-h-72 w-full object-cover" />
                      : <span className="block h-40 w-56 animate-pulse bg-surface" />}
                  </a>
                  {urls[a.path] && (
                    <MarkButton onClick={() => onDraw(a, urls[a.path])}
                      className="absolute end-1 top-1 bg-black/60 text-white opacity-0 hover:bg-black/75 hover:text-white group-hover:opacity-100 [@media(hover:none)]:opacity-100" />
                  )}
                </span>
              ))}
            </div>
          )}
          {others.map((a) => (
            <button key={a.id} type="button" onClick={() => openRef({ kind: 'attachment', id: a.id, name: a.name, path: a.path })}
              className="mb-1 flex items-center gap-1.5 text-sm underline-offset-2 hover:underline"><FileText className="size-4" /><span dir="ltr">{a.name}</span></button>
          ))}
          {m.deleted_at ? <p className="text-sm italic">{t('chat.deleted')}</p>
            : m.body && <Body text={m.body} refs={m.file_refs ?? []} mine={mine} />}
        </div>
        <div className={cn('mt-0.5 flex flex-wrap items-center gap-1 px-1', mine && 'flex-row-reverse')}>
          <span className="font-num text-[10.5px] text-subtle">{clock(m.created_at, locale)}</span>
          {reactions.map(([emoji, users]) => (
            <button key={emoji} type="button" onClick={() => react.mutate({ commentId: m.id, emoji, mine: users.includes(me.id) })}
              title={users.map((u) => byId.get(u)?.full_name).join('، ')}
              className={cn('rounded-full border px-1.5 text-xs [@media(pointer:coarse)]:min-h-8 [@media(pointer:coarse)]:px-2.5', users.includes(me.id) ? 'border-fg bg-sand' : 'border-line bg-surface')}>
              {emoji} {users.length}
            </button>
          ))}
          {!m.deleted_at && (
            <span className="flex items-center opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
              <Popover className="flex w-auto max-w-[calc(100vw-16px)] flex-wrap gap-1 p-1" trigger={
                <button type="button" aria-label={t('chat.react')} className="tap rounded p-1 text-muted hover:bg-raised hover:text-fg"><SmilePlus className="size-3.5" /></button>}>
                {EMOJIS.map((e) => (
                  <button key={e} type="button" className="rounded p-1 text-lg hover:bg-raised"
                    onClick={() => react.mutate({ commentId: m.id, emoji: e, mine: !!m.comment_reactions?.some((r) => r.emoji === e && r.user_id === me.id) })}>{e}</button>
                ))}
              </Popover>
              <button type="button" onClick={onReply} aria-label={t('task.reply')} title={t('task.reply')}
                className="tap rounded p-1 text-muted hover:bg-raised hover:text-fg"><CornerUpLeft className="size-3.5 rtl:-scale-x-100" /></button>
              {mine && (
                <button type="button" onClick={() => { if (confirm(t('chat.deleteConfirm'))) remove.mutate(m.id) }} aria-label={t('chat.delete')} title={t('chat.delete')}
                  className="tap rounded p-1 text-muted hover:bg-raised hover:text-accent-ink"><Trash2 className="size-3.5" /></button>
              )}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

/** Who can be @mentioned: people on the task; a manager may also bring in anyone (marked "will be added"). */
function useMentionable(task: Task) {
  const me = useMe()
  const { active } = usePeople()
  return useMemo(() => {
    const on = new Set([...assigneeIds(task), ...ownerIds(task), ...taggedIds(task), task.created_by, task.given_by, task.reviewer_id].filter(Boolean) as string[])
    const isOn = (p: Profile) => on.has(p.id) || p.role === 'admin' || p.role === 'top_manager' || p.role === 'manager'
    const people = active.filter((p) => p.id !== me.id)
    return isManagerRole(me)
      ? people.map((p) => ({ p, outside: !isOn(p) })).sort((a, b) => Number(a.outside) - Number(b.outside))
      : people.filter(isOn).map((p) => ({ p, outside: false }))
  }, [task, active, me])
}

function Composer({ task, replyTo, onCancelReply, pending, setPending, onSent }: {
  task: Task; replyTo: Comment | null; onCancelReply: () => void
  pending: File[]; setPending: (f: File[] | ((old: File[]) => File[])) => void; onSent: () => void
}) {
  const { t } = useT()
  const { byId, byUsername } = usePeople()
  const send = useSendMessage(task.id)
  const files = useTaskFiles(task.id)
  const mentionable = useMentionable(task)
  const [text, setText] = useState('')
  const [refs, setRefs] = useState<FileRef[]>([])
  const [query, setQuery] = useState<{ kind: '@' | '#'; q: string } | null>(null)
  const [active, setActive] = useState(0)
  const [editing, setEditing] = useState<{ i: number; source: MarkupSource } | null>(null)
  const ref = useRef<HTMLTextAreaElement>(null)
  const pick = useRef<HTMLInputElement>(null)
  const pickFile = useRef<HTMLInputElement>(null)
  const cam = useRef<HTMLInputElement>(null)
  const isPic = (f: File) => f.type.startsWith('image/')
  const previews = useMemo(() => pending.map((f) => (isPic(f) ? URL.createObjectURL(f) : '')), [pending])
  useEffect(() => () => previews.forEach((u) => u && URL.revokeObjectURL(u)), [previews])
  useEffect(() => { if (replyTo) ref.current?.focus() }, [replyTo])

  // Grow with the text, up to a few lines.
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`
  }, [text])

  const q = query?.q.toLowerCase() ?? ''
  const suggestions: { key: string; label: string; sub?: string; outside?: boolean; person?: Profile; file?: FileRef }[] = !query ? []
    : query.kind === '@'
      ? mentionable.filter(({ p }) => p.username.startsWith(q) || p.full_name.toLowerCase().includes(q)).slice(0, 7)
        .map(({ p, outside }) => ({ key: p.id, label: p.full_name, sub: `@${p.username}`, outside, person: p }))
      : files.filter((f) => f.name.toLowerCase().includes(q) || (f.path ?? '').toLowerCase().includes(q)).slice(0, 8)
        .map((f) => ({ key: `${f.kind}-${f.id}`, label: f.name, sub: f.kind === 'pcloud' ? 'pCloud' : t('chat.taskFile'), file: f }))

  const onChange = (v: string) => {
    setText(v)
    const caret = ref.current?.selectionStart ?? v.length
    const before = v.slice(0, caret)
    const m = before.match(/(^|\s)([@#])([^\s@#]*)$/u)
    setQuery(m ? { kind: m[2] as '@' | '#', q: m[3] } : null)
    setActive(0)
  }
  const insert = (token: string) => {
    const el = ref.current
    const caret = el?.selectionStart ?? text.length
    const before = text.slice(0, caret).replace(/([@#])([^\s@#]*)$/u, token + ' ')
    setText(before + text.slice(caret))
    setQuery(null)
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(before.length, before.length) })
  }
  const choose = (s: (typeof suggestions)[number]) => {
    if (s.person) insert(`@${s.person.username}`)
    else if (s.file) { insert(`#[${s.file.name}]`); setRefs((r) => (r.some((x) => x.kind === s.file!.kind && String(x.id) === String(s.file!.id)) ? r : [...r, s.file!])) }
  }
  const startToken = (c: '@' | '#') => {
    const el = ref.current
    const caret = el?.selectionStart ?? text.length
    const pad = caret > 0 && !/\s/.test(text[caret - 1]) ? ' ' : ''
    const v = text.slice(0, caret) + pad + c + text.slice(caret)
    setText(v); setQuery({ kind: c, q: '' }); setActive(0)
    requestAnimationFrame(() => { el?.focus(); const at = caret + pad.length + 1; el?.setSelectionRange(at, at) })
  }

  const canSend = (text.trim().length > 0 || pending.length > 0) && !send.isPending
  const submit = () => {
    if (!canSend) return
    const body = text.trim()
    const used = refs.filter((r) => body.includes(`#[${r.name}]`))
    send.mutate({ body, replyTo: replyTo?.id ?? null, mentions: findMentions(body, byUsername), refs: used, images: pending }, {
      onSuccess: () => { setText(''); setRefs([]); setPending([]); onSent() },
    })
  }
  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches
  const addFiles = (list: FileList | null) => { const f = uploadable([...(list ?? [])]); if (f.length) setPending((p) => [...p, ...f]) }

  return (
    <div className="sticky bottom-0 z-[1] -mx-1 mt-3 bg-surface/95 px-1 pb-1 pt-2 backdrop-blur">
      {replyTo && (
        <div className="mb-1.5 flex items-center gap-2 rounded-lg border-s-[3px] border-fg/50 bg-raised px-2.5 py-1.5 text-xs">
          <CornerUpLeft className="size-3.5 shrink-0 text-muted rtl:-scale-x-100" />
          <span className="min-w-0 flex-1">
            <b className="font-semibold">{t('chat.replyingTo', { name: byId.get(replyTo.author_id)?.full_name ?? '—' })}</b>{' '}
            <span className="bidi truncate text-muted" dir="auto">{replyTo.body.replace(TOKEN, (_s, u: string, f: string) => (u ? `@${u}` : f)).slice(0, 80) || t('chat.picture')}</span>
          </span>
          <button type="button" onClick={onCancelReply} aria-label={t('common.cancel')} className="rounded p-0.5 text-muted hover:text-fg"><X className="size-3.5" /></button>
        </div>
      )}
      {pending.length > 0 && (
        <div className="mb-1.5 flex flex-wrap gap-2">
          {pending.map((f, i) => isPic(f) ? (
            <span key={`${f.name}-${i}`} className="relative h-16 w-20 overflow-hidden rounded-md border border-border bg-raised">
              <img src={previews[i]} alt={f.name} className="size-full object-cover" />
              <MarkButton onClick={() => setEditing({ i, source: { image: f, name: f.name } })} className="absolute bottom-0.5 start-0.5 size-6 bg-black/60 text-white hover:bg-black/75 hover:text-white" />
              <button type="button" aria-label={t('markup.remove')} onClick={() => setPending((p) => p.filter((_, j) => j !== i))}
                className="absolute end-0.5 top-0.5 grid size-5 place-items-center rounded bg-black/65 text-white"><X className="size-3" /></button>
            </span>
          ) : (
            <span key={`${f.name}-${i}`} className="flex h-16 max-w-56 items-center gap-2 rounded-md border border-border bg-raised pe-1.5 ps-2.5 text-xs">
              <FileText className="size-5 shrink-0 text-muted" />
              <span className="flex min-w-0 flex-col">
                <span dir="ltr" className="truncate font-medium" title={f.name}>{f.name}</span>
                <span className="font-num text-muted">{f.size > 1e6 ? `${(f.size / 1e6).toFixed(1)} MB` : `${Math.ceil(f.size / 1e3)} KB`}</span>
              </span>
              <button type="button" aria-label={t('markup.remove')} onClick={() => setPending((p) => p.filter((_, j) => j !== i))}
                className="grid size-6 shrink-0 place-items-center rounded text-muted hover:bg-surface hover:text-fg"><X className="size-3.5" /></button>
            </span>
          ))}
        </div>
      )}
      {/* Phone: the text has the whole width, the buttons sit under it. */}
      <div className="relative flex flex-wrap items-end gap-1 rounded-2xl border border-line bg-surface px-1.5 py-1 focus-within:border-fg">
        <div className="flex shrink-0 items-center">
          <button type="button" onClick={() => pick.current?.click()} aria-label={t('chat.addPicture')} title={t('chat.addPicture')}
            className="press grid size-9 place-items-center rounded-full text-muted hover:bg-raised hover:text-fg"><ImagePlus className="size-[18px]" /></button>
          <button type="button" onClick={() => pickFile.current?.click()} aria-label={t('chat.addFile')} title={t('chat.addFile')}
            className="press grid size-9 place-items-center rounded-full text-muted hover:bg-raised hover:text-fg"><Paperclip className="size-[18px]" /></button>
          <button type="button" onClick={() => cam.current?.click()} aria-label={t('chat.camera')} title={t('chat.camera')}
            className="press grid size-9 place-items-center rounded-full text-muted hover:bg-raised hover:text-fg md:hidden"><Camera className="size-[18px]" /></button>
          <button type="button" onClick={() => startToken('#')} aria-label={t('chat.tagFile')} title={t('chat.tagFile')}
            className="press grid size-9 place-items-center rounded-full text-muted hover:bg-raised hover:text-fg"><Hash className="size-[18px]" /></button>
          <button type="button" onClick={() => startToken('@')} aria-label={t('chat.mention')} title={t('chat.mention')}
            className="press hidden size-9 place-items-center rounded-full text-muted hover:bg-raised hover:text-fg md:grid"><AtSign className="size-[18px]" /></button>
        </div>
        <textarea ref={ref} value={text} rows={1} dir="auto" placeholder={t('chat.placeholder')}
          onChange={(e) => onChange(e.target.value)}
          onPaste={(e) => { const all = [...e.clipboardData.files]; if (all.length) { e.preventDefault(); const got = uploadable(all); if (got.length) setPending((p) => [...p, ...got]) } }}
          onKeyDown={(e) => {
            if (suggestions.length) {
              if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => (a + 1) % suggestions.length); return }
              if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => (a - 1 + suggestions.length) % suggestions.length); return }
              if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(suggestions[active]); return }
              if (e.key === 'Escape') { setQuery(null); return }
            }
            // A computer: Enter sends, Shift+Enter starts a new line. A phone: Enter is a new line; the button sends.
            if (e.key === 'Enter' && !e.shiftKey && !coarse) { e.preventDefault(); submit() }
          }}
          className="bidi order-first max-h-[180px] min-h-[36px] basis-full resize-none bg-transparent px-1.5 py-2 text-sm outline-none md:order-none md:flex-1 md:basis-0" />
        <button type="button" onClick={submit} disabled={!canSend} aria-label={t('task.send')} title={t('task.send')}
          className="press ms-auto grid size-10 shrink-0 place-items-center rounded-full bg-fg text-bg disabled:opacity-30 md:ms-0 md:size-9">
          {send.isPending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4 rtl:-scale-x-100" />}
        </button>
        {suggestions.length > 0 && (
          <div className="absolute bottom-full start-0 z-10 mb-1 max-h-72 w-[min(100%,320px)] overflow-y-auto rounded-lg border border-border bg-surface p-1 shadow-xl">
            {suggestions.map((s, i) => (
              <button key={s.key} type="button" onMouseDown={(e) => { e.preventDefault(); choose(s) }} onMouseEnter={() => setActive(i)}
                className={cn('flex w-full items-center gap-2 rounded px-2 py-1.5 text-start text-sm', i === active && 'bg-raised')}>
                {s.person ? <Avatar person={s.person} size={22} /> : <FileText className="size-4 shrink-0 text-muted" />}
                <span dir="auto" className="min-w-0 flex-1 truncate">{s.label}</span>
                {s.outside ? <span className="shrink-0 rounded bg-chip px-1.5 text-[10.5px] text-muted">{t('chat.willAdd')}</span>
                  : s.sub && <span dir="ltr" className="shrink-0 text-xs text-muted">{s.sub}</span>}
              </button>
            ))}
          </div>
        )}
        {query && !suggestions.length && (
          <div className="absolute bottom-full start-0 z-10 mb-1 rounded-lg border border-border bg-surface px-3 py-2 text-xs text-muted shadow-xl">
            {t(query.kind === '#' ? 'chat.noFiles' : 'chat.noPeople')}
          </div>
        )}
      </div>
      <input ref={pick} type="file" accept="image/*" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
      <input ref={pickFile} type="file" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
      <input ref={cam} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
      <MarkupEditor source={editing?.source ?? null} onClose={() => setEditing(null)}
        onSave={(f) => { const i = editing?.i; if (i !== undefined) setPending((p) => p.map((x, j) => (j === i ? f : x))) }} />
    </div>
  )
}
