import { Bell, PlusSquare, Share } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { useT } from '@/i18n'
import { shouldShowGuide } from './installGuide'
import { enablePush, isInstalled, isIOS, pushState, refreshPush, type PushState } from './push'

const SKIP_KEY = 'cvi-install-guide-skipped'

/** First thing after login on an iPhone: add to Home Screen, or notifications never arrive. */
export function InstallGuide() {
  const { t } = useT()
  const [open, setOpen] = useState(false)
  useEffect(() => {
    setOpen(shouldShowGuide({ isIOS: isIOS(), standalone: isInstalled(), skippedThisSession: sessionStorage.getItem(SKIP_KEY) === '1' }))
  }, [])
  const skip = () => { sessionStorage.setItem(SKIP_KEY, '1'); setOpen(false) }
  return (
    <Dialog open={open} onOpenChange={(o) => !o && skip()} title={t('pwa.guideTitle')}
      footer={<Button variant="primary" onClick={skip}>{t('pwa.later')}</Button>}>
      <p className="mb-4 text-sm text-muted">{t('pwa.guideWhy')}</p>
      <ol className="space-y-3 text-sm">
        <li className="flex items-center gap-3"><span className="flex size-9 items-center justify-center rounded-md bg-raised"><Share className="size-5" /></span>{t('pwa.step1')}</li>
        <li className="flex items-center gap-3"><span className="flex size-9 items-center justify-center rounded-md bg-raised"><PlusSquare className="size-5" /></span>{t('pwa.step2')}</li>
        <li className="flex items-center gap-3"><span className="flex size-9 items-center justify-center rounded-md bg-raised"><Bell className="size-5" /></span>{t('pwa.step3')}</li>
      </ol>
    </Dialog>
  )
}

/** A bar asking to turn notifications on, until they are on (or impossible here). */
export function PushBar() {
  const { t, locale } = useT()
  const navigate = useNavigate()
  const [state, setState] = useState<PushState | null>(null)
  useEffect(() => {
    void pushState().then(setState)
    void refreshPush(locale)
    // A tapped notification asks the open app to go to its page.
    const onMessage = (e: MessageEvent) => { if (e.data?.navigate) navigate(e.data.navigate) }
    navigator.serviceWorker?.addEventListener('message', onMessage)
    return () => navigator.serviceWorker?.removeEventListener('message', onMessage)
  }, [locale]) // eslint-disable-line react-hooks/exhaustive-deps
  if (state !== 'off' && state !== 'blocked') return null
  return (
    <div className="flex flex-wrap items-center gap-3 bg-fg px-4 py-2 text-[13px] text-bg">
      <Bell className="size-4" />
      <span className="flex-1">{state === 'blocked' ? t('pwa.blocked') : t('pwa.turnOn')}</span>
      {state === 'off' && (
        <button className="rounded-md bg-bg px-3 py-1 font-medium text-fg" onClick={() => void enablePush(locale).then(() => pushState().then(setState))}>
          {t('pwa.enable')}
        </button>
      )}
    </div>
  )
}
