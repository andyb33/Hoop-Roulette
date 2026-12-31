-- Disposable CI database ONLY
create role anon;
create role authenticated;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql as $$select current_setting('test.uid',true)::uuid$$;
\ir leaderboard.sql
insert into auth.users values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
set test.uid='00000000-0000-0000-0000-000000000001';
set role authenticated;
do $$
declare d date:=(now() at time zone 'Asia/Seoul')::date;
 c jsonb; b jsonb;
begin
 select jsonb_agg(jsonb_build_array(x,'Test','2020-21','ATL') order by i) into c
 from unnest(array[101,20,10,0,0,82,0,0,0,0,0,0,0,1]) with ordinality as t(x,i);
 assert public.hoop_post('daily',d,'Test',c)='posted';
 assert public.hoop_post('daily',d,'Test',c)='kept';
 assert public.hoop_post('unlimited',d,'Test',c)='posted';
 assert public.hoop_post('unlimited',d,'Test',jsonb_set(c,'{0,0}','10'))='kept';
 b:=public.hoop_board('daily','today');
 assert (b->0->>'pts')::int=249;
 assert public.hoop_board('daily','today',(b->0->>'tag')::bigint)->0->'picks'='null'::jsonb;
 perform set_config('test.uid','00000000-0000-0000-0000-000000000002',true);
 assert public.hoop_post('daily',d,'Second',c)='posted';
 assert public.hoop_board('daily','week')->1->>'place'='1';
end $$;
reset role;
insert into public.hoop_results select owner,mode,played-1,points,card from public.hoop_results;
set role anon;
do $$ begin
 assert not has_table_privilege('anon','public.hoop_results','select');
 assert not has_function_privilege('anon','public.hoop_post(text,date,text,jsonb)','execute');
 assert public.hoop_board('daily','all')->0->>'pts'='498';
 assert public.hoop_board('unlimited','all')->0->>'pts'='249';
 assert jsonb_array_length(public.hoop_board('daily','all',1)->1->'picks')=14;
end $$;

reset role;
create role service_role;
\ir ranked.sql
insert into public.hoop_runs
 select owner,'test',played,28,'{}',card from public.hoop_results
 where mode='unlimited' and played=(now() at time zone 'Asia/Seoul')::date;
set role authenticated;
do $$ begin
 assert not has_function_privilege('authenticated','public.hoop_post(text,date,text,jsonb)','execute');
 assert not has_table_privilege('authenticated','public.hoop_runs','insert');
 assert not has_table_privilege('anon','public.hoop_runs','select');
 assert not has_function_privilege('anon','public.hoop_publish(text,text)','execute');
 assert public.hoop_publish('test','Test')='kept';
 perform set_config('test.uid','00000000-0000-0000-0000-000000000002',true);
 begin
   perform public.hoop_publish('test','Second');
   raise exception 'cross-account submission allowed';
 exception when others then assert sqlerrm='Finish a ranked game first'; end;
end $$;
