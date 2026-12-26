/** "Install the app": a bar on the phone's first screens, a button on the sign-in page and a line under المزيد. */
import { Bell, Download, EllipsisVertical, PlusSquare, Share, Smartphone, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { useT } from '@/i18n'
import { askInstall, useInstallWay } from './install'

const LATER_KEY = 'cvi-install-later'
const LATER_MS = 14 * 864e5
const putOff = () => { try { return Date.now() - Number(localStorage.getItem(LATER_KEY) ?? 0) < LATER_MS } catch { return false } }

function Step({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return <li className="flex items-center gap-3"><span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-raised [&_svg]:size-5">{icon}</span><span>{children}</span></li>
}

/** iPhone: Share, Add to Home Screen, open it from there. */
export function IPhoneSteps() {
  const { t } = useT()
  return <ol className="space-y-3 text-sm leading-6"><Step icon={<Share />}>{t('pwa.step1')}</Step><Step icon={<PlusSquare />}>{t('pwa.step2')}</Step><Step icon={<Bell />}>{t('pwa.step3')}</Step></ol>
}

/** Gives the tap handler, and the window with the steps for phones that cannot be asked directly. */
function useInstall() {
  const { t } = useT()
  const way = useInstallWay()
  const [open, setOpen] = useState(false)
  const start = () => { if (way === 'ask') void askInstall().catch(() => setOpen(true)); else setOpen(true) }
  const steps = (
    <Dialog open={open} onOpenChange={setOpen} title={t('install.title')} footer={<Button variant="primary" onClick={() => setOpen(false)}>{t('common.close')}</Button>}>
      {way === 'ios' ? <IPhoneSteps /> : (
        <ol className="space-y-3 text-sm leading-6">
          <Step icon={<EllipsisVertical />}>{t('install.android1')}</Step>
          <Step icon={<Download />}>{t('install.android2')}</Step>
          <Step icon={<Smartphone />}>{t('install.android3')}</Step>
        </ol>
      )}
    </Dialog>
  )
  return { way, start, steps }
}

/** Android only: the iPhone already gets its own guide after signing in. "Later" hides it for two weeks. */
export function useInstallBar() {
  const way = useInstallWay()
  const [later, setLater] = useState(putOff)
  return { show: (way === 'ask' || way === 'android') && !later, hide: () => { try { localStorage.setItem(LATER_KEY, String(Date.now())) } catch { /* private mode */ } setLater(true) } }
}

export function InstallBar({ onLater }: { onLater: () => void }) {
  const { t } = useT()
  const { start, steps } = useInstall()
  return (
    <div className="flex items-center gap-3 bg-fg py-2 pe-1 ps-4 text-bg">
      <span className="min-w-0 flex-1 text-sm leading-5">{t('install.bar')}</span>
      <button type="button" onClick={start} className="press inline-flex min-h-11 shrink-0 items-center gap-2 rounded-[10px] bg-bg px-4 text-[15px] font-semibold text-fg"><Download className="size-[18px]" /> {t('install.button')}</button>
      <button type="button" onClick={onLater} aria-label={t('pwa.later')} className="grid size-11 shrink-0 place-items-center"><X className="size-5" /></button>
      {steps}
    </div>
  )
}

/** A place of its own that stays: `line` draws it the way its page needs. */
export function InstallEntry({ line }: { line: (start: () => void, label: string) => ReactNode }) {
  const { t } = useT()
  const { way, start, steps } = useInstall()
  if (!way) return null
  return <>{line(start, t('install.title'))}{steps}</>
}
