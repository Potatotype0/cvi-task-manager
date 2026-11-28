/** Iraqi numbers: 07xx… locally, 9647xx… internationally. */
function toInternational(phone: string | null): string | null {
  let d = (phone ?? '').replace(/\D/g, '')
  if (d.startsWith('00')) d = d.slice(2)
  if (d.startsWith('0')) d = '964' + d.slice(1)
  return d.length >= 10 ? d : null
}

/** Free "Send on WhatsApp" link: opens WhatsApp with the text, to the person when we know their number. */
export function whatsappLink(phone: string | null, text: string): string {
  const n = toInternational(phone)
  return `https://wa.me/${n ?? ''}?text=${encodeURIComponent(text)}`
}

/** The text sent with a task: title, deadline and a link that opens it in the app. */
export function taskMessage(title: string, due: string | null, taskId: string, origin: string) {
  return [title, due, `${origin}#/?task=${taskId}`].filter(Boolean).join('\n')
}
