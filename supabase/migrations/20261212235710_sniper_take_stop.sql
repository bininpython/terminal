-- Take e stop no Manual e modo Sniper: apuração pela primeira barreira tocada
-- e resultado em múltiplos de risco (R).
alter table public.terminal_runs drop constraint terminal_runs_mode_check;
alter table public.terminal_runs add constraint terminal_runs_mode_check check (mode in ('auto','manual','sniper'));
alter table public.terminal_runs add column if not exists exit_kind text check (exit_kind in ('take','stop','timeout'));
update public.terminal_runs set exit_kind = case when verdict='hit' then 'take' else 'timeout' end
 where mode='manual' and verdict in ('hit','miss') and exit_kind is null;

create or replace function aurum.score() returns void language plpgsql set search_path='' as $$
declare r record; last_p float8; last_t timestamptz; ok boolean; target float8; started timestamptz; samples int;
 touch_time timestamptz; rising boolean; from_t timestamptz; needed int; bucket smallint;
 stop_p float8; stop_time timestamptz; stop_price float8;
begin
 delete from public.terminal_drafts where expires_at<=now();
 for r in select * from public.terminal_runs where not hypothetical and verdict is null
  and (mode<>'auto' or ends_at < now()-interval '90 seconds') order by ends_at limit 500 loop
 started=to_timestamp((r.result->>'time')::float8/1000);
 target=(r.result->>'target')::float8;
 rising=target>(r.result->>'start')::float8;
 if r.mode in ('manual','sniper') then
  stop_p=(r.result->>'stop')::float8;
  stop_time=null; stop_price=null;
  from_t=case when now()>=r.ends_at then started else greatest(started,coalesce(r.observed_at-interval '1 hour',started)) end;
  -- Primeiro toque no take (BTC: máxima/mínima favorável da vela).
  with prices as (
   select observed_at t,price p from public.terminal_quotes where r.asset='XAUUSD' and observed_at>from_t and observed_at<=least(now(),r.ends_at)
   union all
   select observed_at,case when observed_at-interval '1 minute'<started then price when rising then hi else lo end
   from public.terminal_btc where r.asset='BTCUSD' and observed_at>from_t and observed_at<=least(now(),r.ends_at)
  )
  select t,p into touch_time,last_p from prices where case when rising then p>=target else p<=target end order by t limit 1;
  -- Primeiro toque no stop (BTC: extremo adverso). Empate no mesmo minuto conta como stop.
  if stop_p is not null then
   with prices as (
    select observed_at t,price p from public.terminal_quotes where r.asset='XAUUSD' and observed_at>from_t and observed_at<=least(now(),r.ends_at)
    union all
    select observed_at,case when observed_at-interval '1 minute'<started then price when rising then lo else hi end
    from public.terminal_btc where r.asset='BTCUSD' and observed_at>from_t and observed_at<=least(now(),r.ends_at)
   )
   select t,p into stop_time,stop_price from prices where case when rising then p<=stop_p else p>=stop_p end order by t limit 1;
  end if;
  if stop_time is not null and (touch_time is null or stop_time<=touch_time) then
   update public.terminal_runs set verdict='miss',exit_kind='stop',observed_at=stop_time,observed_price=stop_price where id=r.id;
   continue;
  end if;
  if touch_time is not null then
   update public.terminal_runs set verdict='hit',exit_kind='take',first_hit_at=touch_time,observed_at=touch_time,observed_price=last_p where id=r.id;
   continue;
  end if;
  if now()<r.ends_at+interval '90 seconds' then
   select t,p into last_t,last_p from (
    (select observed_at t,price p from public.terminal_quotes where r.asset='XAUUSD' and observed_at>started and observed_at<=least(now(),r.ends_at) order by observed_at desc limit 1)
    union all
    (select observed_at,price from public.terminal_btc where r.asset='BTCUSD' and observed_at>started and observed_at<=least(now(),r.ends_at) order by observed_at desc limit 1)
   ) q;
   if last_t is not null and last_t is distinct from r.observed_at then
    update public.terminal_runs set observed_at=last_t,observed_price=last_p where id=r.id;
   end if;
   continue;
  end if;
 end if;
 with prices as (
  select observed_at as t,price as p from public.terminal_quotes where r.asset='XAUUSD' and observed_at>started and observed_at<=r.ends_at
  union all
  select observed_at,price from public.terminal_btc where r.asset='BTCUSD' and observed_at>started and observed_at<=r.ends_at
 )
 select max(t),(array_agg(p order by t desc))[1],count(distinct date_trunc('minute',t)) into last_t,last_p,samples from prices;
 if r.mode='auto' then
  ok=case when last_t>=r.ends_at-interval '90 seconds' then last_p between (r.result#>>'{out,bandLow}')::float8 and (r.result#>>'{out,bandHigh}')::float8 end;
 else
  -- Cobertura mínima de 80% dos minutos de mercado; o ouro não negocia nas pausas.
  needed=case when r.asset='XAUUSD' then aurum.gold_minutes(started, r.ends_at) else (r.result->>'minutes')::int end;
  ok=case when needed>0 and samples>=0.8*needed and (r.asset='XAUUSD' or last_t>=r.ends_at-interval '90 seconds') then false end;
 end if;
 if ok is null and now()<r.ends_at+interval '10 minutes' then continue; end if;
 bucket=null;
 if r.mode='auto' and ok is not null and jsonb_typeof(r.result#>'{out,q}')='array' then
  select count(*) into bucket from jsonb_array_elements_text(r.result#>'{out,q}') x where x::float8<last_p;
 end if;
 update public.terminal_runs set observed_at=last_t,observed_price=last_p,pit=bucket,
  verdict=case when ok then 'hit' when not ok then 'miss' else 'unknown' end,
  exit_kind=case when r.mode<>'auto' and ok is not null then 'timeout' end where id=r.id;
 end loop;
end $$;
revoke all on function aurum.score() from public,anon,authenticated;

create or replace function public.terminal_log_page(who text,symbol text,kind text,pg integer) returns jsonb language sql stable security invoker set search_path='' as $$
with mine as (
 select created_at,ends_at,asset,mode,hypothetical,verdict,observed_price,observed_at,first_hit_at,exit_kind,result
 from public.terminal_runs where viewer=who and (symbol='all' or asset=symbol) and (kind='all' or mode=kind)
), listing as (
 select asset,mode,result->'time' as time,ends_at,result->'minutes' as minutes,result->'start' as start,
 coalesce(result->>'target',result#>>'{out,median}')::float8 as goal,
 case when mode='manual' or (result->>'version')::integer>=4 then result#>'{out,touch}' end as touch,
 case when mode='auto' then result#>'{out,inside}' else result#>'{out,touch}' end as probability,
 result#>'{out,bandLow}' as low,result#>'{out,bandHigh}' as high,
 result->'stop' as stop,result#>'{out,trade,takeFirst}' as take_first,result#>'{out,trade,stopFirst}' as stop_first,
 result#>'{out,trade,expected}' as expected,exit_kind,result->'tf' as tf,result->>'decision' as decision,
 (case exit_kind when 'take' then abs((result->>'target')::float8-(result->>'start')::float8)
   when 'stop' then -abs((result->>'start')::float8-(result->>'stop')::float8)
   when 'timeout' then sign((result->>'target')::float8-(result->>'start')::float8)*(observed_price-(result->>'start')::float8) end
  - coalesce((result->>'cost')::float8,0)*(result->>'start')::float8)
  / nullif(abs((result->>'start')::float8-(result->>'stop')::float8),0) as r,
 observed_price,observed_at,first_hit_at,case when hypothetical then 'hypothesis' else coalesce(verdict,'pending') end as state
 from mine order by created_at desc limit 12 offset greatest(0,pg)*12
), stats as (
 select asset,mode,count(*) filter(where verdict='hit') as hits,count(*) as total,
 count(*) filter(where exit_kind='stop') as stops,count(*) filter(where exit_kind='timeout') as timeouts,
 round(sum((case exit_kind when 'take' then abs((result->>'target')::float8-(result->>'start')::float8)
   when 'stop' then -abs((result->>'start')::float8-(result->>'stop')::float8)
   when 'timeout' then sign((result->>'target')::float8-(result->>'start')::float8)*(observed_price-(result->>'start')::float8) end
  - coalesce((result->>'cost')::float8,0)*(result->>'start')::float8)
  / nullif(abs((result->>'start')::float8-(result->>'stop')::float8),0))::numeric,2) as sum_r
 from public.terminal_runs where not hypothetical and verdict in ('hit','miss')
 and (symbol='all' or asset=symbol) and (mode='auto' or viewer=who)
 group by asset,mode
)
select jsonb_build_object('count',(select count(*) from mine),'items',coalesce((select jsonb_agg(listing) from listing),'[]'::jsonb),'stats',coalesce((select jsonb_agg(stats) from stats),'[]'::jsonb))
$$;
revoke all on function public.terminal_log_page(text,text,text,integer) from public,anon,authenticated;
grant execute on function public.terminal_log_page(text,text,text,integer) to service_role;

-- Placar público do Sniper (decisões do sistema), em R líquido de custos.
create or replace function public.terminal_sniper_board() returns jsonb language sql stable security invoker set search_path='' as $$
with done as (
 select asset, exit_kind, ends_at, result,
 (case exit_kind when 'take' then abs((result->>'target')::float8-(result->>'start')::float8)
   when 'stop' then -abs((result->>'start')::float8-(result->>'stop')::float8)
   when 'timeout' then sign((result->>'target')::float8-(result->>'start')::float8)*(observed_price-(result->>'start')::float8) end
  - coalesce((result->>'cost')::float8,0)*(result->>'start')::float8)
  / nullif(abs((result->>'start')::float8-(result->>'stop')::float8),0) as r
 from public.terminal_runs where mode='sniper' and not hypothetical and verdict in ('hit','miss')
)
select coalesce(jsonb_agg(jsonb_build_object(
 'asset', a.symbol,
 'takes', (select count(*) from done where asset=a.symbol and exit_kind='take'),
 'stops', (select count(*) from done where asset=a.symbol and exit_kind='stop'),
 'timeouts', (select count(*) from done where asset=a.symbol and exit_kind='timeout'),
 'pending', (select count(*) from public.terminal_runs where asset=a.symbol and mode='sniper' and not hypothetical and verdict is null),
 'sum_r', (select round(coalesce(sum(r),0)::numeric,2) from done where asset=a.symbol),
 'expected_take', (select round(avg((result#>>'{out,trade,takeFirst}')::float8)::numeric,3) from done where asset=a.symbol),
 'recent', coalesce((select jsonb_agg(x order by x.ends_at desc) from (
   select ends_at, exit_kind, result->>'decision' decision, result->>'tf' tf, round(r::numeric,2) r
   from done where asset=a.symbol order by ends_at desc limit 10) x), '[]'::jsonb)
) order by a.symbol desc), '[]'::jsonb) from (values('XAUUSD'),('BTCUSD')) a(symbol)
$$;
revoke all on function public.terminal_sniper_board() from public,anon,authenticated;
grant execute on function public.terminal_sniper_board() to service_role;
