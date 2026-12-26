import { Camera, Copy, Eye, EyeOff, KeyRound, ListPlus, Pencil, Search, Shuffle, UserPlus } from 'lucide-react'
import { LabelsAdmin, TeamChips } from './LabelsAdmin'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Avatar, InfoTip, Tag } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input, Select, Textarea } from '@/components/ui/input'
import { Menu, MenuItem } from '@/components/ui/menu'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { makePassword } from '@/lib/supabase'
import { ROLES, type Profile, type Role } from '@/lib/types'
import { useNarrow } from '@/lib/viewport'
import { parseStaffList, useCreateAccounts, usePasswords, usePeople, useSetPassword, useUpdateProfile, type NewPerson } from './api'
import { pickImage, useSetAvatar } from './avatar'
import { PersonDialog } from './PersonDialog'

type Result = { name: string; username?: string; password?: string; error?: string }

export function PeoplePage() {
  const { t } = useT()
  const { profiles, departments } = usePeople()
  const { data: passwords = [] } = usePasswords(true)
  const update = useUpdateProfile()
  const setAvatar = useSetAvatar()
  const setPw = useSetPassword()
  const narrow = useNarrow()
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

  const [pwFor, setPwFor] = useState<Profile | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const editPerson = profiles.find((p) => p.id === editing)
  const savePassword = (p: Profile, password: string) =>
    setPw.mutate({ id: p.id, password }, { onSuccess: () => { setPwFor(null); setShown((s) => new Set(s).add(p.username)); toast.success(`${p.full_name}: ${password}`) } })

  const actions = (p: Profile) => (
    <Menu trigger={<Button variant="ghost" size="icon" aria-label={p.full_name}><KeyRound /></Button>}>
      <MenuItem onSelect={() => setEditing(p.id)}><Pencil /> {t('profile.edit')}</MenuItem>
      <MenuItem onSelect={() => setPwFor(p)}><KeyRound /> {t('people.resetPassword')}</MenuItem>
      {p.active
        ? <MenuItem danger onSelect={() => confirm(t('people.confirmDeactivate', { name: p.full_name })) && update.mutate({ id: p.id, active: false })}>{t('people.deactivate')}</MenuItem>
        : <MenuItem onSelect={() => update.mutate({ id: p.id, active: true })}>{t('people.activate')}</MenuItem>}
    </Menu>
  )
  const roleSelect = (p: Profile, className: string) => (
    <select value={p.role} aria-label={t('people.role')} onChange={(e) => update.mutate({ id: p.id, role: e.target.value as Role })} className={className}>
      {ROLES.map((r) => <option key={r} value={r}>{t(`role.${r}`)}</option>)}
    </select>
  )
  const showPassword = (p: Profile) => setShown((s) => { const n = new Set(s); n.has(p.username) ? n.delete(p.username) : n.add(p.username); return n })

  return (
    <div className="mx-auto max-w-[1400px] px-3 py-6 sm:px-8">
      <div className="mb-[18px] flex flex-wrap items-center gap-2">
        <h1 className="flex-1 text-[22px] font-semibold">{t('people.title')} <span className="font-num text-base font-medium text-muted">{profiles.filter((p) => p.active).length}</span></h1>
        <Button onClick={() => setImporting(true)}><ListPlus /> {t('people.import')}</Button>
        <Button variant="primary" onClick={() => setAdding(true)}><UserPlus /> {t('people.add')}</Button>
      </div>
      <div className="mb-4 flex h-10 max-w-sm items-center gap-2.5 rounded-md border border-line bg-surface px-3">
        <Search className="size-4 text-muted" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('common.search')} className="h-9 flex-1 bg-transparent text-sm outline-none" />
      </div>

      {/* Phone: a card per person; the phone number and picture are changed in the person's own window (tap the name). */}
      {narrow ? (
        <ul className="overflow-hidden rounded-xl border border-border">
          {list.map((p) => {
            const pw = pwByUser.get(p.username)
            return (
              <li key={p.id} className={cn('flex flex-col gap-2 border-b border-border/60 p-3 last:border-0', !p.active && 'opacity-50')}>
                <div className="flex items-center gap-2.5">
                  <button type="button" onClick={() => setEditing(p.id)} className="flex min-w-0 flex-1 items-center gap-2.5 text-start">
                    <Avatar person={p} size={40} />
                    <span className="min-w-0">
                      <span className="bidi block truncate text-sm font-medium">{p.full_name} {!p.active && <Tag>{t('people.removed')}</Tag>}</span>
                      <span dir="ltr" className="block truncate text-start font-num text-[11px] text-muted">{p.username}</span>
                    </span>
                  </button>
                  {actions(p)}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {roleSelect(p, 'h-10 rounded-md border border-line bg-surface px-2')}
                  <TeamChips person={p} />
                  {pw && (
                    <button type="button" onClick={() => showPassword(p)} className="ms-auto inline-flex h-10 items-center gap-1.5 px-2 text-muted">
                      <code dir="ltr" className="font-mono text-xs">{shown.has(p.username) ? pw : '••••••'}</code>{shown.has(p.username) ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      ) : (
      <div className="scrollbar-thin overflow-x-auto rounded-xl border border-border">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="border-b border-border bg-raised text-xs text-muted">
            <tr>
              <th className="px-4 py-2.5 text-start font-medium">{t('people.fullName')}</th>
              <th className="px-2 text-start font-medium">{t('people.role')}</th>
              <th className="px-2 text-start font-medium">{t('people.team')}</th>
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
                <tr key={p.id} className={cn('h-12 border-b border-border/60 last:border-0 hover:bg-raised', !p.active && 'opacity-50')}>
                  <td className="px-4 py-2">
                    <div className="flex items-center gap-2.5">
                      {/* The admin can set anyone's picture. */}
                      <button title={t('avatar.change')} onClick={() => pickImage((file) => setAvatar.mutate({ userId: p.id, file, old: p.avatar_path }))}
                        className="group relative shrink-0 rounded-full">
                        <Avatar person={p} size={40} />
                        <span className="absolute inset-0 hidden items-center justify-center rounded-full bg-black/45 text-white group-hover:flex"><Camera className="size-3.5" /></span>
                      </button>
                      <button className="text-start hover:underline" onClick={() => setEditing(p.id)} title={t('profile.edit')}>
                        <div className="font-medium">{p.full_name} {!p.active && <Tag>{t('people.removed')}</Tag>}</div>
                        <div className="text-start font-num text-[11px] text-muted" dir="ltr">{p.username}</div>
                      </button>
                    </div>
                  </td>
                  <td className="px-2">
                    {roleSelect(p, 'h-8 rounded border border-transparent bg-transparent px-1 hover:border-border')}
                  </td>
                  <td className="px-2">
                    <TeamChips person={p} />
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
                        <button className="tap rounded p-1 text-muted hover:text-fg" onClick={() => showPassword(p)}>
                          {visible ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                        </button>
                      </span>
                    ) : <span className="text-xs text-muted">—</span>}
                  </td>
                  <td className="px-2">
                    {actions(p)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      )}

      <LabelsAdmin people={profiles} />

      <AddPersonDialog open={adding} onOpenChange={setAdding} onDone={setResults} />
      <ImportDialog open={importing} onOpenChange={setImporting} onDone={setResults} departments={departments} />
      <ResultsDialog results={results} onClose={() => setResults(null)} />
      {editPerson && <PersonDialog person={editPerson} isAdmin onClose={() => setEditing(null)} />}
      {pwFor && <PasswordDialog person={pwFor} saving={setPw.isPending} onClose={() => setPwFor(null)} onSave={(pw) => savePassword(pwFor, pw)} />}
    </div>
  )
}

/** The admin types the new password (or takes a suggested one); at least 6 characters, the database checks too. */
function PasswordDialog({ person, saving, onClose, onSave }: { person: Profile; saving: boolean; onClose: () => void; onSave: (pw: string) => void }) {
  const { t } = useT()
  const [pw, setPw] = useState('')
  const field = useRef<HTMLInputElement>(null)
  // Opened from the key menu, which takes focus back as it closes: put the cursor in the field after that.
  useEffect(() => { const id = setTimeout(() => field.current?.focus(), 80); return () => clearTimeout(id) }, [])
  const okLen = pw.trim().length >= 6
  const save = () => okLen && !saving && onSave(pw.trim())
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t('people.setPasswordFor', { name: person.full_name })}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="primary" onClick={save} disabled={!okLen || saving}>{t('common.save')}</Button>
      </>}>
      <Field label={t('people.newPassword')}>
        <div className="flex gap-2">
          <Input ref={field} dir="ltr" value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()}
            autoComplete="off" spellCheck={false} className="flex-1 font-mono" />
          <Button variant="ghost" onClick={() => setPw(makePassword())} title={t('people.suggestPassword')}><Shuffle /> {t('people.suggestPassword')}</Button>
        </div>
      </Field>
      <p className={cn('mt-2 text-xs', pw && !okLen ? 'text-accent-ink' : 'text-muted')}>{t('people.passwordMin')}</p>
    </Dialog>
  )
}

function AddPersonDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: (r: Result[]) => void }) {
  const { t } = useT()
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
      </div>
    </Dialog>
  )
}

function ImportDialog({ open, onOpenChange, onDone, departments }: {
  open: boolean; onOpenChange: (o: boolean) => void; onDone: (r: Result[]) => void
  departments: ReturnType<typeof usePeople>['departments']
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
      <p className="mb-2 flex items-center gap-1 text-sm text-muted">{t('common.info')} <InfoTip text={t('people.importHint')} /></p>
      <Textarea value={text} onChange={(e) => setText(e.target.value)} dir="auto" rows={7} placeholder={t('people.importExample')} className="font-mono text-xs" />
      {parsed.length > 0 && (
        <ul className="mt-3 max-h-48 space-y-1 overflow-y-auto text-sm">
          {parsed.map((p) => (
            <li key={p.username} className="flex gap-3">
              <span className="w-28 font-mono text-xs text-muted" dir="ltr">@{p.username}</span>
              <span className="flex-1">{p.full_name}</span>
              <span className="text-xs text-muted">{t(`role.${p.role}`)}</span>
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
      <p className="mb-3 flex items-center gap-1 text-sm text-muted">{t('people.created', { n: ok.length })} <InfoTip text={t('people.passwordsHint')} /></p>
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
