// WhatsApp helpers shared by send-push and the unit tests (send-push/index.ts keeps an exact copy).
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
