import { Copy, Eye, EyeOff, KeyRound, ListPlus, Search, UserPlus } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Avatar, Tag } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input, Select, Textarea } from '@/components/ui/input'
import { Menu, MenuItem } from '@/components/ui/menu'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { makePassword } from '@/lib/supabase'
import { ROLES, type Profile, type Role } from '@/lib/types'
import { parseStaffList, useCreateAccounts, usePasswords, usePeople, useSetPassword, useUpdateProfile, type NewPerson } from './api'

type Result = { name: string; username?: string; password?: string; error?: string }

export function PeoplePage() {
  const { t, pick } = useT()
  const { profiles, departments, deptById } = usePeople()
  const { data: passwords = [] } = usePasswords(true)
  const update = useUpdateProfile()
  const setPw = useSetPassword()
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [importing, setImporting] = useState(false)
  const [results, setResults] = useState<Result[] | null>(null)
  const [shown, setShown] = useState<Set<string>>(new Set())
  const pwByUser = useMemo(() => new Map(passwords.map((p) => [p.username, p.password])), [passwords])

  const list = profiles.filter((p) => {
    const s = q.trim().toLowerCase()
    return !s || p.full_name.toLowerCase().includes(s) || p.username.includes(s)
  })

  const resetPassword = (p: Profile) => {
    const password = makePassword()
    setPw.mutate({ id: p.id, password }, { onSuccess: () => { setShown((s) => new Set(s).add(p.username)); toast.success(`${p.full_name}: ${password}`) } })
  }

  return (
    <div className="mx-auto max-w-5xl px-3 py-6 sm:px-6">
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <h1 className="flex-1 text-xl font-semibold">{t('people.title')}</h1>
        <Button onClick={() => setImporting(true)}><ListPlus /> {t('people.import')}</Button>
        <Button variant="primary" onClick={() => setAdding(true)}><UserPlus /> {t('people.add')}</Button>
      </div>
      <div className="mb-3 flex items-center gap-2 rounded-md border border-border bg-surface px-3">
        <Search className="size-4 text-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('common.search')} className="h-9 flex-1 bg-transparent text-sm outline-none" />
      </div>

      <div className="overflow-x-auto rounded-lg border border-border bg-surface">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="border-b border-border text-xs text-muted">
            <tr>
              <th className="px-4 py-2 text-start font-medium">{t('people.fullName')}</th>
              <th className="px-2 text-start font-medium">{t('people.role')}</th>
              <th className="px-2 text-start font-medium">{t('people.department')}</th>
              <th className="px-2 text-start font-medium">{t('people.phone')}</th>
              <th className="px-2 text-start font-medium">{t('people.password')}</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {list.map((p) => {
              const pw = pwByUser.get(p.username)
              const visible = shown.has(p.username)
              return (
                <tr key={p.id} className={cn('border-b border-border/60 last:border-0', !p.active && 'opacity-50')}>
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-2.5">
                      <Avatar person={p} size={28} />
                      <div>
                        <div className="font-medium">{p.full_name} {!p.active && <Tag>{t('people.removed')}</Tag>}</div>
                        <div className="text-xs text-muted" dir="ltr">@{p.username}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-2">
                    <select value={p.role} onChange={(e) => update.mutate({ id: p.id, role: e.target.value as Role })}
                      className="h-8 rounded border border-transparent bg-transparent px-1 hover:border-border">
                      {ROLES.map((r) => <option key={r} value={r}>{t(`role.${r}`)}</option>)}
                    </select>
                  </td>
                  <td className="px-2">
                    <select value={p.department_id ?? ''} onChange={(e) => update.mutate({ id: p.id, department_id: e.target.value || null })}
                      className="h-8 max-w-[170px] rounded border border-transparent bg-transparent px-1 hover:border-border">
                      <option value="">{t('people.noDepartment')}</option>
                      {departments.map((d) => <option key={d.id} value={d.id}>{pick(d)}</option>)}
                    </select>
                  </td>
                  <td className="px-2">
                    <input defaultValue={p.phone ?? ''} dir="ltr" key={p.phone ?? ''}
                      onBlur={(e) => e.target.value !== (p.phone ?? '') && update.mutate({ id: p.id, phone: e.target.value || null })}
                      className="h-8 w-36 rounded border border-transparent bg-transparent px-1 hover:border-border" />
                  </td>
                  <td className="px-2">
                    {pw ? (
                      <span className="inline-flex items-center gap-1">
                        <code className="font-mono text-xs" dir="ltr">{visible ? pw : '••••••••'}</code>
                        <button className="rounded p-1 text-muted hover:text-fg" onClick={() => setShown((s) => { const n = new Set(s); n.has(p.username) ? n.delete(p.username) : n.add(p.username); return n })}>
                          {visible ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                        </button>
                      </span>
                    ) : <span className="text-xs text-muted">—</span>}
                  </td>
                  <td className="px-2">
                    <Menu trigger={<Button variant="ghost" size="icon"><KeyRound /></Button>}>
                      <MenuItem onSelect={() => resetPassword(p)}><KeyRound /> {t('people.resetPassword')}</MenuItem>
                      {p.active
                        ? <MenuItem danger onSelect={() => confirm(t('people.confirmDeactivate', { name: p.full_name })) && update.mutate({ id: p.id, active: false })}>{t('people.deactivate')}</MenuItem>
                        : <MenuItem onSelect={() => update.mutate({ id: p.id, active: true })}>{t('people.activate')}</MenuItem>}
                    </Menu>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <AddPersonDialog open={adding} onOpenChange={setAdding} onDone={setResults} />
      <ImportDialog open={importing} onOpenChange={setImporting} onDone={setResults} departments={departments} deptName={(id) => pick(deptById.get(id))} />
      <ResultsDialog results={results} onClose={() => setResults(null)} />
    </div>
  )
}

function AddPersonDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: (r: Result[]) => void }) {
  const { t, pick } = useT()
  const { departments } = usePeople()
  const create = useCreateAccounts()
  const [p, setP] = useState<NewPerson>({ username: '', full_name: '', role: 'member', department_id: null, phone: null })
  const submit = () => create.mutate([p], {
    onSuccess: (r) => { onOpenChange(false); onDone(r); setP({ username: '', full_name: '', role: 'member', department_id: null, phone: null }) },
  })
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('people.add')}
      footer={<>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
        <Button variant="primary" onClick={submit} disabled={!p.username || !p.full_name || create.isPending}>{t('common.create')}</Button>
      </>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('people.fullName')} className="col-span-2"><Input autoFocus dir="auto" value={p.full_name} onChange={(e) => setP({ ...p, full_name: e.target.value })} /></Field>
        <Field label={t('people.username')}><Input dir="ltr" value={p.username} onChange={(e) => setP({ ...p, username: e.target.value })} placeholder="karrar.ali" /></Field>
        <Field label={t('people.phone')}><Input dir="ltr" value={p.phone ?? ''} onChange={(e) => setP({ ...p, phone: e.target.value || null })} /></Field>
        <Field label={t('people.role')}>
          <Select value={p.role} onChange={(e) => setP({ ...p, role: e.target.value as Role })}>
            {ROLES.map((r) => <option key={r} value={r}>{t(`role.${r}`)}</option>)}
          </Select>
        </Field>
        <Field label={t('people.department')}>
          <Select value={p.department_id ?? ''} onChange={(e) => setP({ ...p, department_id: e.target.value || null })}>
            <option value="">{t('people.noDepartment')}</option>
            {departments.map((d) => <option key={d.id} value={d.id}>{pick(d)}</option>)}
          </Select>
        </Field>
      </div>
    </Dialog>
  )
}

function ImportDialog({ open, onOpenChange, onDone, departments, deptName }: {
  open: boolean; onOpenChange: (o: boolean) => void; onDone: (r: Result[]) => void
  departments: ReturnType<typeof usePeople>['departments']; deptName: (id: string) => string
}) {
  const { t } = useT()
  const create = useCreateAccounts()
  const [text, setText] = useState('')
  const parsed = useMemo(() => parseStaffList(text, departments), [text, departments])
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t('people.import')} className="max-w-2xl"
      footer={<>
        <Button variant="ghost" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
        <Button variant="primary" disabled={!parsed.length || create.isPending}
          onClick={() => create.mutate(parsed, { onSuccess: (r) => { onOpenChange(false); setText(''); onDone(r) } })}>
          {t('common.create')} ({parsed.length})
        </Button>
      </>}>
      <p className="mb-2 text-sm text-muted">{t('people.importHint')}</p>
      <Textarea value={text} onChange={(e) => setText(e.target.value)} dir="auto" rows={7} placeholder={t('people.importExample')} className="font-mono text-xs" />
      {parsed.length > 0 && (
        <ul className="mt-3 max-h-48 space-y-1 overflow-y-auto text-sm">
          {parsed.map((p) => (
            <li key={p.username} className="flex gap-3">
              <span className="w-28 font-mono text-xs text-muted" dir="ltr">@{p.username}</span>
              <span className="flex-1">{p.full_name}</span>
              <span className="text-xs text-muted">{t(`role.${p.role}`)}{p.department_id && ` · ${deptName(p.department_id)}`}</span>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  )
}

function ResultsDialog({ results, onClose }: { results: Result[] | null; onClose: () => void }) {
  const { t } = useT()
  if (!results) return null
  const ok = results.filter((r) => r.password)
  const text = ok.map((r) => `${r.name}\t${r.username}\t${r.password}`).join('\n')
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t('people.passwordsTitle')}
      footer={<>
        <Button onClick={() => { navigator.clipboard.writeText(text); toast.success(t('task.linkCopied')) }}><Copy /> {t('people.copyAll')}</Button>
        <Button variant="primary" onClick={onClose}>{t('common.close')}</Button>
      </>}>
      <p className="mb-3 text-sm text-muted">{t('people.created', { n: ok.length })}. {t('people.passwordsHint')}</p>
      <table className="w-full text-sm">
        <tbody>
          {ok.map((r) => (
            <tr key={r.username} className="border-b border-border/60">
              <td className="py-1.5">{r.name}</td>
              <td className="font-mono text-xs" dir="ltr">{r.username}</td>
              <td className="font-mono text-xs" dir="ltr">{r.password}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {results.filter((r) => r.error).map((r) => (
        <p key={r.name} className="mt-2 text-sm text-danger">{t('people.failedFor', { name: r.name, error: r.error })}</p>
      ))}
    </Dialog>
  )
}
