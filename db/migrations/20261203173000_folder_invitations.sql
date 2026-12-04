create table public.folder_invitations (
  id uuid primary key,
  folder_id text not null references public.teams(id) on delete cascade,
  email text not null check (email = lower(email)),
  expires_at bigint not null,
  invited_by_folder_admin text,
  unique (folder_id, email),
  foreign key (folder_id, invited_by_folder_admin)
    references public.team_members(team_id, user_id) on delete cascade
);
