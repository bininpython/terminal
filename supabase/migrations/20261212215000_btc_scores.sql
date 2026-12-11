alter table public.terminal_runs
 add column asset text not null default 'XAUUSD' check(asset in ('XAUUSD','BTCUSD')),
 add column viewer text check(length(viewer)=64),
 add column verdict text check(verdict in ('hit','miss','unknown'));
create index terminal_log on public.terminal_runs(viewer,created_at desc);
create table public.terminal_btc (
 observed_at timestamptz primary key,
 price double precision not null,
 lo double precision not null,
 hi double precision not null,
 check(lo>0 and lo<=price and price<=hi and hi<100000000)
);
alter table public.terminal_btc enable row level security;
revoke all on public.terminal_btc from public,anon,authenticated;
grant select on public.terminal_btc to service_role;

create or replace function aurum.btc() returns void language plpgsql set search_path='' as $$
declare v jsonb;
begin
 perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS','7000');
 select content::jsonb into v from extensions.http_get('https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=60') where status=200;
 if jsonb_typeof(v)='array' then
 insert into public.terminal_btc(observed_at,price,lo,hi)
 select to_timestamp((x->>0)::bigint+60),(x->>4)::float8,(x->>1)::float8,(x->>2)::float8
 from jsonb_array_elements(v) x
 where to_timestamp((x->>0)::bigint+60)<=now()-interval '5 seconds'
 on conflict do nothing;
 end if;
end $$;
revoke all on function aurum.btc() from public,anon,authenticated;

create or replace function aurum.collect() returns void language plpgsql
set search_path='' as $$
declare v jsonb; t timestamptz; p double precision;
begin
 perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS','6500');
 select content::jsonb into v from extensions.http_get('https://api.gold-api.com/price/XAU') where status=200;
 if v is null or v->>'symbol' is distinct from 'XAU' or v->>'currency' is distinct from 'USD' then return; end if;
 t=(v->>'updatedAt')::timestamptz;
 p=(v->>'price')::double precision;
 if t is null or p is null or t<now()-interval '2 minutes' or t>clock_timestamp()+interval '5 seconds' then return; end if;
 insert into public.terminal_quotes(observed_at,price) values(t,p) on conflict do nothing;

end $$;
create or replace function aurum.score() returns void language plpgsql set search_path='' as $$
declare r record; last_p float8; last_t timestamptz; ok boolean; target float8; started timestamptz; samples int;
begin
 for r in select * from public.terminal_runs where not hypothetical and verdict is null and ends_at < now()-interval '90 seconds' order by ends_at limit 500 loop
 started=to_timestamp((r.result->>'time')::float8/1000);
 target=(r.result->>'target')::float8;
 with prices as (
 select observed_at as t,price as p,price as l,price as h from public.terminal_quotes
 where r.asset='XAUUSD' and observed_at>started and observed_at<=r.ends_at
 union all
 select observed_at,price,case when observed_at-interval '1 minute'>=started then lo else price end,
 case when observed_at-interval '1 minute'>=started then hi else price end from public.terminal_btc
 where r.asset='BTCUSD' and observed_at>started and observed_at<=r.ends_at
 )
 select max(t),(array_agg(p order by t desc))[1],count(distinct date_trunc('minute',t)),
 case when target>(r.result->>'start')::float8 then max(h)>=target else min(l)<=target end
 into last_t,last_p,samples,ok from prices;
 if r.mode='auto' then
 ok=case when last_t>=r.ends_at-interval '90 seconds' then last_p between (r.result#>>'{out,bandLow}')::float8 and (r.result#>>'{out,bandHigh}')::float8 end;
 elsif not coalesce(ok,false) and (samples<(r.result->>'minutes')::int or last_t<r.ends_at-interval '90 seconds') then ok=null;
 end if;
 update public.terminal_runs set observed_at=last_t,observed_price=last_p,
 verdict=case when ok then 'hit' when not ok then 'miss' else 'unknown' end where id=r.id;
 end loop;
end $$;
revoke all on function aurum.score() from public,anon,authenticated;
select cron.unschedule('terminal-gold-5m');
select cron.schedule('terminal-gold-1m','* * * * *','select aurum.collect()');
select cron.schedule('terminal-btc-1m','* * * * *','select aurum.btc()');
select cron.schedule('terminal-score-1m','* * * * *','select aurum.score()');

create function public.terminal_log_page(who text,symbol text,kind text,pg integer) returns jsonb language sql stable security invoker set search_path='' as $$
with mine as (
 select created_at,ends_at,asset,mode,hypothetical,verdict,observed_price,observed_at,result
 from public.terminal_runs where viewer=who and (symbol='all' or asset=symbol) and (kind='all' or mode=kind)
), listing as (
 select asset,mode,result->'time' as time,ends_at,result->'minutes' as minutes,result->'start' as start,
 coalesce(result->>'target',result#>>'{out,median}')::float8 as goal,
 case when mode='auto' then result#>'{out,inside}' else result#>'{out,touch}' end as probability,
 result#>'{out,bandLow}' as low,result#>'{out,bandHigh}' as high,
 observed_price,observed_at,case when hypothetical then 'hypothesis' else coalesce(verdict,'pending') end as state
 from mine order by created_at desc limit 12 offset greatest(0,pg)*12
), stats as (
 select asset,mode,count(*) filter(where verdict='hit') as hits,count(*) as total
 from public.terminal_runs where not hypothetical and verdict in ('hit','miss')
 and (symbol='all' or asset=symbol) and (mode='auto' or viewer=who)
 group by asset,mode
)
select jsonb_build_object('count',(select count(*) from mine),'items',coalesce((select jsonb_agg(listing) from listing),'[]'::jsonb),'stats',coalesce((select jsonb_agg(stats) from stats),'[]'::jsonb))
$$;
revoke all on function public.terminal_log_page(text,text,text,integer) from public,anon,authenticated;
grant execute on function public.terminal_log_page(text,text,text,integer) to service_role;
select aurum.btc();
