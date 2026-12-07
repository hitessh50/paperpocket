-- PaperPocket: personal (single-owner) mode.
-- Paste into Supabase → SQL Editor → Run, after you have created your account in the app.

-- 1. Confirm your account without the confirmation email.
update auth.users set email_confirmed_at = now() where email_confirmed_at is null;

-- 2. Close sign-ups: once one account exists, nobody else can create one.
create or replace function public.only_one_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from auth.users) then
    raise exception 'Sign-ups are closed: this PaperPocket already has an owner.';
  end if;
  return new;
end;
$$;

drop trigger if exists only_one_account on auth.users;
create trigger only_one_account
  before insert on auth.users
  for each row execute function public.only_one_account();

-- 3. Show the result: your email should appear with a confirmed time.
select email, email_confirmed_at from auth.users;
