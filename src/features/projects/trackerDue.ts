import type { ProjectFolder } from '@/lib/types'

const HOUR = 3600e3
/** Is there a tracker row to put in, or one from this week to look at again (Excel may have erased it)? */
export const trackerDue = (rows: ProjectFolder[], now = Date.now()) => rows.some((r) => r.state === 'ready' && (r.tracker_state === 'waiting'
  || (r.tracker_state === 'written' && Date.parse(r.created_at) > now - 7 * 24 * HOUR && Date.parse(r.tracker_checked_at ?? r.created_at) < now - HOUR)))
