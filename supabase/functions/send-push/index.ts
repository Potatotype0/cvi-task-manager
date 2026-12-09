// Sends one notification (a row of public.notifications) to every device of its person.
// Called by a Database Webhook on INSERT into public.notifications with the new row,
// or with { notification_id }. pushed_at makes each one send once, so this function
// needs no login and reveals nothing if called from outside.
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

type Language = 'ar' | 'en'

const messages: Record<Language, Record<string, string>> = {
  ar: {
    appName: 'مهام CVI',
    assigned: 'كُلّفت بمهمة جديدة',
    tagged: 'أُضفت إلى مهمة',
    mentioned: '{0} ذكرك في محادثة: {1}',
    day_before: 'موعد التسليم غداً',
    hour_before: 'بقيت ساعة على موعد التسليم',
    at_deadline: 'حان موعد التسليم الآن',
    late_daily: 'مهمة متأخرة',
    approved: 'تم اعتماد مهمتك',
    returned: 'أُعيدت مهمتك للتعديل',
    extension_asked: 'طلب تمديد موعد',
    extension_approved: 'تمت الموافقة على التمديد',
    extension_declined: 'رُفض طلب التمديد',
    extension_changed: 'حدّد المدير موعداً جديداً لمهمتك',
    request: 'طلب جديد: {0}',
    request_accepted: 'قُبل طلبك: {0}',
    request_declined: 'اعتُذر عن طلبك: {0}',
    free: '{0} متفرغ ويحتاج عملاً',
    project_closed: 'أُغلق مشروع: {0}',
    morning: 'ملخص اليوم — متأخرة: {0} · مطلوبة اليوم: {1} · بلا عمل: {2}',
    weekly: 'التقرير الأسبوعي — أُنجزت: {0} · متأخرة: {1} · جديدة: {2}',
    backup: 'حان وقت تنزيل النسخة الاحتياطية الشهرية',
  },
  en: {
    appName: 'CVI Tasks',
    assigned: 'You were given a new task',
    tagged: 'You were tagged on a task',
    mentioned: '{0} mentioned you in: {1}',
    day_before: 'Due tomorrow',
    hour_before: 'Due in one hour',
    at_deadline: 'Due now',
    late_daily: 'This task is late',
    approved: 'Your task was approved',
    returned: 'Your task was sent back',
    extension_asked: 'Asked for more time',
    extension_approved: 'More time approved',
    extension_declined: 'More time declined',
    extension_changed: 'Your manager set a new deadline',
    request: 'New request: {0}',
    request_accepted: 'Request accepted: {0}',
    request_declined: 'Request declined: {0}',
    free: '{0} is free and needs work',
    project_closed: 'Project closed: {0}',
    morning: 'Today — Late: {0} · Due today: {1} · No work: {2}',
    weekly: 'Weekly report — Finished: {0} · Late: {1} · New: {2}',
    backup: 'Time to download the monthly backup',
  },
}

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

webpush.setVapidDetails(
  'mailto:admin@cvi-tasks.local',
  Deno.env.get('VAPID_PUBLIC_KEY')!,
  Deno.env.get('VAPID_PRIVATE_KEY')!,
)

const textFor = (language: Language, kind: string, detail: string | null) => {
  const parts = (detail || '').split('|')
  const template = messages[language][kind] || messages[language].appName
  return template.replace(/\{(\d)\}/g, (_, i) => parts[Number(i)] ?? '')
}

Deno.serve(async (req) => {
  const body = await req.json().catch(() => ({}))
  // Database Webhook sends { type, table, record }; manual calls send { notification_id }.
  const id: string | undefined = body?.record?.id ?? body?.notification_id
  if (!id) return new Response('missing id', { status: 400 })

  const { data: note } = await db.from('notifications')
    .update({ pushed_at: new Date().toISOString() })
    .eq('id', id).is('pushed_at', null)
    .select('user_id, task_id, kind, detail, url').maybeSingle()
  if (!note) return new Response('nothing to send')

  const { data: devices } = await db.from('push_subscriptions').select('*').eq('user_id', note.user_id)
  if (!devices?.length) return new Response('no devices')

  const { data: task } = note.task_id
    ? await db.from('tasks').select('title').eq('id', note.task_id).maybeSingle()
    : { data: null }
  const url = note.url ?? (note.task_id ? `/?task=${note.task_id}` : '/')

  await Promise.all(devices.map(async (device) => {
    const language: Language = device.language === 'en' ? 'en' : 'ar'
    const text = textFor(language, note.kind, note.detail)
    const payload = JSON.stringify({
      title: task ? text : messages[language].appName,
      body: task ? task.title : text,
      url,
      tag: note.task_id ?? note.kind,
    })
    try {
      await webpush.sendNotification(
        { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
        payload,
        { TTL: 86400 },
      )
    } catch (error) {
      // The device turned notifications off or removed the app.
      const status = (error as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) {
        await db.from('push_subscriptions').delete().eq('endpoint', device.endpoint)
      } else {
        console.error('push failed', status, (error as Error).message)
      }
    }
  }))
  return new Response('sent')
})
