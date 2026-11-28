import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from '@/app/App'
import { applyTheme, AuthProvider } from '@/features/auth/AuthProvider'
import '@/i18n'
import '@/styles/theme.css'
import { registerWorker } from '@/features/pwa/push'

try { applyTheme((localStorage.getItem('cvi-theme') as 'dark' | 'light' | 'system') ?? 'light') } catch { applyTheme('light') }

registerWorker()

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: true, retry: 1 } },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
)
