import { Flag, FolderOpen, Loader2, Mic, Plus, Square, UserRound, X } from 'lucide-react'
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Avatar } from '@/components/ui/bits'
import { Menu, MenuItem } from '@/components/ui/menu'
import { useMe } from '@/features/auth/AuthProvider'
import { usePeople } from '@/features/people/api'
import { useProjects } from '@/features/projects/api'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { addWorkdays, formatDue, toDueAt, todayISO } from '@/lib/dates'
import { canAssignOthers, canBeDoer } from '@/lib/permissions'
import { PRIORITIES, type Priority } from '@/lib/types'
import { useCreateTask, type NewTask } from './api'
import { DuePicker } from './DuePicker'
import { NewTaskDialog } from './NewTaskDialog'
import { norm, parseQuickAdd, type QuickTask } from './parseQuickAdd'
import { usePeopleGroups } from '@/features/people/teams'
import { PeoplePicker, ProjectSearchPicker } from './pickers'
import { findProjects, sortProjects } from '@/features/projects/projectOrder'
import { useTaskPanel } from './TaskPanel'

/** What was chosen with the buttons; it wins over what was typed. */
interface Picks { people?: string[]; project?: string | null; dueAt?: string | null; priority?: Priority }

/**
 * The task a parsed line becomes. For the one-line bar the buttons win over the typed
 * words (they were touched last); for pasted lines each line's own words win and the
 * buttons fill the gaps.
 */
export function toTask(p: QuickTask, picks: Picks, meId: string, today: string, typedFirst = false) {
  const typedPeople = p.assignees.length ? p.assignees.map((a) => a.id) : undefined
  const pickedPeople = picks.people?.length ? picks.people : undefined
  const people = (typedFirst ? typedPeople ?? pickedPeople : pickedPeople ?? typedPeople) ?? [meId]
  const forMeOnly = people.length === 1 && people[0] === meId
  const typedDue = p.due ? toDueAt(p.due, p.time ?? undefined) : null
  const chosen = typedFirst ? typedDue ?? picks.dueAt : picks.dueAt !== undefined ? picks.dueAt : typedDue
  const typedProject = p.project?.id
  // Work for someone else needs a deadline: suggest two working days.
  const suggested = !chosen && !forMeOnly
  const task: NewTask = {
    title: p.title,
    project_id: (typedFirst ? typedProject ?? picks.project : picks.project !== undefined ? picks.project : typedProject) ?? null,
    priority: (typedFirst ? p.priority ?? picks.priority : picks.priority ?? p.priority) ?? 'medium',
    due_at: chosen ?? (suggested ? toDueAt(addWorkdays(today, 2)) : null),
    assignees: people,
    // A to-do for myself needs no approval; work for someone else does.
    approval_required: !forMeOnly, reviewer_id: forMeOnly ? null : meId,
  }
  return { task, suggested }
}

type Speech = { start: () => void; stop: () => void; lang: string; interimResults: boolean; continuous: boolean
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null
  onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null }
const SpeechCtor = (): (new () => Speech) | undefined => {
  const w = window as unknown as { SpeechRecognition?: new () => Speech; webkitSpeechRecognition?: new () => Speech }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition
}

/**
 * Give a task in one line, three ways: type it ("render lobby @karrar بكرة الساعة 4 !عاجل"),
 * tap the big buttons under the bar, or press the mic and say it in Iraqi Arabic.
 * Pasting several lines adds several tasks.
 */
export const QuickAdd = forwardRef<HTMLInputElement>(function QuickAdd(_, ref) {
  const { t, locale } = useT()
  const me = useMe()
  const { active, byId } = usePeople()
  const { data: projects = [] } = useProjects()
  const create = useCreateTask()
  const panel = useTaskPanel()
  const input = useRef<HTMLInputElement>(null)
  useImperativeHandle(ref, () => input.current as HTMLInputElement)

  const [text, setText] = useState('')
  const [picks, setPicks] = useState<Picks>({})
  const [spoken, setSpoken] = useState(false)
  const [listening, setListening] = useState(false)
  const [batch, setBatch] = useState<string[] | null>(null)
  const [full, setFull] = useState(false)
  const [caret, setCaret] = useState(0)
  const [hi, setHi] = useState(0)
  const rec = useRef<Speech | null>(null)
  const today = todayISO()

  const assignOthers = canAssignOthers(me)
  const groups = usePeopleGroups()
  // My team (or, for the top manager, the managers) come first in the @ list.
  const people = useMemo(() => groups(assignOthers ? active.filter((p) => p.id === me.id || canBeDoer(p)) : active.filter((p) => p.id === me.id)).flatMap((g) => g.people),
    [active, assignOthers, me.id, groups])
  const usable = useMemo(() => projects.filter((p) => !p.archived_at), [projects])
  const parse = (s: string, sp = spoken) => parseQuickAdd(s, people, usable, today, { spoken: sp })
  const parsed = useMemo(() => parse(text), [text, people, usable, spoken]) // eslint-disable-line react-hooks/exhaustive-deps
  const { task, suggested } = toTask(parsed, picks, me.id, today)

  // What the buttons show: the typed words first, then the button choices.
  const shownPeople = task.assignees ?? []
  const shownProject = task.project_id ?? ''

  // @ or # just typed: offer the matching people or projects.
  const frag = text.slice(0, caret).match(/(?:^|\s)([@#])([^\s@#]*)$/)
  const options = useMemo(() => {
    if (!frag) return []
    const q = norm(frag[2])
    if (frag[1] === '@') return people.filter((p) => !q || norm(p.full_name).includes(q) || p.username.includes(q)).slice(0, 6)
      .map((p) => ({ id: p.id, label: p.full_name, kind: '@' as const }))
    return findProjects(sortProjects(usable, 'asc'), frag[2]).slice(0, 6)
      .map((p) => ({ id: p.id, label: p.name, code: p.code, kind: '#' as const }))
  }, [frag?.[1], frag?.[2], people, usable]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setHi(0), [options.length])

  const choose = (o: (typeof options)[number]) => {
    if (!frag) return
    const start = caret - frag[0].length + (frag[0].startsWith(' ') ? 1 : 0)
    const next = (text.slice(0, start) + text.slice(caret)).replace(/\s+/g, ' ')
    setText(next)
    if (o.kind === '@') setPicks((p) => ({ ...p, people: [...new Set([...(p.people ?? shownPeople.filter((id) => id !== me.id)), o.id])] }))
    else setPicks((p) => ({ ...p, project: o.id }))
    setCaret(start)
    requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(start, start) })
  }

  const reset = () => { setText(''); setPicks({}); setSpoken(false); setBatch(null) }

  const submit = () => {
    if (!parsed.title) { toast(t('quick.noTitle')); input.current?.focus(); return }
    create.mutate(task, {
      onSuccess: (made) => {
        reset()
        toast.success(t('task.created'), { action: { label: t('common.open'), onClick: () => panel.open(made.id) } })
      },
    })
  }

  const batchTasks = useMemo(() => (batch ?? []).map((line) => toTask(parse(line, false), picks, me.id, today, true).task).filter((x) => x.title),
    [batch, picks]) // eslint-disable-line react-hooks/exhaustive-deps
  const submitBatch = async () => {
    for (const x of batchTasks) await create.mutateAsync(x)
    toast.success(t('quick.batchAdded', { count: batchTasks.length }))
    reset()
  }

  // The mic: the browser turns speech into text, and the line is read as spoken words.
  const canSpeak = typeof window !== 'undefined' && !!SpeechCtor()
  const listen = () => {
    if (listening) { rec.current?.stop(); return }
    const Ctor = SpeechCtor()
    if (!Ctor) return
    const r = new Ctor()
    r.lang = locale === 'ar' ? 'ar-IQ' : 'en-US'
    r.interimResults = true
    r.continuous = false
    const before = text.trim()
    r.onresult = (e) => {
      const said = Array.from(e.results).map((x) => x[0].transcript).join(' ')
      setText(before ? `${before} ${said}` : said)
      setSpoken(true)
    }
    r.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast.error(t('quick.micBlocked'))
      else if (e.error === 'no-speech') toast(t('quick.noSpeech'))
    }
    r.onend = () => setListening(false)
    rec.current = r
    setListening(true)
    r.start()
  }
  useEffect(() => () => rec.current?.stop(), [])

  const pill = 'press inline-flex h-11 items-center gap-2 rounded-full border px-4 text-[15px] transition-colors'
  const idle = 'border-line bg-surface text-muted hover:border-fg/40 hover:text-fg'
  const set = 'border-fg bg-fg text-bg'
  const prio = task.priority ?? 'medium'

  return (
    <section className="flex flex-col gap-3">
      <div className="relative">
        <div className={cn('card flex min-h-[60px] items-center gap-2 rounded-2xl py-2 pe-2 ps-3 sm:gap-2.5 sm:ps-2.5', listening && 'ring-2 ring-accent')}>
          <button type="button" onClick={() => setFull(true)} title={t('task.new')} aria-label={t('task.new')}
            className="press hidden size-11 shrink-0 items-center justify-center rounded-xl bg-sand hover:bg-line sm:flex"><Plus className="size-5" /></button>
          <label className="min-w-0 flex-1">
            <span className="sr-only">{t('quick.label')}</span>
            <input ref={input} value={text} dir={text ? 'auto' : undefined}
              onChange={(e) => { setText(e.target.value); setCaret(e.target.selectionStart ?? e.target.value.length); if (!e.target.value) setSpoken(false) }}
              onSelect={(e) => setCaret((e.target as HTMLInputElement).selectionStart ?? 0)}
              onPaste={(e) => {
                const lines = e.clipboardData.getData('text').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
                if (lines.length > 1) { e.preventDefault(); setBatch(lines) }
              }}
              onKeyDown={(e) => {
                if (options.length) {
                  if (e.key === 'ArrowDown') { e.preventDefault(); setHi((hi + 1) % options.length); return }
                  if (e.key === 'ArrowUp') { e.preventDefault(); setHi((hi - 1 + options.length) % options.length); return }
                  if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(options[hi]); return }
                }
                if (e.key === 'Enter') submit()
                if (e.key === 'Escape') (e.target as HTMLInputElement).blur()
              }}
              placeholder={t('quick.placeholder2')}
              className="bidi w-full bg-transparent text-[17px] outline-none" />
          </label>
          {canSpeak && (
            <button type="button" onClick={listen} title={listening ? t('quick.stop') : t('quick.mic')} aria-label={listening ? t('quick.stop') : t('quick.mic')}
              className={cn('press relative flex size-11 shrink-0 items-center justify-center rounded-full',
                listening ? 'bg-accent text-white' : 'bg-sand text-fg hover:bg-line')}>
              {listening && <span className="absolute inset-0 animate-ping rounded-full bg-accent/40" />}
              {listening ? <Square className="relative size-4 fill-current" /> : <Mic className="size-5" />}
            </button>
          )}
          <button onClick={submit} disabled={create.isPending}
            className="press flex h-11 shrink-0 items-center gap-2 rounded-xl bg-fg px-3.5 text-[15px] font-semibold sm:px-5 text-bg hover:bg-fg/85 disabled:opacity-40">
            {create.isPending && <Loader2 className="size-4 animate-spin" />}
            {t('common.add')}
          </button>
        </div>

        {/* @ / # suggestions */}
        {options.length > 0 && (
          <div className="absolute inset-x-14 top-full z-30 mt-1 overflow-hidden rounded-xl border border-border bg-surface p-1 shadow-pop">
            {options.map((o, i) => (
              <button key={o.id} type="button" onMouseDown={(e) => { e.preventDefault(); choose(o) }} onMouseEnter={() => setHi(i)}
                className={cn('flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-start text-[15px]', i === hi && 'bg-raised')}>
                {o.kind === '@' ? <Avatar person={byId.get(o.id)} size={26} /> : <FolderOpen className="size-5 text-muted" />}
                <span className="bidi min-w-0 flex-1 truncate">{o.label}</span>
                {'code' in o && o.code && <span dir="ltr" className="font-num text-xs text-muted">{o.code}</span>}
              </button>
            ))}
          </div>
        )}
      </div>

      {listening && (
        <div className="flex items-center gap-2.5 rounded-xl bg-accent-soft px-4 py-2.5 text-[15px] text-accent-ink">
          <span className="size-2.5 shrink-0 animate-pulse rounded-full bg-accent" />{t('quick.listening')}
        </div>
      )}

      {/* The big buttons: no symbols to remember. */}
      <div className="flex flex-wrap items-center gap-2">
        {assignOthers && (
          <PeoplePicker value={shownPeople.filter((id) => id !== me.id || shownPeople.length > 1)}
            onChange={(ids) => setPicks((p) => ({ ...p, people: ids.length ? ids : [me.id] }))}>
            <span className={cn(pill, shownPeople.some((id) => id !== me.id) ? set : idle)}>
              <UserRound className="size-[18px]" />
              {shownPeople.some((id) => id !== me.id)
                ? shownPeople.map((id) => byId.get(id)?.full_name.split(' ')[0]).join('، ')
                : t('quick.who')}
            </span>
          </PeoplePicker>
        )}
        <ProjectSearchPicker value={shownProject} projects={usable} placeholder={t('quick.projectPick')}
          onChange={(id) => setPicks((p) => ({ ...p, project: id || null }))}
          icon={<FolderOpen className="size-[18px] shrink-0" />}
          className={cn(pill, shownProject ? set : idle)} />
        <div className="w-[230px]">
          <DuePicker value={task.due_at ?? null} onChange={(v) => setPicks((p) => ({ ...p, dueAt: v }))} />
        </div>
        <Menu align="start" trigger={
          <button type="button" className={cn(pill, prio === 'urgent' ? 'border-accent bg-accent-soft text-accent-ink' : prio === 'medium' ? idle : set)}>
            <Flag className="size-[18px]" />{t(`priority.${prio}`)}
          </button>}>
          {PRIORITIES.map((p) => (
            <MenuItem key={p} active={p === prio} onSelect={() => setPicks((x) => ({ ...x, priority: p }))}>
              <Flag className={cn(p === 'urgent' && 'text-accent')} />{t(`priority.${p}`)}
            </MenuItem>
          ))}
        </Menu>
        {(text || Object.keys(picks).length > 0) && (
          <button type="button" onClick={reset} aria-label={t('common.cancel')} title={t('common.cancel')}
            className="press grid size-9 place-items-center rounded-full text-muted hover:bg-raised hover:text-fg"><X className="size-4" /></button>
        )}
      </div>
      {suggested && task.due_at && <p className="px-1 text-xs text-muted">{t('quick.suggested')}</p>}
      {!text && !listening && <p className="px-1 text-xs text-muted" dir="auto">{t('quick.typeHint')}</p>}

      {/* Several lines pasted: several tasks. */}
      {batch && (
        <div className="card flex flex-col gap-2 rounded-2xl p-3">
          <div className="text-sm font-semibold">{t('quick.batch', { count: batchTasks.length })}</div>
          <ul className="flex flex-col gap-1.5">
            {batchTasks.map((x, i) => (
              <li key={i} className="flex items-center gap-2 rounded-lg bg-raised px-3 py-2 text-sm">
                <span className="bidi min-w-0 flex-1 truncate">{x.title}</span>
                {x.assignees?.filter((id) => id !== me.id).map((id) => <Avatar key={id} person={byId.get(id)} size={22} />)}
                {x.due_at && <span className="font-num text-xs text-muted">{formatDue(x.due_at, locale)}</span>}
                {x.priority === 'urgent' && <Flag className="size-3.5 text-accent" />}
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <button onClick={submitBatch} disabled={create.isPending || !batchTasks.length}
              className="press flex h-10 items-center gap-2 rounded-xl bg-fg px-4 text-sm font-semibold text-bg disabled:opacity-40">
              {create.isPending && <Loader2 className="size-4 animate-spin" />}{t('quick.addAll', { count: batchTasks.length })}
            </button>
            <button onClick={() => setBatch(null)} className="press h-10 rounded-xl px-4 text-sm text-muted hover:bg-raised">{t('common.cancel')}</button>
          </div>
        </div>
      )}
      <NewTaskDialog open={full} onOpenChange={setFull} />
    </section>
  )
})
