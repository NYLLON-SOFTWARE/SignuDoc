-- A stamp field: the signer places an image of their stamp (a company seal,
-- a personal stamp), the way they upload a signature. A signed-in account
-- can keep one saved stamp, like its saved signature; deleted with the
-- account.

alter table public.fields
  drop constraint if exists fields_type_check;

alter table public.fields
  add constraint fields_type_check check (
    type in (
      'signature',
      'initials',
      'date',
      'name',
      'text',
      'checkbox',
      'number',
      'dropdown',
      'radio',
      'stamp'
    )
  );

create table if not exists public.saved_stamps (
  user_id text primary key references public."user"(id) on delete cascade,
  image bytea not null,
  updated_at bigint not null
);
