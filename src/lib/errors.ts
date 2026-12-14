/** Turn a database or network error into an i18n key the person can read. */
export function errorKey(e: unknown): string {
  const msg = (e as { message?: string })?.message ?? String(e)
  if (msg.includes('CHECKLIST_INCOMPLETE')) return 'errors.checklist'
  if (msg.includes('NEEDS_APPROVAL')) return 'errors.needsApproval'
  if (msg.includes('COMMENT_REQUIRED')) return 'errors.commentRequired'
  if (msg.includes('DEADLINE_REQUIRED')) return 'errors.deadlineRequired'
  if (msg.includes('ask for an extension')) return 'errors.askExtension'
  if (msg.includes('missing: link')) return 'errors.missingLink'
  if (msg.includes('missing: file')) return 'errors.missingFile'
  if (msg.includes('missing: answer')) return 'errors.missingAnswer'
  if (msg.includes('ROUND_CLOSED')) return 'errors.roundClosed'
  if (msg.includes('cannot assign to this person') || msg.includes('members can only create tasks')) return 'errors.cannotAssign'
  if (msg.includes('LEAD_MUST_BE_MANAGER')) return 'errors.leadMustBeManager'
  if (msg.includes('FILE_TOO_BIG') || msg.includes('maximum allowed size') || msg.includes('Payload too large')) return 'errors.fileTooBig'
  if (msg.includes('STORAGE_FULL')) return 'errors.storageFull'
  if (msg.includes('not invited')) return 'errors.notInvited'
  if (msg.includes('Invalid login')) return 'errors.badLogin'
  if (msg.includes('row-level security') || msg.includes('Only the') || msg.includes('only ')) return 'errors.notAllowed'
  if (msg.includes('Failed to fetch')) return 'errors.offline'
  return 'errors.generic'
}
