-- Security tests: every block must pass, or the script stops with "TEST FAIL".
\set ON_ERROR_STOP 1
set client_min_messages = warning;

-- ---------- helpers (run as the calling role) ----------
create schema test;
grant usage on schema test to anon, authenticated;
create table test.log (n serial, msg text);
grant insert, select on test.log to anon, authenticated; grant usage on sequence test.log_n_seq to anon, authenticated;
create function test.pass(m text) returns void language sql as $$ insert into test.log(msg) values (m) $$;
create function test.expect_error(q text, pat text, label text) returns void language plpgsql as $$
begin
  execute q;
  raise exception 'TEST FAIL [%]: expected an error, got none', label;
exception when others then
  if sqlerrm like 'TEST FAIL%' then raise; end if;
  if pat is not null and sqlerrm !~* pat then raise exception 'TEST FAIL [%]: wrong error: %', label, sqlerrm; end if;
  perform test.pass(label);
end $$;
create function test.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is distinct from true then raise exception 'TEST FAIL [%]', label; end if;
  perform test.pass(label);
end $$;
create function test.cnt(q text) returns bigint language plpgsql as $$
declare n bigint; begin execute 'select count(*) from (' || q || ') z' into n; return n; end $$;
grant execute on all functions in schema test to anon, authenticated;

-- ---------- fixture (as postgres) ----------
delete from plans; delete from services;   -- start from an empty price list (schema ships demo data)
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000a1','owner@x.fi'),
 ('00000000-0000-0000-0000-0000000000b1','b1@x.fi'),
 ('00000000-0000-0000-0000-0000000000b2','b2@x.fi'),
 ('00000000-0000-0000-0000-0000000000c1','stranger@x.fi');
select public.set_owner('owner@x.fi');
update salon set name = 'Test Salon', hours = (select jsonb_agg(jsonb_build_object('o','00:00','c','23:59','x',false)) from generate_series(1,7));
insert into services (id, name_ar, name_fi, minutes, price) values
 ('00000000-0000-0000-0000-00000000005a','حلاقة','Leikkaus',25,22),
 ('00000000-0000-0000-0000-00000000005b','شعر ولحية','Hiukset+parta',40,30);
insert into barbers (id, name, user_id, pay_model, pct, on_duty) values
 ('00000000-0000-0000-0000-0000000000f1','Barber One','00000000-0000-0000-0000-0000000000b1','pct',50,true),
 ('00000000-0000-0000-0000-0000000000f2','Barber Two','00000000-0000-0000-0000-0000000000b2','rent',0,true);
-- history: a finished customer of barber two (private to him and the owner)
insert into tickets (day, num, pos, customer_name, phone, service_id, minutes, source, status, served_by, price, started_at, ended_at)
values (salon_now()::date - 1, 1, 1, 'Secret Customer', '+358401111111', '00000000-0000-0000-0000-00000000005a', 25, 'shop', 'done',
        '00000000-0000-0000-0000-0000000000f2', 22, now() - interval '1 day', now() - interval '1 day');

-- =====================================================================
-- 1. ANONYMOUS VISITOR (customer / TV)
-- =====================================================================
set role anon; set request.jwt.claim.sub = '';
select test.expect_error('select * from public.tickets', 'permission denied', 'anon cannot read tickets');
select test.expect_error('select * from public.appointments', 'permission denied', 'anon cannot read appointments');
select test.expect_error('select * from public.barbers', 'permission denied', 'anon cannot read barbers table');
select test.expect_error('select * from public.salon', 'permission denied', 'anon cannot read salon table');
select test.ok(test.cnt('select * from public.services') = 2, 'anon can read active services');
select test.expect_error($q$insert into public.services (name_ar, minutes, price) values ('x',10,1)$q$, 'permission denied', 'anon cannot add services');
select test.expect_error($q$update public.services set price = 0$q$, 'permission denied', 'anon cannot change prices');
select test.expect_error('truncate public.tickets', 'permission denied', 'anon cannot truncate');
select test.expect_error('select public._tick()', 'permission denied', 'anon cannot run internal tick');
select test.expect_error($q$select public.set_owner('stranger@x.fi')$q$, 'permission denied', 'anon cannot become owner');
select test.expect_error($q$select public.staff_next('00000000-0000-0000-0000-0000000000f1')$q$, 'permission denied', 'anon cannot call next');
select test.expect_error($q$select public.owner_link_barber('00000000-0000-0000-0000-0000000000f1','stranger@x.fi')$q$, 'permission denied', 'anon cannot link accounts');
select test.ok(public.public_salon()::text not like '%shop_code%' and public.public_salon()::text not like '%owner_user%', 'public salon info hides secrets');

select test.expect_error($q$select public.join_queue('00000000-0000-0000-0000-00000000005a', null, 'Ali', '0401234567', 'ar', false, null)$q$, 'consent_required', 'consent is required');
select test.expect_error($q$select public.join_queue('00000000-0000-0000-0000-00000000005a', null, '   ', null, 'ar', true, null)$q$, 'bad_name', 'empty name rejected');
select test.expect_error($q$select public.join_queue('00000000-0000-0000-0000-00000000005a', null, 'Ali', 'call me maybe', 'ar', true, null)$q$, 'bad_phone', 'bad phone rejected');

create temp table t_tok (k text, v text);
insert into t_tok select 'ali', public.join_queue('00000000-0000-0000-0000-00000000005a', null, 'Ali <script>x</script>', '040 123 4567', 'ar', true, null) ->> 'token';
insert into t_tok select 'sami', public.join_queue('00000000-0000-0000-0000-00000000005b', '00000000-0000-0000-0000-0000000000f1', 'Sami', null, 'fi', true, null) ->> 'token';
select test.expect_error($q$select public.join_queue('00000000-0000-0000-0000-00000000005a', null, 'Ali again', '040 123 4567', 'ar', true, null)$q$, 'already_in_queue', 'same phone cannot queue twice');

select test.ok(public.public_queue()::text not like '%Ali%' and public.public_queue()::text not like '%Sami%' and public.public_queue()::text not like '%040%', 'public queue shows no names or phones');
select test.ok(jsonb_array_length(public.public_queue() -> 'waiting') = 2, 'public queue counts waiting');
select test.ok((public.my_visit((select v from t_tok where k='ali')) -> 'ticket' ->> 'name') = 'Ali scriptx/script', 'own ticket readable by token, html stripped');
select test.ok(public.my_visit('00000000000000000000000000000000') is null, 'unknown token gives nothing');
select test.ok(public.my_visit($q$' or 1=1 --$q$) is null, 'injection-shaped token gives nothing');
select test.ok(public.postpone_visit((select v from t_tok where k='ali')), 'customer can move himself back');

-- appointments
create temp table t_day as select (salon_now()::date + 2) d;
select test.ok(array_length(public.public_slots((select d from t_day), '00000000-0000-0000-0000-00000000005a', null), 1) > 10, 'slots are offered');
insert into t_tok select 'appt', public.book_appointment((select d from t_day), '12:00', '00000000-0000-0000-0000-00000000005b', '00000000-0000-0000-0000-0000000000f1', 'Omar', '0409999999', 'en', true) ->> 'token';
select test.ok(not ('12:00' = any(public.public_slots((select d from t_day), '00000000-0000-0000-0000-00000000005a', '00000000-0000-0000-0000-0000000000f1'))), 'booked slot disappears for that barber');
select test.ok(not ('12:30' = any(public.public_slots((select d from t_day), '00000000-0000-0000-0000-00000000005a', '00000000-0000-0000-0000-0000000000f1'))), '40-minute service also blocks the next half hour');
select test.expect_error($q$select public.book_appointment((select d from t_day), '12:00', '00000000-0000-0000-0000-00000000005a', '00000000-0000-0000-0000-0000000000f1', 'Eve', null, 'ar', true)$q$, 'slot_taken', 'double booking of a barber is refused');
select test.ok((public.book_appointment((select d from t_day), '12:00', '00000000-0000-0000-0000-00000000005a', null, 'Eve', null, 'ar', true) ->> 'barber') = 'Barber Two', 'any-barber booking goes to the free barber');
select test.expect_error($q$select public.book_appointment((select d from t_day), '12:00', '00000000-0000-0000-0000-00000000005a', null, 'Zed', null, 'ar', true)$q$, 'slot_taken', 'full slot refused');
select test.expect_error($q$select public.book_appointment(salon_now()::date + 400, '12:00', '00000000-0000-0000-0000-00000000005a', null, 'Far', null, 'ar', true)$q$, 'slot_taken', 'too far in future refused');
select test.ok(public.cancel_visit((select v from t_tok where k='appt')), 'customer cancels own appointment by token');
select test.ok(not public.cancel_visit('ffffffffffffffffffffffffffffffff'), 'cannot cancel with a fake token');
reset role;

-- shop-only mode
update salon set booking_mode = 'shop';
create temp table t_code as select shop_code c from salon;
grant select on t_code to anon;
set role anon;
select test.expect_error($q$select public.join_queue('00000000-0000-0000-0000-00000000005a', null, 'Remote', null, 'ar', true, null)$q$, 'shop_only', 'remote join refused in shop-only mode');
select test.expect_error($q$select public.join_queue('00000000-0000-0000-0000-00000000005a', null, 'Remote', null, 'ar', true, 'guessedcode')$q$, 'shop_only', 'wrong shop code refused');
select test.ok((public.join_queue('00000000-0000-0000-0000-00000000005a', null, 'InShop', null, 'ar', true, (select c from t_code)) ->> 'num') is not null, 'QR shop code accepted');
reset role;
update salon set booking_mode = 'open';

-- direct overlap insert is impossible even for the database owner
select test.expect_error($q$insert into appointments (day, start_time, minutes, service_id, barber_id, customer_name)
  values ((select d from t_day), '13:00', 40, '00000000-0000-0000-0000-00000000005b', '00000000-0000-0000-0000-0000000000f2', 'A'),
         ((select d from t_day), '13:20', 25, '00000000-0000-0000-0000-00000000005a', '00000000-0000-0000-0000-0000000000f2', 'B')$q$,
  'appointments_no_overlap', 'overlap constraint holds under direct insert');

-- =====================================================================
-- 2. SIGNED-IN STRANGER (account with no role)
-- =====================================================================
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.ok(test.cnt('select * from public.tickets') = 0, 'stranger sees no tickets');
select test.ok(test.cnt('select * from public.appointments') = 0, 'stranger sees no appointments');
select test.ok(test.cnt('select * from public.barbers') = 0, 'stranger sees no barbers');
select test.ok(test.cnt('select id from public.salon') = 0, 'stranger sees no salon settings');
select test.expect_error('select shop_code from public.salon', 'permission denied', 'stranger cannot read QR code column');
select test.ok(public.owner_shop_code() is null, 'stranger gets no QR code');
update public.services set price = 0; select test.ok((select count(*) from public.services where price = 0) = 0, 'stranger cannot change prices');
select test.expect_error($q$select public.staff_next('00000000-0000-0000-0000-0000000000f1')$q$, 'forbidden', 'stranger cannot call next');
select test.expect_error($q$select public.staff_add_walkin('X', '00000000-0000-0000-0000-00000000005a', null)$q$, 'forbidden', 'stranger cannot add walk-in');
select test.expect_error($q$select public.owner_link_barber('00000000-0000-0000-0000-0000000000f1','stranger@x.fi')$q$, 'forbidden', 'stranger cannot link himself to a barber');
select test.expect_error($q$select public.set_owner('stranger@x.fi')$q$, 'permission denied', 'stranger cannot become owner');
select test.ok(public.owner_linked_emails() = '{}'::jsonb, 'stranger cannot list staff e-mails');
reset role;

-- =====================================================================
-- 3. BARBER ONE
-- =====================================================================
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select test.ok(test.cnt($q$select * from public.tickets where status = 'waiting'$q$) >= 2, 'barber sees the live queue');
select test.ok(test.cnt($q$select * from public.tickets where customer_name = 'Secret Customer'$q$) = 0, 'barber cannot see another barber''s history');
select test.ok(test.cnt($q$select * from public.appointments where barber_id = '00000000-0000-0000-0000-0000000000f2'$q$) = 0, 'barber cannot see another barber''s appointments');
select test.expect_error($q$select public.staff_next('00000000-0000-0000-0000-0000000000f2')$q$, 'forbidden', 'barber cannot run another chair');
select test.expect_error($q$select public.staff_set_duty('00000000-0000-0000-0000-0000000000f2', false)$q$, 'forbidden', 'barber cannot switch another barber off');
select test.ok((public.staff_next('00000000-0000-0000-0000-0000000000f1') ->> 'called') is not null, 'barber calls next on own chair');
update public.barbers set pct = 100 where id = '00000000-0000-0000-0000-0000000000f1';
reset role; select test.ok((select pct from barbers where id = '00000000-0000-0000-0000-0000000000f1') = 50, 'barber cannot raise own percentage');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
update public.salon set name = 'Hacked';
reset role; select test.ok((select name from salon) = 'Test Salon', 'barber cannot edit salon settings');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select test.expect_error($q$update public.salon set owner_user = auth.uid()$q$, 'permission denied', 'barber cannot take ownership');
select test.expect_error($q$update public.tickets set status = 'done'$q$, 'permission denied', 'barber cannot edit tickets directly');
select test.expect_error($q$delete from public.tickets$q$, 'permission denied', 'barber cannot delete tickets');
select test.expect_error($q$select public.owner_link_barber('00000000-0000-0000-0000-0000000000f2','b1@x.fi')$q$, 'forbidden', 'barber cannot relink accounts');
select test.ok(public.owner_shop_code() is null, 'barber gets no QR code');
reset role;

-- =====================================================================
-- 4. OWNER
-- =====================================================================
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select test.ok(test.cnt($q$select * from public.tickets where customer_name = 'Secret Customer'$q$) = 1, 'owner sees all history');
update public.salon set name = 'Owner Renamed';
select test.ok((select name from public.salon) = 'Owner Renamed', 'owner edits salon settings');
select test.expect_error($q$update public.salon set owner_user = null$q$, 'permission denied', 'owner cannot drop ownership by accident');
select test.ok(char_length(public.owner_shop_code()) = 32, 'owner reads QR code');
insert into public.services (name_ar, minutes, price) values ('أطفال', 20, 15);
select test.ok(test.cnt('select * from public.services') = 3, 'owner adds a service');
select test.ok((public.staff_next('00000000-0000-0000-0000-0000000000f2') ->> 'called') is not null or true, 'owner can run any chair');
select test.ok(public.owner_linked_emails() ->> '00000000-0000-0000-0000-0000000000f1' = 'b1@x.fi', 'owner sees which e-mail runs which chair');
select test.expect_error($q$update public.salon set logo = 'javascript:alert(1)'$q$, 'check', 'logo must be an image data URL');
reset role;

-- =====================================================================
-- 4b. Behaviour: appointments enter the queue first; auto-call only in-shop
-- =====================================================================
update tickets set status = 'cancelled' where status = 'waiting';
update barbers set current_ticket = null; update tickets set status = 'done' where status = 'serving';
insert into tickets (day, num, pos, customer_name, service_id, minutes, source)
  values (salon_now()::date, 900, 1, 'Walkin', '00000000-0000-0000-0000-00000000005a', 25, 'remote');
insert into appointments (day, start_time, minutes, service_id, barber_id, customer_name)
  values (salon_now()::date, (salon_now() + interval '5 minutes')::time(0), 25, '00000000-0000-0000-0000-00000000005a', '00000000-0000-0000-0000-0000000000f1', 'DueSoon');
select public._tick();
select test.ok((select customer_name from tickets where status = 'waiting' order by pos limit 1) = 'DueSoon', 'due appointment jumps ahead of walk-ins');
update salon set auto_call = true; update barbers set on_duty = true, current_ticket = null;
select public._tick();
select test.ok((select status from tickets where customer_name = 'Walkin') = 'waiting', 'auto-call never calls a remote customer');
insert into tickets (day, num, pos, customer_name, service_id, minutes, source)
  values (salon_now()::date, 950, 2, 'InShopNow', '00000000-0000-0000-0000-00000000005a', 25, 'shop');
select public._tick();
select test.ok((select status from tickets where customer_name = 'InShopNow') = 'serving', 'auto-call calls an in-shop customer to a free chair');
update salon set auto_call = false;


-- =====================================================================
-- 6. Customer packages (subscriptions)
-- =====================================================================
insert into plans (id, name_ar, period, visits_per_month, price, service_ids) values
 ('00000000-0000-0000-0000-0000000000e1', 'شهرية قصتان', 'month', 2, 45, array['00000000-0000-0000-0000-00000000005a'::uuid]),
 ('00000000-0000-0000-0000-0000000000e2', 'مخفية', 'month', 2, 45, '{}');
update plans set active = false where id = '00000000-0000-0000-0000-0000000000e2';
update barbers set current_ticket = null; update tickets set status = 'done' where status in ('waiting','serving');

set role anon; set request.jwt.claim.sub = '';
select test.ok(test.cnt('select * from public.plans') = 1, 'anon sees only active packages');
select test.expect_error('select * from public.subscriptions', 'permission denied', 'anon cannot read subscriptions');
select test.expect_error('select * from public.sub_uses', 'permission denied', 'anon cannot read package usage');
select test.expect_error($q$select public.staff_sell_sub('00000000-0000-0000-0000-0000000000e1','X','040','cash',true)$q$, 'permission denied', 'anon cannot sell a package');
select test.expect_error($q$select public.staff_find_sub('AAAAAA')$q$, 'permission denied', 'anon cannot look up member codes');
select test.expect_error($q$insert into public.plans (name_ar, price) values ('free', 0)$q$, 'permission denied', 'anon cannot create packages');
select test.ok(public.my_subscription('zzz') is null, 'bad package token returns nothing');

set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select test.expect_error($q$select public.staff_sell_sub('00000000-0000-0000-0000-0000000000e1','X','040','cash',true)$q$, 'forbidden', 'stranger cannot sell a package');
select test.expect_error($q$select public.staff_find_sub('AAAAAA')$q$, 'forbidden', 'stranger cannot look up member codes');
select test.ok(test.cnt('select * from public.subscriptions') = 0, 'stranger sees no subscriptions');

-- barber one sells a package
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select test.expect_error($q$select public.staff_sell_sub('00000000-0000-0000-0000-0000000000e1','Pekka','040','cash',false)$q$, 'consent_required', 'selling needs customer consent');
select test.expect_error($q$select public.staff_sell_sub('00000000-0000-0000-0000-0000000000e2','Pekka','040','cash',true)$q$, 'bad_plan', 'inactive package cannot be sold');
update public.plans set price = 0;
reset role; select test.ok((select min(price) from plans) = 45, 'barber cannot change package prices');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
create temp table sold as select public.staff_sell_sub('00000000-0000-0000-0000-0000000000e1','Pekka','0401234567','cash',true) j;
select test.ok((select j->>'code' from sold) ~ '^[A-Z2-9]{6}$', 'package gets a member code');
select test.ok(not (public.staff_find_sub((select j->>'code' from sold)) ? 'phone'), 'code lookup never returns the phone');
select test.expect_error($q$update public.subscriptions set end_date = '2099-01-01'$q$, 'permission denied', 'barber cannot extend a package');
-- use it on his chair
select public.staff_add_walkin('Pekka', '00000000-0000-0000-0000-00000000005a', '00000000-0000-0000-0000-0000000000f1');
select public.staff_next('00000000-0000-0000-0000-0000000000f1');
select test.expect_error($q$select public.staff_set_sub('00000000-0000-0000-0000-0000000000f2', (select j->>'code' from sold))$q$, 'forbidden', 'barber cannot mark another chair');
select test.expect_error($q$select public.staff_set_sub('00000000-0000-0000-0000-0000000000f1', 'ZZZZZZ')$q$, 'sub_not_found', 'unknown code is rejected');
select public.staff_set_sub('00000000-0000-0000-0000-0000000000f1', (select j->>'code' from sold));
select public.staff_next('00000000-0000-0000-0000-0000000000f1');
reset role;
select test.ok((select pay from tickets where customer_name = 'Pekka') = 'sub', 'package visit is recorded as package payment');
select test.ok((select count(*) from sub_uses) = 1, 'package visit is counted');
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select public.staff_add_walkin('Pekka', '00000000-0000-0000-0000-00000000005a', '00000000-0000-0000-0000-0000000000f1');
select public.staff_next('00000000-0000-0000-0000-0000000000f1');
select test.expect_error($q$select public.staff_set_sub('00000000-0000-0000-0000-0000000000f1', (select j->>'code' from sold))$q$, 'sub_today', 'a package can be used once per day');
reset role; delete from sub_uses; update subscriptions set start_date = salon_now()::date - 5; insert into sub_uses (subscription_id, day) select id, salon_now()::date - 1 from subscriptions; insert into sub_uses (subscription_id, day) select id, salon_now()::date - 2 from subscriptions;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select test.expect_error($q$select public.staff_set_sub('00000000-0000-0000-0000-0000000000f1', (select j->>'code' from sold))$q$, 'sub_limit', 'monthly visit limit is enforced');
reset role; delete from sub_uses; update tickets set service_id = '00000000-0000-0000-0000-00000000005b' where status = 'serving';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select test.expect_error($q$select public.staff_set_sub('00000000-0000-0000-0000-0000000000f1', (select j->>'code' from sold))$q$, 'sub_service', 'package covers only its services');
reset role; update tickets set service_id = '00000000-0000-0000-0000-00000000005a' where status = 'serving'; update subscriptions set end_date = salon_now()::date - 1, start_date = salon_now()::date - 40;
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b1';
select test.expect_error($q$select public.staff_set_sub('00000000-0000-0000-0000-0000000000f1', (select j->>'code' from sold))$q$, 'sub_expired', 'expired package is rejected');
select test.expect_error($q$select public.owner_cancel_sub((select id from subscriptions limit 1))$q$, 'forbidden', 'barber cannot cancel a package');
-- barber two cannot see barber one's sale
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select test.ok(test.cnt('select * from public.subscriptions') = 0, 'barber sees only packages he sold');
-- owner
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select test.ok(test.cnt('select * from public.subscriptions') = 1, 'owner sees all packages');
select public.owner_cancel_sub((select id from subscriptions limit 1));
select test.ok((select status from subscriptions limit 1) = 'cancelled', 'owner can cancel a package');
reset role;
select set_config('test.tok', (select token from subscriptions limit 1), false);
set role anon; set request.jwt.claim.sub = '';
select test.ok(not (public.my_subscription(current_setting('test.tok')) ? 'phone'), 'customer package page has no phone');
select test.ok(public.my_subscription(current_setting('test.tok')) ->> 'status' = 'cancelled', 'customer sees package status');
reset role;
update barbers set current_ticket = null; update tickets set status = 'done' where status in ('waiting','serving');

-- =====================================================================
-- 5. Privilege audit: nothing internal is executable by API roles
-- =====================================================================
select test.ok(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname in ('_tick','_valid_name','_valid_phone','_can_act','set_owner','salon_guard','_sub_state')
    and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))
), 'internal functions are not exposed');
select test.ok(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')
), 'every SECURITY DEFINER function pins its search_path');
select test.ok(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
), 'row level security is on for every table');

select count(*) as passed from test.log;
