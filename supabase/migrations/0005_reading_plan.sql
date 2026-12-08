-- PaperPocket: the day-by-day reading plan.
-- Paste all of this into Supabase → SQL Editor → Run. Safe to run more than once.

create table if not exists public.reading_plan (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  paper_id uuid references public.papers (id) on delete cascade,
  title text,
  day date not null,
  goal text,
  done_at timestamptz,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  constraint reading_plan_paper_or_title check (paper_id is not null or coalesce(trim(title), '') <> '')
);
create index if not exists reading_plan_user_updated_idx on public.reading_plan (user_id, updated_at);
create index if not exists reading_plan_user_day_idx on public.reading_plan (user_id, day) where deleted_at is null;

drop trigger if exists reading_plan_touch on public.reading_plan;
create trigger reading_plan_touch before insert or update on public.reading_plan
  for each row execute function public.touch_updated_at();

alter table public.reading_plan enable row level security;
drop policy if exists "reading plan is private" on public.reading_plan;
create policy "reading plan is private" on public.reading_plan
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and (paper_id is null or public.owns_paper(paper_id)));

select 'Reading plan is ready' as status;
