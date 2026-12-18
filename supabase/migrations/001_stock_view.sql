create table if not exists public.workspaces (
  user_id uuid references auth.users(id) on delete cascade,
  mode text not null,
  state jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id,mode)
);
alter table public.workspaces enable row level security;
revoke all on public.workspaces from anon;
grant select, insert, update, delete on public.workspaces to authenticated;
create policy "Own workspace" on public.workspaces for all to authenticated
using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Only server requests can access shared market data or the broker session.
create table if not exists public.market_cache (
  id text primary key,
  payload jsonb,
  expires_at timestamptz not null default now(),
  lease_until timestamptz,
  lease uuid
);
alter table public.market_cache enable row level security;
revoke all on public.market_cache from anon, authenticated;
grant all on public.market_cache to service_role;
create or replace function public.claim_market_cache(cache_key text, owner_id uuid)
returns boolean language plpgsql set search_path = '' as $$
begin
  insert into public.market_cache (id,lease_until,lease)
  values (cache_key,now()+interval '30 seconds',owner_id)
  on conflict (id) do update
    set lease_until=excluded.lease_until, lease=excluded.lease
    where market_cache.expires_at <= now() and
      (market_cache.lease_until is null or market_cache.lease_until <= now());
  return found;
end;
$$;
revoke all on function public.claim_market_cache(text,uuid) from public, anon, authenticated;
grant execute on function public.claim_market_cache(text,uuid) to service_role;
