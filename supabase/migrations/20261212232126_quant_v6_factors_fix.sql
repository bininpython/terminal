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
revoke all on function aurum.factors() from public, anon, authenticated;
select aurum.factors();
