// Sends one notification (a row of public.notifications) to every device of its person.
// Called by a Database Webhook on INSERT into public.notifications with the new row,
// or with { notification_id }. pushed_at makes each one send once, so this function
// needs no login and reveals nothing if called from outside.
//
// A task given to someone ('assigned') or someone added to a task ('tagged') also goes
// to their WhatsApp when the person has a phone number. Three ways to send, by secrets,
// first one set wins:
//   WAHA_*      — the company's own WhatsApp number, linked by QR code to our free WAHA
//                 server (deploy/whatsapp-server). This is the one in use.
//   GREENAPI_*  — the same through the paid green-api.com service
//   WHATSAPP_*  — Meta's official WhatsApp Cloud API with an approved template
// The outcome is kept in notifications.whatsapp.
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

// ── whatsapp core: exact copy of ../_shared/whatsappCore.ts, kept in step by
// tests/unit/whatsappCore.test.ts
type WaKind = 'assigned' | 'tagged'

/** Iraqi numbers: 07xx… locally, 9647xx… internationally. Null when there is no usable number. */
export function toWhatsAppNumber(phone: string | null | undefined): string | null {
  let d = (phone ?? '').replace(/\D/g, '')
  if (d.startsWith('00')) d = d.slice(2)
  if (d.startsWith('0')) d = '964' + d.slice(1)
  else if (d.length === 10 && d.startsWith('7')) d = '964' + d
  return d.length >= 11 && d.length <= 15 ? d : null
}

/** WhatsApp refuses template values with new lines, tabs or long runs of spaces. */
export function cleanParam(text: string | null | undefined, max = 120): string {
  const s = (text ?? '').replace(/\s+/g, ' ').trim()
  return s.length > max ? s.slice(0, max - 1) + '…' : s || '—'
}

/** "الاثنين، ١٤ كانون الأول في ٤:٠٠ م" in Baghdad time, or a plain "no deadline". */
export function deadlineText(dueAt: string | null | undefined): string {
  if (!dueAt) return 'بدون موعد محدد'
  const d = new Date(dueAt)
  if (Number.isNaN(d.getTime())) return 'بدون موعد محدد'
  return new Intl.DateTimeFormat('ar-IQ', {
    timeZone: 'Asia/Baghdad', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit',
  }).format(d)
}

/** Second line of the message: who did what. */
export function actionText(kind: WaKind, giver: string | null | undefined): string {
  const g = cleanParam(giver, 60)
  if (!giver) return kind === 'assigned' ? 'كُلّفت بمهمة جديدة' : 'أُضفت إلى مهمة'
  return kind === 'assigned' ? `${g} كلّفك بمهمة جديدة` : `${g} أضافك إلى مهمة`
}

/** The whole message as plain text, for a linked WhatsApp number (Green-API). */
export function plainMessage(o: {
  name: string | null; kind: WaKind; giver: string | null; title: string | null; dueAt: string | null; taskId: string; site: string
}): string {
  return [
    `مرحباً ${cleanParam(o.name, 60)}،`,
    `${actionText(o.kind, o.giver)}:`,
    `«${cleanParam(o.title, 300)}»`,
    `موعد التسليم: ${deadlineText(o.dueAt)}`,
    `فتح المهمة: ${o.site.replace(/\/+$/, '')}/?task=${o.taskId}`,
  ].join('\n')
}

/**
 * The Cloud API body for the approved template. Body values, in order:
 * {{1}} name, {{2}} who did what, {{3}} task title, {{4}} deadline.
 * The template's one button opens https://<site>/?task={{1}}.
 */
export function templateMessage(o: {
  to: string; template: string; language: string
  name: string | null; kind: WaKind; giver: string | null; title: string | null; dueAt: string | null; taskId: string
}) {
  const text = (t: string) => ({ type: 'text', text: t })
  return {
    messaging_product: 'whatsapp',
    to: o.to,
    type: 'template',
    template: {
      name: o.template,
      language: { code: o.language },
      components: [
        { type: 'body', parameters: [
          text(cleanParam(o.name, 60)), text(actionText(o.kind, o.giver)), text(cleanParam(o.title)), text(deadlineText(o.dueAt)),
        ] },
        { type: 'button', sub_type: 'url', index: '0', parameters: [text(o.taskId)] },
      ],
    },
  }
}
// ── end of whatsapp core ──

type Language = 'ar' | 'en'

const messages: Record<Language, Record<string, string>> = {
  ar: {
    appName: 'مهام CVI',
    assigned: 'كُلّفت بمهمة جديدة',
    tagged: 'أُضفت إلى مهمة',
    assigned_by: '{0} كلّفك بمهمة جديدة',
    tagged_by: '{0} أضافك إلى مهمة',
    due: 'التسليم: {0}',
    chat: '{0} كتب في: {1}',
    due_changed: '{0} غيّر موعد التسليم',
    priority_changed: '{0} غيّر الأولوية',
    team_added: 'أُضيف {2} إلى مهمتك',
    part: '{0} حدّد جزءك في المهمة',
    handed_in: '{0} سلّم عمله وينتظر موافقتك',
    starts: 'تبدأ: {0}',
    start_today: 'مهمتك تبدأ اليوم',
    no_due: 'بدون موعد محدد',
    prio_urgent: '🔴 عاجلة',
    prio_high: '🟠 مهمة',
    prio_medium: 'متوسطة',
    prio_low: 'منخفضة',
    your_part: 'جزؤك: {0}',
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
    assigned_by: '{0} gave you a new task',
    tagged_by: '{0} added you to a task',
    due: 'Due: {0}',
    chat: '{0} wrote in: {1}',
    due_changed: '{0} changed the deadline',
    priority_changed: '{0} changed the priority',
    team_added: '{2} was added to your task',
    part: '{0} set your part in the task',
    handed_in: '{0} handed in and is waiting for your approval',
    prio_medium: 'Medium',
    prio_low: 'Low',
    starts: 'Starts: {0}',
    start_today: 'Your task starts today',
    no_due: 'No deadline',
    prio_urgent: '🔴 Urgent',
    prio_high: '🟠 High',
    your_part: 'Your part: {0}',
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

// Apple's push server refuses a made-up sender such as mailto:…@….local (403 BadJwtToken),
// while Android and PC accept it; so sign as the app's real https address.
webpush.setVapidDetails(
  Deno.env.get('VAPID_SUBJECT') || Deno.env.get('SITE_URL') || 'https://cvi-task-manager.pages.dev',
  Deno.env.get('VAPID_PUBLIC_KEY')!,
  Deno.env.get('VAPID_PRIVATE_KEY')!,
)

const textFor = (language: Language, kind: string, detail: string | null) => {
  const parts = (detail || '').split('|')
  const template = messages[language][kind] || messages[language].appName
  return template.replace(/\{(\d)\}/g, (_, i) => parts[Number(i)] ?? '')
}

/** Deadline in Baghdad time, in the device's language. */
const dueFor = (language: Language, dueAt: string | null) => {
  if (!dueAt) return messages[language].no_due
  const d = new Date(dueAt)
  if (Number.isNaN(d.getTime())) return messages[language].no_due
  return new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'ar-IQ', {
    timeZone: 'Asia/Baghdad', weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit',
  }).format(d)
}

/**
 * Body of a "new task" notification:
 *   subject · title
 *   🔴 عاجلة · التسليم: الخميس ١٧ كانون الأول ٤:٠٠ م
 *   project name
 */
function newWorkBody(
  language: Language,
  task: { title: string; subject: string | null; priority: string | null; due_at: string | null; start_at?: string | null },
  projectName: string | null,
  part: string | null = null,
): string {
  const m = messages[language]
  const head = task.subject?.trim() ? `${task.subject.trim()} · ${task.title}` : task.title
  const prio = task.priority === 'urgent' ? m.prio_urgent : task.priority === 'high' ? m.prio_high : null
  const due = m.due.replace('{0}', dueFor(language, task.due_at))
  // A start that is still ahead is worth saying; one already passed is just "now".
  const starts = task.start_at && new Date(task.start_at).getTime() > Date.now() ? m.starts.replace('{0}', dueFor(language, task.start_at)) : null
  return [head, part ? m.your_part.replace('{0}', part) : null, starts, prio ? `${prio} · ${due}` : due, projectName].filter(Boolean).join('\n')
}

/** Body of a change notice (0043): the task, then what is new ("actor|title|value"). */
function changeBody(language: Language, kind: string, detail: string | null, title: string): string {
  const m = messages[language]
  const value = (detail || '').split('|')[2] || ''
  if (kind === 'due_changed') return `${title}\n${m.due.replace('{0}', dueFor(language, value || null))}`
  if (kind === 'priority_changed') return `${title}\n${m[`prio_${value}`] ?? value}`
  if (kind === 'part') return `${title}\n${value}`
  return title
}

/** WhatsApp for a task given or a person added. Returns what happened, for notifications.whatsapp. */
async function sendWhatsApp(note: { user_id: string; task_id: string | null; kind: string }): Promise<string> {
  const wahaUrl = Deno.env.get('WAHA_URL')
  const wahaKey = Deno.env.get('WAHA_KEY')
  const greenId = Deno.env.get('GREENAPI_INSTANCE')
  const greenToken = Deno.env.get('GREENAPI_TOKEN')
  const token = Deno.env.get('WHATSAPP_TOKEN')
  const phoneId = Deno.env.get('WHATSAPP_PHONE_ID')
  const useWaha = !!(wahaUrl && wahaKey)
  const useGreen = !useWaha && !!(greenId && greenToken)
  if (!useWaha && !useGreen && !(token && phoneId)) return 'off'
  if (!note.task_id) return 'no task'

  const { data: person } = await db.from('profiles').select('full_name, phone').eq('id', note.user_id).maybeSingle()
  const to = toWhatsAppNumber(person?.phone)
  if (!to) return 'no phone'

  const { data: task } = await db.from('tasks').select('title, due_at, given_by').eq('id', note.task_id).maybeSingle()
  if (!task) return 'no task'
  let giverId: string | null = task.given_by
  if (note.kind === 'tagged') {
    const { data: link } = await db.from('task_people').select('added_by')
      .eq('task_id', note.task_id).eq('user_id', note.user_id).maybeSingle()
    giverId = link?.added_by ?? giverId
  }
  const { data: giver } = giverId
    ? await db.from('profiles').select('full_name').eq('id', giverId).maybeSingle()
    : { data: null }

  if (useWaha) {
    // WAHA on the company's own free server: plain text from the linked WhatsApp number.
    const res = await fetch(`${wahaUrl!.replace(/\/+$/, '')}/api/sendText`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Api-Key': wahaKey! },
      body: JSON.stringify({
        session: Deno.env.get('WAHA_SESSION') || 'default',
        chatId: `${to}@c.us`,
        text: plainMessage({
          name: person?.full_name ?? null,
          kind: note.kind as WaKind,
          giver: giver?.full_name ?? null,
          title: task.title,
          dueAt: task.due_at,
          taskId: note.task_id,
          site: Deno.env.get('SITE_URL') || 'https://cvi-task-manager.pages.dev',
        }),
      }),
    })
    if (res.ok) return 'sent'
    const reason = (await res.text().catch(() => '')) || res.statusText
    console.error('waha failed', res.status, reason)
    return `error ${res.status}: ${reason.slice(0, 200)}`
  }

  if (useGreen) {
    // Green-API: plain text from the linked number. The instance's own host is on its
    // green-api.com page (for example https://7105.api.greenapi.com); the general one also works.
    const host = (Deno.env.get('GREENAPI_URL') || 'https://api.green-api.com').replace(/\/+$/, '')
    const res = await fetch(`${host}/waInstance${greenId}/sendMessage/${greenToken}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chatId: `${to}@c.us`,
        message: plainMessage({
          name: person?.full_name ?? null,
          kind: note.kind as WaKind,
          giver: giver?.full_name ?? null,
          title: task.title,
          dueAt: task.due_at,
          taskId: note.task_id,
          site: Deno.env.get('SITE_URL') || 'https://cvi-task-manager.pages.dev',
        }),
      }),
    })
    if (res.ok) return 'sent'
    const reason = (await res.text().catch(() => '')) || res.statusText
    console.error('green-api failed', res.status, reason)
    return `error ${res.status}: ${reason.slice(0, 200)}`
  }

  const version = Deno.env.get('WHATSAPP_API_VERSION') || 'v23.0'
  const res = await fetch(`https://graph.facebook.com/${version}/${phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(templateMessage({
      to,
      template: Deno.env.get('WHATSAPP_TEMPLATE') || 'cvi_task',
      language: Deno.env.get('WHATSAPP_LANG') || 'ar',
      name: person?.full_name ?? null,
      kind: note.kind as WaKind,
      giver: giver?.full_name ?? null,
      title: task.title,
      dueAt: task.due_at,
      taskId: note.task_id,
    })),
  })
  if (res.ok) return 'sent'
  const err = await res.json().catch(() => null)
  const reason = err?.error?.message ?? res.statusText
  console.error('whatsapp failed', res.status, reason)
  return `error ${res.status}: ${String(reason).slice(0, 200)}`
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

  if (note.kind === 'assigned' || note.kind === 'tagged') {
    const outcome = await sendWhatsApp(note).catch((e) => `error: ${(e as Error).message}`.slice(0, 200))
    if (outcome !== 'off') await db.from('notifications').update({ whatsapp: outcome }).eq('id', id)
  }

  const { data: devices } = await db.from('push_subscriptions').select('*').eq('user_id', note.user_id)
  if (!devices?.length) return new Response('no devices')

  const { data: task } = note.task_id
    ? await db.from('tasks').select('title, subject, priority, due_at, start_at, given_by, project_id').eq('id', note.task_id).maybeSingle()
    : { data: null }
  const url = note.url ?? (note.task_id ? `/?task=${note.task_id}` : '/')

  // A new task (or being added to one): say who gave it, and the details that matter at a glance.
  const isNewWork = !!task && (note.kind === 'assigned' || note.kind === 'tagged')
  let giverName: string | null = null
  let projectName: string | null = null
  let myPart: string | null = null
  if (isNewWork && task) {
    // His own part of the task, when the giver split it (0043; the column may not exist yet).
    if (note.kind === 'assigned') {
      const { data: row } = await db.from('task_team').select('part').eq('task_id', note.task_id).eq('user_id', note.user_id).eq('role', 'doer').maybeSingle()
      myPart = (row as { part?: string | null } | null)?.part?.trim() || null
    }
    let giverId: string | null = task.given_by
    if (note.kind === 'tagged') {
      const { data: link } = await db.from('task_people').select('added_by')
        .eq('task_id', note.task_id).eq('user_id', note.user_id).maybeSingle()
      giverId = link?.added_by ?? giverId
    }
    if (giverId && giverId !== note.user_id) {
      const { data: g } = await db.from('profiles').select('full_name').eq('id', giverId).maybeSingle()
      giverName = g?.full_name?.trim() || null
    }
    if (task.project_id) {
      const { data: p } = await db.from('projects').select('name').eq('id', task.project_id).maybeSingle()
      projectName = p?.name?.trim() || null
    }
  }

  await Promise.all(devices.map(async (device) => {
    const language: Language = device.language === 'en' ? 'en' : 'ar'
    const text = isNewWork && giverName
      ? textFor(language, `${note.kind}_by`, giverName)
      : textFor(language, note.kind, note.detail)
    const payload = JSON.stringify({
      title: task ? text : messages[language].appName,
      body: task
        ? (isNewWork ? newWorkBody(language, task, projectName, myPart)
          // A chat message: the start of what was written ("sender|task|message").
          : note.kind === 'chat' ? ((note.detail || '').split('|')[2] || task.title)
          : changeBody(language, note.kind, note.detail, task.title))
        : text,
      kind: note.kind,
      url,
      tag: note.task_id ?? note.kind,
    })
    try {
      await webpush.sendNotification(
        { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
        payload,
        { TTL: 86400, urgency: 'high' },
      )
    } catch (error) {
      // The device turned notifications off or removed the app.
      const status = (error as { statusCode?: number }).statusCode
      if (status === 404 || status === 410) {
        await db.from('push_subscriptions').delete().eq('endpoint', device.endpoint)
      } else {
        const reply = (error as { body?: string }).body ?? ''
        console.error('push failed', status, (error as Error).message, reply, device.endpoint.slice(0, 40))
      }
    }
  }))
  return new Response('sent')
})
