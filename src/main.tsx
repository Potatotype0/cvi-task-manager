import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@/app/App'
import { hashLinkFromQuery } from '@/app/deepLink'
import { applyTheme, AuthProvider } from '@/features/auth/AuthProvider'
import '@/i18n'
import '@/styles/theme.css'
import { registerWorker } from '@/features/pwa/push'
import { watchForUpdates } from '@/features/pwa/update'
import { MAX_AGE_MS, restoreCache, startPersisting } from '@/features/offline/persist'
import { startSync } from '@/features/offline/sync'
import { startLive } from '@/features/realtime/live'
import { followKeyboard, followTouch } from '@/lib/viewport'
import { watchInstall } from '@/features/pwa/install'

// A WhatsApp link (/?task=…) opens the task like an in-app link (#/?task=…).
const deepLink = hashLinkFromQuery(location)
if (deepLink) history.replaceState(null, '', deepLink)

try { applyTheme((localStorage.getItem('cvi-theme') as 'dark' | 'light' | 'system') ?? 'light') } catch { applyTheme('light') }

watchInstall()
registerWorker()
followKeyboard()
followTouch()

const queryClient = new QueryClient({
  // offlineFirst: show the saved copy with no signal instead of waiting.
  // No timed re-download: live updates (realtime/live.ts) refresh what changed, and a screen
  // re-checks when the app comes back to the front or the signal returns. The old 30-second
  // re-check downloaded every task again and again, which would use up the monthly data allowance.
  defaultOptions: { queries: { staleTime: 60_000, refetchOnWindowFocus: true, refetchOnReconnect: true, refetchInterval: false, retry: 1, networkMode: 'offlineFirst', gcTime: MAX_AGE_MS } },
})
restoreCache(queryClient)
startPersisting(queryClient)
startSync(queryClient)
startLive(queryClient)
watchForUpdates(queryClient)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
)
