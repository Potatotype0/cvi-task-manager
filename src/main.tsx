import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@/app/App'
import { applyTheme, AuthProvider } from '@/features/auth/AuthProvider'
import '@/i18n'
import '@/styles/theme.css'
import { registerWorker } from '@/features/pwa/push'
import { MAX_AGE_MS, restoreCache, startPersisting } from '@/features/offline/persist'
import { startSync } from '@/features/offline/sync'
import { startLive } from '@/features/realtime/live'

try { applyTheme((localStorage.getItem('cvi-theme') as 'dark' | 'light' | 'system') ?? 'light') } catch { applyTheme('light') }

registerWorker()

const queryClient = new QueryClient({
  // offlineFirst: show the saved copy with no signal instead of waiting.
  // refetchInterval: a 30-second re-check while the app is open (live updates usually arrive first).
  defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: true, refetchInterval: 30_000, retry: 1, networkMode: 'offlineFirst', gcTime: MAX_AGE_MS } },
})
restoreCache(queryClient)
startPersisting(queryClient)
startSync(queryClient)
startLive(queryClient)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
)
