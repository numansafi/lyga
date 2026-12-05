-- Encrypted Public Drop Links table and atomic download counter RPC

create table if not exists public.drop_links (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  item_id uuid not null references public.feed_items(id) on delete cascade,
  token text not null unique,
  kind text not null check (kind in ('text', 'link', 'code', 'media', 'file')),
  format_version smallint not null check (format_version in (0, 1, 2)),
  encrypted_meta text not null,
  encrypted_body text null,
  blob_key text null,
  owns_blob boolean not null default false,
  size_bytes bigint not null default 0,
  chunk_count integer not null default 0,
  download_count integer not null default 0,
  expires_at timestamptz null,
  revoked_at timestamptz null,
  created_at timestamptz not null default now()
);

create index if not exists idx_drop_links_workspace_created
  on public.drop_links (workspace_id, created_at desc);

create index if not exists idx_drop_links_item
  on public.drop_links (item_id);

alter table public.drop_links enable row level security;

create or replace function public.increment_drop_download_count(p_drop_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.drop_links
  set download_count = download_count + 1
  where id = p_drop_id;
$$;

revoke all on function public.increment_drop_download_count(uuid) from public, anon, authenticated;
grant execute on function public.increment_drop_download_count(uuid) to service_role;
