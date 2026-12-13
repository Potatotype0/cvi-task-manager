/**
 * WhatsApp buttons can only open a plain address: https://<site>/?task=<id>.
 * The app routes on the hash, so turn that into #/?task=<id> before it starts.
 * Returns the address to show, or null when nothing needs changing.
 */
export function hashLinkFromQuery(loc: { pathname: string; search: string; hash: string }): string | null {
  if (loc.hash && loc.hash !== '#' && loc.hash !== '#/') return null
  const task = new URLSearchParams(loc.search).get('task')
  if (!task || !/^[0-9a-f-]{36}$/i.test(task)) return null
  return `${loc.pathname}#/?task=${task}`
}
