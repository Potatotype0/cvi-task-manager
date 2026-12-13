-- ============================================================================
--  0032 — WhatsApp for a task given or a person added to a task.
--
--  send-push already receives every notification. For 'assigned' and 'tagged'
--  it now also sends a WhatsApp template message (Meta WhatsApp Cloud API) to
--  the person's phone from profiles.phone, and writes what happened here:
--  'sent', 'no phone', 'no task' or 'error …'. Empty while WhatsApp is not set up.
-- ============================================================================
alter table public.notifications add column if not exists whatsapp text;

comment on column public.notifications.whatsapp is
  'WhatsApp outcome for assigned/tagged: sent, no phone, no task, or error <status>: <reason>.';
