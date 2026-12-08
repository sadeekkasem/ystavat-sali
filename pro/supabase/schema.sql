-- =====================================================================
--  Barber salon: queue + appointments (one salon)
--  Run once in the Supabase SQL editor of a NEW project.
--  Security model:
--    * anon (customers, TV screen): NO direct table access to people data.
--      Everything goes through SECURITY DEFINER functions that validate
--      input and return only what that caller may see.
--    * authenticated staff: the owner (salon.owner_user) sees and edits all;
--      a barber (barbers.user_id) sees the live queue and his own history,
--      and acts only on his own chair, through functions.
--    * signed-in users with no role see nothing.
-- =====================================================================

create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
create table public.salon (
  id            int primary key default 1 check (id = 1),
  name          text not null default 'Salon' check (char_length(name) between 1 and 80),
  owner_name    text not null default '' check (char_length(owner_name) <= 80),
  address       text not null default '' check (char_length(address) <= 120),
  city          text not null default '' check (char_length(city) <= 60),
  phone         text not null default '' check (char_length(phone) <= 30),
  email         text not null default '' check (char_length(email) <= 120),
  instagram     text not null default '' check (char_length(instagram) <= 120),
  welcome       text not null default '' check (char_length(welcome) <= 200),
  logo          text not null default '' check (logo = '' or (logo like 'data:image/%' and octet_length(logo) <= 300000)),
  timezone      text not null default 'Europe/Helsinki',
  hours         jsonb not null default '[{"o":"10:00","c":"20:00","x":false},{"o":"10:00","c":"20:00","x":false},{"o":"10:00","c":"20:00","x":false},{"o":"10:00","c":"20:00","x":false},{"o":"10:00","c":"20:00","x":false},{"o":"10:00","c":"18:00","x":false},{"o":"10:00","c":"18:00","x":true}]',
  booking_mode  text not null default 'open' check (booking_mode in ('open','shop','limit')),
  remote_limit  int  not null default 3 check (remote_limit between 1 and 50),
  auto_call     boolean not null default false,
  book_days     int  not null default 14 check (book_days between 1 and 60),
  shop_code     text not null default replace(gen_random_uuid()::text, '-', ''),
  owner_user    uuid references auth.users(id) on delete set null,
  updated_at    timestamptz not null default now()
);
insert into public.salon (id) values (1);

create table public.services (
  id        uuid primary key default gen_random_uuid(),
  name_ar   text not null check (char_length(name_ar) between 1 and 60),
  name_fi   text not null default '' check (char_length(name_fi) <= 60),
  name_en   text not null default '' check (char_length(name_en) <= 60),
  minutes   int  not null check (minutes between 5 and 240),
  price     numeric(8,2) not null check (price between 0 and 10000),
  active    boolean not null default true,
  sort      int not null default 0
);

create table public.barbers (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 60),
  user_id     uuid unique references auth.users(id) on delete set null,
  pay_model   text not null default 'pct' check (pay_model in ('pct','rent','owner')),
  pct         numeric(5,2) not null default 50 check (pct between 0 and 100),
  rent        numeric(8,2) not null default 0 check (rent between 0 and 10000),
  active      boolean not null default true,
  on_duty     boolean not null default false,
  current_ticket uuid,
  speed       numeric(4,2) not null default 1 check (speed between 0.5 and 2),
  sort        int not null default 0,
  created_at  timestamptz not null default now()
);

create table public.tickets (
  id            uuid primary key default gen_random_uuid(),
  day           date not null,
  num           int  not null,
  pos           double precision not null,
  customer_name text not null check (char_length(customer_name) between 1 and 60),
  phone         text check (phone is null or phone ~ '^[+0-9 ()-]{0,25}$'),
  service_id    uuid not null references public.services(id),
  minutes       int  not null,
  barber_pref   uuid references public.barbers(id) on delete set null,
  source        text not null check (source in ('shop','remote','appt','staff')),
  status        text not null default 'waiting' check (status in ('waiting','serving','done','noshow','cancelled')),
  lang          text not null default 'ar' check (lang in ('ar','fi','en')),
  consent_at    timestamptz,
  created_at    timestamptz not null default now(),
  started_at    timestamptz,
  ended_at      timestamptz,
  served_by     uuid references public.barbers(id) on delete set null,
  pay           text check (pay in ('card','cash','sub')),
  sub_id        uuid,
  price         numeric(8,2),
  appt_id       uuid,
  token         text not null unique default replace(gen_random_uuid()::text, '-', ''),
  unique (day, num)
);
create index tickets_live_idx on public.tickets (day, status, pos);
create index tickets_served_idx on public.tickets (served_by, day);
alter table public.barbers add constraint barbers_current_fk
  foreign key (current_ticket) references public.tickets(id) on delete set null;

create table public.appointments (
  id            uuid primary key default gen_random_uuid(),
  day           date not null,
  start_time    time not null,
  minutes       int  not null check (minutes between 5 and 240),
  service_id    uuid not null references public.services(id),
  barber_id     uuid not null references public.barbers(id) on delete cascade,
  customer_name text not null check (char_length(customer_name) between 1 and 60),
  phone         text check (phone is null or phone ~ '^[+0-9 ()-]{0,25}$'),
  lang          text not null default 'ar' check (lang in ('ar','fi','en')),
  status        text not null default 'booked' check (status in ('booked','queued','cancelled')),
  consent_at    timestamptz,
  ticket_id     uuid references public.tickets(id) on delete set null,
  token         text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_at    timestamptz not null default now(),
  span          tsrange generated always as (tsrange(day + start_time, day + start_time + make_interval(mins => minutes))) stored,
  -- one barber can never hold two overlapping live appointments, even under concurrent requests
  constraint appointments_no_overlap exclude using gist (barber_id with =, span with &&) where (status in ('booked','queued'))
);
create index appointments_day_idx on public.appointments (day, status);

-- customer packages: monthly or yearly, a number of visits per month (null = once a day max)
create table public.plans (
  id               uuid primary key default gen_random_uuid(),
  name_ar          text not null check (char_length(name_ar) between 1 and 60),
  name_fi          text not null default '' check (char_length(name_fi) <= 60),
  name_en          text not null default '' check (char_length(name_en) <= 60),
  period           text not null default 'month' check (period in ('month','year')),
  visits_per_month int check (visits_per_month is null or visits_per_month between 1 and 31),
  price            numeric(8,2) not null check (price between 0 and 100000),
  service_ids      uuid[] not null default '{}',   -- empty = every service
  active           boolean not null default true,
  sort             int not null default 0
);

create table public.subscriptions (
  id            uuid primary key default gen_random_uuid(),
  plan_id       uuid not null references public.plans(id),
  code          text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  token         text not null unique default replace(gen_random_uuid()::text, '-', ''),
  customer_name text not null check (char_length(customer_name) between 1 and 60),
  phone         text check (phone is null or phone ~ '^[+0-9 ()-]{0,25}$'),
  start_date    date not null,
  end_date      date not null check (end_date >= start_date),
  price         numeric(8,2) not null,
  pay           text not null check (pay in ('card','cash')),
  status        text not null default 'active' check (status in ('active','cancelled')),
  sold_by       uuid references public.barbers(id) on delete set null,
  consent_at    timestamptz not null,
  created_at    timestamptz not null default now()
);
create index subscriptions_created_idx on public.subscriptions (created_at);

create table public.sub_uses (
  id              uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions(id) on delete cascade,
  ticket_id       uuid references public.tickets(id) on delete set null,
  day             date not null,
  unique (subscription_id, day)                    -- at most one visit per day
);
alter table public.tickets add constraint tickets_sub_fk foreign key (sub_id) references public.subscriptions(id) on delete set null;

-- ---------------------------------------------------------------------
-- Role helpers (SECURITY DEFINER so policies can call them without
-- recursion; they only read who the caller is)
-- ---------------------------------------------------------------------
create function public.is_owner() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select auth.uid() is not null and exists (select 1 from salon where owner_user = auth.uid());
$$;

create function public.my_barber() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select id from barbers where auth.uid() is not null and user_id = auth.uid() and active;
$$;

create function public.is_staff() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select public.is_owner() or public.my_barber() is not null;
$$;

-- local "now" of the salon
create function public.salon_now() returns timestamp
language sql stable security definer set search_path = public, pg_temp as $$
  select (now() at time zone (select timezone from salon where id = 1));
$$;

-- ---------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------
alter table public.salon        enable row level security;
alter table public.services     enable row level security;
alter table public.barbers      enable row level security;
alter table public.tickets      enable row level security;
alter table public.appointments enable row level security;
alter table public.plans         enable row level security;
alter table public.subscriptions enable row level security;
alter table public.sub_uses      enable row level security;

create policy salon_staff_read   on public.salon for select to authenticated using (public.is_staff());
create policy salon_owner_write  on public.salon for update to authenticated using (public.is_owner()) with check (public.is_owner());

create policy services_read      on public.services for select to anon, authenticated using (active or public.is_staff());
create policy services_owner_ins on public.services for insert to authenticated with check (public.is_owner());
create policy services_owner_upd on public.services for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy services_owner_del on public.services for delete to authenticated using (public.is_owner());

create policy barbers_staff_read on public.barbers for select to authenticated using (public.is_staff());
create policy barbers_owner_ins  on public.barbers for insert to authenticated with check (public.is_owner());
create policy barbers_owner_upd  on public.barbers for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy barbers_owner_del  on public.barbers for delete to authenticated using (public.is_owner());

create policy tickets_staff_read on public.tickets for select to authenticated using (
  public.is_owner()
  or (public.my_barber() is not null and (status in ('waiting','serving') or served_by = public.my_barber()))
);
create policy appts_staff_read on public.appointments for select to authenticated using (
  public.is_owner() or barber_id = public.my_barber()
);
create policy plans_read      on public.plans for select to anon, authenticated using (active or public.is_staff());
create policy plans_owner_ins on public.plans for insert to authenticated with check (public.is_owner());
create policy plans_owner_upd on public.plans for update to authenticated using (public.is_owner()) with check (public.is_owner());
create policy plans_owner_del on public.plans for delete to authenticated using (public.is_owner());
create policy subs_staff_read on public.subscriptions for select to authenticated using (
  public.is_owner() or (public.my_barber() is not null and sold_by = public.my_barber())
);
create policy sub_uses_owner_read on public.sub_uses for select to authenticated using (public.is_owner());
-- no insert/update/delete policies on tickets/appointments/subscriptions: only the functions below write them.

-- owner_user and shop_code can only change through the dedicated functions
create function public.salon_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.owner_user is distinct from old.owner_user and current_setting('salon.allow_owner_change', true) is distinct from 'on' then
    raise exception 'owner_user cannot be changed here';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger salon_guard before update on public.salon for each row execute function public.salon_guard();

-- ---------------------------------------------------------------------
-- Internal: housekeeping run before every read/write of the live queue
-- ---------------------------------------------------------------------
create function public._tick() returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s salon; t timestamp; d date; a record; k tickets; b record; first_pos double precision;
begin
  select * into s from salon where id = 1;
  t := (now() at time zone s.timezone); d := t::date;

  -- yesterday's leftovers never stay in today's queue
  update tickets set status = 'cancelled' where day < d and status = 'waiting';
  update tickets set status = 'done', ended_at = coalesce(ended_at, now()) where day < d and status = 'serving';
  update barbers set current_ticket = null
    where current_ticket is not null and current_ticket not in (select id from tickets where status = 'serving');

  -- appointments enter the queue 10 minutes before their time, ahead of walk-ins
  for a in select * from appointments where status = 'booked' and day = d and (day + start_time) - interval '10 minutes' <= t order by start_time loop
    select min(pos) into first_pos from tickets where day = d and status = 'waiting' and source <> 'appt';
    insert into tickets (day, num, pos, customer_name, phone, service_id, minutes, barber_pref, source, lang, consent_at, appt_id)
    values (d, coalesce((select max(num) from tickets where day = d), 0) + 1,
            coalesce(first_pos - 0.5, extract(epoch from now())),
            a.customer_name, a.phone, a.service_id, a.minutes, a.barber_id, 'appt', a.lang, a.consent_at, a.id)
    returning * into k;
    update appointments set status = 'queued', ticket_id = k.id where id = a.id;
  end loop;
  -- missed appointments (day passed) are closed
  update appointments set status = 'cancelled' where status = 'booked' and day < d;

  -- optional auto-call: only customers who are physically in the shop
  if s.auto_call then
    for b in select * from barbers where active and on_duty and current_ticket is null order by sort, created_at loop
      select * into k from tickets
        where day = d and status = 'waiting' and source in ('shop','staff') and (barber_pref is null or barber_pref = b.id)
        order by pos limit 1 for update skip locked;
      if found then
        update tickets set status = 'serving', started_at = now(), served_by = b.id where id = k.id;
        update barbers set current_ticket = k.id where id = b.id;
      end if;
    end loop;
  end if;

  -- data minimisation: phone numbers are erased 30 days after the visit
  update tickets set phone = null where phone is not null and day < d - 30;
  update appointments set phone = null where phone is not null and day < d - 30;
  update subscriptions set phone = null where phone is not null and end_date < d - 30;
end $$;

-- ---------------------------------------------------------------------
-- Public functions (customers and the salon screen)
-- ---------------------------------------------------------------------
create function public.public_salon() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'name', s.name, 'address', s.address, 'city', s.city, 'phone', s.phone, 'instagram', s.instagram,
    'welcome', s.welcome, 'logo', s.logo, 'hours', s.hours, 'booking_mode', s.booking_mode,
    'remote_limit', s.remote_limit, 'book_days', s.book_days, 'timezone', s.timezone,
    'today', (now() at time zone s.timezone)::date,
    'services', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'ar', name_ar, 'fi', name_fi, 'en', name_en, 'minutes', minutes, 'price', price) order by sort, name_ar)
                          from services where active), '[]'),
    'barbers', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'on_duty', on_duty) order by sort, created_at)
                          from barbers where active), '[]'),
    'plans', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'ar', name_ar, 'fi', name_fi, 'en', name_en, 'period', period,
                         'visits', visits_per_month, 'price', price, 'services', service_ids) order by sort, price)
                       from plans where active), '[]'))
  from salon s where s.id = 1;
$$;

-- live queue without any personal data: numbers, durations, preferences
create function public.public_queue() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare d date;
begin
  perform public._tick();
  d := public.salon_now()::date;
  return jsonb_build_object(
    'now', now(),
    'waiting', coalesce((select jsonb_agg(jsonb_build_object('num', num, 'minutes', minutes, 'barber', barber_pref, 'source', source) order by pos)
                         from tickets where day = d and status = 'waiting'), '[]'),
    'barbers', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'on_duty', b.on_duty, 'speed', b.speed,
                           'num', t.num, 'minutes', t.minutes, 'started_at', t.started_at) order by b.sort, b.created_at)
                         from barbers b left join tickets t on t.id = b.current_ticket where b.active), '[]'));
end $$;

create function public._valid_name(p text) returns text
language plpgsql immutable set search_path = public, pg_temp as $$
declare v text := btrim(regexp_replace(coalesce(p, ''), '[[:cntrl:]<>]', '', 'g'));
begin
  if char_length(v) < 1 or char_length(v) > 60 then raise exception 'bad_name'; end if;
  return v;
end $$;

create function public._valid_phone(p text) returns text
language plpgsql immutable set search_path = public, pg_temp as $$
declare v text := btrim(coalesce(p, ''));
begin
  if v = '' then return null; end if;
  if v !~ '^[+0-9 ()-]{5,25}$' then raise exception 'bad_phone'; end if;
  return v;
end $$;

-- free start times for one day (optionally for one barber), for a service
create function public.public_slots(p_day date, p_service uuid, p_barber uuid default null) returns text[]
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  s salon; sv services; h jsonb; t timestamp; o int; c int; m int; res text[] := '{}'; st time; ok boolean;
begin
  select * into s from salon where id = 1;
  select * into sv from services where id = p_service and active;
  if not found then return res; end if;
  t := (now() at time zone s.timezone);
  if p_day < t::date or p_day > t::date + s.book_days then return res; end if;
  h := s.hours -> ((extract(isodow from p_day)::int) - 1);
  if (h ->> 'x')::boolean then return res; end if;
  o := extract(epoch from (h ->> 'o')::time)::int / 60;
  c := extract(epoch from (h ->> 'c')::time)::int / 60;
  m := o;
  while m + sv.minutes <= c loop
    st := make_time(m / 60, m % 60, 0);
    if p_day + st > t + interval '15 minutes' then
      select exists (
        select 1 from barbers b
        where b.active and (p_barber is null or b.id = p_barber)
          and not exists (select 1 from appointments a where a.barber_id = b.id and a.status in ('booked','queued')
                            and a.span && tsrange(p_day + st, p_day + st + make_interval(mins => sv.minutes)))
      ) into ok;
      if ok then res := res || to_char(st, 'HH24:MI'); end if;
    end if;
    m := m + 30;
  end loop;
  return res;
end $$;

create function public.book_appointment(p_day date, p_time text, p_service uuid, p_barber uuid, p_name text, p_phone text, p_lang text, p_consent boolean)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s salon; sv services; v_name text; v_phone text; st time; bid uuid; a appointments; slots text[];
begin
  if p_consent is distinct from true then raise exception 'consent_required'; end if;
  v_name := public._valid_name(p_name); v_phone := public._valid_phone(p_phone);
  if p_lang not in ('ar','fi','en') then p_lang := 'ar'; end if;
  select * into s from salon where id = 1;
  select * into sv from services where id = p_service and active;
  if not found then raise exception 'bad_service'; end if;
  -- simple abuse limits
  if (select count(*) from appointments where created_at > now() - interval '1 minute') >= 20 then raise exception 'busy'; end if;
  if v_phone is not null and (select count(*) from appointments where phone = v_phone and status = 'booked') >= 3 then raise exception 'too_many'; end if;

  slots := public.public_slots(p_day, p_service, p_barber);
  if not (p_time = any(slots)) then raise exception 'slot_taken'; end if;
  st := p_time::time;
  select b.id into bid from barbers b
    where b.active and (p_barber is null or b.id = p_barber)
      and not exists (select 1 from appointments x where x.barber_id = b.id and x.status in ('booked','queued')
                        and x.span && tsrange(p_day + st, p_day + st + make_interval(mins => sv.minutes)))
    order by (select count(*) from appointments y where y.barber_id = b.id and y.day = p_day and y.status <> 'cancelled'), b.sort
    limit 1;
  if bid is null then raise exception 'slot_taken'; end if;
  begin
    insert into appointments (day, start_time, minutes, service_id, barber_id, customer_name, phone, lang, consent_at)
    values (p_day, st, sv.minutes, sv.id, bid, v_name, v_phone, p_lang, now()) returning * into a;
  exception when exclusion_violation then raise exception 'slot_taken';
  end;
  return jsonb_build_object('token', a.token, 'day', a.day, 'time', to_char(a.start_time, 'HH24:MI'),
                            'barber', (select name from barbers where id = a.barber_id));
end $$;

create function public.join_queue(p_service uuid, p_barber uuid, p_name text, p_phone text, p_lang text, p_consent boolean, p_shop_code text)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  s salon; sv services; v_name text; v_phone text; src text; t timestamp; d date; h jsonb; k tickets; nowm int;
begin
  if p_consent is distinct from true then raise exception 'consent_required'; end if;
  v_name := public._valid_name(p_name); v_phone := public._valid_phone(p_phone);
  if p_lang not in ('ar','fi','en') then p_lang := 'ar'; end if;
  select * into s from salon where id = 1 for update;   -- serialises numbering
  select * into sv from services where id = p_service and active;
  if not found then raise exception 'bad_service'; end if;
  if p_barber is not null and not exists (select 1 from barbers where id = p_barber and active) then raise exception 'bad_barber'; end if;
  t := (now() at time zone s.timezone); d := t::date;
  h := s.hours -> ((extract(isodow from d)::int) - 1);
  nowm := extract(hour from t)::int * 60 + extract(minute from t)::int;
  if (h ->> 'x')::boolean
     or nowm < extract(epoch from (h ->> 'o')::time)::int / 60
     or nowm >= extract(epoch from (h ->> 'c')::time)::int / 60 then
    raise exception 'closed';
  end if;
  src := case when p_shop_code is not null and p_shop_code = s.shop_code then 'shop' else 'remote' end;
  if src = 'remote' then
    if s.booking_mode = 'shop' then raise exception 'shop_only'; end if;
    if s.booking_mode = 'limit' and (select count(*) from tickets where day = d and status = 'waiting' and source = 'remote') >= s.remote_limit then
      raise exception 'remote_full';
    end if;
  end if;
  if (select count(*) from tickets where created_at > now() - interval '1 minute') >= 30 then raise exception 'busy'; end if;
  if v_phone is not null and exists (select 1 from tickets where day = d and phone = v_phone and status in ('waiting','serving')) then
    raise exception 'already_in_queue';
  end if;
  perform public._tick();
  insert into tickets (day, num, pos, customer_name, phone, service_id, minutes, barber_pref, source, lang, consent_at)
  values (d, coalesce((select max(num) from tickets where day = d), 0) + 1, extract(epoch from clock_timestamp()),
          v_name, v_phone, sv.id, sv.minutes, p_barber, src, p_lang, now())
  returning * into k;
  perform public._tick();
  return jsonb_build_object('token', k.token, 'num', k.num);
end $$;

-- what a customer may see about HIS OWN ticket or appointment (by secret token)
create function public.my_visit(p_token text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare k tickets; a appointments;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then return null; end if;
  perform public._tick();
  select * into a from appointments where token = p_token;
  if found then
    if a.ticket_id is not null then select * into k from tickets where id = a.ticket_id; end if;
  else
    select * into k from tickets where token = p_token;
    if not found then return null; end if;
  end if;
  return jsonb_build_object(
    'appointment', case when a.id is null then null else jsonb_build_object(
        'day', a.day, 'time', to_char(a.start_time, 'HH24:MI'), 'status', a.status, 'name', a.customer_name,
        'service', a.service_id, 'barber', (select name from barbers where id = a.barber_id)) end,
    'ticket', case when k.id is null then null else jsonb_build_object(
        'num', k.num, 'status', k.status, 'name', k.customer_name, 'service', k.service_id, 'barber_pref', k.barber_pref,
        'source', k.source, 'served_by', (select name from barbers where id = k.served_by),
        'ahead', (select count(*) from tickets x where x.day = k.day and x.status = 'waiting' and x.pos < k.pos)) end);
end $$;

create function public.cancel_visit(p_token text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then return false; end if;
  update appointments set status = 'cancelled' where token = p_token and status = 'booked';
  if found then return true; end if;
  update tickets set status = 'cancelled' where token = p_token and status = 'waiting';
  return found;
end $$;

-- customer moves himself back one place
create function public.postpone_visit(p_token text) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare k tickets; nxt tickets;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then return false; end if;
  select * into k from tickets where token = p_token and status = 'waiting' for update;
  if not found then return false; end if;
  select * into nxt from tickets where day = k.day and status = 'waiting' and pos > k.pos order by pos limit 1 for update;
  if not found then return false; end if;
  update tickets set pos = nxt.pos where id = k.id;
  update tickets set pos = k.pos where id = nxt.id;
  return true;
end $$;

-- ---------------------------------------------------------------------
-- Staff functions
-- ---------------------------------------------------------------------
create function public.staff_me() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('owner', public.is_owner(), 'barber', public.my_barber(), 'email', (select email from auth.users where id = auth.uid()));
$$;

create function public._can_act(p_barber uuid) returns void
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  -- coalesce: a NULL comparison must count as "not allowed", never as "unknown"
  if not coalesce(public.is_owner() or (p_barber is not null and public.my_barber() = p_barber), false) then
    raise exception 'forbidden';
  end if;
end $$;

create function public.staff_set_duty(p_barber uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._can_act(p_barber);
  update barbers set on_duty = coalesce(p_on, false) where id = p_barber and active;
  perform public._tick();
end $$;

create function public.staff_set_pay(p_barber uuid, p_pay text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public._can_act(p_barber);
  if p_pay not in ('card','cash') then raise exception 'bad_pay'; end if;
  update tickets set pay = p_pay, sub_id = null where id = (select current_ticket from barbers where id = p_barber);
end $$;

-- finish the current customer (if any) and call the next one for this chair
create function public.staff_next(p_barber uuid, p_no_show boolean default false) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare b barbers; cur tickets; nk tickets; d date; ratio numeric;
begin
  perform public._can_act(p_barber);
  perform 1 from salon where id = 1 for update;          -- one caller at a time
  select * into b from barbers where id = p_barber and active for update;
  if not found then raise exception 'bad_barber'; end if;
  d := public.salon_now()::date;
  if b.current_ticket is not null then
    select * into cur from tickets where id = b.current_ticket;
    if found and cur.status = 'serving' then
      if p_no_show then
        update tickets set status = 'noshow', ended_at = now() where id = cur.id;
      else
        update tickets set status = 'done', ended_at = now(), pay = coalesce(pay, 'card'),
               price = (select price from services where id = cur.service_id) where id = cur.id;
        if cur.sub_id is not null then
          insert into sub_uses (subscription_id, ticket_id, day) values (cur.sub_id, cur.id, d) on conflict do nothing;
        end if;
        ratio := extract(epoch from (now() - cur.started_at)) / 60.0 / greatest(cur.minutes, 1);
        update barbers set speed = least(2, greatest(0.5, round((speed * 0.7 + ratio * 0.3)::numeric, 2))) where id = b.id;
      end if;
    end if;
  end if;
  update barbers set current_ticket = null where id = b.id;
  if not b.on_duty then return jsonb_build_object('called', null); end if;
  select * into nk from tickets
    where day = d and status = 'waiting' and (barber_pref is null or barber_pref = b.id)
    order by pos limit 1 for update skip locked;
  if found then
    update tickets set status = 'serving', started_at = now(), served_by = b.id where id = nk.id;
    update barbers set current_ticket = nk.id where id = b.id;
    return jsonb_build_object('called', nk.num);
  end if;
  return jsonb_build_object('called', null);
end $$;

create function public.staff_add_walkin(p_name text, p_service uuid, p_barber uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare sv services; d date; k tickets;
begin
  if not coalesce(public.is_staff(), false) then raise exception 'forbidden'; end if;
  perform 1 from salon where id = 1 for update;
  select * into sv from services where id = p_service and active;
  if not found then raise exception 'bad_service'; end if;
  d := public.salon_now()::date;
  insert into tickets (day, num, pos, customer_name, service_id, minutes, barber_pref, source)
  values (d, coalesce((select max(num) from tickets where day = d), 0) + 1, extract(epoch from clock_timestamp()),
          public._valid_name(coalesce(nullif(btrim(p_name), ''), '—')), sv.id, sv.minutes,
          (select id from barbers where id = p_barber and active), 'staff')
  returning * into k;
  perform public._tick();
  return jsonb_build_object('num', k.num);
end $$;

create function public.staff_move(p_ticket uuid, p_up boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare k tickets; o tickets;
begin
  if not coalesce(public.is_staff(), false) then raise exception 'forbidden'; end if;
  select * into k from tickets where id = p_ticket and status = 'waiting' for update;
  if not found then return; end if;
  if p_up then
    select * into o from tickets where day = k.day and status = 'waiting' and pos < k.pos order by pos desc limit 1 for update;
  else
    select * into o from tickets where day = k.day and status = 'waiting' and pos > k.pos order by pos limit 1 for update;
  end if;
  if not found then return; end if;
  update tickets set pos = o.pos where id = k.id;
  update tickets set pos = k.pos where id = o.id;
end $$;

create function public.staff_cancel(p_ticket uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not coalesce(public.is_staff(), false) then raise exception 'forbidden'; end if;
  update tickets set status = 'cancelled' where id = p_ticket and status = 'waiting';
end $$;

create function public.staff_cancel_appointment(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not coalesce(public.is_owner() or exists (select 1 from appointments where id = p_id and barber_id = public.my_barber()), false) then
    raise exception 'forbidden';
  end if;
  update appointments set status = 'cancelled' where id = p_id and status = 'booked';
end $$;

-- owner links a signed-up staff account (by e-mail) to a barber
create function public.owner_link_barber(p_barber uuid, p_email text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid;
begin
  if not coalesce(public.is_owner(), false) then raise exception 'forbidden'; end if;
  if p_email is null or btrim(p_email) = '' then
    update barbers set user_id = null where id = p_barber; return;
  end if;
  select id into uid from auth.users where lower(email) = lower(btrim(p_email));
  if uid is null then raise exception 'no_such_user'; end if;
  update barbers set user_id = null where user_id = uid and id <> p_barber;
  update barbers set user_id = uid where id = p_barber;
end $$;

create function public.owner_linked_emails() returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select case when public.is_owner() then
    coalesce((select jsonb_object_agg(b.id, u.email) from barbers b join auth.users u on u.id = b.user_id), '{}'::jsonb)
  else '{}'::jsonb end;
$$;

create function public.owner_new_shop_code() returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare c text := replace(gen_random_uuid()::text, '-', '');
begin
  if not coalesce(public.is_owner(), false) then raise exception 'forbidden'; end if;
  update salon set shop_code = c where id = 1;
  return c;
end $$;

-- installer only (SQL editor): make an existing account the owner
create function public.set_owner(p_email text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare uid uuid;
begin
  select id into uid from auth.users where lower(email) = lower(btrim(p_email));
  if uid is null then raise exception 'no_such_user'; end if;
  perform set_config('salon.allow_owner_change', 'on', true);
  update salon set owner_user = uid where id = 1;
end $$;


-- ---------------------------------------------------------------------
-- Customer packages (subscriptions). Sold and used only by staff, in the salon.
-- ---------------------------------------------------------------------
-- usage in the current monthly window (windows start on the purchase day each month)
create function public._sub_state(p_sub uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare sb subscriptions; pl plans; d date; m int; w date; used int;
begin
  select * into sb from subscriptions where id = p_sub;
  if not found then return null; end if;
  select * into pl from plans where id = sb.plan_id;
  d := public.salon_now()::date;
  m := greatest(0, (extract(year from age(d, sb.start_date)) * 12 + extract(month from age(d, sb.start_date)))::int);
  w := (sb.start_date + make_interval(months => m))::date;
  select count(*) into used from sub_uses where subscription_id = sb.id and day >= w;
  return jsonb_build_object(
    'valid', sb.status = 'active' and d between sb.start_date and sb.end_date,
    'used', used, 'limit', pl.visits_per_month,
    'remaining', case when pl.visits_per_month is null then null else greatest(0, pl.visits_per_month - used) end,
    'used_today', exists (select 1 from sub_uses where subscription_id = sb.id and day = d),
    'window_start', w, 'window_end', (w + interval '1 month' - interval '1 day')::date);
end $$;

create function public.staff_sell_sub(p_plan uuid, p_name text, p_phone text, p_pay text, p_consent boolean) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare pl plans; d date; c text; sb subscriptions; alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin
  if not coalesce(public.is_staff(), false) then raise exception 'forbidden'; end if;
  if p_consent is distinct from true then raise exception 'consent_required'; end if;
  if p_pay not in ('card','cash') then raise exception 'bad_pay'; end if;
  select * into pl from plans where id = p_plan and active;
  if not found then raise exception 'bad_plan'; end if;
  d := public.salon_now()::date;
  loop
    c := '';
    for i in 1..6 loop c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1); end loop;
    exit when not exists (select 1 from subscriptions where code = c);
  end loop;
  insert into subscriptions (plan_id, code, customer_name, phone, start_date, end_date, price, pay, sold_by, consent_at)
  values (pl.id, c, public._valid_name(p_name), public._valid_phone(p_phone), d,
          (d + case when pl.period = 'year' then interval '1 year' else interval '1 month' end - interval '1 day')::date,
          pl.price, p_pay, public.my_barber(), now())
  returning * into sb;
  return jsonb_build_object('code', sb.code, 'token', sb.token, 'end_date', sb.end_date);
end $$;

-- look up a package by its member code (no phone number is returned)
create function public.staff_find_sub(p_code text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare sb subscriptions;
begin
  if not coalesce(public.is_staff(), false) then raise exception 'forbidden'; end if;
  select * into sb from subscriptions where code = upper(btrim(coalesce(p_code, '')));
  if not found then raise exception 'sub_not_found'; end if;
  return jsonb_build_object('id', sb.id, 'code', sb.code, 'name', sb.customer_name, 'plan', sb.plan_id,
    'start_date', sb.start_date, 'end_date', sb.end_date, 'status', sb.status) || public._sub_state(sb.id);
end $$;

-- mark the customer in this chair as a package visit (p_code null = remove the mark)
create function public.staff_set_sub(p_barber uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare k tickets; sb subscriptions; pl plans; st jsonb;
begin
  perform public._can_act(p_barber);
  select t.* into k from tickets t join barbers b on b.current_ticket = t.id where b.id = p_barber and t.status = 'serving' for update of t;
  if not found then raise exception 'no_customer'; end if;
  if p_code is null or btrim(p_code) = '' then
    update tickets set sub_id = null, pay = null where id = k.id;
    return null;
  end if;
  select * into sb from subscriptions where code = upper(btrim(p_code)) for update;
  if not found then raise exception 'sub_not_found'; end if;
  st := public._sub_state(sb.id);
  if not (st ->> 'valid')::boolean then raise exception 'sub_expired'; end if;
  select * into pl from plans where id = sb.plan_id;
  if cardinality(pl.service_ids) > 0 and not (k.service_id = any(pl.service_ids)) then raise exception 'sub_service'; end if;
  if (st ->> 'used_today')::boolean then raise exception 'sub_today'; end if;
  if (st ->> 'remaining') is not null and (st ->> 'remaining')::int <= 0 then raise exception 'sub_limit'; end if;
  if exists (select 1 from tickets where sub_id = sb.id and status = 'serving' and id <> k.id) then raise exception 'sub_today'; end if;
  update tickets set sub_id = sb.id, pay = 'sub' where id = k.id;
  return jsonb_build_object('name', sb.customer_name) || st;
end $$;

create function public.owner_cancel_sub(p_id uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not coalesce(public.is_owner(), false) then raise exception 'forbidden'; end if;
  update subscriptions set status = 'cancelled' where id = p_id;
end $$;

-- the customer's own package page (secret link); never returns the phone number
create function public.my_subscription(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare sb subscriptions; pl plans;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{32}$' then return null; end if;
  select * into sb from subscriptions where token = p_token;
  if not found then return null; end if;
  select * into pl from plans where id = sb.plan_id;
  return jsonb_build_object('code', sb.code, 'name', sb.customer_name, 'start_date', sb.start_date, 'end_date', sb.end_date,
    'status', sb.status, 'plan', jsonb_build_object('ar', pl.name_ar, 'fi', pl.name_fi, 'en', pl.name_en, 'period', pl.period,
    'visits', pl.visits_per_month)) || public._sub_state(sb.id);
end $$;

-- ---------------------------------------------------------------------
-- Privileges: deny by default, then open exactly what is needed
-- ---------------------------------------------------------------------
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

grant select on public.services, public.plans to anon, authenticated;
grant select on public.subscriptions, public.sub_uses to authenticated;
grant select on public.barbers, public.tickets, public.appointments to authenticated;
-- salon: every column except the secret in-shop QR code (shop_code) and owner_user
grant select (id, name, owner_name, address, city, phone, email, instagram, welcome, logo, timezone, hours,
              booking_mode, remote_limit, auto_call, book_days, updated_at) on public.salon to authenticated;
grant insert, update, delete on public.services, public.barbers, public.plans to authenticated;
grant update (name, owner_name, address, city, phone, email, instagram, welcome, logo, timezone, hours,
              booking_mode, remote_limit, auto_call, book_days) on public.salon to authenticated;

grant execute on function public.is_owner(), public.my_barber(), public.is_staff(), public.salon_now() to anon, authenticated;
grant execute on function public.public_salon(), public.public_queue(), public.public_slots(date, uuid, uuid),
  public.book_appointment(date, text, uuid, uuid, text, text, text, boolean),
  public.join_queue(uuid, uuid, text, text, text, boolean, text),
  public.my_visit(text), public.cancel_visit(text), public.postpone_visit(text), public.my_subscription(text) to anon, authenticated;
grant execute on function public.staff_me(), public.staff_set_duty(uuid, boolean), public.staff_set_pay(uuid, text),
  public.staff_next(uuid, boolean), public.staff_add_walkin(text, uuid, uuid), public.staff_move(uuid, boolean),
  public.staff_cancel(uuid), public.staff_cancel_appointment(uuid), public.owner_link_barber(uuid, text),
  public.owner_linked_emails(), public.owner_new_shop_code(),
  public.staff_sell_sub(uuid, text, text, text, boolean), public.staff_find_sub(text), public.staff_set_sub(uuid, text),
  public.owner_cancel_sub(uuid) to authenticated;
-- public._tick, _valid_*, _can_act, set_owner, salon_guard: no grants (internal / installer only)
-- the shop QR code is readable only by the owner
create function public.owner_shop_code() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case when public.is_owner() then (select shop_code from salon where id = 1) end;
$$;
grant execute on function public.owner_shop_code() to authenticated;

-- new functions created later in this schema are not executable by default
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- Demo data: a ready price list and packages. The owner edits, adds or
-- deletes them from the Settings page.
-- ---------------------------------------------------------------------
insert into public.services (name_ar, name_fi, name_en, minutes, price, sort) values
  ('قص شعر',            'Hiustenleikkaus',          'Haircut',               30, 25, 1),
  ('قص شعر + لحية',      'Hiukset + parta',          'Haircut + beard',       45, 35, 2),
  ('تحديد لحية',         'Parran muotoilu',          'Beard trim',            20, 15, 3),
  ('حلاقة بالموس',       'Partaveitsiajo',           'Hot towel shave',       30, 25, 4),
  ('قص أطفال (تحت 12)',   'Lasten leikkaus (alle 12)', 'Kids cut (under 12)',  25, 18, 5),
  ('صبغة شعر',           'Hiusten värjäys',          'Hair colour',           60, 45, 6),
  ('صبغة لحية',          'Parran värjäys',           'Beard colour',          20, 15, 7),
  ('غسيل وتصفيف',        'Pesu ja muotoilu',         'Wash & style',          20, 12, 8),
  ('تنظيف بشرة',         'Kasvohoito',               'Facial',                30, 30, 9),
  ('إزالة شعر بالخيط',   'Lankaepilointi',           'Threading',             10, 10, 10);
insert into public.plans (name_ar, name_fi, name_en, period, visits_per_month, price, service_ids, sort) values
  ('باقة شهرية – قصتان',      'Kuukausi – 2 leikkausta',  'Monthly – 2 cuts',      'month', 2,    45,  (select array_agg(id) from public.services where sort in (1,3)), 1),
  ('باقة شهرية – 4 زيارات',    'Kuukausi – 4 käyntiä',     'Monthly – 4 visits',    'month', 4,    85,  (select array_agg(id) from public.services where sort in (1,2,3)), 2),
  ('باقة سنوية – قصتان شهرياً', 'Vuosi – 2 leikkausta/kk',  'Yearly – 2 cuts/month', 'year',  2,    480, (select array_agg(id) from public.services where sort in (1,3)), 3);
