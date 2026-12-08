-- PaperPocket: let anyone sign up and sign in, with no confirmation email to click.
-- Paste all of this into Supabase → SQL Editor → Run. Safe to run more than once.
-- Each account still only ever sees its own papers and notes.

-- 1. Bring the database up to date (folders inside folders).
alter table public.collections
  add column if not exists parent_id uuid references public.collections(id) on delete set null;
create index if not exists collections_parent_idx on public.collections(parent_id);

-- 2. Remove the old "only one account" locks.
drop trigger if exists only_one_account on auth.users;
drop trigger if exists paperpocket_owner_only on auth.users;
drop function if exists public.only_one_account();
drop function if exists public.paperpocket_owner_only();

-- 3. Confirm every account that is already waiting for an email.
update auth.users set email_confirmed_at = now() where email_confirmed_at is null;

-- 4. Confirm new accounts automatically the moment they're created.
create or replace function public.paperpocket_auto_confirm()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.email_confirmed_at := coalesce(new.email_confirmed_at, now());
  return new;
end;
$$;

drop trigger if exists paperpocket_auto_confirm on auth.users;
create trigger paperpocket_auto_confirm
  before insert on auth.users
  for each row execute function public.paperpocket_auto_confirm();

-- 5. Done: every account listed below should have a date (= confirmed).
select email, email_confirmed_at from auth.users;
