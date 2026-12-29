import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import { toast } from 'sonner'
import { useMe } from '@/features/auth/AuthProvider'
import i18n from '@/i18n'
import { supabase } from '@/lib/supabase'
import { drop, hold, moveToDrafts, put, recover, type Unsent, type UnsentRow } from './unsent'

const save = async (rows: UnsentRow[], edit: boolean) => {
  if (edit) {
    for (const { id, ...row } of rows) {
      const { error } = await supabase.from('task_drafts').update({ ...row, title: row.title.slice(0, 500) }).eq('id', id)
      if (error) throw error
    }
    return
  }
  const base = Date.now() / 1000
  const { error } = await supabase.from('task_drafts')
    .upsert(rows.map((r, i) => ({ position: base + i / 1000, ...r, title: r.title.slice(0, 500) })), { onConflict: 'id', ignoreDuplicates: true })
  if (error) throw error
}

const said = (qc: QueryClient, key: string, files: boolean) => {
  void qc.invalidateQueries({ queryKey: ['drafts'] })
  toast(i18n.t(key), {
    id: 'unsent', duration: 8000, description: files ? i18n.t('drafts.filesNotKept') : undefined,
    action: { label: i18n.t('drafts.title'), onClick: () => { window.location.hash = '#/drafts' } },
  })
}

/**
 * Keeps what is written in a form until it is given. `rows` is the draft(s) it would become, empty while
 * there is nothing worth keeping. Leaving the page moves it to the drafts by itself; a form that can be
 * closed calls keep() (or discard(), when the person pressed Cancel).
 */
export function useUnsent({ rows, files = false, edit = null, sending, paused = false }: {
  rows: Omit<UnsentRow, 'id'>[]; files?: boolean
  /** The draft that is open in the form: it is changed instead of a new one added. */
  edit?: string | null
  /** The task is on its way: no longer a draft. */
  sending: boolean
  /** ...but waiting for a signal: closing the page now would lose it. */
  paused?: boolean
}) {
  const me = useMe()
  const qc = useQueryClient()
  const form = useRef(crypto.randomUUID() as string)
  const ids = useRef<string[]>([])
  const work: Unsent | null = rows.length ? { rows: rows.map((r, i) => ({ ...r, id: edit ?? (ids.current[i] ??= crypto.randomUUID()) })) as UnsentRow[], files, ...(edit ? { edit: true } : {}) } : null
  const stored = work && (!sending || paused) ? JSON.stringify(work) : ''
  const now = useRef({ work, sending })
  now.current = { work, sending }

  useEffect(() => {
    if (stored) put(me.id, form.current, JSON.parse(stored) as Unsent)
    else drop(me.id, form.current)
  }, [stored, me.id])
  const writing = !!stored
  useEffect(() => (writing ? hold(form.current) : undefined), [writing])

  const end = (toDrafts: boolean) => {
    const { work, sending } = now.current
    const id = form.current
    now.current = { work: null, sending: false }
    form.current = crypto.randomUUID()
    ids.current = []
    if (!work || sending || !toDrafts) { drop(me.id, id); return }
    void moveToDrafts(me.id, id, work, save).then((ok) => said(qc, !ok ? 'drafts.autoLater' : work.edit ? 'drafts.changed' : 'drafts.autoSaved', work.files))
  }
  const last = useRef(end)
  last.current = end
  useEffect(() => () => last.current(true), [])

  return { keep: () => end(true), discard: () => end(false) }
}

/** Once per open app: what a closed page left behind goes to the drafts, also when the signal returns. */
export function useRecoverUnsent() {
  const me = useMe()
  const qc = useQueryClient()
  useEffect(() => {
    const run = () => void recover(me.id, save).then((r) => { if (r.moved) said(qc, 'drafts.recovered', r.files) })
    run()
    window.addEventListener('online', run)
    return () => window.removeEventListener('online', run)
  }, [me.id, qc])
}
