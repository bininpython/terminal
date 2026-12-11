create or replace function aurum.btc() returns void language plpgsql set search_path='' as $$
declare v jsonb;
begin
 perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS','7000');
 select content::jsonb into v from extensions.http_get('https://api.exchange.coinbase.com/products/BTC-USD/candles?granularity=60&start='||extract(epoch from date_trunc('minute',now())-interval '60 minutes')::bigint||'&end='||extract(epoch from date_trunc('minute',now()))::bigint) where status=200;
 if jsonb_typeof(v)='array' then
 insert into public.terminal_btc(observed_at,price,lo,hi)
 select to_timestamp((x->>0)::bigint+60),(x->>4)::float8,(x->>1)::float8,(x->>2)::float8
 from jsonb_array_elements(v) x
 where to_timestamp((x->>0)::bigint+60)<=now()-interval '5 seconds'
 on conflict do nothing;
 end if;
end $$;
revoke all on function aurum.btc() from public,anon,authenticated;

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
 if ok is null and now()<r.ends_at+interval '10 minutes' then continue; end if;
 update public.terminal_runs set observed_at=last_t,observed_price=last_p,
 verdict=case when ok then 'hit' when not ok then 'miss' else 'unknown' end where id=r.id;
 end loop;
end $$;
revoke all on function aurum.score() from public,anon,authenticated;
select aurum.btc();
