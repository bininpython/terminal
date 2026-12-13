-- Nota (A/B/C) do Sniper no checklist e placar em R por nota.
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
 result#>'{out,trade,expected}' as expected,exit_kind,result->'tf' as tf,result->>'decision' as decision,result->>'grade' as grade,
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
 'by_grade', coalesce((select jsonb_object_agg(g, jsonb_build_object('n', n, 'sum_r', sum_r, 'takes', takes)) from (
   select coalesce(result->>'grade','?') g, count(*) n, round(coalesce(sum(r),0)::numeric,2) sum_r,
   count(*) filter (where exit_kind='take') takes from done where asset=a.symbol group by 1) z), '{}'::jsonb),
 'recent', coalesce((select jsonb_agg(x order by x.ends_at desc) from (
   select ends_at, exit_kind, result->>'decision' decision, result->>'tf' tf, result->>'grade' grade, round(r::numeric,2) r
   from done where asset=a.symbol order by ends_at desc limit 10) x), '[]'::jsonb)
) order by a.symbol desc), '[]'::jsonb) from (values('XAUUSD'),('BTCUSD')) a(symbol)
$$;
revoke all on function public.terminal_sniper_board() from public,anon,authenticated;
grant execute on function public.terminal_sniper_board() to service_role;
