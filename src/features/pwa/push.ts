/** Phone and PC notifications (Web Push). Ported from v1's push.js. */
import { supabase } from '@/lib/supabase'
import { isIOSAgent } from './installGuide'

const vapidKey = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined

export const isIOS = () => isIOSAgent(navigator.userAgent, navigator.platform, navigator.maxTouchPoints)
export const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true

export function registerWorker() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {})
}

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

function keyBytes(base64url: string) {
  const text = atob(base64url.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(base64url.length / 4) * 4, '='))
  return Uint8Array.from(text, (c) => c.charCodeAt(0))
}

async function currentSubscription() {
  const registration = await navigator.serviceWorker.ready
  return registration.pushManager.getSubscription()
}

export type PushState = 'on' | 'off' | 'blocked' | 'unsupported' | 'needs-install'

/** iPhones only allow notifications from the Home Screen app. */
export async function pushState(): Promise<PushState> {
  if (isIOS() && !isInstalled()) return 'needs-install'
  if (!supported() || !vapidKey) return 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  if (Notification.permission !== 'granted') return 'off'
  return (await currentSubscription()) ? 'on' : 'off'
}

async function save(subscription: PushSubscription, language: 'ar' | 'en') {
  const { endpoint, keys } = subscription.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } }
  const { error } = await supabase.rpc('save_push_subscription', { p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth, p_language: language })
  if (error) throw error
}

/** Must run from a click: iPhones refuse the permission question otherwise. */
export async function enablePush(language: 'ar' | 'en'): Promise<'granted' | 'denied' | 'unsupported'> {
  if (!supported() || !vapidKey) return 'unsupported'
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return 'denied'
  const registration = await navigator.serviceWorker.ready
  const subscription = (await registration.pushManager.getSubscription())
    ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidKey) })
  await save(subscription, language)
  return 'granted'
}

/** Keep this device linked to whoever is signed in, in their language. */
export async function refreshPush(language: 'ar' | 'en') {
  if (!supported() || Notification.permission !== 'granted') return
  const subscription = await currentSubscription()
  if (subscription) await save(subscription, language).catch(() => {})
}

export async function disablePush() {
  if (!supported()) return
  const subscription = await currentSubscription()
  if (!subscription) return
  await supabase.rpc('delete_push_subscription', { p_endpoint: subscription.endpoint })
  await subscription.unsubscribe()
}
