-- PaperPocket: complete database setup. Paste all of this into Supabase → SQL Editor → Run.
-- Generated from supabase/migrations/. Safe to run more than once.

-- ===== supabase/migrations/0001_init.sql =====
-- PaperPocket schema
-- Run once in the Supabase SQL editor (or `supabase db push`).
--
-- Design notes
--  * Every user-owned table carries user_id + RLS policies scoped to auth.uid().
--  * Rows are soft-deleted (deleted_at) so deletions sync to offline devices.
--  * updated_at is stamped by the server on every write; clients pull by it.
--  * PDFs live in the private "papers" storage bucket under <user_id>/<paper_id>.pdf,
--    never inside table rows.

-- gen_random_uuid() is built into PostgreSQL 13+, so no extension is required.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Users (profile mirror of auth.users)
-- ---------------------------------------------------------------------------

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  display_name text,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Papers
-- ---------------------------------------------------------------------------

create table if not exists public.papers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 1000),
  authors text[] not null default '{}',
  abstract text,
  publication text,
  publication_date text check (publication_date is null or publication_date ~ '^\d{4}(-\d{2}(-\d{2})?)?$'),
  doi text,
  arxiv_id text,
  keywords text[] not null default '{}',
  source_url text,
  pdf_url text,
  pdf_storage_path text,
  file_hash text,
  file_size bigint check (file_size is null or file_size >= 0),
  page_count integer check (page_count is null or page_count >= 0),
  metadata_source text,
  reading_status text not null default 'queue' check (reading_status in ('queue', 'reading', 'completed')),
  last_read_page integer not null default 1 check (last_read_page >= 1),
  last_read_offset real not null default 0 check (last_read_offset between 0 and 1),
  reading_progress real not null default 0 check (reading_progress between 0 and 1),
  last_opened_at timestamptz,
  completed_at timestamptz,
  is_favorite boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists papers_user_updated_idx on public.papers (user_id, updated_at);
create index if not exists papers_user_status_idx on public.papers (user_id, reading_status) where deleted_at is null;
create index if not exists papers_user_opened_idx on public.papers (user_id, last_opened_at desc) where deleted_at is null;
create index if not exists papers_user_doi_idx on public.papers (user_id, doi) where doi is not null and deleted_at is null;
create index if not exists papers_user_hash_idx on public.papers (user_id, file_hash) where file_hash is not null and deleted_at is null;
create index if not exists papers_fts_idx on public.papers
  using gin (to_tsvector('english', coalesce(title, '') || ' ' || coalesce(abstract, '') || ' ' || coalesce(publication, '')));

-- ---------------------------------------------------------------------------
-- Extracted text (one array element per page) — used for search and reflow mode
-- ---------------------------------------------------------------------------

create table if not exists public.paper_texts (
  paper_id uuid primary key references public.papers (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  pages jsonb not null default '[]'::jsonb check (jsonb_typeof(pages) = 'array'),
  page_count integer not null default 0,
  fts tsvector,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create or replace function public.paper_texts_fts()
returns trigger
language plpgsql
as $$
begin
  new.fts := to_tsvector('english', left(coalesce(
    (select string_agg(value, ' ') from jsonb_array_elements_text(new.pages)), ''), 1000000));
  return new;
end;
$$;

create index if not exists paper_texts_user_updated_idx on public.paper_texts (user_id, updated_at);
create index if not exists paper_texts_fts_idx on public.paper_texts using gin (fts);

-- ---------------------------------------------------------------------------
-- Notes (free-flowing notebooks, quick thoughts, page notes, standalone thoughts)
-- ---------------------------------------------------------------------------

create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  paper_id uuid references public.papers (id) on delete cascade,
  note_type text not null check (note_type in ('paper', 'quick', 'page', 'general')),
  content text not null default '',
  content_text text not null default '',
  page_number integer check (page_number is null or page_number >= 1),
  selected_text text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists notes_user_updated_idx on public.notes (user_id, updated_at);
create index if not exists notes_paper_idx on public.notes (paper_id) where deleted_at is null;
create index if not exists notes_user_created_idx on public.notes (user_id, created_at desc) where deleted_at is null;
create index if not exists notes_fts_idx on public.notes using gin (to_tsvector('english', content_text));

-- ---------------------------------------------------------------------------
-- Highlights (with optional annotation = contextual note)
-- ---------------------------------------------------------------------------

create table if not exists public.highlights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  paper_id uuid not null references public.papers (id) on delete cascade,
  page_number integer not null check (page_number >= 1),
  selected_text text not null,
  annotation text,
  color text not null default 'yellow' check (color in ('yellow', 'green', 'blue', 'pink')),
  rects jsonb not null default '[]'::jsonb check (jsonb_typeof(rects) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists highlights_user_updated_idx on public.highlights (user_id, updated_at);
create index if not exists highlights_paper_idx on public.highlights (paper_id, page_number) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- Bookmarks
-- ---------------------------------------------------------------------------

create table if not exists public.bookmarks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  paper_id uuid not null references public.papers (id) on delete cascade,
  page_number integer not null check (page_number >= 1),
  label text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists bookmarks_user_updated_idx on public.bookmarks (user_id, updated_at);
create index if not exists bookmarks_paper_idx on public.bookmarks (paper_id) where deleted_at is null;

-- ---------------------------------------------------------------------------
-- Tags (many-to-many with papers)
-- ---------------------------------------------------------------------------

create table if not exists public.tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  color text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists tags_user_updated_idx on public.tags (user_id, updated_at);

create table if not exists public.paper_tags (
  paper_id uuid not null references public.papers (id) on delete cascade,
  tag_id uuid not null references public.tags (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (paper_id, tag_id)
);

create index if not exists paper_tags_user_updated_idx on public.paper_tags (user_id, updated_at);
create index if not exists paper_tags_tag_idx on public.paper_tags (tag_id);

-- ---------------------------------------------------------------------------
-- Collections (also used for topics / categories)
-- ---------------------------------------------------------------------------

create table if not exists public.collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index if not exists collections_user_updated_idx on public.collections (user_id, updated_at);

create table if not exists public.collection_papers (
  collection_id uuid not null references public.collections (id) on delete cascade,
  paper_id uuid not null references public.papers (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (collection_id, paper_id)
);

create index if not exists collection_papers_user_updated_idx on public.collection_papers (user_id, updated_at);
create index if not exists collection_papers_paper_idx on public.collection_papers (paper_id);

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['papers','paper_texts','notes','highlights','bookmarks','tags','paper_tags','collections','collection_papers']
  loop
    execute format('drop trigger if exists %I_touch on public.%I', t, t);
    execute format('create trigger %I_touch before insert or update on public.%I for each row execute function public.touch_updated_at()', t, t);
  end loop;
end $$;

drop trigger if exists paper_texts_fts_trg on public.paper_texts;
create trigger paper_texts_fts_trg before insert or update of pages on public.paper_texts
  for each row execute function public.paper_texts_fts();

-- ---------------------------------------------------------------------------
-- Row Level Security: every row is private to its owner
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
drop policy if exists "own profile" on public.profiles;
create policy "own profile" on public.profiles
  for all using (id = auth.uid()) with check (id = auth.uid());

create or replace function public.owns_paper(p uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.papers where id = p and user_id = auth.uid());
$$;

create or replace function public.owns_tag(t uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.tags where id = t and user_id = auth.uid());
$$;

create or replace function public.owns_collection(c uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.collections where id = c and user_id = auth.uid());
$$;

alter table public.papers enable row level security;
drop policy if exists "papers are private" on public.papers;
create policy "papers are private" on public.papers
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

alter table public.paper_texts enable row level security;
drop policy if exists "paper_texts are private" on public.paper_texts;
create policy "paper_texts are private" on public.paper_texts
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.owns_paper(paper_id));

alter table public.notes enable row level security;
drop policy if exists "notes are private" on public.notes;
create policy "notes are private" on public.notes
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and (paper_id is null or public.owns_paper(paper_id)));

alter table public.highlights enable row level security;
drop policy if exists "highlights are private" on public.highlights;
create policy "highlights are private" on public.highlights
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.owns_paper(paper_id));

alter table public.bookmarks enable row level security;
drop policy if exists "bookmarks are private" on public.bookmarks;
create policy "bookmarks are private" on public.bookmarks
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.owns_paper(paper_id));

alter table public.tags enable row level security;
drop policy if exists "tags are private" on public.tags;
create policy "tags are private" on public.tags
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

alter table public.paper_tags enable row level security;
drop policy if exists "paper_tags are private" on public.paper_tags;
create policy "paper_tags are private" on public.paper_tags
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.owns_paper(paper_id) and public.owns_tag(tag_id));

alter table public.collections enable row level security;
drop policy if exists "collections are private" on public.collections;
create policy "collections are private" on public.collections
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

alter table public.collection_papers enable row level security;
drop policy if exists "collection_papers are private" on public.collection_papers;
create policy "collection_papers are private" on public.collection_papers
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.owns_paper(paper_id) and public.owns_collection(collection_id));

-- ---------------------------------------------------------------------------
-- Storage: private bucket, files under <user_id>/...
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('papers', 'papers', false, 83886080, array['application/pdf'])
on conflict (id) do update set public = false;

drop policy if exists "read own pdfs" on storage.objects;
create policy "read own pdfs" on storage.objects
  for select to authenticated
  using (bucket_id = 'papers' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "upload own pdfs" on storage.objects;
create policy "upload own pdfs" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'papers' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "update own pdfs" on storage.objects;
create policy "update own pdfs" on storage.objects
  for update to authenticated
  using (bucket_id = 'papers' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'papers' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "delete own pdfs" on storage.objects;
create policy "delete own pdfs" on storage.objects
  for delete to authenticated
  using (bucket_id = 'papers' and (storage.foldername(name))[1] = auth.uid()::text);

-- ===== supabase/migrations/0002_ai_answers.sql =====
-- AI answers brought back from ChatGPT / Claude are stored as notes of type 'ai',
-- with `source` naming the assistant, so they are never confused with your own writing.
-- Run after 0001_init.sql. Safe to run again.

alter table public.notes add column if not exists source text;

alter table public.notes drop constraint if exists notes_note_type_check;
alter table public.notes add constraint notes_note_type_check
  check (note_type in ('paper', 'quick', 'page', 'general', 'ai'));

alter table public.notes drop constraint if exists notes_ai_source_check;
alter table public.notes add constraint notes_ai_source_check
  check ((note_type = 'ai') = (source is not null));

-- ===== supabase/migrations/0003_ai_answer_passages.sql =====
-- Link an AI answer to the highlight that marks the passage it explains,
-- so tapping that passage in the reader shows the saved answer.
-- Run after 0002_ai_answers.sql. Safe to run again.

alter table public.notes add column if not exists highlight_id uuid
  references public.highlights (id) on delete set null;

create index if not exists notes_highlight_idx on public.notes (highlight_id) where highlight_id is not null;

create or replace function public.owns_highlight(h uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.highlights where id = h and user_id = auth.uid());
$$;

drop policy if exists "notes are private" on public.notes;
create policy "notes are private" on public.notes
  for all using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and (paper_id is null or public.owns_paper(paper_id))
    and (highlight_id is null or public.owns_highlight(highlight_id))
  );

-- ===== supabase/migrations/0004_nested_folders.sql =====
-- Folders inside folders: collections get an optional parent.
alter table public.collections
  add column if not exists parent_id uuid references public.collections(id) on delete set null;
create index if not exists collections_parent_idx on public.collections(parent_id);

-- ===== 0005: reading plan =====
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


-- ===== 0006: vault =====
-- PaperPocket: the vault (Obsidian-style linked notes).
-- Paste all of this into Supabase → SQL Editor → Run. Safe to run more than once.

create table if not exists public.vault_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null default 'Untitled',
  content text not null default '',
  day date,
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists vault_notes_user_updated_idx on public.vault_notes (user_id, updated_at);

drop trigger if exists vault_notes_touch on public.vault_notes;
create trigger vault_notes_touch before insert or update on public.vault_notes
  for each row execute function public.touch_updated_at();

alter table public.vault_notes enable row level security;
drop policy if exists "vault notes are private" on public.vault_notes;
create policy "vault notes are private" on public.vault_notes
  for all using (user_id = auth.uid())
  with check (user_id = auth.uid());



-- ===== 0007: ink =====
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

