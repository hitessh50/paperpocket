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
