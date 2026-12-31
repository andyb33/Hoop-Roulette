-- v0.17.4: run after leaderboard.sql and deploying hoop-turn.
begin;
create table public.hoop_runs (
  owner uuid references auth.users(id) on delete cascade,
  run_id text not null,
  played date not null,
  revision integer not null check(revision between 1 and 56),
  snapshot jsonb not null,
  card jsonb,
  primary key(owner,run_id)
);
alter table public.hoop_runs enable row level security;
revoke all on public.hoop_runs from public, anon, authenticated;
grant select,insert,update,delete on public.hoop_runs to service_role;
-- Keep the original score limits, bonus computation and personal best rules.
revoke all on function public.hoop_post(text,date,text,jsonb) from public,anon,authenticated;
create function public.hoop_publish(p_run text,p_name text)
returns text language plpgsql security definer set search_path='' as $$
declare r public.hoop_runs;
begin
  select * into r from public.hoop_runs where owner=auth.uid() and run_id=p_run;
  if r.card is null then raise exception 'Finish a ranked game first'; end if;
  return public.hoop_post(case when r.run_id='daily-v1-'||to_char(r.played,'YYYY-MM-DD')
     then 'daily' else 'unlimited' end,r.played,p_name,r.card);
end $$;
revoke all on function public.hoop_publish(text,text) from public,anon;
grant execute on function public.hoop_publish(text,text) to authenticated;
create index hoop_runs_expiry on public.hoop_runs(played);
commit;
