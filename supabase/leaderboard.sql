-- Hoop Roulette beta 0.17.3. Run once in Supabase SQL Editor.
begin;
create table public.hoop_players (
  owner uuid primary key references auth.users(id) on delete cascade,
  tag bigint generated always as identity unique,
  nickname text not null check(nickname ~ '^[a-zA-Z0-9_가-힣-]{2,16}$')
);
create table public.hoop_results (
  owner uuid references public.hoop_players(owner) on delete cascade,
  mode text check(mode in ('daily','unlimited')),
  played date not null,
  points integer not null check(points between 0 and 761),
  card jsonb not null,
  primary key(owner,mode,played)
);
create index hoop_period on public.hoop_results(mode,played);
alter table public.hoop_players enable row level security;
alter table public.hoop_results enable row level security;
revoke all on public.hoop_players, public.hoop_results from public,anon,authenticated;

-- Public submissions are separate from private backups. Recompute totals here.
-- Server replay of the underlying spins is a separate release.
create function public.hoop_post(p_mode text,p_day date,p_name text,p_card jsonb)
returns text language plpgsql security definer set search_path='' as $$
declare
  uid uuid:=auth.uid();
  today date:=(now() at time zone 'Asia/Seoul')::date;
  upper_pts int:=0; total int:=0; item jsonb; n int:=0; pts int;
  affected int;
begin
  if uid is null then raise exception 'Login required'; end if;
  if p_day is distinct from today then raise exception 'Day closed'; end if;
  if p_mode not in ('daily','unlimited') or p_mode is null or p_card is null
     or jsonb_typeof(p_card)<>'array' or jsonb_array_length(p_card)<>14
     or octet_length(p_card::text)>8000 then raise exception 'Invalid result'; end if;
  -- [score, player, season, team] in engine category order
  for item in select value from jsonb_array_elements(p_card) loop
    n:=n+1;
    if jsonb_typeof(item)<>'array' or jsonb_array_length(item)<>4
       or jsonb_typeof(item->0)<>'number' or (item->>0)!~'^[0-9]{1,3}$'
       or jsonb_typeof(item->1)<>'string' or length(item->>1) not between 1 and 80
       or jsonb_typeof(item->2)<>'string' or length(item->>2) not between 1 and 12
       or jsonb_typeof(item->3)<>'string' or length(item->>3) not between 1 and 32
       then raise exception 'Invalid pick'; end if;
    pts:=(item->>0)::integer;
    if pts>(array[101,77,44,37,56,82,20,30,40,25,30,40,50,99])[n] then raise exception 'Score too high'; end if;
    if n between 7 and 13 and pts not in (0,(array[20,30,40,25,30,40,50])[n-6])
      then raise exception 'Invalid accolade'; end if;
    if n<=5 then upper_pts:=upper_pts+pts; end if;
    total:=total+pts;
  end loop;
  if upper_pts>=120 then total:=total+35; end if;
  insert into public.hoop_players(owner,nickname) values(uid,trim(p_name))
    on conflict(owner) do nothing;
  insert into public.hoop_results as old(owner,mode,played,points,card)
    values(uid,p_mode,today,total,p_card)
    on conflict(owner,mode,played) do update set points=excluded.points,card=excluded.card
    where p_mode='unlimited' and old.points<excluded.points;
  get diagnostics affected=row_count;
  if affected=1 then
    update public.hoop_players set nickname=trim(p_name) where owner=uid;
    return 'posted';
  end if;
  return 'kept';
end $$;

create function public.hoop_board(p_mode text,p_period text,p_tag bigint default null)
returns jsonb language sql stable security definer set search_path='' as $$
with clock as (select (now() at time zone 'Asia/Seoul')::date as today),
period as (
 select today,case p_period when 'today' then today
 when 'week' then date_trunc('week',today::timestamp)::date
 when 'month' then date_trunc('month',today::timestamp)::date
 when 'all' then '-infinity'::date end as first_day from clock
), games as (
 select r.*,p.tag,p.nickname,today from public.hoop_results r
 join public.hoop_players p using(owner) cross join period
 where r.mode=p_mode and played between first_day and today
), totals as (
 select tag,nickname,case when p_mode='daily' then sum(points) else max(points) end as pts,
 count(*) as days from games group by tag,nickname
), ranked as (
 select *,rank() over(order by pts desc) as place from totals
), selected as (
 select * from ranked order by pts desc,tag limit 100
), cards as (
 select played,points,case when p_mode='daily' and played=today then null else card end as picks
 from games where tag=p_tag
 order by case when p_mode='unlimited' then points end desc,played desc
 limit case when p_mode='unlimited' then 1 else 36600 end
)
select case when p_tag is null then
 (select coalesce(jsonb_agg(to_jsonb(s) order by pts desc,tag),'[]') from selected s)
 else (select coalesce(jsonb_agg(to_jsonb(c) order by played desc),'[]') from cards c) end
$$;
revoke all on function public.hoop_post(text,date,text,jsonb) from public,anon;
grant execute on function public.hoop_post(text,date,text,jsonb) to authenticated;
revoke all on function public.hoop_board(text,text,bigint) from public;
grant execute on function public.hoop_board(text,text,bigint) to anon,authenticated;
commit;
