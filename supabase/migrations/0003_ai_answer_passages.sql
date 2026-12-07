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
