import { CloudOff, RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useT } from '@/i18n'
import { onOutboxChange, outbox } from './sync'

/** "No signal · 3 waiting to send", shown only when there is something to say. */
export function OfflineBadge() {
  const { t } = useT()
  const [online, setOnline] = useState(() => navigator.onLine)
  const [waiting, setWaiting] = useState(0)
  useEffect(() => {
    const refresh = () => void outbox.size().then(setWaiting)
    const up = () => { setOnline(true); refresh() }
    const down = () => setOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    const off = onOutboxChange(refresh)
    refresh()
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); off() }
  }, [])
  if (online && waiting === 0) return null
  return (
    <div className="flex items-center gap-2 bg-sand px-4 py-1.5 text-[13px]">
      {online ? <RefreshCw className="size-4 animate-spin" /> : <CloudOff className="size-4" />}
      {!online && <b className="font-semibold">{t('offline.badge')}</b>}
      {waiting > 0 && <span className="text-muted">{t('offline.waiting', { count: waiting })}</span>}
    </div>
  )
}
