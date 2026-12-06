-- Drop Links v2: Starter free taste, burn-after-download caps, passcode wrapping, and multi-file albums

alter table public.drop_links
  alter column item_id drop not null,
  add column if not exists max_downloads integer null
    check (max_downloads is null or max_downloads >= 1),
  add column if not exists passcode_wrapped_key text null,
  add column if not exists album_manifest text null,
  add column if not exists item_count integer not null default 1
    check (item_count >= 1 and item_count <= 50);

alter table public.drop_links
  drop constraint if exists drop_links_kind_check;

alter table public.drop_links
  add constraint drop_links_kind_check
  check (kind in ('text', 'link', 'code', 'media', 'file', 'album'));

create table if not exists public.drop_link_items (
  drop_link_id uuid not null references public.drop_links(id) on delete cascade,
  item_id uuid not null references public.feed_items(id) on delete cascade,
  position integer not null default 0,
  blob_key text null,
  owns_blob boolean not null default false,
  format_version smallint not null default 1 check (format_version in (0, 1, 2)),
  chunk_count integer not null default 0,
  size_bytes bigint not null default 0,
  primary key (drop_link_id, item_id)
);

create index if not exists idx_drop_link_items_item
  on public.drop_link_items (item_id);

create index if not exists idx_drop_link_items_pos
  on public.drop_link_items (drop_link_id, position);

alter table public.drop_link_items enable row level security;

create or replace function public.consume_drop_download(p_drop_id uuid)
returns table(allowed boolean, new_count integer, max_downloads integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
  v_max integer;
begin
  update public.drop_links
  set download_count = download_count + 1
  where id = p_drop_id
    and revoked_at is null
    and (expires_at is null or expires_at > now())
    and (drop_links.max_downloads is null or download_count < drop_links.max_downloads)
  returning download_count, drop_links.max_downloads into v_count, v_max;

  if not found then
    return query select false, 0, null::integer;
    return;
  end if;

  return query select true, v_count, v_max;
end;
$$;

revoke all on function public.consume_drop_download(uuid) from public, anon, authenticated;
grant execute on function public.consume_drop_download(uuid) to service_role;

drop function if exists public.increment_drop_download_count(uuid);
