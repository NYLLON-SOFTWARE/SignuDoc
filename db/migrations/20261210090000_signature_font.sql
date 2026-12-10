-- The font a typed signature or initials was written in, as one of the ids in
-- src/lib/signature-fonts.ts. Null for anything else and for what was typed
-- before the signer could choose, which is drawn in the default font, Great
-- Vibes, as it always was. A new id needs no migration: the application
-- draws any id it does not know in the default.

alter table public.fields
  add column if not exists signature_font text;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'fields_signature_font_only_typed'
      and conrelid = 'public.fields'::regclass
  ) then
    alter table public.fields
      add constraint fields_signature_font_only_typed
        -- coalesce: a null input_method makes the comparison null, which a
        -- check lets through.
        check (
          signature_font is null
          or coalesce(input_method = 'typed', false)
        ),
      add constraint fields_signature_font_format
        check (signature_font is null or signature_font ~ '^[a-z0-9-]{1,40}$');
  end if;
end
$$;
