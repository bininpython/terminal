begin;
do $$
declare src text; ref public.terminal_btc; v text:=repeat('a',64); page jsonb; key_id uuid:=gen_random_uuid();
begin
 select id into src from public.terminal_inputs limit 1;
 select * into ref from public.terminal_btc where observed_at <now()-interval '10 min' order by observed_at desc limit 1;
 if ref is null then raise exception 'sem amostra'; end if;
 insert into public.terminal_runs(asset,viewer,mode,inputs_id,ends_at,hypothetical,result)
 select 'BTCUSD',v,m,src,ref.observed_at,false,jsonb_build_object('time',extract(epoch from ref.observed_at-interval '30 min')*1000,'minutes',30,'start',ref.price-10,'target',goal,'out',jsonb_build_object('bandLow',goal-1,'bandHigh',goal+1,'median',goal,'touch',0.3,'inside',0.4))
 from (values('auto',ref.price),('auto',ref.price+1000),('manual',ref.price),('manual',1000000::float8)) as a(m,goal);
 perform aurum.score();
 if not exists (select 1 from public.terminal_runs where viewer=v and mode='manual' and verdict='hit' and first_hit_at<=ends_at) then raise exception 'sem primeiro toque'; end if;
 page=public.terminal_log_page(v,'BTCUSD','all',0);
 if (page->>'count')::int<>4 or (select count(*) from public.terminal_runs where viewer=v and verdict='hit')<>2 or (select count(*) from public.terminal_runs where viewer=v and verdict='miss')<>2 then raise exception 'apuração incorreta %',page;end if;
 if (public.terminal_log_page(repeat('b',64),'BTCUSD','all',0)->>'count')::int<>0 then raise exception 'isolamento';end if;
insert into public.terminal_drafts values(key_id,v,ref.observed_at+interval '1 day','{}',src,jsonb_build_object('asset','BTCUSD','mode','manual','time',extract(epoch from ref.observed_at-interval '1 min')*1000,'minutes',1441,'start',ref.price+10,'target',ref.price,'hypothetical',false));
 if public.terminal_confirm(repeat('b',64),key_id) <> '{"saved":false}'::jsonb then raise exception 'isolation';end if;
 for i in 1..2 loop
 if public.terminal_confirm(v,key_id) <> '{"saved":true}'::jsonb then raise exception 'confirm';end if;
 end loop;
 perform aurum.score();
 if not exists(select from public.terminal_runs where id=key_id and first_hit_at=ref.observed_at and verdict='hit' and ends_at>now()) then raise exception 'early';end if;
insert into public.terminal_quotes(observed_at,price) values ('2001-01-01 00:01Z',100),('2001-01-01 00:02Z',105);
 insert into public.terminal_runs(asset,viewer,mode,inputs_id,ends_at,hypothetical,result)
 select 'XAUUSD',v,'manual',src,'2001-01-01 00:01Z',false,jsonb_build_object('time',978307260000::bigint-60000*n,'minutes',n,'start',98,'target',goal)
 from (values(1,100),(1,105),(3,110)) as a(n,goal);
 perform aurum.score();
 if not exists(select from public.terminal_runs where viewer=v and asset='XAUUSD' and verdict='hit' and first_hit_at=ends_at)
 or not exists(select from public.terminal_runs where viewer=v and asset='XAUUSD' and verdict='miss' and result->>'target'='105')
 or not exists(select from public.terminal_runs where viewer=v and asset='XAUUSD' and verdict='unknown' and result->>'target'='110')
 then raise exception 'boundary';end if;
end $$;
rollback;
