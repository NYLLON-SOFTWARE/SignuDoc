-- Folder admins: a member of a folder who also manages who is in it.
--
-- team_members gains a role. Everyone already in a folder stays a plain
-- member; an administrator of the install picks the folder admins. The role
-- belongs to one folder: holding it in one says nothing about any other.
-- See src/lib/teams.ts.
--
-- Safe to run again: the column is added only when missing, and the check
-- is replaced with itself.
--
-- To roll back: `alter table public.team_members drop column role;` after
-- returning to a release that does not read it. Every folder admin becomes a
-- plain member again and nobody loses access to an agreement.

alter table public.team_members
  add column if not exists role text not null default 'member';

alter table public.team_members
  drop constraint if exists team_members_role_check;

alter table public.team_members
  add constraint team_members_role_check
    check (role in ('member', 'admin'));
