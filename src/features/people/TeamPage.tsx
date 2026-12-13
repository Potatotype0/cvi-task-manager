/** "فريقي": a team manager (Adel for the Office, Reda for the Site) picks the members they work with. */
import { Plus, UsersRound, X } from 'lucide-react'
import { Avatar } from '@/components/ui/bits'
import { useMe } from '@/features/auth/AuthProvider'
import { useLabels } from '@/features/tasks/workApi'
import { useT } from '@/i18n'
import { usePeople } from './api'
import { useMyTeams, useProfileLabels } from './teams'

export function TeamPage() {
  const { t, pick } = useT()
  const me = useMe()
  const { active } = usePeople()
  const { data: labels = [] } = useLabels()
  const { data: links = [] } = useProfileLabels()
  const { teams, change } = useMyTeams()
  const members = active.filter((p) => p.role === 'member' && p.id !== me.id)
  const teamName = (id: string) => labels.filter((l) => l.kind === 'team' && links.some((x) => x.profile_id === id && x.label_id === l.id)).map(pick).join('، ')

  if (!teams.length) {
    return <div className="mx-auto max-w-2xl p-6 text-muted">{t('team.none')}</div>
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 px-4 py-6 sm:px-6">
      {teams.map(({ label, members: ids }) => {
        const inTeam = members.filter((p) => ids.includes(p.id))
        const outside = members.filter((p) => !ids.includes(p.id))
        return (
          <section key={label.id} className="flex flex-col gap-4">
            <header>
              <h1 className="flex items-center gap-2 text-2xl font-bold"><UsersRound className="size-6" />{t('team.title', { name: pick(label) })}</h1>
              <p className="mt-1 text-sm text-muted">{t('team.hint')}</p>
            </header>

            <div className="card flex flex-col gap-1 rounded-2xl p-2">
              {inTeam.length === 0 && <p className="p-3 text-sm text-muted">{t('team.empty')}</p>}
              {inTeam.map((p) => (
                <div key={p.id} className="flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-raised">
                  <Avatar person={p} size={34} />
                  <span className="bidi min-w-0 flex-1 truncate text-[15px] font-medium">{p.full_name}</span>
                  <button type="button" disabled={change.isPending}
                    onClick={() => { if (confirm(t('team.confirmRemove', { name: p.full_name }))) change.mutate({ labelId: label.id, profileId: p.id, add: false }) }}
                    className="press inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-sm text-muted hover:bg-accent-soft hover:text-accent-ink">
                    <X className="size-4" />{t('team.remove')}
                  </button>
                </div>
              ))}
            </div>

            {outside.length > 0 && (
              <div className="flex flex-col gap-2">
                <h2 className="text-sm font-semibold">{t('team.add')}</h2>
                <div className="flex flex-wrap gap-2">
                  {outside.map((p) => {
                    const other = teamName(p.id)
                    return (
                      <button key={p.id} type="button" disabled={change.isPending}
                        onClick={() => change.mutate({ labelId: label.id, profileId: p.id, add: true })}
                        className="press inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-surface py-1 pe-4 ps-1.5 text-[15px] hover:border-fg/40">
                        <Avatar person={p} size={30} />
                        <span className="flex flex-col items-start leading-tight">
                          <span className="bidi">{p.full_name}</span>
                          {other && <span className="text-[11px] text-muted">{other}</span>}
                        </span>
                        <Plus className="size-4 text-muted" />
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}
