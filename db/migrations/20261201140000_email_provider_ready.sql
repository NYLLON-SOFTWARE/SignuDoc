-- Which delivery provider earned email_ready_at, so switching from Resend
-- to SendGrid (or the other way) requires a fresh successful check.
--
-- email_send_idempotency keeps SendGrid deliveries from repeating when a
-- scheduled notice is retried after the provider accepted the message but
-- before the job could record that it was sent (Resend does this with its
-- own Idempotency-Key).

alter table public.app_settings
  add column if not exists email_ready_provider text;

alter table public.app_settings
  drop constraint if exists app_settings_email_ready_provider_check;

alter table public.app_settings
  add constraint app_settings_email_ready_provider_check
  check (
    email_ready_provider is null
    or email_ready_provider in ('resend', 'sendgrid')
  );

create table if not exists public.email_send_idempotency (
  idempotency_key text primary key,
  message_id text,
  created_at bigint not null
);

create index if not exists email_send_idempotency_created_at_idx
  on public.email_send_idempotency (created_at);
