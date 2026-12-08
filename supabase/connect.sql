-- PaperPocket: connect cloud sync (personal, single-owner).
-- Paste all of this into Supabase → SQL Editor → Run. Safe to run more than once.

-- 1. Bring the database up to date (folders inside folders).
alter table public.collections
  add column if not exists parent_id uuid references public.collections(id) on delete set null;
create index if not exists collections_parent_idx on public.collections(parent_id);

-- 2. First run only: remove earlier test accounts that never stored anything, so you can
--    start fresh. (Any account that owns a paper is always kept.)
drop trigger if exists only_one_account on auth.users;
do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'paperpocket_owner_only') then
    delete from auth.users u where not exists (select 1 from public.papers p where p.user_id = u.id);
  end if;
end;
$$;

-- 3. New accounts are confirmed straight away (no email to click), and only ONE account can
--    ever exist: once you've signed up, nobody else can.
create or replace function public.paperpocket_owner_only()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from auth.users) then
    raise exception 'Sign-ups are closed: this PaperPocket already has an owner.';
  end if;
  new.email_confirmed_at := coalesce(new.email_confirmed_at, now());
  return new;
end;
$$;

drop trigger if exists paperpocket_owner_only on auth.users;
create trigger paperpocket_owner_only
  before insert on auth.users
  for each row execute function public.paperpocket_owner_only();

-- 4. Done. This should list no accounts yet (or only one that already holds papers).
select email, email_confirmed_at from auth.users;
