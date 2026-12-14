/**
 * Notifications on/off, always within reach (owner's call 2026-12-14): a bell in the phone's
 * top bar and a row in the computer's sidebar. On this device: off → turn on (the device asks
 * "Allow"); on → turn off; blocked → how to unblock in the browser; iPhone not on the Home
 * Screen → the add-to-Home-Screen steps; and a test notification once it is on.
 */
import { Bell, BellOff, BellRing, PlusSquare, Share } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { useT } from '@/i18n'
import { cn } from '@/lib/cn'
import { disablePush, enablePush, isIOS, pushState, type PushState } from './push'

export function NotifyButton({ variant }: { variant: 'icon' | 'row' }) {
  const { t, locale } = useT()
  const [state, setState] = useState<PushState | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const reload = () => pushState().then(setState)
  useEffect(() => { void reload() }, [])

  const turnOn = async () => {
    setBusy(true)
    try {
      const r = await enablePush(locale)
      if (r === 'granted') toast.success(t('notify.nowOn'))
      else if (r === 'denied') toast.error(t('notify.denied'))
      else toast.error(t('notify.unsupported'))
    } catch { toast.error(t('errors.generic')) }
    setBusy(false)
    void reload()
  }
  const turnOff = async () => {
    setBusy(true)
    try { await disablePush(); toast.success(t('notify.nowOff')) } catch { toast.error(t('errors.generic')) }
    setBusy(false)
    void reload()
  }
  const test = async () => {
    const reg = await navigator.serviceWorker?.ready
    if (!reg) return
    await reg.showNotification('CVI Tasks', { body: t('notify.testBody'), icon: new URL('icons/icon-192.png', reg.scope).href, lang: locale, dir: locale === 'ar' ? 'rtl' : 'ltr' })
  }

  if (!state) return null
  const on = state === 'on'
  const Icon = on ? BellRing : state === 'off' ? Bell : BellOff
  const label = on ? t('notify.on') : t('notify.off')

  return (
    <>
      {variant === 'icon' ? (
        <button onClick={() => setOpen(true)} aria-label={label} title={label}
          className={cn('relative rounded-md p-2 hover:bg-raised', !on && 'text-muted')}>
          <Icon className="size-5" />
          {!on && <span className="absolute end-1.5 top-1.5 size-2 rounded-full bg-accent" />}
        </button>
      ) : (
        <button onClick={() => setOpen(true)} title={label}
          className="flex h-9 w-full items-center gap-2.5 rounded-md px-2.5 text-sm hover:bg-black/[.04] dark:hover:bg-white/[.06]">
          <Icon className={cn('size-4 shrink-0', on ? 'text-fg' : 'text-muted')} />
          <span className="flex-1 text-start">{t('notify.title')}</span>
          <span className={cn('rounded-full px-2 py-px text-[11px] font-medium', on ? 'bg-[#E6F4EC] text-[#067647] dark:bg-[#0F2E20] dark:text-[#7FD8AA]' : 'bg-accent-soft text-accent-ink')}>
            {on ? t('notify.onShort') : t('notify.offShort')}
          </span>
        </button>
      )}

      <Dialog open={open} onOpenChange={setOpen} title={t('notify.title')}
        footer={<>
          <Button variant="ghost" onClick={() => setOpen(false)}>{t('common.close')}</Button>
          {state === 'off' && <Button variant="primary" disabled={busy} onClick={() => void turnOn()}><Bell className="size-4" />{t('notify.turnOn')}</Button>}
          {on && <Button disabled={busy} onClick={() => void turnOff()}><BellOff className="size-4" />{t('notify.turnOff')}</Button>}
        </>}>
        <div className="flex flex-col gap-3 text-sm">
          <p className={cn('flex items-center gap-2 font-medium', on ? 'text-[#067647] dark:text-[#7FD8AA]' : 'text-accent-ink')}>
            <Icon className="size-4" />{on ? t('notify.isOn') : state === 'blocked' ? t('notify.isBlocked') : state === 'needs-install' ? t('notify.needsInstall') : state === 'unsupported' ? t('notify.unsupported') : t('notify.isOff')}
          </p>
          {state === 'off' && <p className="text-muted">{t('notify.why')} {t('pwa.askNext')}</p>}
          {on && (
            <>
              <p className="text-muted">{t('notify.onHint')}</p>
              <Button variant="soft" className="self-start" onClick={() => void test()}><BellRing className="size-4" />{t('notify.test')}</Button>
            </>
          )}
          {state === 'blocked' && (
            <ol className="list-decimal space-y-1.5 ps-5 text-muted">
              {isIOS() || /Android/i.test(navigator.userAgent)
                ? <><li>{t('notify.unblockPhone1')}</li><li>{t('notify.unblockPhone2')}</li><li>{t('notify.unblockReload')}</li></>
                : <><li>{t('notify.unblockPc1')}</li><li>{t('notify.unblockPc2')}</li><li>{t('notify.unblockReload')}</li></>}
            </ol>
          )}
          {state === 'needs-install' && (
            <ol className="space-y-3">
              <li className="flex items-center gap-3"><span className="flex size-9 items-center justify-center rounded-md bg-raised"><Share className="size-5" /></span>{t('pwa.step1')}</li>
              <li className="flex items-center gap-3"><span className="flex size-9 items-center justify-center rounded-md bg-raised"><PlusSquare className="size-5" /></span>{t('pwa.step2')}</li>
              <li className="flex items-center gap-3"><span className="flex size-9 items-center justify-center rounded-md bg-raised"><Bell className="size-5" /></span>{t('pwa.step3')}</li>
            </ol>
          )}
        </div>
      </Dialog>
    </>
  )
}
