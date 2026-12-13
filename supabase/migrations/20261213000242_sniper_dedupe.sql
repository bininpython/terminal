-- Um Sniper por navegador, ativo e minuto (cliques repetidos não inflam o placar).
create unique index if not exists terminal_sniper_slot on public.terminal_runs(viewer, asset, slot) where mode = 'sniper' and slot is not null;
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
  case when res->>'mode' in ('auto','sniper') then floor((res->>'time')::float8 / 60000)::bigint end)
 on conflict do nothing;
 get diagnostics n = row_count;
 return jsonb_build_object('saved', true, 'duplicate', n = 0);
end $$;
revoke all on function public.terminal_save(text, text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.terminal_save(text, text, jsonb, jsonb) to service_role;
