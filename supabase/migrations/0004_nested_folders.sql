-- Folders inside folders: collections get an optional parent.
alter table public.collections
  add column if not exists parent_id uuid references public.collections(id) on delete set null;
create index if not exists collections_parent_idx on public.collections(parent_id);
