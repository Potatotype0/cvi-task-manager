/**
 * Admin only: how full the 1 GB of files is, always visible in the sidebar.
 * Teal while there is room, ochre from 80 % (the managers' warning strip shows too),
 * terracotta from 95 % (uploads stop at 97 %).
 */
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { mb, storageLevel, useStorageUsage } from './storageUsage'

const TONE = {
  ok: 'hsl(var(--e-teal))',
  warn: 'hsl(var(--e-ochre))',
  full: 'hsl(var(--e-terra))',
} as const

export function StorageMeter() {
  const { t } = useT()
  const { data } = useStorageUsage()
  if (!data) return null
  const share = data.limit > 0 ? data.used / data.limit : 0
  const level = storageLevel(data.used, data.limit)
  const pct = Math.min(100, Math.round(share * 100))
  return (
    <div className="flex flex-col gap-1.5 rounded-md px-2.5 py-1.5" title={t('storage.hint')}>
      <div className="flex items-center gap-2 text-xs">
        <span className="flex-1 text-muted">{t('storage.title')}</span>
        <span dir="ltr" className={cn('font-num text-[11px]', level === 'ok' ? 'text-muted' : 'font-semibold')} style={level === 'ok' ? undefined : { color: TONE[level] }}>
          {mb(data.used)} / {mb(data.limit)}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-chip" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={t('storage.title')}>
        <div className="h-full rounded-full transition-[width]" style={{ width: `${Math.max(pct, 1)}%`, background: TONE[level] }} />
      </div>
      {level !== 'ok' && <p className="text-[11px] leading-4" style={{ color: TONE[level] }}>{t(level === 'full' ? 'storage.full' : 'storage.warn')}</p>}
    </div>
  )
}
