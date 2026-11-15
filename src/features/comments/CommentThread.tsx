import { CornerDownLeft, Reply, SmilePlus } from 'lucide-react'
import { useMemo, useRef, useState, type ReactNode } from 'react'
import { Avatar } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Popover } from '@/components/ui/menu'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { formatDateTime } from '@/lib/dates'
import type { Comment } from '@/lib/types'
import { findMentions, useAddComment, useComments, useToggleReaction } from './api'

const EMOJIS = ['👍', '✅', '👀', '❤️', '🎉', '🙏']

export function CommentThread({ taskId }: { taskId: string }) {
  const { data: comments = [] } = useComments(taskId)
  const [replyTo, setReplyTo] = useState<string | null>(null)
  const roots = comments.filter((c) => !c.parent_id)
  const replies = (id: string) => comments.filter((c) => c.parent_id === id)

  return (
    <div className="space-y-4">
      {roots.map((c) => (
        <div key={c.id}>
          <CommentItem c={c} taskId={taskId} onReply={() => setReplyTo(replyTo === c.id ? null : c.id)} />
          {(replies(c.id).length > 0 || replyTo === c.id) && (
            <div className="ms-9 mt-2 space-y-3 border-s border-border ps-3">
              {replies(c.id).map((r) => <CommentItem key={r.id} c={r} taskId={taskId} />)}
              {replyTo === c.id && <Composer taskId={taskId} parentId={c.id} onDone={() => setReplyTo(null)} autoFocus />}
            </div>
          )}
        </div>
      ))}
      <Composer taskId={taskId} />
    </div>
  )
}

/** Turns @username into a highlighted name. */
function Body({ text }: { text: string }) {
  const { byUsername } = usePeople()
  const parts: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(/@([a-z0-9._-]+)/gi)) {
    const p = byUsername.get(m[1].toLowerCase())
    if (!p) continue
    parts.push(text.slice(last, m.index))
    parts.push(<span key={m.index} className="rounded bg-sand px-1 font-semibold text-fg">@{p.full_name}</span>)
    last = (m.index ?? 0) + m[0].length
  }
  parts.push(text.slice(last))
  return <p className="bidi whitespace-pre-wrap text-sm" dir="auto">{parts}</p>
}

function CommentItem({ c, taskId, onReply }: { c: Comment; taskId: string; onReply?: () => void }) {
  const { t, locale } = useT()
  const me = useMe()
  const { byId } = usePeople()
  const react = useToggleReaction(taskId)
  const author = byId.get(c.author_id)
  const grouped = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const r of c.comment_reactions ?? []) m.set(r.emoji, [...(m.get(r.emoji) ?? []), r.user_id])
    return [...m.entries()]
  }, [c.comment_reactions])

  return (
    <div className="group flex gap-2.5">
      <Avatar person={author} size={26} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="text-sm font-medium">{author?.full_name ?? '—'}</span>
          <span className="text-xs text-muted">{formatDateTime(c.created_at, locale)}</span>
        </div>
        <div className="mt-1 rounded-2xl rounded-ss-[4px] bg-raised px-3.5 py-2.5"><Body text={c.body} /></div>
        <div className="mt-1 flex flex-wrap items-center gap-1">
          {grouped.map(([emoji, users]) => (
            <button key={emoji} onClick={() => react.mutate({ commentId: c.id, emoji, mine: users.includes(me.id) })}
              title={users.map((u) => byId.get(u)?.full_name).join('، ')}
              className={cn('rounded-full border px-1.5 text-xs', users.includes(me.id) ? 'border-fg bg-sand' : 'border-line')}>
              {emoji} {users.length}
            </button>
          ))}
          <Popover className="flex w-auto gap-1 p-1" trigger={
            <button className="invisible rounded p-1 text-muted hover:bg-raised group-hover:visible"><SmilePlus className="size-3.5" /></button>}>
            {EMOJIS.map((e) => (
              <button key={e} className="rounded p-1 text-lg hover:bg-raised"
                onClick={() => react.mutate({ commentId: c.id, emoji: e, mine: !!c.comment_reactions?.some((r) => r.emoji === e && r.user_id === me.id) })}>{e}</button>
            ))}
          </Popover>
          {onReply && (
            <button onClick={onReply} className="invisible flex items-center gap-1 rounded px-1 text-xs text-muted hover:bg-raised group-hover:visible">
              <Reply className="size-3.5 rtl:-scale-x-100" /> {t('task.reply')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

/** Comment box with @mention suggestions. Ctrl/⌘+Enter sends. */
function Composer({ taskId, parentId, onDone, autoFocus }: { taskId: string; parentId?: string; onDone?: () => void; autoFocus?: boolean }) {
  const { t } = useT()
  const { active, byUsername } = usePeople()
  const add = useAddComment(taskId)
  const [text, setText] = useState('')
  const [query, setQuery] = useState<string | null>(null)
  const ref = useRef<HTMLTextAreaElement>(null)

  const suggestions = query === null ? [] : active
    .filter((p) => p.username.startsWith(query.toLowerCase()) || p.full_name.toLowerCase().includes(query.toLowerCase()))
    .slice(0, 6)

  const onChange = (v: string) => {
    setText(v)
    const caret = ref.current?.selectionStart ?? v.length
    const m = v.slice(0, caret).match(/@([\p{L}\w.-]*)$/u)
    setQuery(m ? m[1] : null)
  }
  const pick = (username: string) => {
    const el = ref.current
    const caret = el?.selectionStart ?? text.length
    const before = text.slice(0, caret).replace(/@([\p{L}\w.-]*)$/u, `@${username} `)
    setText(before + text.slice(caret))
    setQuery(null)
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(before.length, before.length) })
  }
  const send = () => {
    const body = text.trim()
    if (!body) return
    add.mutate({ body, parentId, mentions: findMentions(body, byUsername) }, { onSuccess: () => { setText(''); onDone?.() } })
  }

  return (
    <div className="relative">
      <textarea
        ref={ref}
        value={text}
        autoFocus={autoFocus}
        dir="auto"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send() }
          if (e.key === 'Escape') setQuery(null)
        }}
        placeholder={t('task.writeComment')}
        className="bidi min-h-[64px] w-full rounded-xl border border-line bg-surface px-3.5 py-2.5 text-sm focus:border-fg"
      />
      {suggestions.length > 0 && (
        <div className="absolute bottom-full z-10 mb-1 w-64 rounded-md border border-border bg-surface p-1 shadow-xl">
          {suggestions.map((p) => (
            <button key={p.id} onMouseDown={(e) => { e.preventDefault(); pick(p.username) }}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-start text-sm hover:bg-raised">
              <Avatar person={p} size={20} /> <span className="flex-1 truncate">{p.full_name}</span>
              <span className="text-xs text-muted" dir="ltr">@{p.username}</span>
            </button>
          ))}
        </div>
      )}
      <div className="mt-1.5 flex justify-end">
        <Button size="sm" variant="primary" onClick={send} disabled={!text.trim() || add.isPending}>
          {t('task.send')} <CornerDownLeft className="rtl:-scale-x-100" />
        </Button>
      </div>
    </div>
  )
}
