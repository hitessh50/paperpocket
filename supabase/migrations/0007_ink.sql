-- PaperPocket: handwritten ink on papers (notebook mode in the reader).
-- Paste all of this into Supabase → SQL Editor → Run. Safe to run more than once.

create table if not exists public.ink_pages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  paper_id uuid not null references public.papers (id) on delete cascade,
  page_number integer not null check (page_number > 0),
  strokes jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists ink_pages_user_updated_idx on public.ink_pages (user_id, updated_at);
create index if not exists ink_pages_paper_idx on public.ink_pages (paper_id);

drop trigger if exists ink_pages_touch on public.ink_pages;
create trigger ink_pages_touch before insert or update on public.ink_pages
  for each row execute function public.touch_updated_at();

alter table public.ink_pages enable row level security;
drop policy if exists "ink is private" on public.ink_pages;
create policy "ink is private" on public.ink_pages
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.owns_paper(paper_id));

select 'Ink is ready' as status;
