// pCloud for everyone signed in to CVI Tasks, through the ONE company connection the admin made
// (0021_pcloud_company.sql). The key stays here on the server; browsers never see it.
//
//   POST { action: 'list', folderid?, fromRoot? }  -> a folder's sub-folders and files
//   POST { action: 'link', fileid }                -> a short-lived download link
//
// Needs a signed-in, active CVI Tasks person (deploy WITH JWT verification). Everything stays inside
// the admin's top folder; only the admin may browse from the real root (to choose that top folder).
import { createClient } from 'npm:@supabase/supabase-js@2'

// ── core: an exact copy of supabase/functions/_shared/pcloudCore.ts, kept in step by
// tests/unit/pcloudCore.test.ts, so this one file can be pasted into the Supabase dashboard. ──
export interface PcloudItem {
  isfolder: boolean; folderid?: number; fileid?: number; name: string
  size?: number; modified?: string; parentfolderid?: number
}
export interface Listing {
  id: number; name: string; parentId: number | null
  folders: { id: number; name: string }[]
  files: { id: number; name: string; ext: string; size: number; modified: string | null }[]
}

export const fileExt = (name: string) => { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(i + 1).toLowerCase() : '' }

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, undefined, { numeric: true })

/** pCloud's listfolder metadata → what the app shows: sub-folders, then files, each sorted by name. */
export function toListing(m: PcloudItem & { contents?: PcloudItem[] }): Listing {
  const c = m.contents ?? []
  return {
    id: m.folderid ?? 0,
    name: m.name ?? '/',
    parentId: m.parentfolderid ?? null,
    folders: c.filter((x) => x.isfolder).map((x) => ({ id: x.folderid!, name: x.name })).sort(byName),
    files: c.filter((x) => !x.isfolder).map((x) => ({
      id: x.fileid ?? 0, name: x.name, ext: fileExt(x.name), size: x.size ?? 0,
      modified: x.modified ? new Date(x.modified).toISOString() : null,
    })).sort(byName),
  }
}

/**
 * Is `folderId` the top folder or somewhere under it? Walks up the parents (parentOf asks pCloud,
 * null = the root). The whole pCloud (top 0) allows everything. Stops after 64 steps.
 */
export async function insideTop(folderId: number, top: number, parentOf: (id: number) => Promise<number | null>) {
  if (top === 0 || folderId === top) return true
  let id: number | null = folderId
  for (let i = 0; i < 64 && id !== null && id !== 0; i++) {
    id = await parentOf(id)
    if (id === top) return true
  }
  return false
}

/** Errors that mean the company key no longer works: the admin must connect again. */
export const TOKEN_GONE = [1000, 2000, 2094, 2095]
// ── end of core ──

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const URL_ = Deno.env.get('SUPABASE_URL')!
const server = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

// Folder → parent, remembered while this copy of the function is warm (folders rarely move).
const parents = new Map<number, number | null>()

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return reply('ok')
  if (req.method !== 'POST') return reply({ error: 'method' }, 405)

  // Who is asking? Their own CVI Tasks sign-in, checked by Supabase.
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const { data: who } = await server.auth.getUser(jwt)
  if (!who?.user) return reply({ error: 'signed-out' }, 401)
  const { data: me } = await server.from('profiles').select('role, active').eq('id', who.user.id).maybeSingle()
  if (!me?.active) return reply({ error: 'signed-out' }, 401)

  const { data: cfg } = await server.from('pcloud_config').select('token, host, top_folder_id').eq('id', 1).maybeSingle()
  if (!cfg) return reply({ error: 'not-connected' }, 409)
  const top = Number(cfg.top_folder_id) || 0

  const api = async (method: string, params: Record<string, string | number>) => {
    const q = new URLSearchParams({ access_token: cfg.token, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) })
    const j = await (await fetch(`https://${cfg.host}/${method}?${q}`)).json()
    if (j.result !== 0) throw Object.assign(new Error(`pcloud-${j.result}`), { code: j.result })
    return j
  }
  const parentOf = async (id: number) => {
    if (parents.has(id)) return parents.get(id)!
    const j = await api('listfolder', { folderid: id, nofiles: 1 })
    const p = j.metadata.parentfolderid ?? null
    parents.set(id, p)
    return p
  }

  let body: { action?: string; folderid?: number; fileid?: number; fromRoot?: boolean }
  try { body = await req.json() } catch { return reply({ error: 'bad-request' }, 400) }

  try {
    if (body.action === 'list') {
      const fromRoot = !!body.fromRoot && me.role === 'admin'
      const start = fromRoot ? 0 : top
      const id = Number.isFinite(body.folderid) ? Number(body.folderid) : start
      if (!fromRoot && !(await insideTop(id, top, parentOf))) return reply({ error: 'outside' }, 403)
      const j = await api('listfolder', { folderid: id })
      const listing = toListing(j.metadata)
      for (const f of listing.folders) parents.set(f.id, id)
      return reply({ ...listing, atStart: id === start })
    }
    if (body.action === 'link') {
      const fileid = Number(body.fileid)
      if (!Number.isFinite(fileid) || fileid <= 0) return reply({ error: 'bad-request' }, 400)
      const st = await api('stat', { fileid })
      if (!(await insideTop(Number(st.metadata.parentfolderid ?? 0), top, parentOf))) return reply({ error: 'outside' }, 403)
      const l = await api('getfilelink', { fileid, forcedownload: 1 })
      return reply({ url: `https://${l.hosts[0]}${l.path}`, name: st.metadata.name })
    }
    return reply({ error: 'bad-request' }, 400)
  } catch (e) {
    const code = (e as { code?: number }).code
    if (code !== undefined && TOKEN_GONE.includes(code)) return reply({ error: 'token-expired' }, 409)
    if (code === 2005 || code === 2009) return reply({ error: 'missing' }, 404)
    return reply({ error: (e as Error).message }, 502)
  }
})
