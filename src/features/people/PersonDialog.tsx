import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Camera, ImageOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Avatar } from '@/components/ui/bits'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input, Select } from '@/components/ui/input'
import { useT } from '@/i18n'
import { errorKey, supabase } from '@/lib/supabase'
import { ROLES, type Profile, type Role } from '@/lib/types'
import { pickImage, useSetAvatar } from './avatar'

/**
 * One person's card with a big picture.
 * The admin edits everything: name, username (login), phone, role, picture.
 * Anyone opening their own card changes their picture and phone.
 */
export function PersonDialog({ person, isAdmin, onClose }: { person: Profile; isAdmin: boolean; onClose: () => void }) {
  const { t } = useT()
  const qc = useQueryClient()
  const setAvatar = useSetAvatar()
  const [name, setName] = useState(person.full_name)
  const [username, setUsername] = useState(person.username)
  const [phone, setPhone] = useState(person.phone ?? '')
  const [role, setRole] = useState<Role>(person.role)
  useEffect(() => { setName(person.full_name); setUsername(person.username); setPhone(person.phone ?? ''); setRole(person.role) }, [person.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = useMutation({
    mutationFn: async () => {
      const ph = phone.trim() || null
      if (isAdmin) {
        if (name.trim() !== person.full_name || username.trim().toLowerCase() !== person.username) {
          const { error } = await supabase.rpc('admin_update_account', { p_user: person.id, p_username: username, p_full_name: name })
          if (error) throw error
        }
        if (ph !== (person.phone ?? null) || role !== person.role) {
          const { error } = await supabase.from('profiles').update({ phone: ph, role }).eq('id', person.id)
          if (error) throw error
        }
      } else if (ph !== (person.phone ?? null)) {
        const { error } = await supabase.rpc('update_my_settings', { p_locale: null, p_theme: null, p_phone: ph ?? '' })
        if (error) throw error
      }
    },
    onError: (e) => toast.error(t(errorKey(e))),
    onSuccess: () => { toast.success(t('profile.saved')); onClose() },
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: ['profiles'] }), qc.invalidateQueries({ queryKey: ['account_passwords'] })]),
  })

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={isAdmin ? t('profile.editPerson', { name: person.full_name }) : t('profile.mine')}
      footer={<>
        <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="primary" onClick={() => save.mutate()} disabled={save.isPending || !name.trim() || !username.trim()}>{t('common.save')}</Button>
      </>}>
      <div className="mb-5 flex flex-col items-center gap-3">
        <button title={t('avatar.change')} className="group relative rounded-full"
          onClick={() => pickImage((file) => setAvatar.mutate({ userId: person.id, file, old: person.avatar_path }))}>
          <Avatar person={person} size={112} className="ring-4" />
          <span className="absolute inset-0 hidden items-center justify-center rounded-full bg-black/45 text-white group-hover:flex"><Camera className="size-7" /></span>
        </button>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => pickImage((file) => setAvatar.mutate({ userId: person.id, file, old: person.avatar_path }))} disabled={setAvatar.isPending}>
            <Camera /> {t('avatar.change')}
          </Button>
          {person.avatar_path && (
            <Button size="sm" variant="ghost" onClick={() => setAvatar.mutate({ userId: person.id, file: null, old: person.avatar_path })} disabled={setAvatar.isPending}>
              <ImageOff /> {t('avatar.remove')}
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <Field label={t('people.fullName')} className="col-span-2">
          <Input dir="auto" value={name} onChange={(e) => setName(e.target.value)} disabled={!isAdmin} />
        </Field>
        <Field label={t('people.username')}>
          <Input dir="ltr" value={username} onChange={(e) => setUsername(e.target.value)} disabled={!isAdmin} autoComplete="off" spellCheck={false} />
        </Field>
        <Field label={t('people.phone')}>
          <Input dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
        </Field>
        {isAdmin && (
          <Field label={t('people.role')} className="col-span-2">
            <Select value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {ROLES.map((r) => <option key={r} value={r}>{t(`role.${r}`)}</option>)}
            </Select>
          </Field>
        )}
      </div>
      <p className="mt-3 text-xs text-muted">{isAdmin ? t('profile.usernameHint') : t('profile.nameLocked')}</p>
    </Dialog>
  )
}
