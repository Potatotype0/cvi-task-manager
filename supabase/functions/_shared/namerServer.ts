// Making a project's folder in pCloud and its row in the tracker. The rules are in namerCore.ts, the
// workbook in trackerXml.ts. Every step can run twice: what is already there is kept, only what is missing is added.
import { childPath, withinTop, type PcloudItem } from './pcloudCore.ts'
import {
  CODE_RE, COMPONENT_SECTIONS, MASTER_PATH, MASTER_SOW, MASTER_STRUCTURE, NAMER_BASE, NUMBERED_RE, SECTIONS, componentFolderName, listedName,
  lowestFree, namerWarnings, parseComponent, parseProject, projectFolderName, sectionOf, type KnownProject, type SectionKey,
} from './namerCore.ts'
import { TRACKER_FILE, addTrackerRows, distinctCities, readTracker, type Parts } from './trackerXml.ts'

export interface NamerTools {
  api(method: string, params: Record<string, string | number>): Promise<any>
  /** A file's bytes. */
  read(fileid: number): Promise<Uint8Array>
  /** Put a file in a folder, over the one with the same name (pCloud keeps the old one as a revision). */
  write(folderid: number, name: string, bytes: Uint8Array): Promise<{ size: number }>
  unzip(bytes: Uint8Array): Record<string, Uint8Array>
  zip(files: Record<string, Uint8Array>): Uint8Array
  /** The database, with the server's rights. */
  db: any
  topPath: string
  /** The folder of a project in the app, as a pCloud id (null: none, or not there). */
  projectFolder(projectId: string): Promise<number | null>
}
export interface FolderJob {
  id: string; project_id: string | null; kind: 'small' | 'big' | 'component'; number: number; section: SectionKey; code: string | null
  full_name: string; city: string | null; folder_name: string; parent_id: number; parent_path: string; folder_id: number | null
  details: Record<string, unknown>; state: 'running' | 'ready' | 'failed' | 'cancelled'; error: string | null
  tracker_state: 'none' | 'waiting' | 'written' | 'gone'; tracker_checked_at: string | null; tracker_adds: number; created_by: string | null; created_at: string
}
/** A refusal the person can act on. */
export const refuse = (error: string, more: Record<string, unknown> = {}) => Object.assign(new Error(error), { refusal: { error, ...more } })
const codeOf = (e: unknown) => (e as { code?: number | string }).code
const why = (e: unknown) => ((e as { detail?: string }).detail ?? (e as Error).message ?? 'error').slice(0, 300)
const EXISTS = 2004, NO_FOLDER = 2005
/** Excel keeps a ~$ file next to an open workbook. An old one was left behind by a crash. */
const LOCK_HOURS = 24
const WATCH_DAYS = 7, MAX_ADDS = 4

type Tree = Map<string, { id: number; folder: boolean; name: string }>
type Item = PcloudItem & { contents?: Item[]; hash?: number | string }

export function makeNamer(t: NamerTools) {
  const { api, db } = t
  const list = async (folderid: number, files = false): Promise<Item[]> =>
    (await api('listfolder', files ? { folderid } : { folderid, nofiles: 1 })).metadata.contents ?? []
  const sub = (items: Item[], name: string) => items.find((c) => c.isfolder && c.name === name) ?? items.find((c) => c.isfolder && c.name.toLowerCase() === name.toLowerCase())
  const done = async (q: PromiseLike<{ data: any; error: any }>) => { const { data, error } = await q; if (error) throw Object.assign(new Error(error.message), { code: error.code }); return data }
  const setJob = async (job: FolderJob, v: Partial<FolderJob> & Record<string, unknown>) => { Object.assign(job, v); await done(db.from('project_folders').update(v).eq('id', job.id)) }
  const inMinutes = (min: number) => new Date(Date.now() + min * 60e3).toISOString()

  /** P:\CVI and what is directly in it. */
  async function base() {
    if (!withinTop(`/${NAMER_BASE}`, t.topPath)) throw refuse('outside')
    const cvi = sub(await list(0), NAMER_BASE)
    if (!cvi) throw refuse('no-cvi-folder')
    const items = await list(cvi.folderid!, true)
    return { id: cvi.folderid!, items }
  }
  type Base = Awaited<ReturnType<typeof base>>
  const isProject = (name: string) => NUMBERED_RE.test(name) || !!parseComponent(name)
  const holders = (items: Item[], word: string) => items.filter((c) => c.isfolder && !isProject(c.name) && c.name.toLowerCase().includes(word)).sort((a, b) => (a.name < b.name ? -1 : 1))

  /** The category folder of a section: residential, then villas -> #2 Residential/Villas. */
  async function sectionFolder(b: Base, path: string[]) {
    const at = { id: b.id, path: `/${NAMER_BASE}` }
    for (const [i, word] of path.entries()) {
      const next = holders(i ? await list(at.id) : b.items, word)[0]
      if (!next) return null
      at.id = next.folderid!
      at.path = childPath(at.path, next.name)
    }
    return at
  }
  /** Every project folder: in P:\CVI, in the category folders, and in the folders inside those. */
  async function allProjects(b: Base): Promise<KnownProject[]> {
    const words = [...new Set(SECTIONS.map((s) => s.path[0]))]
    const found = b.items.filter((c) => c.isfolder && NUMBERED_RE.test(c.name)).map((c) => c.name)
    let level = [...new Map(words.flatMap((w) => holders(b.items, w)).map((c) => [c.folderid!, c])).values()]
    for (let depth = 0; depth < 4 && level.length; depth++) {
      const inside = (await Promise.all(level.map((c) => list(c.folderid!)))).flat().filter((c) => c.isfolder)
      found.push(...inside.filter((c) => NUMBERED_RE.test(c.name)).map((c) => c.name))
      level = inside.filter((c) => !isProject(c.name))
    }
    return found.map((n) => parseProject(n)!)
  }

  const XML = /\.(xml|rels)$/
  async function openTracker(b: Base) {
    const file = b.items.find((c) => !c.isfolder && c.name === TRACKER_FILE)
    if (!file) throw new Error('no-tracker')
    const zip = t.unzip(await t.read(file.fileid!)), text = new TextDecoder()
    const parts: Parts = Object.fromEntries(Object.entries(zip).filter(([k]) => XML.test(k)).map(([k, v]) => [k, text.decode(v)]))
    return { file, zip, parts, ...readTracker(parts) }
  }
  const openInExcel = (b: Base) => b.items.some((c) => !c.isfolder && c.name === `~$${TRACKER_FILE}` && Date.parse(c.modified ?? '') > Date.now() - LOCK_HOURS * 3600e3)

  /** The folder structure and templates every project starts from. */
  async function master(b: Base) {
    let items = b.items
    for (const name of MASTER_PATH) { const f = sub(items, name); if (!f) throw refuse('no-master'); items = await list(f.folderid!, true) }
    const structure = sub(items, MASTER_STRUCTURE), sow = items.find((c) => !c.isfolder && c.name === MASTER_SOW)
    if (!structure || !sow) throw refuse('no-master')
    return { structure: structure.folderid!, sow: sow.fileid! }
  }

  /** What the form needs: numbers in use, the next free one, known projects and cities. */
  async function info() {
    const b = await base()
    const [known, tracker, rows, jobs, places, ready] = await Promise.all([
      allProjects(b), openTracker(b).catch((e) => ({ numbers: null, cities: [] as string[], error: why(e) })),
      done(db.from('projects').select('code, location')) as Promise<{ code: string | null; location: string | null }[]>,
      done(db.from('project_folders').select('number, kind, state').in('state', ['running', 'failed'])) as Promise<FolderJob[]>,
      Promise.all(SECTIONS.map(async (s) => [s.key, (await sectionFolder(b, s.path))?.path ?? null] as const)),
      master(b).then(() => true, (e) => { if (e.refusal) return false; throw e }),
    ])
    const used = [...new Set([...known.map((p) => p.number), ...(tracker.numbers ?? []), ...rows.map((r) => Number(NUMBERED_RE.exec(r.code ?? '')?.[1] ?? 0)),
      ...jobs.filter((j) => j.kind !== 'component').map((j) => j.number)])].filter((n) => n > 0).sort((x, y) => x - y)
    return {
      b, known, used,
      // A tracker that cannot be read may hold numbers nobody else knows: then only past the highest one.
      next: tracker.numbers ? lowestFree(used) : (used[used.length - 1] ?? 0) + 1,
      cities: distinctCities([...tracker.cities, ...rows.map((r) => r.location ?? '')]),
      sections: Object.fromEntries(places) as Record<SectionKey, string | null>, master: ready, trackerError: 'error' in tracker ? tracker.error : null,
    }
  }

  const treeOf = (items: Item[], at = '', out: Tree = new Map()): Tree => {
    for (const c of items) {
      const path = at ? `${at}/${c.name}` : c.name
      out.set(path.toLowerCase(), { id: (c.isfolder ? c.folderid : c.fileid)!, folder: c.isfolder, name: c.name })
      if (c.isfolder) treeOf(c.contents ?? [], path, out)
    }
    return out
  }
  const wholeTree = async (folderid: number) => treeOf((await api('listfolder', { folderid, recursive: 1 })).metadata.contents ?? [])

  /** The standard structure, the templates and the SOW file with the folder's own name. */
  async function fill(job: FolderJob, folder: number, m: { structure: number; sow: number }) {
    const want = await wholeTree(m.structure)
    let have = await wholeTree(folder)
    if (!have.size) {
      await api('copyfolder', { folderid: m.structure, tofolderid: folder, copycontentonly: 1, noover: 1 })
      have = await wholeTree(folder)
    }
    // Anything a cut-off copy left out, folders before what is in them.
    for (const [path, w] of want) {
      if (have.has(path)) continue
      const up = path.includes('/') ? have.get(path.slice(0, path.lastIndexOf('/')))!.id : folder
      if (w.folder) have.set(path, { ...w, id: Number((await api('createfolderifnotexists', { folderid: up, name: w.name })).metadata.folderid) })
      else { await api('copyfile', { fileid: w.id, tofolderid: up, toname: w.name, noover: 1 }).catch((e) => { if (codeOf(e) !== EXISTS) throw e }); have.set(path, w) }
    }
    const sow = have.get('sup/sow'), name = `${job.folder_name}.xlsx`
    if (sow && !have.has(`sup/sow/${name.toLowerCase()}`)) {
      await api('copyfile', { fileid: m.sow, tofolderid: sow.id, toname: name, noover: 1 }).catch((e) => { if (codeOf(e) !== EXISTS) throw e })
    }
  }

  /** Do whatever is still to do for one folder. Stops at the first problem and writes it down. */
  async function finish(job: FolderJob, fresh: boolean): Promise<FolderJob> {
    const mine = await done(db.from('project_folders').update({ busy_until: inMinutes(4) }).eq('id', job.id)
      .or(`busy_until.is.null,busy_until.lt.${new Date().toISOString()}`).select('id'))
    if (!mine?.length) throw refuse('busy')
    try {
      const m = job.kind === 'big' ? null : await master(await base())
      if (!job.folder_id) {
        let id: number
        try { id = Number((await api('createfolder', { folderid: job.parent_id, name: job.folder_name })).metadata.folderid) }
        catch (e) {
          const there = codeOf(e) === EXISTS && !fresh ? sub(await list(job.parent_id), job.folder_name) : undefined
          // Made by us just before we were cut off: still empty. Anything else is somebody's folder.
          if (!there || (await list(there.folderid!, true)).length) throw codeOf(e) === EXISTS ? refuse('folder-exists') : e
          id = there.folderid!
        }
        await setJob(job, { folder_id: id })
      }
      if (job.kind !== 'component' && !job.project_id) {
        const s = sectionOf(job.section)!, code = `${String(job.number).padStart(3, '0')}-${s.code}-${job.code}`
        const path = childPath(job.parent_path, job.folder_name)
        const add = (details: Record<string, unknown>) => done(db.from('projects').insert({
          code, name: listedName(job.full_name), type: s.type, status: 'active', location: job.city, created_by: job.created_by,
          folder_id: job.folder_id, folder_path: `P:${path.replace(/\//g, '\\')}`, ...details,
        }).select('id').single())
        const row = await add(job.details).catch(async (e) => {
          // Added a moment before we were cut off, or by ProjectNamer.
          const had = codeOf(e) === '23505' ? await done(db.from('projects').select('id').eq('code', code).maybeSingle()) : null
          // Or its company or lead was removed meanwhile: the folder is there, so the project goes in without them.
          return had ?? add({})
        })
        await setJob(job, { project_id: row.id })
      }
      if (m) await fill(job, job.folder_id!, m)
      await setJob(job, { state: 'ready', error: null, busy_until: null })
    } catch (e) {
      // No folder was made and pCloud said why: nothing to finish, and the number is free again. Without an answer
      // the folder may be there after all, so that can be finished.
      const refused = (e as any).refusal ?? codeOf(e) !== undefined
      const over = !job.folder_id && refused && (fresh || (e as any).refusal?.error === 'folder-exists')
      await setJob(job, { state: over ? 'cancelled' : 'failed', error: (e as any).refusal?.error ?? why(e), busy_until: null })
      if (!job.folder_id || (job.kind !== 'component' && !job.project_id)) throw e
      console.error('project folder', job.id, why(e))
    }
    return job
  }

  const text = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
  const start = async (row: Record<string, unknown>) => {
    try { return await done(db.from('project_folders').insert(row).select('*').single()) as FolderJob }
    catch (e) { throw codeOf(e) === '23505' ? refuse('number-taken') : e }
  }

  async function createProject(q: any, by: { id: string; department_id: string | null }) {
    const name = text(q.name, 150), code = text(q.code, 10).toUpperCase(), city = text(q.city, 60), number = Number(q.number), s = sectionOf(q.section)
    if (!name) throw refuse('no-name')
    if (!CODE_RE.test(code)) throw refuse('bad-code')
    if (!city) throw refuse('no-city')
    if (!s) throw refuse('bad-request')
    if (!Number.isInteger(number) || number < 1 || number > 999) throw refuse('bad-number')
    const now = await info()
    if (now.used.includes(number)) throw refuse('number-taken', { next: now.next })
    const place = await sectionFolder(now.b, s.path)
    if (!place) throw refuse('no-category')
    if (!q.big && !now.master) throw refuse('no-master')
    const warnings = namerWarnings(name, code, now.known)
    if (warnings.length && !q.confirmed) throw refuse('confirm', { warnings })
    const folder_name = projectFolderName(number, s.code, code, name)
    const job = await start({
      kind: q.big ? 'big' : 'small', number, section: s.key, code, full_name: name, city, folder_name, parent_id: place.id, parent_path: place.path, created_by: by.id,
      details: { company_id: q.company_id || null, lead_id: q.lead_id || null, department_id: by.department_id },
    })
    await finish(job, true)
    await syncTracker(true).catch((e) => console.error('tracker', why(e)))
    return job
  }

  async function components(projectId: string) {
    const id = await t.projectFolder(projectId)
    if (!id) throw refuse('no-project-folder')
    const known = (await list(id)).filter((c) => c.isfolder).map((c) => parseComponent(c.name)).filter((c): c is KnownProject => !!c).sort((x, y) => x.number - y.number)
    return { id, known, next: Math.max(0, ...known.map((c) => c.number)) + 1 }
  }
  async function createComponent(q: any, by: { id: string }, pathOf: (id: number) => Promise<string>) {
    const name = text(q.name, 150), number = Number(q.number), s = sectionOf(q.section)
    if (!name) throw refuse('no-name')
    if (!s || !COMPONENT_SECTIONS.includes(s.key)) throw refuse('bad-request')
    if (!Number.isInteger(number) || number < 1 || number > 99) throw refuse('bad-number')
    const at = await components(String(q.projectid ?? ''))
    if (at.known.some((c) => c.number === number)) throw refuse('number-taken', { next: at.next })
    const warnings = namerWarnings(name, '', at.known)
    if (warnings.length && !q.confirmed) throw refuse('confirm', { warnings })
    const job = await start({
      kind: 'component', number, section: s.key, full_name: name, folder_name: componentFolderName(number, s.code, name), parent_id: at.id, parent_path: await pathOf(at.id),
      project_id: String(q.projectid), tracker_state: 'none', created_by: by.id,
    })
    return finish(job, true)
  }

  async function finishById(id: string) {
    const job = await done(db.from('project_folders').select('*').eq('id', id).maybeSingle()) as FolderJob | null
    if (!job || job.state === 'cancelled') throw refuse('missing')
    if (job.state !== 'ready') await finish(job, false)
    await syncTracker(true).catch((e) => console.error('tracker', why(e)))
    return job
  }

  /**
   * Put the waiting rows in the tracker, and look after the new ones for a week: somebody who had the file
   * open in Excel and saves later takes our row out again. Does nothing (one small question) when none is due.
   */
  async function syncTracker(now = false) {
    const ago = (min: number) => new Date(Date.now() - min * 60e3).toISOString()
    const rows = (await done(db.from('project_folders').select('*').eq('state', 'ready').in('tracker_state', ['waiting', 'written'])
      .gte('created_at', ago(60 * 24 * 60)).order('number').limit(200)) as FolderJob[])
    const due = rows.filter((r) => r.tracker_state === 'waiting' ? now || !r.tracker_checked_at || r.tracker_checked_at < ago(5)
      : r.created_at > ago(WATCH_DAYS * 24 * 60) && r.tracker_adds < MAX_ADDS && (r.tracker_checked_at ?? '') < ago(60))
    if (!due.length) return
    const mine = await done(db.from('pcloud_config').update({ tracker_busy_until: inMinutes(2) }).eq('id', 1)
      .or(`tracker_busy_until.is.null,tracker_busy_until.lt.${new Date().toISOString()}`).select('id'))
    if (!mine?.length) return
    const checked = () => ({ tracker_checked_at: new Date().toISOString() })
    try {
      const b = await base()
      if (openInExcel(b)) throw new Error('open')
      const tr = await openTracker(b)
      const add: FolderJob[] = []
      for (const r of due) {
        if (tr.numbers.includes(r.number)) { await setJob(r, { tracker_state: 'written', tracker_error: null, ...checked() }); continue }
        const [project, folder] = await Promise.all([
          r.project_id ? done(db.from('projects').select('id, deleted_at').eq('id', r.project_id).maybeSingle()) : null,
          list(r.folder_id!).then(() => true, (e) => { if (codeOf(e) === NO_FOLDER) return false; throw e }),
        ])
        if (!project || project.deleted_at || !folder) await setJob(r, { tracker_state: 'gone', ...checked() })
        else add.push(r)
      }
      if (!add.length) return
      const changed = addTrackerRows(tr.parts, add.map((r) => ({
        number: r.number, name: r.full_name, category: sectionOf(r.section)!.category, city: r.city ?? '',
        folder: `P:${childPath(r.parent_path, r.folder_name).replace(/\//g, '\\')}`,
        day: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad' }).format(new Date(r.created_at)),
      })))
      const files = { ...tr.zip }, enc = new TextEncoder()
      for (const [k, v] of Object.entries(changed)) { if (v) files[k] = enc.encode(v); else delete files[k] }
      const bytes = t.zip(files)
      // Read the new file back before it goes anywhere: every old number and every new one must be in it.
      const back = t.unzip(bytes), dec = new TextDecoder()
      const seen = readTracker(Object.fromEntries(Object.entries(back).filter(([k]) => XML.test(k)).map(([k, v]) => [k, dec.decode(v)]))).numbers
      if (seen.length !== tr.numbers.length + add.length || [...tr.numbers, ...add.map((r) => r.number)].some((n) => !seen.includes(n))) throw new Error('tracker-check')

      const stamp = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baghdad', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
        .format(new Date()).replace(/[-:]/g, '').replace(/\D+/, '_') + `_${String(Date.now() % 1000).padStart(3, '0')}`
      const backups = Number((await api('createfolderifnotexists', { folderid: b.id, name: '_TrackerBackups' })).metadata.folderid)
      await api('copyfile', { fileid: tr.file.fileid!, tofolderid: backups, toname: TRACKER_FILE.replace('.xlsx', `_${stamp}.xlsx`), noover: 1 })
      // Opened or saved by somebody while we worked: leave it, the next try starts from their version.
      const again = { id: b.id, items: await list(b.id, true) }
      const live = again.items.find((c) => !c.isfolder && c.name === TRACKER_FILE)
      if (openInExcel(again)) throw new Error('open')
      if (String(live?.hash) !== String(tr.file.hash)) throw new Error('changed')
      const put = await t.write(b.id, TRACKER_FILE, bytes)
      if (put.size !== bytes.length) throw new Error('tracker-upload')
      for (const r of add) await setJob(r, { tracker_state: 'written', tracker_error: null, tracker_adds: r.tracker_adds + 1, ...checked() })
    } catch (e) {
      for (const r of due) if (r.tracker_state === 'waiting') await setJob(r, { tracker_error: why(e), ...checked() })
      if (!['open', 'changed'].includes((e as Error).message)) throw e
    } finally {
      await db.from('pcloud_config').update({ tracker_busy_until: null }).eq('id', 1)
    }
  }

  return { info, createProject, components, createComponent, finishById, syncTracker }
}
