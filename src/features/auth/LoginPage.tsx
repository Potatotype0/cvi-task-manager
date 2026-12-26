import { Download, Info, Loader2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import logo from '@/assets/logo.png'
import { Button } from '@/components/ui/button'
import { Field, Input } from '@/components/ui/input'
import { InstallEntry } from '@/features/pwa/InstallApp'
import { applyLocale, useT } from '@/i18n'
import { errorKey, supabaseConfigured } from '@/lib/supabase'
import { useAuth } from './AuthProvider'

export function LoginPage() {
  const { t, locale } = useT()
  const { signIn } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await signIn(username, password)
    } catch (err) {
      setError(t(errorKey(err)))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen min-h-dvh items-center justify-center bg-bg px-4 pb-[calc(24px+var(--sab))] pt-[calc(24px+var(--sat))]">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-3">
          <img src={logo} alt="CVI Arch" className="h-12 w-auto dark:invert" />
          <p className="text-sm text-muted">{t('app.tagline')}</p>
        </div>
        <form onSubmit={submit} className="card space-y-4 p-7">
          <h1 className="text-lg font-semibold">{t('auth.title')}</h1>
          {!supabaseConfigured && <p className="rounded-md bg-accent-soft p-3 text-sm text-accent-ink">{t('auth.notConfigured')}</p>}
          <Field label={t('auth.username')}>
            <Input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" dir="ltr" required autoFocus />
          </Field>
          <Field label={t('auth.password')}>
            <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" dir="ltr" required />
          </Field>
          {error && <p role="alert" className="text-sm text-accent-ink">{error}</p>}
          <Button type="submit" variant="primary" className="w-full h-11" disabled={busy || !supabaseConfigured}>
            {busy && <Loader2 className="animate-spin" />}
            {t('auth.signIn')}
          </Button>
          <p className="flex gap-2 text-xs leading-relaxed text-muted">
            <Info className="mt-0.5 size-3.5 shrink-0" />
            {t('auth.passwordNote')}
          </p>
        </form>
        <InstallEntry line={(start, label) => <Button className="mt-3 h-12 w-full text-[15px]" onClick={start}><Download /> {label}</Button>} />
        <button className="mx-auto mt-2 block min-h-11 px-4 text-sm text-muted hover:text-fg" onClick={() => applyLocale(locale === 'ar' ? 'en' : 'ar')}>
          {t('nav.language')}
        </button>
      </div>
    </div>
  )
}
