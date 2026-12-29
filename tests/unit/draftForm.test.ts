import { describe, expect, it } from 'vitest'
import { draftTitle, formOf, needsWindow, noteDoc, packForm, type DraftForm } from '@/features/drafts/form'

const empty = { subject: '', start: null, folder: '', folderId: null, folderTyped: false, files: [], split: false, parts: {}, steps: [], fileTypes: [], note: null }

describe('a draft keeps the whole window', () => {
  it('comes back exactly as it was left', () => {
    const full = {
      subject: 'Facade', start: '2026-12-30T05:00:00.000Z', folder: 'P:\\116', folderId: 7, folderTyped: true,
      files: [{ file_id: 1, name: 'a.pdf', path: 'P:\\a.pdf', ext: 'pdf', size: 3 }], split: true, parts: { u1: 'Doors' },
      steps: [{ id: 's1', text: 'Check doors', member_id: 'u1' }], fileTypes: ['pdf' as const], note: null,
    }
    // Through the database and back.
    const stored = JSON.parse(JSON.stringify(packForm(full))) as DraftForm
    expect(formOf({ form: stored, notes: 'Subject: Facade' })).toEqual(full)
  })
  it('holds only what was filled in, and nothing for an empty form', () => {
    expect(packForm(empty)).toEqual({})
    expect(packForm({ ...empty, subject: 'Facade' })).toEqual({ subject: 'Facade' })
  })
  it("a project's own folder is not kept: the project may move", () => {
    expect(packForm({ ...empty, folder: 'P:\\116', folderId: 7 })).toEqual({})
  })
})

describe('drafts from a list or from before (0055)', () => {
  it('open with an empty form and keep their note', () => {
    expect(formOf({ form: null, notes: 'Check with STR' })).toEqual({ ...empty, note: 'Check with STR' })
    expect(formOf({ notes: null })).toEqual(empty)
  })
  it('the note survives being opened and saved again', () => {
    const once = formOf({ form: null, notes: 'Check with STR' })
    expect(formOf({ form: packForm(once), notes: 'Check with STR · Subject: x' }).note).toBe('Check with STR')
  })
  it('only a draft with more than its note must be created from its window', () => {
    expect([{ form: null }, { form: {} }, { form: { note: 'x' } }, { form: { subject: 'x' } }].map(needsWindow)).toEqual([false, false, false, true])
  })
  it('become a task under the same title and description as publishing gives', () => {
    expect(draftTitle({ section: 'Plan', sub_section: 'Ground Floor' }, 'Walls')).toBe('Ground Floor · Walls')
    expect(draftTitle({ section: 'Plan', sub_section: ' ' }, 'Walls')).toBe('Plan · Walls')
    expect(draftTitle({ section: null, sub_section: null }, 'Walls')).toBe('Walls')
    expect(noteDoc('Check')).toEqual({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Check' }] }] })
    expect(noteDoc(null)).toBeNull()
  })
})
