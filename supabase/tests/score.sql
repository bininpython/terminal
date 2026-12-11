begin;
do $$
declare src text; ref public.terminal_btc; v text:=repeat('a',64); page jsonb;
begin
 select id into src from public.terminal_inputs limit 1;
 select * into ref from public.terminal_btc where observed_at <now()-interval '10 min' order by observed_at desc limit 1;
 if ref is null then raise exception 'sem amostra'; end if;
 insert into public.terminal_runs(asset,viewer,mode,inputs_id,ends_at,hypothetical,result)
 select 'BTCUSD',v,m,src,ref.observed_at,false,jsonb_build_object('time',extract(epoch from ref.observed_at-interval '30 min')*1000,'minutes',30,'start',ref.price-10,'target',goal,'out',jsonb_build_object('bandLow',goal-1,'bandHigh',goal+1,'median',goal,'touch',0.3,'inside',0.4))
 from (values('auto',ref.price),('auto',ref.price+1000),('manual',ref.price),('manual',1000000::float8)) as a(m,goal);
 perform aurum.score();
 page=public.terminal_log_page(v,'BTCUSD','all',0);
 if (page->>'count')::int<>4 or (select count(*) from public.terminal_runs where viewer=v and verdict='hit')<>2 or (select count(*) from public.terminal_runs where viewer=v and verdict='miss')<>2 then raise exception 'apuração incorreta %',page;end if;
 if (public.terminal_log_page(repeat('b',64),'BTCUSD','all',0)->>'count')::int<>0 then raise exception 'isolamento';end if;
end $$;
rollback;
