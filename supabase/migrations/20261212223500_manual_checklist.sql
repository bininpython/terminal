create table public.terminal_drafts (
 id uuid primary key, viewer text not null check(length(viewer)=64),
 expires_at timestamptz not null, payload jsonb not null, inputs_id text not null,
 result jsonb not null check(result->>'mode'='manual')
);
alter table public.terminal_drafts enable row level security;
revoke all on public.terminal_drafts from public,anon,authenticated;
grant insert,select,update(id),delete on public.terminal_drafts to service_role;
create index terminal_draft_expiry on public.terminal_drafts(expires_at);
alter table public.terminal_runs add column first_hit_at timestamptz;
create or replace function public.terminal_confirm(who text, draft_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare d public.terminal_drafts;
begin
 select * into d from public.terminal_drafts where id=draft_id and viewer=who for update;
 if not found or d.expires_at<=clock_timestamp() then
  return jsonb_build_object('saved',exists(select 1 from public.terminal_runs where id=draft_id and viewer=who and mode='manual'));
 end if;
 insert into public.terminal_inputs(id,payload) values(d.inputs_id,d.payload) on conflict do nothing;
 insert into public.terminal_runs(id,viewer,asset,mode,hypothetical,ends_at,inputs_id,result)
 values(d.id,who,d.result->>'asset','manual',(d.result->>'hypothetical')::boolean,
 to_timestamp((d.result->>'time')::float8/1000)+make_interval(mins=>(d.result->>'minutes')::int),d.inputs_id,d.result);
 delete from public.terminal_drafts where id=d.id;
 return jsonb_build_object('saved',true);
end $$;
revoke all on function public.terminal_confirm(text,uuid) from public,anon,authenticated;
grant execute on function public.terminal_confirm(text,uuid) to service_role;

create or replace function aurum.score() returns void language plpgsql set search_path='' as $$
declare r record; last_p float8; last_t timestamptz; ok boolean; target float8; started timestamptz; samples int; touch_time timestamptz; rising boolean; from_t timestamptz;
begin
 delete from public.terminal_drafts where expires_at<=now();
 for r in select * from public.terminal_runs where not hypothetical and verdict is null
 and (mode='manual' or ends_at < now()-interval '90 seconds') order by ends_at loop
 started=to_timestamp((r.result->>'time')::float8/1000);
 target=(r.result->>'target')::float8;
 rising=target>(r.result->>'start')::float8;
 if r.mode='manual' then
  -- A janela de sobreposição recupera amostras atrasadas sem reler meses de dados a cada minuto.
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
 select observed_at as t,price as p from public.terminal_quotes
 where r.asset='XAUUSD' and observed_at>started and observed_at<=r.ends_at
 union all
 select observed_at,price from public.terminal_btc
 where r.asset='BTCUSD' and observed_at>started and observed_at<=r.ends_at
 )
 select max(t),(array_agg(p order by t desc))[1],count(distinct date_trunc('minute',t)) into last_t,last_p,samples from prices;
 if r.mode='auto' then
 ok=case when last_t>=r.ends_at-interval '90 seconds' then last_p between (r.result#>>'{out,bandLow}')::float8 and (r.result#>>'{out,bandHigh}')::float8 end;
 else
 ok=case when samples>=(r.result->>'minutes')::int and last_t>=r.ends_at-interval '90 seconds' then false end;
 end if;
 if ok is null and now()<r.ends_at+interval '10 minutes' then continue; end if;
 update public.terminal_runs set observed_at=last_t,observed_price=last_p,
 verdict=case when ok then 'hit' when not ok then 'miss' else 'unknown' end where id=r.id;
 end loop;
end $$;
revoke all on function aurum.score() from public,anon,authenticated;
create or replace function public.terminal_log_page(who text,symbol text,kind text,pg integer) returns jsonb language sql stable security invoker set search_path='' as $$
with mine as (
 select created_at,ends_at,asset,mode,hypothetical,verdict,observed_price,observed_at,first_hit_at,result
 from public.terminal_runs where viewer=who and (symbol='all' or asset=symbol) and (kind='all' or mode=kind)
), listing as (
 select asset,mode,result->'time' as time,ends_at,result->'minutes' as minutes,result->'start' as start,
 coalesce(result->>'target',result#>>'{out,median}')::float8 as goal,
 case when mode='manual' or (result->>'version')::integer>=4 then result#>'{out,touch}' end as touch,
 case when mode='auto' then result#>'{out,inside}' else result#>'{out,touch}' end as probability,
 result#>'{out,bandLow}' as low,result#>'{out,bandHigh}' as high,
 observed_price,observed_at,first_hit_at,case when hypothetical then 'hypothesis' else coalesce(verdict,'pending') end as state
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
