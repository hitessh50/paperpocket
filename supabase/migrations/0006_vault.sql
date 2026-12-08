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

select 'Vault is ready' as status;
