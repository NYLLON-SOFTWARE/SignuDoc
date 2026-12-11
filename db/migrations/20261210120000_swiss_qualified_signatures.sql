-- Qualified electronic signatures under Swiss law (ZertES): a fourth
-- signature level, qualified_ch, next to simple, advanced and qualified
-- (EU, eIDAS). EU and Swiss qualified signatures do not recognise each
-- other, so the sender chooses which one an envelope asks for.

alter table public.envelopes
  drop constraint if exists envelopes_signature_level_check;

alter table public.envelopes
  add constraint envelopes_signature_level_check
    check (
      signature_level in ('simple', 'advanced', 'qualified', 'qualified_ch')
      and (signature_level = 'simple') = (signature_provider is null)
    );

alter table public.provider_signing_sessions
  drop constraint if exists provider_signing_sessions_level_check;

alter table public.provider_signing_sessions
  add constraint provider_signing_sessions_level_check
    check (level in ('advanced', 'qualified', 'qualified_ch'));
