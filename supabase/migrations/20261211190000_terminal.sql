create extension if not exists http with schema extensions;
create extension if not exists pg_cron;
create schema if not exists aurum;
revoke all on schema aurum from public, anon, authenticated;
create table public.terminal_quotes (
 observed_at timestamptz primary key,
 price double precision not null check(price>0 and price<100000000),
 collected_at timestamptz not null default now()
);
create table public.terminal_inputs (
 id text primary key check(length(id)=64),
 recorded_at timestamptz not null default now(),
 payload jsonb not null
);
create table public.terminal_runs (
 id uuid primary key default gen_random_uuid(),
 created_at timestamptz not null default now(),
 ends_at timestamptz not null,
 mode text not null check(mode in ('auto','manual')),
 hypothetical boolean not null,
 inputs_id text not null references public.terminal_inputs(id),
 result jsonb not null,
 observed_at timestamptz,
 observed_price double precision
);
create index terminal_pending on public.terminal_runs(ends_at) where observed_at is null and not hypothetical;
create index terminal_parent on public.terminal_runs(inputs_id);
alter table public.terminal_quotes enable row level security;
alter table public.terminal_inputs enable row level security;
alter table public.terminal_runs enable row level security;
revoke all on public.terminal_quotes, public.terminal_runs, public.terminal_inputs from public, anon, authenticated;
grant select,insert on public.terminal_runs,public.terminal_inputs to service_role;
grant select on public.terminal_quotes to service_role;

create or replace function aurum.collect() returns void language plpgsql
set search_path='' as $$
declare v jsonb; t timestamptz; p double precision; ny timestamp;
begin
 perform extensions.http_set_curlopt('CURLOPT_TIMEOUT_MS','6500');
 select content::jsonb into v from extensions.http_get('https://api.gold-api.com/price/XAU') where status=200;
 if v is null or v->>'symbol' is distinct from 'XAU' or v->>'currency' is distinct from 'USD' then return; end if;
 t=(v->>'updatedAt')::timestamptz;
 p=(v->>'price')::double precision;
 if t is null or p is null or t<now()-interval '2 minutes' or t>clock_timestamp()+interval '5 seconds' then return; end if;
 insert into public.terminal_quotes(observed_at,price) values(t,p) on conflict do nothing;
 ny=t at time zone 'America/New_York';
 if extract(isodow from ny)=6 or (extract(isodow from ny)=7 and extract(hour from ny)<18)
 or (extract(isodow from ny)=5 and extract(hour from ny)>=17) or extract(hour from ny)=17 then return; end if;
 update public.terminal_runs set observed_at=t,observed_price=p
 where not hypothetical and observed_at is null and ends_at between t-interval '6 minutes' and t;
end $$;
revoke all on function aurum.collect() from public,anon,authenticated;
select cron.schedule('terminal-gold-5m','*/5 * * * *','select aurum.collect()');
