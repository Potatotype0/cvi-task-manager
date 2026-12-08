import { Hand } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useMe } from '@/features/auth/AuthProvider'
import { useMarkFree } from '@/features/summary/api'
import { useT } from '@/i18n'

/** "I'm free / I need work": tells the person's team manager and the top manager. */
export function FreeButton() {
  const { t } = useT()
  const me = useMe()
  const mark = useMarkFree()
  // Managers receive this signal, so only members see the button.
  if (me.role !== 'member') return null
  return <Button variant="secondary" className="border-info text-info hover:bg-info-soft" onClick={() => mark.mutate()} disabled={mark.isPending}><Hand /> {t('summary.imFree')}</Button>
}
