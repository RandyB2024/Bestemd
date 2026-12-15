begin;
create table if not exists public.bestemd_checkout_orders (
 id uuid primary key default gen_random_uuid(),
 request_key uuid not null unique,
 kind text not null check (kind in ('paperback','ebook','bundle','masterclass')),
 quantity integer not null check (quantity between 1 and 20),
 amount_cents integer not null check (amount_cents > 0),
 currency text not null default 'eur' check (currency='eur'),
 customer jsonb not null,
 event_start timestamptz,
 stripe_session_id text unique,
 status text not null default 'pending' check(status in ('pending','paid','expired','failed')),
 created_at timestamptz not null default now(),
 paid_at timestamptz,
 check ((kind='masterclass' and event_start is not null and quantity=1) or (kind<>'masterclass' and event_start is null)),
 check (amount_cents = case kind when 'paperback' then 2399*quantity+440 when 'ebook' then 1399*quantity when 'bundle' then 3798*quantity when 'masterclass' then 2950 end)
);
alter table public.bestemd_checkout_orders enable row level security;
revoke all on public.bestemd_checkout_orders from public, anon, authenticated;
grant select,insert,update on public.bestemd_checkout_orders to service_role;
create table if not exists public.bestemd_checkout_events (
 event_id text primary key,
 order_id uuid not null references public.bestemd_checkout_orders(id),
 received_at timestamptz not null default now()
);
alter table public.bestemd_checkout_events enable row level security;
revoke all on public.bestemd_checkout_events from public, anon, authenticated;
grant select,insert on public.bestemd_checkout_events to service_role;
create or replace function public.bestemd_checkout_apply_event(p_event_id text,p_order_id uuid,p_session_id text,p_amount integer,p_currency text,p_status text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare o public.bestemd_checkout_orders%rowtype;
begin
 select * into o from public.bestemd_checkout_orders where id=p_order_id for update;
 if not found or o.stripe_session_id is distinct from p_session_id or o.amount_cents is distinct from p_amount or o.currency is distinct from p_currency then raise exception 'checkout mismatch'; end if;
 if p_status not in ('paid','failed','expired','pending') then raise exception 'invalid status'; end if;
 insert into public.bestemd_checkout_events(event_id,order_id) values(p_event_id,p_order_id) on conflict do nothing;
 if not found then return false; end if;
 if o.status <> 'paid' and p_status <> 'pending' then
 update public.bestemd_checkout_orders set status=p_status,paid_at=case when p_status='paid' then now() else null end where id=p_order_id;
 end if;
 return true;
end $$;
revoke all on function public.bestemd_checkout_apply_event(text,uuid,text,integer,text,text) from public,anon,authenticated;
grant execute on function public.bestemd_checkout_apply_event(text,uuid,text,integer,text,text) to service_role;
commit;
