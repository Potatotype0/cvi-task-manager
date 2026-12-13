import type { Session } from '@supabase/supabase-js'
import { clearCache } from '@/features/offline/persist'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { applyLocale } from '@/i18n'
import { emailOf, supabase } from '@/lib/supabase'
import type { Profile } from '@/lib/types'

interface AuthState {
  session: Session | null
  me: Profile | null
  loading: boolean
  signIn: (username: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  isAdmin: boolean
  isManager: boolean // admin, top manager or manager
}

const AuthContext = createContext<AuthState | null>(null)

export function applyTheme(theme: 'dark' | 'light' | 'system') {
  const dark = theme === 'dark' || (theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
  try { localStorage.setItem('cvi-theme', theme) } catch { /* private mode */ }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [me, setMe] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  const loadProfile = useCallback(async (s: Session | null) => {
    if (!s) { setMe(null); setLoading(false); return }
    const { data } = await supabase.from('profiles').select('*').eq('id', s.user.id).maybeSingle()
    setMe(data as Profile | null)
    if (data) {
      applyLocale((data as Profile).locale)
      applyTheme((data as Profile).theme)
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); loadProfile(data.session) })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') loadProfile(s)
    })
    return () => sub.subscription.unsubscribe()
  }, [loadProfile])

  const signIn = async (username: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email: emailOf(username), password })
    if (error) throw error
  }
  // Phones are shared on site: sign-out removes the saved copy of tasks from this device.
  const signOut = async () => { clearCache(); await supabase.auth.signOut() }

  const value: AuthState = {
    session, me, loading, signIn, signOut,
    isAdmin: me?.role === 'admin',
    isManager: me?.role === 'admin' || me?.role === 'top_manager' || me?.role === 'manager',
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth outside AuthProvider')
  return ctx
}

/** The signed-in profile; only use under the signed-in layout. */
export function useMe() {
  const { me } = useAuth()
  if (!me) throw new Error('useMe without a profile')
  return me
}
