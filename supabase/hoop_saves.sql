-- Run once in a dedicated Supabase project.
create table public.hoop_saves (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision uuid not null default gen_random_uuid(),
  saved_at timestamptz not null default now(),
  payload jsonb not null check (jsonb_typeof(payload)='object' and octet_length(payload::text)<=2000000)
);
alter table public.hoop_saves enable row level security;
revoke all on public.hoop_saves from public, anon, authenticated;
grant select, insert(user_id,payload), update(payload) on public.hoop_saves to authenticated;
create policy own_save on public.hoop_saves for all to authenticated
  using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create function public.stamp_hoop_save() returns trigger language plpgsql
set search_path = '' as $$
begin
  new.revision := gen_random_uuid();
  new.saved_at := now();
  return new;
end;
$$;
create trigger stamp_save before update on public.hoop_saves
for each row execute function public.stamp_hoop_save();
