-- Shared Flux wallet policy: 1 Flux Token = USD 0.001. Service-role only.
-- Integer nanodollars retain provider cost; every paid attempt has a minimum of one Flux Token; larger costs remain proportional.
-- Existing USD wallets retain their USD budget; unconverted allocations retain their token count.
begin;
create table if not exists public.flux_ai_wallets(uid text primary key,balance_nanos bigint not null,reserved_nanos bigint not null default 0 check(reserved_nanos>=0),updated_at timestamptz not null default now());
create table if not exists public.flux_ai_calls(id uuid primary key,uid text,app text not null,feature text not null,model text not null,reserved_nanos bigint not null check(reserved_nanos>=0),charged_nanos bigint not null default 0,state text not null default 'reserved',details jsonb not null default '{}',created_at timestamptz not null default now(),settled_at timestamptz,reconciliation_ref text);
alter table public.flux_ai_calls add column if not exists provider_nanos bigint;
alter table public.flux_ai_calls add column if not exists policy_version text;
create index if not exists flux_ai_calls_owner_time on public.flux_ai_calls(uid,created_at desc);
create table if not exists public.flux_ai_reconciliations(call_id uuid not null references public.flux_ai_calls(id),reference text not null,actual_nanos bigint not null check(actual_nanos>=0),created_at timestamptz not null default now(),primary key(call_id,reference));
create table if not exists public.flux_ai_consents(uid text primary key,version text not null,accepted_at timestamptz not null default now());
alter table public.flux_ai_wallets enable row level security;
alter table public.flux_ai_calls enable row level security;
alter table public.flux_ai_reconciliations enable row level security;
alter table public.flux_ai_consents enable row level security;
revoke all on public.flux_ai_wallets,public.flux_ai_calls,public.flux_ai_reconciliations,public.flux_ai_consents from public,anon,authenticated;
grant all on public.flux_ai_wallets,public.flux_ai_calls,public.flux_ai_reconciliations,public.flux_ai_consents to service_role;

create or replace function public.flux_billing_server() returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if coalesce(current_setting('request.jwt.claims',true),'{}')::jsonb->>'role' is distinct from 'service_role' and session_user not in ('postgres','supabase_admin') then raise exception 'Server billing credentials required'; end if;
end $$;
create or replace function public.flux_billing_charge(p_nanos bigint) returns bigint language sql immutable strict as $$ select case when p_nanos>0 then greatest(p_nanos,1000000) else 0 end $$;

create or replace function public.flux_billing_wallet(p_uid text) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare w flux_ai_wallets; initial numeric; accepted text;
begin
 perform flux_billing_server();
 if p_uid is null or p_uid like '%guest%' then raise exception 'A signed-in account is required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_uid,0));
 select coalesce((data->>'tokens')::numeric,0) into initial from users where id::text=p_uid;
 if not found then raise exception 'Account not found'; end if;
 insert into flux_ai_wallets(uid,balance_nanos) values(p_uid,round(initial*1000000)::bigint) on conflict do nothing;
 select * into w from flux_ai_wallets where uid=p_uid;
 select version into accepted from flux_ai_consents where uid=p_uid;
 return jsonb_build_object('tokens',w.balance_nanos::numeric/1000000,'availableTokens',greatest(0,w.balance_nanos-w.reserved_nanos)::numeric/1000000,'reservedTokens',w.reserved_nanos::numeric/1000000,'creditsPerUsd',1000,'policyVersion','2026-12-21','consentRequired',accepted is distinct from '2026-12-21');
end $$;
create or replace function public.flux_billing_accept_terms(p_uid text,p_version text) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
begin
 perform flux_billing_server(); perform flux_billing_wallet(p_uid);
 if p_version is distinct from '2026-12-21' then raise exception 'Unsupported billing consent version'; end if;
 insert into flux_ai_consents(uid,version) values(p_uid,p_version) on conflict(uid) do update set version=excluded.version,accepted_at=now();
 return flux_billing_wallet(p_uid);
end $$;
create or replace function public.flux_billing_reserve(p_id uuid,p_uid text,p_app text,p_feature text,p_model text,p_reserved bigint) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare w flux_ai_wallets; c flux_ai_calls; budget bigint;
begin
 perform flux_billing_server();
 if p_reserved<0 or p_reserved>10000000000 or length(p_app)>80 or length(p_feature)>200 or length(p_model)>120 then raise exception 'Invalid billing request'; end if;
 budget:=greatest(1000000,flux_billing_charge(p_reserved));
 perform pg_advisory_xact_lock(hashtextextended(coalesce(p_uid,'platform'),0));
 select * into c from flux_ai_calls where id=p_id;
 if found then
  if c.uid is distinct from p_uid or c.model<>p_model or c.app<>p_app or c.feature<>p_feature then raise exception 'Billing id reused for a different request'; end if;
  return case when p_uid is null then '{}'::jsonb else flux_billing_wallet(p_uid) end;
 end if;
 if p_uid is not null then
  perform flux_billing_wallet(p_uid);
  if not exists(select 1 from flux_ai_consents where uid=p_uid and version='2026-12-21') then raise exception 'Billing consent required'; end if;
  if (select count(*) from flux_ai_calls where uid=p_uid and state in ('reserved','pending'))>=4 then raise exception 'Too many pending AI requests'; end if;
  if (select count(*) from flux_ai_calls where uid=p_uid and created_at>=date_trunc('day',now()))>=300 then raise exception 'Daily AI request limit reached'; end if;
  select * into w from flux_ai_wallets where uid=p_uid for update;
  if w.balance_nanos-w.reserved_nanos<budget then raise exception 'Insufficient Flux Tokens'; end if;
  update flux_ai_wallets set reserved_nanos=reserved_nanos+budget,updated_at=now() where uid=p_uid;
 end if;
 insert into flux_ai_calls(id,uid,app,feature,model,reserved_nanos,policy_version) values(p_id,p_uid,p_app,p_feature,p_model,budget,'2026-12-21');
 return case when p_uid is null then '{}'::jsonb else flux_billing_wallet(p_uid) end;
end $$;
create or replace function public.flux_billing_settle(p_id uuid,p_details jsonb) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare c flux_ai_calls; actual bigint; charge bigint; complete boolean; rejected boolean;
begin
 perform flux_billing_server(); select * into c from flux_ai_calls where id=p_id;
 if not found then raise exception 'Unknown billing request'; end if;
 perform pg_advisory_xact_lock(hashtextextended(coalesce(c.uid,'platform'),0)); select * into c from flux_ai_calls where id=p_id for update;
 if c.state<>'reserved' then return case when c.uid is null then '{}'::jsonb else flux_billing_wallet(c.uid) end; end if;
 complete:=p_details->>'outcome' in ('ok','stopped') and p_details->>'tokenNanos' is not null;
 rejected:=not complete and (p_details->>'httpStatus')::integer between 400 and 599;
 actual:=case when complete then greatest(0,(p_details->>'tokenNanos')::bigint)+greatest(0,coalesce((p_details->>'toolListNanos')::bigint,0)) else 0 end;
 charge:=flux_billing_charge(actual);
 update flux_ai_calls set details=p_details,provider_nanos=case when complete then actual else null end,charged_nanos=charge,state=case when complete then 'metered' when rejected then 'rejected' else 'pending' end,settled_at=now() where id=p_id;
 if c.uid is not null and (complete or rejected) then
  update flux_ai_wallets set balance_nanos=balance_nanos-charge,reserved_nanos=reserved_nanos-c.reserved_nanos,updated_at=now() where uid=c.uid;
  update users set data=jsonb_set(data::jsonb,'{tokens}',to_jsonb((select balance_nanos::numeric/1000000 from flux_ai_wallets where uid=c.uid))) where id::text=c.uid;
 end if;
 return case when c.uid is null then '{}'::jsonb else flux_billing_wallet(c.uid) end;
end $$;
create or replace function public.flux_billing_reconcile(p_id uuid,p_actual bigint,p_reference text) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare c flux_ai_calls; previous_actual bigint; charge bigint;
begin
 perform flux_billing_server();
 if p_actual<0 or p_actual>100000000000 or p_reference is null or length(p_reference)<3 or length(p_reference)>300 then raise exception 'Invalid invoice line'; end if;
 select * into c from flux_ai_calls where id=p_id; if not found then raise exception 'Unknown billing request'; end if;
 perform pg_advisory_xact_lock(hashtextextended(coalesce(c.uid,'platform'),0)); select * into c from flux_ai_calls where id=p_id for update;
 select actual_nanos into previous_actual from flux_ai_reconciliations where call_id=p_id and reference=p_reference;
 if found then
  if previous_actual<>p_actual then raise exception 'Invoice line changed'; end if;
  return case when c.uid is null then '{}'::jsonb else flux_billing_wallet(c.uid) end;
 end if;
 charge:=flux_billing_charge(p_actual);
 insert into flux_ai_reconciliations(call_id,reference,actual_nanos) values(p_id,p_reference,p_actual);
 if c.uid is not null then
  update flux_ai_wallets set balance_nanos=balance_nanos+c.charged_nanos-charge,reserved_nanos=reserved_nanos-case when c.state in ('pending','reserved') then c.reserved_nanos else 0 end,updated_at=now() where uid=c.uid;
  update users set data=jsonb_set(data::jsonb,'{tokens}',to_jsonb((select balance_nanos::numeric/1000000 from flux_ai_wallets where uid=c.uid))) where id::text=c.uid;
 end if;
 update flux_ai_calls set provider_nanos=p_actual,charged_nanos=charge,state='reconciled',reconciliation_ref=p_reference,settled_at=now() where id=p_id;
 return case when c.uid is null then '{}'::jsonb else flux_billing_wallet(c.uid) end;
end $$;
create or replace function public.flux_billing_set_balance(p_uid text,p_tokens numeric) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
begin
 perform flux_billing_server(); perform flux_billing_wallet(p_uid);
 if p_tokens<0 or p_tokens>100000000 then raise exception 'Invalid balance'; end if;
 update flux_ai_wallets set balance_nanos=round(p_tokens*1000000)::bigint,updated_at=now() where uid=p_uid;
 update users set data=jsonb_set(data::jsonb,'{tokens}',to_jsonb(p_tokens)) where id::text=p_uid;
 return flux_billing_wallet(p_uid);
end $$;
create or replace function public.flux_billing_adjust_balance(p_uid text,p_delta numeric) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare w jsonb;
begin
 perform flux_billing_server(); w:=flux_billing_wallet(p_uid);
 return flux_billing_set_balance(p_uid,greatest(0,(w->>'tokens')::numeric+p_delta));
end $$;
create or replace function public.flux_billing_admin_usage(p_uid text default null,p_app text default null) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare result jsonb;
begin
 perform flux_billing_server();
 select coalesce(jsonb_agg(to_jsonb(days)),'[]'::jsonb) into result from (
  select uid,app,day,sum(spent) as spent,sum(calls) as calls,jsonb_object_agg(feature,spent) as f from (
   select uid,app,(created_at at time zone 'UTC')::date::text as day,feature,sum(charged_nanos)::numeric/1000000 as spent,count(*) as calls
   from flux_ai_calls where uid is not null and state in ('metered','reconciled') and charged_nanos>0 and (p_uid is null or uid=p_uid) and (p_app is null or app=p_app)
   group by uid,app,day,feature
  ) features group by uid,app,day
 ) days;
 return result;
end $$;
create or replace function public.flux_billing_guard_balance() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare amount bigint;
begin
 select balance_nanos into amount from flux_ai_wallets where uid=new.id::text;
 if found then new.data:=jsonb_set(new.data::jsonb,'{tokens}',to_jsonb(amount::numeric/1000000));
 elsif TG_OP='UPDATE' and coalesce(current_setting('request.jwt.claims',true),'{}')::jsonb->>'role' is distinct from 'service_role' and session_user not in ('postgres','supabase_admin') then new.data:=jsonb_set(new.data::jsonb,'{tokens}',coalesce(old.data::jsonb->'tokens','0'::jsonb)); end if;
 return new;
end $$;
do $$ begin
 if to_regclass('public.users') is not null then
  drop trigger if exists z_flux_billing_balance on public.users;
  create trigger z_flux_billing_balance before update on public.users for each row execute function flux_billing_guard_balance();
  update public.users u set data=jsonb_set(u.data::jsonb,'{tokens}',to_jsonb(w.balance_nanos::numeric/1000000)) from flux_ai_wallets w where u.id::text=w.uid;
 end if;
end $$;
do $$ declare f record; begin
 for f in select oid::regprocedure as signature from pg_proc where pronamespace='public'::regnamespace and proname like 'flux_billing_%' loop
  execute format('revoke all on function %s from public,anon,authenticated',f.signature);
  execute format('grant execute on function %s to service_role',f.signature);
 end loop;
end $$;
commit;
