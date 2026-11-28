import { Camera, Check, Paperclip, Plus, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Input } from '@/components/ui/input'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { errorKey } from '@/lib/supabase'
import type { ChecklistItem } from '@/lib/types'
import { uploadFile, useChecklist, useChecklistMutations, useSignedUrls } from './api'

/** canEdit: change or delete any step (giver, top level). canAdd: add your own steps (anyone working on it). */
export function Checklist({ taskId, canEdit, canWork, canAdd = canEdit }: { taskId: string; canEdit: boolean; canWork: boolean; canAdd?: boolean }) {
  const { t } = useT()
  const { data: items = [] } = useChecklist(taskId)
  const { add, update, remove } = useChecklistMutations(taskId)
  const [text, setText] = useState('')
  const [needsProof, setNeedsProof] = useState(false)
  const [required, setRequired] = useState(true)
  const proofs = useSignedUrls(items.map((i) => i.proof_path).filter(Boolean) as string[])
  const done = items.filter((i) => i.done).length

  const submit = () => {
    if (!text.trim()) return
    add.mutate({ text: text.trim(), required, needs_proof: needsProof, position: items.length })
    setText('')
  }

  return (
    <section>
      <h3 className="mb-2.5 flex items-center gap-3 text-sm font-semibold">
        {t('task.checklist')}
        {items.length > 0 && <span className="text-xs font-normal text-muted">{done}/{items.length}</span>}
      </h3>
      {items.length > 0 && (
        <div className="mb-3 h-1.5 overflow-hidden rounded-full bg-chip">
          <div className="h-full rounded-full bg-fg transition-all" style={{ width: `${(done / items.length) * 100}%` }} />
        </div>
      )}
      <ul className="flex flex-col gap-1.5">
        {items.map((item) => (
          <Item key={item.id} item={item} taskId={taskId} canEdit={canEdit} canWork={canWork}
            proofUrl={item.proof_path ? proofs.data?.[item.proof_path] : undefined}
            onToggle={() => update.mutate({ id: item.id, done: !item.done })}
            onProof={(path) => update.mutate({ id: item.id, proof_path: path })}
            onDelete={() => remove.mutate(item.id)} />
        ))}
      </ul>
      {canAdd && (
        <div className="mt-2 space-y-1.5">
          <div className="flex gap-2">
            <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={t('task.addItem')}
              onKeyDown={(e) => e.key === 'Enter' && submit()} className="h-8 bidi" />
            <button onClick={submit} className="rounded-md border border-border px-2 hover:bg-raised"><Plus className="size-4" /></button>
          </div>
          <div className="flex gap-4 text-xs text-muted">
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} className="accent-[hsl(var(--gold))]" />{t('common.required')}</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={needsProof} onChange={(e) => setNeedsProof(e.target.checked)} className="accent-[hsl(var(--gold))]" />{t('task.needsProof')}</label>
          </div>
        </div>
      )}
    </section>
  )
}

function Item({ item, taskId, canEdit, canWork, proofUrl, onToggle, onProof, onDelete }: {
  item: ChecklistItem; taskId: string; canEdit: boolean; canWork: boolean; proofUrl?: string
  onToggle: () => void; onProof: (path: string) => void; onDelete: () => void
}) {
  const { t } = useT()
  const file = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)

  const pickProof = async (f: File | undefined) => {
    if (!f) return
    setBusy(true)
    try { onProof(await uploadFile(taskId, f)) } catch (e) { toast.error(t(errorKey(e))) } finally { setBusy(false) }
  }

  return (
    <li className="group flex items-center gap-3 rounded-lg border border-border px-3 py-2.5 hover:bg-raised/60">
      <button disabled={!canWork} onClick={onToggle} aria-label={item.text}
        className={cn('press flex size-[22px] shrink-0 items-center justify-center rounded-full border-[1.8px]', item.done ? 'border-fg bg-fg text-bg' : 'border-subtle')}>
        {item.done && <Check className="size-3" />}
      </button>
      <span className={cn('bidi flex-1 text-sm', item.done && 'text-muted line-through')}>
        {item.text}
        {item.required ? <span className="ms-2 text-xs font-semibold text-accent-ink">{t('common.required')}</span> : <span className="ms-2 text-xs text-muted">{t('common.optional')}</span>}
      </span>
      {item.needs_proof && (proofUrl ? (
        <a href={proofUrl} target="_blank" rel="noreferrer" title={t('task.proofAttached')}>
          <img src={proofUrl} alt="" className="size-9 rounded-md object-cover ring-1 ring-border" onError={(e) => (e.currentTarget.style.display = 'none')} />
        </a>
      ) : canWork && (
        <>
          <input ref={file} type="file" accept="image/*,application/pdf" capture="environment" hidden onChange={(e) => pickProof(e.target.files?.[0])} />
          <button disabled={busy} onClick={() => file.current?.click()}
            className="press flex h-8 items-center gap-1.5 rounded-md border border-dashed border-accent px-3 text-xs font-semibold text-accent-ink hover:bg-accent-soft">
            {busy ? <Paperclip className="size-3 animate-pulse" /> : <Camera className="size-3" />} {t('task.attachProof')}
          </button>
        </>
      ))}
      {canEdit && (
        <button onClick={onDelete} className="invisible rounded p-1 text-muted hover:text-danger group-hover:visible"><Trash2 className="size-3.5" /></button>
      )}
    </li>
  )
}
