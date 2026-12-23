/**
 * Live updates: when anyone changes a task, tag, project or request, every open
 * screen refreshes within a second. Changes come through Supabase Realtime
 * (row-level security still applies). A changed task is re-read on its own, not
 * the whole list. After a lost connection, and when the app comes back to the
 * front (main.tsx), screens re-check.
 */
import type { QueryClient } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'
import { toast } from 'sonner'
import i18n from '@/i18n'
import { refreshTask } from '@/features/tasks/api'
import { markChatRead, refreshUnreadChat } from '@/features/comments/unread'
import { formatDue } from '@/lib/dates'
import { changedTask, LIVE_TABLES, queriesFor } from './liveMap'

interface LiveNote { kind: string; task_id: string | null; detail: string | null }

/** The task open in the side panel right now, if any. */
const openTaskId = () => new URLSearchParams(location.hash.split('?')[1] ?? '').get('task')

/**
 * A window in the corner for a new chat message ("Sara wrote in: Facade" and the start of the message)
 * or a mention, with a button that opens the task's chat. Not shown for the task already open on screen:
 * that one is read at once.
 */
const CHANGES = ['due_changed', 'priority_changed', 'team_added', 'part', 'handed_in']

/** "Sara moved the deadline" and the like: a window in the corner with a button to the task. */
function showChange(n: LiveNote) {
  const [who = '', title = '', value = ''] = (n.detail ?? '').split('|')
  const lang = i18n.language === 'en' ? 'en' : 'ar'
  const text = {
    due_changed: i18n.t('notice.dueChanged', { name: who, task: title }),
    priority_changed: i18n.t('notice.priorityChanged', { name: who, task: title }),
    team_added: i18n.t('notice.teamAdded', { who: value, task: title }),
    part: i18n.t('notice.part', { name: who, task: title }),
    handed_in: i18n.t('notice.handedIn', { name: who, task: title }),
  }[n.kind] ?? title
  const description = n.kind === 'due_changed' && value ? formatDue(value, lang)
    : n.kind === 'priority_changed' ? i18n.t(`priority.${value}`)
    : n.kind === 'part' ? value : undefined
  toast(text, {
    description, duration: 12_000,
    action: n.task_id ? {
      label: i18n.t('chat.open'),
      onClick: () => {
        const [path] = location.hash.replace(/^#/, '').split('?')
        location.hash = `${path || '/'}?task=${n.task_id}`
      },
    } : undefined,
  })
}

export function showNote(n: LiveNote, qc?: QueryClient) {
  if (CHANGES.includes(n.kind)) { showChange(n); if (qc && n.task_id) void refreshTask(qc, n.task_id); return }
  if (n.kind !== 'mentioned' && n.kind !== 'chat') return
  if (n.task_id && n.task_id === openTaskId()) {
    if (qc) void markChatRead(qc, n.task_id)
    return
  }
  const [who = '', title = '', text = ''] = (n.detail ?? '').split('|')
  toast(i18n.t(n.kind === 'chat' ? 'chat.wroteIn' : 'chat.mentionedYou', { name: who, task: title }), {
    description: n.kind === 'chat' ? text : undefined,
    duration: n.kind === 'chat' ? 12_000 : 10_000,
    action: n.task_id ? {
      label: i18n.t('chat.open'),
      onClick: () => {
        const [path] = location.hash.replace(/^#/, '').split('?')
        location.hash = `${path || '/'}?task=${n.task_id}`
      },
    } : undefined,
  })
}

/** More changed tasks than this at once (closing a project): re-read the lists instead. */
const MANY = 15

export function startLive(qc: QueryClient) {
  const pending = new Set<string>()
  const tasks = new Set<string>()
  let timer: number | undefined
  // Many rows often change at once (closing a project): refresh once, shortly after.
  const flush = () => {
    if (tasks.size > MANY) pending.add('tasks')
    if (pending.has('tasks')) { pending.add('task') } else tasks.forEach((id) => void refreshTask(qc, id))
    for (const key of pending) qc.invalidateQueries({ queryKey: [key] })
    pending.clear()
    tasks.clear()
  }
  const changed = (table: string, change: { new?: Record<string, unknown>; old?: Record<string, unknown> }) => {
    queriesFor(table).forEach((k) => pending.add(k))
    const id = changedTask(table, change)
    if (id) tasks.add(id)
    else if (id === null) pending.add('tasks')
    window.clearTimeout(timer)
    timer = window.setTimeout(flush, 300)
  }

  let channel = supabase.channel('cvi-live')
  for (const table of LIVE_TABLES) {
    channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, (p) => changed(table, p))
  }
  // My own notifications (row-level security sends only mine): a mention pops up in the open app too.
  channel = channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' },
    (p) => {
      const n = p.new as LiveNote
      showNote(n, qc)
      // The red numbers on tasks count it at once.
      if (n.kind === 'chat' || n.kind === 'mentioned') refreshUnreadChat(qc)
    })
  // After a dropped connection, changes made meanwhile were missed: re-read what is on screen.
  let wasLive = false
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      if (wasLive) qc.invalidateQueries()
      wasLive = true
    }
  })

  // supabase-js passes the signed-in token to Realtime by itself. Never call supabase from
  // inside onAuthStateChange: it can lock sign-in and leave the app loading forever.
  return () => { void supabase.removeChannel(channel); window.clearTimeout(timer) }
}
