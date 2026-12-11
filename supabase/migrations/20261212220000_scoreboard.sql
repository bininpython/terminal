create or replace function public.terminal_board() returns jsonb language sql stable security invoker set search_path='' as $$
select jsonb_agg(jsonb_build_object(
 'asset',a.symbol,
 'hits',(select count(*) from public.terminal_runs where asset=a.symbol and mode='auto' and not hypothetical and verdict='hit'),
 'total',(select count(*) from public.terminal_runs where asset=a.symbol and mode='auto' and not hypothetical and verdict in ('hit','miss')),
 'pending',(select count(*) from public.terminal_runs where asset=a.symbol and mode='auto' and not hypothetical and verdict is null),
 'recent',coalesce((select jsonb_agg(x order by x.ends_at desc) from (
 select ends_at,verdict,observed_price,observed_at,result#>'{out,median}' as goal,result#>'{out,bandLow}' as low,result#>'{out,bandHigh}' as high
 from public.terminal_runs where asset=a.symbol and mode='auto' and not hypothetical and verdict in ('hit','miss')
 order by ends_at desc limit 10) x),'[]'::jsonb),
 'next', (select jsonb_build_object('ends_at',ends_at,'goal',result#>'{out,median}') from public.terminal_runs where asset=a.symbol and mode='auto' and not hypothetical and verdict is null order by ends_at limit 1)
) order by a.symbol desc) from (values('XAUUSD'),('BTCUSD')) a(symbol)
$$;
revoke all on function public.terminal_board() from public,anon,authenticated;
grant execute on function public.terminal_board() to service_role;
create index terminal_auto_by_asset on public.terminal_runs(asset,ends_at desc) where mode='auto' and not hypothetical;
select public.terminal_board();
