-- Aurum Quant v6: fatores macro (juros, Fed, volatilidade implícita), dados de
-- mercado para o motor, calibração (PIT), deduplicação do Auto e manutenção.

-- 1. Fatores macro diários --------------------------------------------------
create table if not exists public.terminal_factors (
 name text not null check (name in ('EFFR','SOFR','FF_LO','FF_HI','UST3M','UST2Y','UST10Y','TIPS10Y','VIX','GVZ','DVOL')),
 observed_on date not null,
 value double precision not null check (value > -50 and value < 1000),
 collected_at timestamptz not null default now(),
 primary key (name, observed_on)
);
alter table public.terminal_factors enable row level security;
revoke all on public.terminal_factors from public, anon, authenticated;
grant select on public.terminal_factors to service_role;

create or replace function aurum.put_factor(n text, d date, v double precision) returns void
language sql set search_path='' as $$
 insert into public.terminal_factors(name, observed_on, value) values (n, d, v)
 on conflict (name, observed_on) do update set value = excluded.value, collected_at = now()
 where public.terminal_factors.value is distinct from excluded.value;
$$;

-- Linhas de um CSV com data MM/DD/YYYY na primeira coluna, mais recentes primeiro.
create or replace function aurum.csv_rows(body text, keep int)
returns table(d date, cols text[]) language sql immutable set search_path='' as $$
 select to_date(split_part(line, ',', 1), 'MM/DD/YYYY'), string_to_array(replace(line, '"', ''), ',')
 from regexp_split_to_table(body, E'\r?\n') line
 where line ~ '^\d{2}/\d{2}/\d{4},'
 order by 1 desc limit keep
$$;
create or replace function aurum.csv_col(body text, label text) returns int
language sql immutable set search_path='' as $$
 select array_position(string_to_array(replace(split_part(body, E'\n', 1), '"', ''), ','), label)
$$;

create or replace function aurum.factors() returns void
language plpgsql set search_path='' as $$
declare body text; j jsonb; x record; y int; i int; k int;
begin
 perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS', '9000');
 -- Fed funds efetiva, banda-alvo e SOFR (Federal Reserve Bank of New York).
 begin
  select content::jsonb into j from extensions.http_get('https://markets.newyorkfed.org/api/rates/unsecured/effr/last/30.json') where status = 200;
  for x in select * from jsonb_array_elements(j->'refRates') e loop
   perform aurum.put_factor('EFFR', (x.value->>'effectiveDate')::date, (x.value->>'percentRate')::float8);
   perform aurum.put_factor('FF_LO', (x.value->>'effectiveDate')::date, (x.value->>'targetRateFrom')::float8);
   perform aurum.put_factor('FF_HI', (x.value->>'effectiveDate')::date, (x.value->>'targetRateTo')::float8);
  end loop;
 exception when others then raise warning 'EFFR: %', sqlerrm; end;
 begin
  select content::jsonb into j from extensions.http_get('https://markets.newyorkfed.org/api/rates/secured/sofr/last/30.json') where status = 200;
  for x in select * from jsonb_array_elements(j->'refRates') e loop
   perform aurum.put_factor('SOFR', (x.value->>'effectiveDate')::date, (x.value->>'percentRate')::float8);
  end loop;
 exception when others then raise warning 'SOFR: %', sqlerrm; end;
 -- Volatilidade implícita: VIX (S&P 500) e GVZ (ouro), Cboe.
 begin
  select content into body from extensions.http_get('https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv') where status = 200;
  k = aurum.csv_col(body, 'CLOSE');
  for x in select * from aurum.csv_rows(body, 300) loop
   perform aurum.put_factor('VIX', x.d, x.cols[k]::float8);
  end loop;
 exception when others then raise warning 'VIX: %', sqlerrm; end;
 begin
  select content into body from extensions.http_get('https://cdn.cboe.com/api/global/us_indices/daily_prices/GVZ_History.csv') where status = 200;
  for x in select * from aurum.csv_rows(body, 300) loop
   perform aurum.put_factor('GVZ', x.d, x.cols[array_length(x.cols, 1)]::float8);
  end loop;
 exception when others then raise warning 'GVZ: %', sqlerrm; end;
 -- Volatilidade implícita do BTC (Deribit DVOL), fechamento diário.
 begin
  select content::jsonb into j from extensions.http_get(
   'https://www.deribit.com/api/v2/public/get_volatility_index_data?currency=BTC&resolution=1D&start_timestamp='
   || ((extract(epoch from now()) - 400 * 86400) * 1000)::bigint || '&end_timestamp=' || (extract(epoch from now()) * 1000)::bigint) where status = 200;
  for x in select * from jsonb_array_elements(j#>'{result,data}') e loop
   perform aurum.put_factor('DVOL', (to_timestamp((x.value->>0)::float8 / 1000) at time zone 'UTC')::date, (x.value->>4)::float8);
  end loop;
 exception when others then raise warning 'DVOL: %', sqlerrm; end;
 -- Curvas nominal e real do Tesouro dos EUA (ano corrente).
 y = extract(year from now() at time zone 'America/New_York');
 begin
  select content into body from extensions.http_get('https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/'
   || y || '/all?type=daily_treasury_yield_curve&field_tdr_date_value=' || y || '&_format=csv') where status = 200;
  for x in select * from aurum.csv_rows(body, 60) loop
   i = aurum.csv_col(body, '3 Mo'); if i is not null and x.cols[i] <> '' then perform aurum.put_factor('UST3M', x.d, x.cols[i]::float8); end if;
   i = aurum.csv_col(body, '2 Yr'); if i is not null and x.cols[i] <> '' then perform aurum.put_factor('UST2Y', x.d, x.cols[i]::float8); end if;
   i = aurum.csv_col(body, '10 Yr'); if i is not null and x.cols[i] <> '' then perform aurum.put_factor('UST10Y', x.d, x.cols[i]::float8); end if;
  end loop;
 exception when others then raise warning 'Treasury: %', sqlerrm; end;
 begin
  select content into body from extensions.http_get('https://home.treasury.gov/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/'
   || y || '/all?type=daily_treasury_real_yield_curve&field_tdr_date_value=' || y || '&_format=csv') where status = 200;
  i = aurum.csv_col(body, '10 YR');
  for x in select * from aurum.csv_rows(body, 60) loop
   if i is not null and x.cols[i] <> '' then perform aurum.put_factor('TIPS10Y', x.d, x.cols[i]::float8); end if;
  end loop;
 exception when others then raise warning 'TIPS: %', sqlerrm; end;
end $$;
revoke all on function aurum.factors(), aurum.put_factor(text, date, double precision),
 aurum.csv_rows(text, int), aurum.csv_col(text, text) from public, anon, authenticated;

-- 2. Coleta do ouro só durante a sessão (o fornecedor repete o preço fechado).
create or replace function aurum.gold_open(t timestamptz) returns boolean
language sql immutable set search_path='' as $$
 select not (extract(isodow from t at time zone 'America/New_York') = 6
  or (extract(isodow from t at time zone 'America/New_York') = 7 and extract(hour from t at time zone 'America/New_York') < 18)
  or (extract(isodow from t at time zone 'America/New_York') = 5 and extract(hour from t at time zone 'America/New_York') >= 17)
  or extract(hour from t at time zone 'America/New_York') = 17)
$$;
create or replace function aurum.collect() returns void language plpgsql set search_path='' as $$
declare v jsonb; t timestamptz; p double precision;
begin
 if not aurum.gold_open(now()) then return; end if;
 perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS','6500');
 select content::jsonb into v from extensions.http_get('https://api.gold-api.com/price/XAU') where status=200;
 if v is null or v->>'symbol' is distinct from 'XAU' or v->>'currency' is distinct from 'USD' then return; end if;
 t=(v->>'updatedAt')::timestamptz;
 p=(v->>'price')::double precision;
 if t is null or p is null or t<now()-interval '2 minutes' or t>clock_timestamp()+interval '5 seconds' or not aurum.gold_open(t) then return; end if;
 insert into public.terminal_quotes(observed_at,price) values(t,p) on conflict do nothing;
end $$;
revoke all on function aurum.collect(), aurum.gold_open(timestamptz) from public, anon, authenticated;
-- Remove as amostras gravadas com o mercado fechado.
delete from public.terminal_quotes where not aurum.gold_open(observed_at);

-- Minutos de sessão do ouro (dom 18h a sex 17h de Nova York, pausa 17h–18h).
create or replace function aurum.gold_minutes(a timestamptz, b timestamptz) returns int
language plpgsql stable set search_path='' as $$
declare d date; total float8 := 0; s timestamptz; e timestamptz; dow int;
begin
 d := (a at time zone 'America/New_York')::date;
 while (d::timestamp at time zone 'America/New_York') < b loop
  dow := extract(isodow from d);
  if dow <= 5 then
   s := d::timestamp at time zone 'America/New_York'; e := (d + time '17:00') at time zone 'America/New_York';
   total := total + greatest(0, extract(epoch from least(b, e) - greatest(a, s)));
  end if;
  if dow <= 4 or dow = 7 then
   s := (d + time '18:00') at time zone 'America/New_York'; e := (d + 1)::timestamp at time zone 'America/New_York';
   total := total + greatest(0, extract(epoch from least(b, e) - greatest(a, s)));
  end if;
  d := d + 1;
 end loop;
 return floor(total / 60);
end $$;
revoke all on function aurum.gold_minutes(timestamptz, timestamptz) from public, anon, authenticated;

-- 3. Calibração e deduplicação do Auto --------------------------------------
alter table public.terminal_runs add column if not exists slot bigint;
alter table public.terminal_runs add column if not exists pit smallint check (pit between 0 and 19);
create unique index if not exists terminal_auto_slot on public.terminal_runs(asset, slot) where mode = 'auto' and slot is not null;
drop index if exists public.terminal_pending;
create index if not exists terminal_open on public.terminal_runs(ends_at) where verdict is null and not hypothetical;

create or replace function public.terminal_save(who text, hash text, inputs jsonb, res jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare n int;
begin
 if who is not null and who !~ '^[a-f0-9]{64}$' then raise exception 'viewer'; end if;
 insert into public.terminal_inputs(id, payload) values (hash, inputs) on conflict do nothing;
 insert into public.terminal_runs(viewer, asset, inputs_id, ends_at, mode, hypothetical, result, slot)
 values (who, coalesce(res->>'asset', 'XAUUSD'), hash,
  to_timestamp((res->>'time')::float8 / 1000) + make_interval(mins => (res->>'minutes')::int),
  res->>'mode', (res->>'hypothetical')::boolean, res,
  case when res->>'mode' = 'auto' then floor((res->>'time')::float8 / 60000)::bigint end)
 on conflict do nothing;
 get diagnostics n = row_count;
 return jsonb_build_object('saved', true, 'duplicate', n = 0);
end $$;
revoke all on function public.terminal_save(text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.terminal_save(text, text, jsonb, jsonb) to service_role;

-- 4. Apuração ---------------------------------------------------------------
create or replace function aurum.score() returns void language plpgsql set search_path='' as $$
declare r record; last_p float8; last_t timestamptz; ok boolean; target float8; started timestamptz; samples int;
 touch_time timestamptz; rising boolean; from_t timestamptz; needed int; bucket smallint;
begin
 delete from public.terminal_drafts where expires_at<=now();
 for r in select * from public.terminal_runs where not hypothetical and verdict is null
  and (mode='manual' or ends_at < now()-interval '90 seconds') order by ends_at limit 500 loop
 started=to_timestamp((r.result->>'time')::float8/1000);
 target=(r.result->>'target')::float8;
 rising=target>(r.result->>'start')::float8;
 if r.mode='manual' then
  from_t=case when now()>=r.ends_at then started else greatest(started,coalesce(r.observed_at-interval '1 hour',started)) end;
  with prices as (
   select observed_at t,price p from public.terminal_quotes where r.asset='XAUUSD' and observed_at>from_t and observed_at<=least(now(),r.ends_at)
   union all
   select observed_at,case when observed_at-interval '1 minute'<started then price when rising then hi else lo end
   from public.terminal_btc where r.asset='BTCUSD' and observed_at>from_t and observed_at<=least(now(),r.ends_at)
  )
  select t,p into touch_time,last_p from prices where case when rising then p>=target else p<=target end order by t limit 1;
  if touch_time is not null then
   update public.terminal_runs set verdict='hit',first_hit_at=touch_time,observed_at=touch_time,observed_price=last_p where id=r.id;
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
  verdict=case when ok then 'hit' when not ok then 'miss' else 'unknown' end where id=r.id;
 end loop;
end $$;
revoke all on function aurum.score() from public,anon,authenticated;

-- 5. Placar com calibração -------------------------------------------------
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
 'next',(select jsonb_build_object('ends_at',ends_at,'goal',result#>'{out,median}') from public.terminal_runs where asset=a.symbol and mode='auto' and not hypothetical and verdict is null order by ends_at limit 1),
 'calibration',(select jsonb_build_object(
   'n',count(*),
   'buckets',(select jsonb_agg(coalesce(c,0) order by k) from generate_series(0,19) k left join lateral (select count(*) c from public.terminal_runs z where z.asset=a.symbol and z.mode='auto' and z.pit=k) cc on true),
   'cover80',avg(case when pit between 2 and 17 then 1.0 else 0.0 end))
  from public.terminal_runs where asset=a.symbol and mode='auto' and pit is not null)
) order by a.symbol desc) from (values('XAUUSD'),('BTCUSD')) a(symbol)
$$;
revoke all on function public.terminal_board() from public,anon,authenticated;
grant execute on function public.terminal_board() to service_role;

-- 6. Dados de mercado para o motor -----------------------------------------
create or replace function public.terminal_market(symbol text) returns jsonb
language sql stable security invoker set search_path='' as $$
with ranked as (
 select name, observed_on, value, row_number() over (partition by name order by observed_on desc) rn
 from public.terminal_factors
), recent as (
 select *, cume_dist() over (partition by name order by value) pct from ranked where rn <= 252
), src as (
 select observed_at t, price p, lo, hi from public.terminal_btc where symbol = 'BTCUSD' and observed_at > now() - interval '30 days'
 union all
 select observed_at, price, price, price from public.terminal_quotes where symbol = 'XAUUSD' and observed_at > now() - interval '30 days'
), steps as (
 select t, p, lag(p) over (order by t) pp, lag(t) over (order by t) pt from src
), prof as (
 select extract(hour from t at time zone 'America/New_York')::int as hr,
  avg(ln(p / pp) ^ 2 * 60 / extract(epoch from t - pt)) v, count(*) n
 from steps where pt is not null and t - pt between interval '40 seconds' and interval '80 seconds'
 group by 1
)
select jsonb_build_object(
 'bars', coalesce((select jsonb_agg(jsonb_build_array((extract(epoch from t) * 1000)::bigint, p, lo, hi) order by t)
   from src where t > now() - interval '26 hours'), '[]'::jsonb),
 'range', symbol = 'BTCUSD',
 'factors', coalesce((select jsonb_object_agg(name, jsonb_build_object('value', value,
   'time', (extract(epoch from observed_on::timestamp at time zone 'America/New_York') * 1000)::bigint + 61200000,
   'pct', round(pct::numeric, 3))) from recent where rn = 1), '{}'::jsonb),
 'profile', coalesce((select jsonb_agg(jsonb_build_object('hour', hr, 'v', v, 'n', n)) from prof), '[]'::jsonb),
 'days', (select count(distinct (t at time zone 'America/New_York')::date) from src)
)
$$;
revoke all on function public.terminal_market(text) from public, anon, authenticated;
grant execute on function public.terminal_market(text) to service_role;

-- 7. Agendamentos e limpeza -----------------------------------------------
create or replace function aurum.cleanup() returns void language sql set search_path='' as $$
 delete from cron.job_run_details where end_time < now() - interval '7 days';
 delete from public.terminal_btc where observed_at < now() - interval '400 days';
 delete from public.terminal_quotes where observed_at < now() - interval '400 days';
$$;
revoke all on function aurum.cleanup() from public, anon, authenticated;
select cron.schedule('terminal-factors-1h', '7 * * * *', 'select aurum.factors()');
select cron.schedule('terminal-cleanup-1d', '23 4 * * *', 'select aurum.cleanup()');
