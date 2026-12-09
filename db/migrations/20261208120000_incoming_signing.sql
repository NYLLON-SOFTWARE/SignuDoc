-- Incoming documents: a signed-in colleague sees the envelopes waiting on
-- them on the dashboard and opens a fresh signing link from there.
--
-- * audit_events: a new kind, signing_link_issued, for a signer who opened a
--   new link from their account. The link the invitation email carried stops
--   working when that happens, so the sender's trail says so.
-- * idx_signers_incoming_email: the dashboard looks signers up by email
--   address alone. idx_signers_envelope_email_name leads with the envelope,
--   so it cannot serve that lookup. Only people still to act are indexed.

alter table public.audit_events
  drop constraint if exists audit_events_event_check;

alter table public.audit_events
  add constraint audit_events_event_check
    check (event in (
      'created',
      'sent',
      'viewed',
      'consented',
      'verified',
      'verification_failed',
      'signed',
      'declined',
      'reminded_manual',
      'email_sent',
      'completed',
      'voided',
      'deadline_changed',
      'expired',
      'reminded_auto',
      'reauthentication_failed',
      'copied',
      'signer_corrected',
      'approved',
      'rejected',
      'signing_link_issued'
    ));

create index if not exists idx_signers_incoming_email
  on public.signers (lower(btrim(email)))
  where role in ('signer', 'approver')
    and status in ('pending', 'notified');
