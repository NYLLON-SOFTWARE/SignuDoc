-- Keyed by email: the signing link sent to the address is proof enough.

create table if not exists public.signer_signatures (
  email text primary key,
  image bytea not null,
  updated_at bigint not null
);

do $$
begin
  if to_regclass('public.saved_signatures') is not null then
    insert into public.signer_signatures (email, image, updated_at)
    select distinct on (lower(btrim(u.email)))
      lower(btrim(u.email)), s.image, s.updated_at
    from public.saved_signatures s
    join public."user" u on u.id = s.user_id
    where u."emailVerified"
    order by lower(btrim(u.email)), s.updated_at desc
    on conflict (email) do nothing;

    drop table public.saved_signatures;
  end if;
end $$;
