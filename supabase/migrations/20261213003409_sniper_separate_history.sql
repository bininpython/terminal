-- Sniper separado: o histórico geral (todos os modos) não inclui operações do Sniper.
create or replace function public.terminal_log_page(who text,symbol text,kind text,pg integer) returns jsonb language sql stable security invoker set search_path='' as $$
with mine as (
 select created_at,ends_at,asset,mode,hypothetical,verdict,observed_price,observed_at,first_hit_at,exit_kind,result
 from public.terminal_runs where viewer=who and (symbol='all' or asset=symbol) and ((kind='all' and mode<>'sniper') or mode=kind)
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

