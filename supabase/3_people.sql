-- Step 3: phone numbers with consent, driver PIN, a code for each stand, emergency fund record,
-- WhatsApp number, Google login for passengers and notifications, and what a real field test needs:
-- a poster QR for each stand, a fare table, cancel reasons, a landmark, two questions, and the results.
-- Run after 2_stands.sql. It only adds things: the older site keeps working with it.
begin;

alter table app.stand add column wa text, add column open boolean not null default false,
  -- the poster QR opens the stand for passengers without a code; the committee can replace it
  add column qr text not null unique default encode(extensions.gen_random_bytes(8), 'hex'),
  -- government fare: fare_min up to fare_base km, then fare_km for each km
  add column fare_min int not null default 30, add column fare_base numeric not null default 1.5, add column fare_km numeric not null default 15;
alter table app.rides add column cancel_why text;
alter table app.users alter column use_gps set default true; -- a real test needs the real position
update app.users set use_gps = true where role = 'driver';
alter table app.sessions alter column expires_at set default now() + interval '60 days'; -- longer than the test, so people who come back are counted once
alter table app.users add column phone text, add column pin text, add column auth_id uuid;
create unique index users_auth on app.users (auth_id) where auth_id is not null;

-- A written record only. The app never holds money. Entries are never changed; a mistake gets an opposite entry.
create table app.fund (
  id bigint generated always as identity primary key,
  stand_id int not null references app.stand(id), amount int not null check (amount <> 0), note text not null,
  by_name text not null, created_at timestamptz not null default now()
);
create index fund_stand on app.fund (stand_id);
-- Yes or no answers. again: would book again. pay: would pay the monthly fee.
create table app.answers (
  user_id uuid not null references app.users(id) on delete cascade, q text not null check (q in ('again','pay')), yes boolean not null,
  created_at timestamptz not null default now(), primary key (user_id, q)
);
-- Somebody wanted an auto when none was free. One row for each person in 10 minutes.
create table app.wants (id bigint generated always as identity primary key, stand_id int not null references app.stand(id), user_id uuid not null references app.users(id) on delete cascade, created_at timestamptz not null default now());
create index wants_stand on app.wants (stand_id); create index wants_user on app.wants (user_id);
create table app.push (
  endpoint text primary key, user_id uuid not null references app.users(id) on delete cascade,
  p256dh text not null, auth text not null, created_at timestamptz not null default now()
);
create index push_user on app.push (user_id);
create table app.setting (k text primary key, v text not null); -- push_url, push_secret and vapid, set in the SQL editor
alter table app.fund enable row level security;
alter table app.push enable row level security;
alter table app.setting enable row level security;
alter table app.answers enable row level security;
alter table app.wants enable row level security;

create function app.fare(km numeric, s app.stand) returns int language sql immutable set search_path = '' as
$$ select case when km <= s.fare_base then s.fare_min else round(s.fare_min + (km - s.fare_base) * s.fare_km)::int end $$;

-- The results of the field test at one stand.
create function app.results(sid int) returns jsonb language sql stable set search_path = '' as $$
  with r as (select * from app.rides where stand_id = sid),
    p as (select passenger_id, count(*) n from r where stage = 'paid' group by 1),
    a as (select x.q, x.yes from app.answers x join app.users u on u.id = x.user_id where u.stand_id = sid)
  select jsonb_build_object(
    'since', (select extract(epoch from min(created_at)) * 1000 from r),
    'asked', (select count(*) from r), 'paid', (select count(*) from r where stage = 'paid'),
    'none', (select count(*) from r where stage = 'none'), 'cancelled', (select count(*) from r where stage = 'cancelled'),
    'wants', (select count(*) from app.wants where stand_id = sid),
    'riders', (select count(*) from p), 'repeat', (select count(*) from p where n > 1),
    'drivers', (select count(*) from app.users where stand_id = sid and role = 'driver' and status = 'active'),
    'drove', (select count(distinct driver_id) from r where stage = 'paid'),
    'wait', (select round(avg(extract(epoch from accepted_at - created_at))) from r where accepted_at is not null),
    'stars', (select round(avg(rating), 1) from r),
    'again', (select jsonb_build_array(count(*) filter (where yes), count(*)) from a where q = 'again'),
    'pay', (select jsonb_build_array(count(*) filter (where yes), count(*)) from a where q = 'pay'),
    'why', (select coalesce(jsonb_object_agg(w, n), '{}') from (select coalesce(cancel_why, 'other') w, count(*) n from r where stage = 'cancelled' group by 1) y))
$$;

-- A driver with notifications on stays in the queue with the phone locked, for up to 30 minutes.
create function app.here(uid uuid, seen timestamptz) returns boolean language sql stable set search_path = '' as $$
  select seen > now() - interval '75 seconds' or (seen > now() - interval '30 minutes' and exists (select 1 from app.push where user_id = uid))
$$;
create or replace function app.queue(sid int) returns table (id uuid, name text, auto_no text, away boolean, pos bigint)
language sql stable set search_path = '' as $$
  select u.id, u.name, u.auto_no, not app.here(u.id, u.last_seen), row_number() over (order by u.queued_at, u.id)
  from app.users u
  where u.role = 'driver' and u.status = 'active' and u.on_duty and u.stand_id = sid
    and coalesce(u.blocked_until, '-infinity') < now()
    and not exists (select 1 from app.rides r where r.driver_id = u.id and r.stage in ('coming','arrived','trip','reached'))
$$;

-- What the new screens need. A phone number is seen only by the other person, and only during the ride.
create function app.extra(me app.users, r app.rides) returns jsonb language plpgsql stable set search_path = '' as $$
declare s app.stand; o jsonb;
begin
  select * into s from app.stand where id = me.stand_id;
  o := jsonb_build_object('phone', me.phone, 'google', me.auth_id is not null,
    'ans', coalesce((select jsonb_object_agg(q, yes) from app.answers where user_id = me.id), '{}'));
  if r.id is not null and r.driver_id is not null and r.stage in ('coming','arrived','trip','reached') then
    o := o || jsonb_build_object('call', (select phone from app.users where id = case me.role when 'driver' then r.passenger_id else r.driver_id end));
  end if;
  if me.role = 'driver' then o := o || jsonb_build_object('pin', me.pin is not null, 'push', (select count(*) from app.push where user_id = me.id)); end if;
  if me.role = 'committee' then
    o := o || jsonb_build_object('wa', s.wa, 'open', s.open, 'qr', s.qr, 'results', app.results(s.id),
      'codes', jsonb_build_object('passenger', s.passenger_code is not null, 'driver', s.driver_code is not null, 'committee', s.committee_code is not null),
      'pins', coalesce((select jsonb_agg(id) from app.users where role = 'driver' and stand_id = s.id and pin is not null), '[]'));
  end if;
  if me.role = 'committee' or (me.role = 'driver' and me.status = 'active') then
    o := o || jsonb_build_object('fund', jsonb_build_object('total', (select coalesce(sum(amount), 0) from app.fund where stand_id = s.id),
      'list', coalesce((select jsonb_agg(y) from (select id, amount, note, by_name as "by", extract(epoch from created_at) * 1000 as at from app.fund where stand_id = s.id order by id desc limit 15) y), '[]')));
  end if;
  return o;
end $$;

-- The new actions. Returns null when done, or the error.
create function app.more(me app.users, p_do text, p jsonb) returns jsonb language plpgsql set search_path = '' as $$
declare v text; a int; no jsonb := jsonb_build_object('error', 'Not possible now');
begin
  if p_do = 'phone' and me.role <> 'committee' then
    v := regexp_replace(coalesce(p ->> 'n', ''), '[^0-9]', '', 'g');
    if v = '' then update app.users set phone = null where id = me.id; return null; end if;
    if v !~ '^[6-9][0-9]{9}$' then return jsonb_build_object('error', 'Write a 10-digit mobile number'); end if;
    if (p ->> 'agree') is distinct from 'true' then return jsonb_build_object('error', 'Tick the box to agree first'); end if;
    update app.users set phone = v where id = me.id; return null;
  elsif p_do = 'pin' and me.role = 'driver' then
    v := coalesce(p ->> 'pin', '');
    if v !~ '^[0-9]{4,6}$' then return jsonb_build_object('error', 'PIN must be 4 to 6 numbers'); end if;
    update app.users set pin = extensions.crypt(v, extensions.gen_salt('bf', 8)) where id = me.id;
    return null;
  elsif p_do = 'push' and me.role = 'driver' then
    if p ->> 'endpoint' is null then delete from app.push where user_id = me.id; return null; end if;
    if p ->> 'endpoint' !~ '^https://([a-z0-9-]+[.])*(googleapis[.]com|push[.]services[.]mozilla[.]com|push[.]apple[.]com|notify[.]windows[.]com)/' or length(p ->> 'endpoint') > 1000
      or length(coalesce(p ->> 'p256dh', '')) not between 40 and 200 or length(coalesce(p ->> 'auth', '')) not between 10 and 60 then return no; end if;
    delete from app.push where user_id = me.id;
    insert into app.push (endpoint, user_id, p256dh, auth) values (p ->> 'endpoint', me.id, p ->> 'p256dh', p ->> 'auth')
      on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
    return null;
  elsif p_do = 'answer' and ((me.role = 'passenger' and p ->> 'q' = 'again') or (me.role = 'driver' and p ->> 'q' = 'pay')) and p ->> 'yes' in ('true', 'false') then
    insert into app.answers (user_id, q, yes) values (me.id, p ->> 'q', (p ->> 'yes')::boolean) on conflict (user_id, q) do update set yes = excluded.yes, created_at = now();
    return null;
  elsif p_do = 'want' and me.role = 'passenger' then
    if not exists (select 1 from app.stand where id = (p ->> 'stand')::int and ready) then return no; end if;
    if not exists (select 1 from app.wants where user_id = me.id and created_at > now() - interval '10 minutes') then
      insert into app.wants (stand_id, user_id) values ((p ->> 'stand')::int, me.id);
    end if;
    return null;
  elsif me.role <> 'committee' then return no;
  elsif p_do = 'newqr' then update app.stand set qr = encode(extensions.gen_random_bytes(8), 'hex') where id = me.stand_id; return null;
  elsif p_do = 'fare' then
    if not ((p ->> 'min')::numeric between 10 and 200 and (p ->> 'base')::numeric between 0.5 and 5 and (p ->> 'km')::numeric between 5 and 100) then
      return jsonb_build_object('error', 'Check the fare numbers'); end if;
    update app.stand set fare_min = round((p ->> 'min')::numeric), fare_base = (p ->> 'base')::numeric, fare_km = (p ->> 'km')::numeric where id = me.stand_id; return null;
  elsif p_do = 'clearpin' then update app.users set pin = null where id = (p ->> 'user')::uuid and role = 'driver' and stand_id = me.stand_id; return null;
  elsif p_do = 'open' then update app.stand set open = coalesce((p ->> 'on')::boolean, false) where id = me.stand_id; return null;
  elsif p_do = 'wa' then
    v := regexp_replace(coalesce(p ->> 'n', ''), '[^0-9]', '', 'g');
    if v <> '' and v !~ '^[6-9][0-9]{9}$' then return jsonb_build_object('error', 'Write a 10-digit mobile number'); end if;
    update app.stand set wa = nullif(v, '') where id = me.stand_id; return null;
  elsif p_do = 'code' then
    v := trim(coalesce(p ->> 'code', ''));
    if v !~ '^[A-Za-z0-9]{6,12}$' then return jsonb_build_object('error', 'Code must be 6 to 12 letters or numbers'); end if;
    v := extensions.crypt(v, extensions.gen_salt('bf', 8));
    if p ->> 'role' = 'passenger' then update app.stand set passenger_code = v where id = me.stand_id;
    elsif p ->> 'role' = 'driver' then update app.stand set driver_code = v where id = me.stand_id;
    elsif p ->> 'role' = 'committee' then update app.stand set committee_code = v where id = me.stand_id;
    else return no; end if;
    return null;
  elsif p_do = 'fund' then
    a := (p ->> 'amount')::int; v := left(trim(coalesce(p ->> 'note', '')), 60);
    if a is null or a = 0 or abs(a) > 500000 then return jsonb_build_object('error', 'Write an amount up to 500000'); end if;
    if length(v) < 3 then return jsonb_build_object('error', 'Write what it was for'); end if;
    if a < 0 and (select coalesce(sum(amount), 0) from app.fund where stand_id = me.stand_id) + a < 0 then return jsonb_build_object('error', 'The fund does not have that much'); end if;
    insert into app.fund (stand_id, amount, note, by_name) values (me.stand_id, a, v, me.name); return null;
  end if;
  return no;
end $$;

create or replace function public.ak_stands() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'ml', name_ml, 'district', district, 'lat', lat, 'lng', lng, 'approx', approx, 'ready', ready, 'wa', wa, 'open', open, 'fare', jsonb_build_array(fare_min, fare_base, fare_km)) order by id) from app.stand
$$;

drop function public.ak_join(text, text, text, text, text, int);
create or replace function public.ak_join(p_role text, p_name text, p_code text, p_auto text default null, p_sticker text default null, p_stand int default null, p_pin text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s app.stand; h text; u app.users; tok text; nm text; plate text;
  v_h json := current_setting('request.headers', true)::json;
  v_ip text := coalesce(v_h ->> 'cf-connecting-ip', split_part(v_h ->> 'x-forwarded-for', ',', 1), 'unknown');
begin
  delete from app.login_fail where at < now() - interval '1 hour';
  if (select count(*) from app.login_fail f where f.ip = v_ip and f.at > now() - interval '10 minutes') >= 15 then
    return jsonb_build_object('error', 'Too many wrong codes. Wait 10 minutes.');
  end if;
  -- A passenger who scanned the poster has the QR text of that stand in place of a code.
  if p_role = 'passenger' and length(p_code) = 16 then select * into s from app.stand where qr = p_code and ready; end if;
  if s.id is not null then p_stand := s.id; else
  -- A stand uses its own code when it has one. The codes on stand 1 open every other stand.
  select * into s from app.stand where id = coalesce(p_stand, 1);
  h := case p_role when 'passenger' then s.passenger_code when 'driver' then s.driver_code when 'committee' then s.committee_code end;
  if h is null then
    select * into s from app.stand where id = 1;
    h := case p_role when 'passenger' then s.passenger_code when 'driver' then s.driver_code when 'committee' then s.committee_code end;
  end if;
  if h is null or extensions.crypt(trim(coalesce(p_code, '')), h) <> h then
    insert into app.login_fail (ip) values (v_ip);
    return jsonb_build_object('error', 'Wrong code');
  end if;
  end if;
  nm := left(trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 30);
  if length(nm) < 2 then return jsonb_build_object('error', 'Enter your name'); end if;
  if p_stand is not null and not exists (select 1 from app.stand where id = p_stand) then return jsonb_build_object('error', 'Choose a stand'); end if;
  if p_role = 'driver' then
    if exists (select 1 from app.stand where id = p_stand and not ready) then return jsonb_build_object('error', 'This stand has no location yet. The committee sets it first.'); end if;
    plate := left(upper(regexp_replace(coalesce(p_auto, ''), '[^A-Za-z0-9]', '', 'g')), 12);
        if length(plate) < 4 then return jsonb_build_object('error', 'Use format KL-53 A 1021'); end if;
    select * into u from app.users where role = 'driver' and auto_no = plate;
    if found and lower(u.name) <> lower(nm) then
      return jsonb_build_object('error', 'This auto number is already used with another name');
    end if;
    if found and u.pin is not null and (p_pin is null or extensions.crypt(p_pin, u.pin) <> u.pin) then
      if coalesce(p_pin, '') <> '' then insert into app.login_fail (ip) values (v_ip); return jsonb_build_object('error', 'Wrong PIN'); end if;
      return jsonb_build_object('error', 'Enter your PIN');
    end if;
    if u.id is null then
      if plate !~ '^[A-Z]{2}[0-9]{1,2}[A-Z]{0,3}[0-9]{1,4}$' then return jsonb_build_object('error', 'Use format KL-53 A 1021'); end if;
      insert into app.users (role, name, auto_no, sticker, status, stand_id)
      values ('driver', nm, plate, left(trim(coalesce(p_sticker, '')), 14), 'pending', coalesce(p_stand, 1)) returning * into u;
    elsif p_stand is not null and p_stand <> u.stand_id then
      if u.on_duty or exists (select 1 from app.rides where driver_id = u.id and stage in ('coming','arrived','trip','reached')) then
        return jsonb_build_object('error', 'Switch duty OFF before you change the stand');
      end if;
      update app.users set stand_id = p_stand, status = 'pending' where id = u.id;
    elsif u.status = 'rejected' then
      update app.users set status = 'pending' where id = u.id;
    end if;
  else
    insert into app.users (role, name, stand_id) values (p_role, nm, coalesce(p_stand, 1)) returning * into u;
  end if;
  tok := encode(extensions.gen_random_bytes(24), 'hex');
  insert into app.sessions (token_hash, user_id) values (encode(sha256(convert_to(tok, 'UTF8')), 'hex'), u.id);
  perform app.ping();
  return jsonb_build_object('token', tok);
end $$;

create or replace function public.ak_state(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me app.users; r app.rides; s app.stand; out jsonb; d app.users; p app.polls;
begin
  me := app.whoami(p_token);
  if me.id is null then return jsonb_build_object('error', 'signed_out'); end if;
  if me.last_seen < now() - interval '10 seconds' then update app.users set last_seen = now() where id = me.id; end if;
  perform app.tick(me.stand_id);
  select * into s from app.stand where id = me.stand_id;
  out := jsonb_build_object('now', extract(epoch from clock_timestamp()) * 1000,
    'stand', jsonb_build_object('id', s.id, 'name', s.name, 'ml', s.name_ml, 'ready', s.ready, 'approx', s.approx, 'lat', s.lat, 'lng', s.lng, 'geofence', s.geofence, 'radius', s.radius_m, 'fee', s.fee, 'secs', s.offer_secs, 'fare', jsonb_build_array(s.fare_min, s.fare_base, s.fare_km)),
    'me', jsonb_build_object('id', me.id, 'role', me.role, 'name', me.name, 'auto', me.auto_no, 'sticker', me.sticker, 'status', me.status,
      'upi', me.upi, 'on', me.on_duty, 'gps', me.use_gps, 'blocked', coalesce(me.blocked_until > now(), false)),
    'free', (select count(*) from app.queue(me.stand_id) where not away),
    'frees', coalesce((select jsonb_object_agg(x.stand_id, x.n) from (select u.stand_id, count(*) n from app.users u where u.role = 'driver' and u.status = 'active' and u.on_duty
        and app.here(u.id, u.last_seen) and coalesce(u.blocked_until, '-infinity') < now()
        and not exists (select 1 from app.rides r2 where r2.driver_id = u.id and r2.stage in ('coming','arrived','trip','reached')) group by 1) x), '{}'));

  if me.role = 'passenger' then
    select * into r from app.rides where passenger_id = me.id and not closed and stage <> 'cancelled' order by id desc limit 1;
  elsif me.role = 'driver' then
    select * into r from app.rides where (driver_id = me.id and stage in ('coming','arrived','trip','reached'))
      or (offered_to = me.id and stage = 'offer') order by (driver_id is not null) desc, id limit 1;
    out := out || jsonb_build_object(
      'queue', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'auto', q.auto_no, 'away', q.away) order by q.pos) from app.queue(me.stand_id) q), '[]'),
      'earn', (select coalesce(sum(fare), 0) from app.rides where driver_id = me.id and stage = 'paid' and paid_at > now() - interval '16 hours'),
      'trips', (select count(*) from app.rides where driver_id = me.id and stage = 'paid' and paid_at > now() - interval '16 hours'));
  else
    out := out || jsonb_build_object(
      'queue', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'auto', q.auto_no, 'away', q.away) order by q.pos) from app.queue(me.stand_id) q), '[]'),
      'drivers', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'auto', auto_no, 'status', status, 'on', on_duty,
          'blocked', coalesce(blocked_until > now(), false)) order by created_at) from app.users where role = 'driver' and stand_id = me.stand_id), '[]'),
      'reports', coalesce((select jsonb_agg(x) from (select rp.id, rp.kind, rp.txt, rp.result, u.name as driver, pu.name as passenger, rd.pos
          from app.reports rp left join app.users u on u.id = rp.driver_id left join app.rides rd on rd.id = rp.ride_id
          left join app.users pu on pu.id = rd.passenger_id where rd.stand_id = me.stand_id order by rp.id desc limit 15) x), '[]'),
      'rides', coalesce((select jsonb_agg(x) from (select rd.id, rd.stage, rd.fare, rd.km, rd.dest ->> 'label' as "to", rd.rating, pu.name as passenger, u.name as driver
          from app.rides rd join app.users pu on pu.id = rd.passenger_id left join app.users u on u.id = coalesce(rd.driver_id, rd.offered_to)
          where rd.stand_id = me.stand_id order by (rd.stage in ('offer','coming','arrived','trip','reached')) desc, rd.id desc limit 20) x), '[]'),
      'done', (select count(*) from app.rides where stand_id = me.stand_id and stage = 'paid'));
  end if;

  if me.role <> 'committee' then
    out := out || jsonb_build_object('history', coalesce((select jsonb_agg(x) from (select rd.id, rd.stage, rd.fare, rd.km, rd.rating, rd.pay_by as "payBy",
        rd.pick ->> 'label' as "from", rd.dest ->> 'label' as "to", extract(epoch from rd.created_at) * 1000 as at,
        case me.role when 'driver' then pu.name else du.name end as who, case me.role when 'driver' then null else du.auto_no end as auto
        from app.rides rd join app.users pu on pu.id = rd.passenger_id left join app.users du on du.id = rd.driver_id
        where (case me.role when 'driver' then rd.driver_id else rd.passenger_id end) = me.id and rd.stage in ('paid','cancelled')
        order by rd.id desc limit 20) x), '[]'));
  end if;

  if me.role <> 'passenger' then
    select * into p from app.polls where stand_id = me.stand_id order by id desc limit 1;
    if p.id is not null then
      out := out || jsonb_build_object('poll', jsonb_build_object('id', p.id, 'fee', p.new_fee, 'status', p.status,
        'yes', (select count(*) from app.votes where poll_id = p.id and yes), 'no', (select count(*) from app.votes where poll_id = p.id and not yes),
        'voted', exists (select 1 from app.votes where poll_id = p.id and user_id = me.id)));
    end if;
  end if;

  if r.id is not null then
    select * into d from app.users where id = coalesce(r.driver_id, r.offered_to);
    out := out || jsonb_build_object('ride', jsonb_build_object('id', r.id, 'stage', r.stage, 'pick', r.pick, 'dest', r.dest, 'km', r.km, 'fare', r.fare,
      'pathPick', r.path_pick, 'pathTrip', r.path_trip, 'pos', r.pos, 'until', extract(epoch from r.offer_until) * 1000,
      'accepted', extract(epoch from r.accepted_at) * 1000, 'started', extract(epoch from r.started_at) * 1000, 'payBy', r.pay_by, 'claimed', r.claimed, 'standId', r.stand_id, 'rating', r.rating,
      'upi', case when r.stage = 'reached' and r.pay_by = 'UPI' then d.upi end,
      'from', (select jsonb_build_object('name', name, 'ml', name_ml, 'lat', lat, 'lng', lng) from app.stand where id = r.stand_id),
      'passenger', (select name from app.users where id = r.passenger_id),
      'reported', exists (select 1 from app.reports where ride_id = r.id and kind = 'report'),
      'driver', case when d.id is not null then jsonb_build_object('id', d.id, 'name', d.name, 'auto', d.auto_no, 'sticker', d.sticker, 'gps', d.use_gps, 'stars', (select round(avg(rating), 1) from app.rides where driver_id = d.id),
        'pos', (select pos from app.queue(r.stand_id) q where q.id = d.id)) end));
  end if;
  return out || jsonb_build_object('x', app.extra(me, r));
end $$;

create or replace function public.ak_act(p_token text, p_do text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me app.users; s app.stand; r app.rides; k numeric; dist double precision; po app.polls; n int; t uuid; sid int; x jsonb;
begin
  me := app.whoami(p_token);
  if me.id is null then return jsonb_build_object('error', 'signed_out'); end if;
  if pg_column_size(p) > 60000 then return jsonb_build_object('error', 'Too much data'); end if;
  if p_do = 'leave' then
    delete from app.sessions where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
    if me.role = 'driver' then update app.users set on_duty = false where id = me.id; delete from app.push where user_id = me.id;
    elsif not exists (select 1 from app.sessions where user_id = me.id) then update app.users set phone = null where id = me.id; end if;
    perform app.ping(); return jsonb_build_object('ok', true);
  end if;
  if p_do = 'forget' then
    if me.role = 'committee' then return jsonb_build_object('error', 'Not possible now'); end if;
    select * into s from app.stand where id = me.stand_id for update;
    if exists (select 1 from app.rides where (passenger_id = me.id or driver_id = me.id) and stage in ('offer','coming','arrived','trip','reached') and not closed) then
      return jsonb_build_object('error', 'Finish the ride first'); end if;
    -- The rides stay as numbers only: no name, phone or place.
    update app.reports set txt = split_part(txt, ' to ', 1) || ' to -' where ride_id in (select id from app.rides where passenger_id = me.id);
    update app.rides set pick = '{"label":"-"}', dest = '{"label":"-"}', path_pick = null, path_trip = null, pos = null, closed = true where passenger_id = me.id;
    delete from app.push where user_id = me.id; delete from app.sessions where user_id = me.id;
    update app.users set name = 'Deleted', phone = null, upi = null, pin = null, auth_id = null, sticker = null, on_duty = false,
      auto_no = case when role = 'driver' then 'DELETED-' || id end, status = case when role = 'driver' then 'rejected' else status end where id = me.id;
    if me.role = 'driver' then perform app.pass_on(me.id); end if;
    perform app.ping(); return jsonb_build_object('ok', true);
  end if;
  -- One change at a time, so two drivers can never get the same ride.
  sid := me.stand_id;
  if me.role = 'passenger' and p_do = 'book' and p ? 'stand' then sid := (p ->> 'stand')::int; end if;
  select * into s from app.stand where id = sid for update;
  if s.id is null then return jsonb_build_object('error', 'Choose a stand'); end if;

  if p_do = 'mystand' then
    sid := (p ->> 'id')::int;
    if sid is null or not exists (select 1 from app.stand where id = sid and (ready or me.role = 'committee')) then return jsonb_build_object('error', 'Choose a stand'); end if;
    if sid <> me.stand_id then
      if me.role = 'committee' and exists (select 1 from app.stand where id = sid and committee_code is not null and id <> 1) then return jsonb_build_object('error', 'This stand has its own code. Join it with that code.'); end if;
      if me.role = 'driver' and (me.on_duty or exists (select 1 from app.rides where driver_id = me.id and stage in ('coming','arrived','trip','reached'))) then
        return jsonb_build_object('error', 'Switch duty OFF before you change the stand');
      end if;
      if me.role = 'passenger' and exists (select 1 from app.rides where passenger_id = me.id and not closed and stage in ('offer','coming','arrived','trip','reached')) then
        return jsonb_build_object('error', 'You already have a ride');
      end if;
      update app.users set stand_id = sid, status = case when role = 'driver' then 'pending' else status end where id = me.id;
      perform app.ping();
    end if;
    return jsonb_build_object('ok', true, 'state', public.ak_state(p_token));
  end if;

  if p_do in ('phone','pin','clearpin','code','wa','open','fund','push','answer','want','newqr','fare') then
    x := app.more(me, p_do, p);
    if x is not null then return x; end if;
    perform app.ping();
    return jsonb_build_object('ok', true, 'state', public.ak_state(p_token));
  end if;

  if me.role = 'passenger' then
    select * into r from app.rides where passenger_id = me.id and not closed and stage <> 'cancelled' order by id desc limit 1;
    if p_do = 'book' then
      if r.id is not null and r.stage not in ('none','paid') then return jsonb_build_object('error', 'You already have a ride'); end if;
      if me.auth_id is not null and not s.open then return jsonb_build_object('error', 'This stand does not take bookings from outside yet'); end if;
      if (select count(*) from app.rides where passenger_id = me.id and stage = 'cancelled' and accepted_at is not null and created_at > now() - interval '2 hours') >= 3 then
        return jsonb_build_object('error', 'You cancelled 3 rides. Try again after 2 hours.'); end if;
      k := (p ->> 'km')::numeric;
      if p ? 'fare' and abs((p ->> 'fare')::int - app.fare(k, s)) > 1 then return jsonb_build_object('error', 'The fare has changed. Look at it again.'); end if;
      dist := app.dist_m((p #>> '{pick,lat}')::float8, (p #>> '{pick,lng}')::float8, (p #>> '{dest,lat}')::float8, (p #>> '{dest,lng}')::float8) / 1000;
      if k is null or dist is null or k <= 0 or k > 60 or k < dist * 0.9 then return jsonb_build_object('error', 'Choose a place within 60 km'); end if;
      if p ? 'stand' and (not s.ready or app.dist_m((p #>> '{pick,lat}')::float8, (p #>> '{pick,lng}')::float8, s.lat, s.lng) > 25000) then
        return jsonb_build_object('error', 'This stand is too far from your pickup. Choose a nearer stand.');
      end if;
      update app.users set stand_id = sid where id = me.id;
      update app.rides set closed = true where passenger_id = me.id;
      insert into app.rides (stand_id, passenger_id, pick, dest, km, fare, path_pick, path_trip)
      values (sid, me.id,
        jsonb_build_object('lat', (p #>> '{pick,lat}')::float8, 'lng', (p #>> '{pick,lng}')::float8, 'label', left(p #>> '{pick,label}', 60), 'note', nullif(left(trim(p #>> '{pick,note}'), 60), '')),
        jsonb_build_object('lat', (p #>> '{dest,lat}')::float8, 'lng', (p #>> '{dest,lng}')::float8, 'label', left(p #>> '{dest,label}', 60)),
        round(k, 1), app.fare(k, s), p -> 'pathPick', p -> 'pathTrip') returning * into r;
      perform app.offer(r.id);
    elsif r.id is null then return jsonb_build_object('error', 'No ride');
    elsif p_do = 'cancel' and r.stage in ('offer','none','coming','arrived') then
      update app.rides set stage = 'cancelled', closed = true, offered_to = null, cancel_why = case when p ->> 'why' in ('late','other_auto','plan','far') then p ->> 'why' end where id = r.id;
    elsif p_do = 'claim' and r.stage = 'reached' and r.pay_by = 'UPI' then update app.rides set claimed = true where id = r.id;
    elsif p_do = 'rate' and r.stage = 'paid' then
      update app.rides set rating = greatest(1, least(5, (p ->> 'n')::int)) where id = r.id;
    elsif p_do = 'close' and r.stage in ('paid','none') then update app.rides set closed = true where id = r.id;
    elsif p_do in ('report','sos') and r.driver_id is not null
      and not exists (select 1 from app.reports where ride_id = r.id and kind = p_do and result is null) then
      insert into app.reports (kind, ride_id, driver_id, txt) values (p_do, r.id, r.driver_id,
        case p_do when 'sos' then 'SOS on the way to ' else 'Refusal or overcharge, ride to ' end || (r.dest ->> 'label'));
    else return jsonb_build_object('error', 'Not possible now'); end if;

  elsif me.role = 'driver' then
    if me.status <> 'active' then return jsonb_build_object('error', 'Wait for committee approval'); end if;
    select * into r from app.rides where driver_id = me.id and stage in ('coming','arrived','trip','reached') limit 1;
    if p_do = 'upi' then
      if trim(coalesce(p ->> 'id', '')) <> '' and trim(p ->> 'id') !~ '^[A-Za-z0-9._-]{2,60}@[A-Za-z][A-Za-z0-9.-]{1,40}$' then return jsonb_build_object('error', 'This UPI ID is not right. Example: name@okaxis'); end if;
      update app.users set upi = nullif(trim(coalesce(p ->> 'id', '')), '') where id = me.id;
    elsif p_do = 'giveup' then
      if r.id is null or r.stage not in ('coming','arrived') then return jsonb_build_object('error', 'Not possible now'); end if;
      update app.users set queued_at = clock_timestamp() where id = me.id;
      update app.rides set driver_id = null, accepted_at = null, pos = null, stage = 'offer', skipped = skipped || me.id where id = r.id;
      perform app.offer(r.id);
    elsif p_do = 'payqr' then
      if r.id is null or r.stage <> 'reached' then return jsonb_build_object('error', 'Not possible now'); end if;
      if (p ->> 'on')::boolean and me.upi is null then return jsonb_build_object('error', 'Add your UPI ID first'); end if;
      update app.rides set pay_by = case when (p ->> 'on')::boolean then 'UPI' end, claimed = false where id = r.id;
    elsif p_do = 'duty' then
      if r.id is not null then return jsonb_build_object('error', 'Finish the ride first'); end if;
      if coalesce(me.blocked_until > now(), false) then return jsonb_build_object('error', 'Blocked by the committee'); end if;
      if (p ->> 'on')::boolean and not me.on_duty then
        if s.geofence then
          dist := app.dist_m((p ->> 'lat')::float8, (p ->> 'lng')::float8, s.lat, s.lng);
          if dist is null then return jsonb_build_object('error', 'Location is needed to join the queue'); end if;
          if dist > s.radius_m then return jsonb_build_object('error', 'You are ' || round(dist) || ' m from the stand. Come closer.'); end if;
        end if;
        update app.users set on_duty = true, queued_at = clock_timestamp(), last_seen = now() where id = me.id;
      elsif not (p ->> 'on')::boolean then
        update app.users set on_duty = false where id = me.id;
        perform app.pass_on(me.id);
      end if;
    elsif p_do in ('accept','skip') then
      select * into r from app.rides where offered_to = me.id and stage = 'offer' and id = (p ->> 'id')::bigint;
      if r.id is null or r.offer_until < now() then return jsonb_build_object('error', 'This request has gone to the next driver'); end if;
      if p_do = 'accept' then
        update app.rides set driver_id = me.id, offered_to = null, offer_until = null, stage = 'coming', accepted_at = clock_timestamp() where id = r.id;
      else update app.rides set skipped = skipped || me.id where id = r.id; perform app.offer(r.id); end if;
    elsif p_do = 'gps' then update app.users set use_gps = (p ->> 'on')::boolean where id = me.id;
    elsif p_do = 'vote' then
      select * into po from app.polls where id = (p ->> 'id')::bigint and status = 'open' and stand_id = me.stand_id;
      if po.id is null then return jsonb_build_object('error', 'Vote is closed'); end if;
      insert into app.votes values (po.id, me.id, (p ->> 'yes')::boolean) on conflict (poll_id, user_id) do update set yes = excluded.yes;
      select count(*) into n from app.users where role = 'driver' and status = 'active' and stand_id = me.stand_id;
      if (select count(*) from app.votes where poll_id = po.id and yes) * 2 > n then
        update app.polls set status = 'passed' where id = po.id; update app.stand set fee = po.new_fee where id = po.stand_id;
      elsif (select count(*) from app.votes where poll_id = po.id and not yes) * 2 >= n then
        update app.polls set status = 'failed' where id = po.id;
      end if;
    elsif r.id is null then return jsonb_build_object('error', 'No ride');
    elsif p_do = 'pos' then
      update app.rides set pos = jsonb_build_object('lat', (p ->> 'lat')::float8, 'lng', (p ->> 'lng')::float8) where id = r.id;
    elsif p_do = 'arrived' and r.stage = 'coming' then update app.rides set stage = 'arrived' where id = r.id;
    elsif p_do = 'start' and r.stage = 'arrived' then update app.rides set stage = 'trip', started_at = clock_timestamp() where id = r.id;
    elsif p_do = 'reached' and r.stage = 'trip' then update app.rides set stage = 'reached' where id = r.id;
    elsif p_do = 'paid' and r.stage = 'reached' then
      update app.rides set stage = 'paid', paid_at = now(), pay_by = case when p ->> 'by' = 'UPI' then 'UPI' else 'Cash' end where id = r.id;
      update app.users set on_duty = false where id = me.id; -- back at the stand they switch ON and join the end
    else return jsonb_build_object('error', 'Not possible now'); end if;

  else -- committee
    t := nullif(p ->> 'user', '')::uuid;
    if p_do in ('approve','reject') then
      update app.users set status = case p_do when 'approve' then 'active' else 'rejected' end, on_duty = false where id = t and role = 'driver' and stand_id = sid;
    elsif p_do = 'remove' then
      if exists (select 1 from app.rides where driver_id = t and stage in ('coming','arrived','trip','reached')) then return jsonb_build_object('error', 'This driver is on a ride. Try after it ends.'); end if;
      update app.users set on_duty = false where id = t and role = 'driver' and stand_id = sid;
      if found then perform app.pass_on(t); delete from app.users where id = t; end if;
    elsif p_do = 'unblock' then update app.users set blocked_until = null where id = t and role = 'driver' and stand_id = sid;
    elsif p_do in ('warn','block') then
      update app.reports set result = p_do where id = (p ->> 'id')::bigint and result is null and ride_id in (select id from app.rides where stand_id = sid) returning driver_id into t;
      if p_do = 'block' and t is not null then
        update app.users set blocked_until = now() + interval '3 days', on_duty = false where id = t;
        perform app.pass_on(t);
      end if;
    elsif p_do = 'stand' then
      if not ((p ->> 'lat')::float8 between -90 and 90 and (p ->> 'lng')::float8 between -180 and 180) then return jsonb_build_object('error', 'Bad location'); end if;
      update app.stand set lat = (p ->> 'lat')::float8, lng = (p ->> 'lng')::float8, ready = true, approx = false,
        name_ml = case when nullif(trim(p ->> 'name'), '') is null or left(trim(p ->> 'name'), 50) in (name, name_ml) then name_ml end,
        name = case when left(trim(p ->> 'name'), 50) = name_ml then name else coalesce(nullif(left(trim(p ->> 'name'), 50), ''), name) end where id = sid;
    elsif p_do = 'geofence' then update app.stand set geofence = (p ->> 'on')::boolean where id = sid;
    elsif p_do = 'poll' then
      n := (p ->> 'fee')::int;
      if n is null or n < 0 or n > 2000 then return jsonb_build_object('error', 'Fee must be 0 to 2000'); end if;
      update app.polls set status = 'closed' where status = 'open' and stand_id = sid;
      insert into app.polls (new_fee, stand_id) values (n, sid);
    elsif p_do = 'clear' then -- wipe test rides, keep people
      delete from app.rides where stand_id = sid; delete from app.polls where stand_id = sid; delete from app.wants where stand_id = sid;
      update app.users set on_duty = false, blocked_until = null where role = 'driver' and stand_id = sid;
      delete from app.users u where role = 'passenger' and stand_id = sid and not exists (select 1 from app.rides where passenger_id = u.id);
    else return jsonb_build_object('error', 'Not possible now'); end if;
  end if;
  perform app.ping();
  if p_do = 'pos' then return jsonb_build_object('ok', true); end if;
  return jsonb_build_object('ok', true, 'state', public.ak_state(p_token));
end $$;

-- Google login: passengers only, and only at stands whose committee has opened booking to outside people.
create function public.ak_join_google(p_name text, p_stand int default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb; a uuid; u app.users; nm text; tok text;
begin
  a := nullif(c ->> 'sub', '')::uuid;
  if a is null or coalesce((c ->> 'is_anonymous')::boolean, false) or c #>> '{app_metadata,provider}' is distinct from 'google' then return jsonb_build_object('error', 'Sign in with Google first'); end if;
  if p_stand is not null and not exists (select 1 from app.stand where id = p_stand and ready) then return jsonb_build_object('error', 'Choose a stand'); end if;
  nm := left(trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 30);
  if length(nm) < 2 then nm := 'Passenger'; end if;
  insert into app.users (role, name, stand_id, auth_id) values ('passenger', nm, coalesce(p_stand, 1), a)
    on conflict (auth_id) where auth_id is not null do update set name = excluded.name returning * into u;
  tok := encode(extensions.gen_random_bytes(24), 'hex');
  insert into app.sessions (token_hash, user_id) values (encode(sha256(convert_to(tok, 'UTF8')), 'hex'), u.id);
  return jsonb_build_object('token', tok);
end $$;

-- Tell the driver's locked phone about a new request. Does nothing until push_url and push_secret are set.
create function app.notify() returns trigger language plpgsql set search_path = '' as $$
declare u text; k text; vk text; subs jsonb;
begin
  select v into vk from app.setting where app.setting.k = 'vapid';
  select v into u from app.setting where app.setting.k = 'push_url'; select v into k from app.setting where app.setting.k = 'push_secret';
  if u is null or k is null or vk is null then return new; end if;
  select jsonb_agg(jsonb_build_object('endpoint', endpoint, 'keys', jsonb_build_object('p256dh', p256dh, 'auth', auth))) into subs from app.push where user_id = new.offered_to;
  if subs is not null then
    execute 'select net.http_post(url := $1, body := $2, headers := $3)' using u,
      jsonb_build_object('vapid', vk::jsonb, 'subs', subs, 'to', new.dest ->> 'label', 'fare', new.fare, 'ride', new.id),
      jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', k);
  end if;
  return new;
exception when others then return new; -- a failed notification must never stop a ride
end $$;
create trigger rides_notify_new after insert on app.rides for each row when (new.offered_to is not null) execute function app.notify();
create trigger rides_notify after update of offered_to on app.rides for each row
  when (new.offered_to is not null and new.offered_to is distinct from old.offered_to) execute function app.notify();

revoke all on all functions in schema app from public;
revoke all on function public.ak_join(text, text, text, text, text, int, text), public.ak_join_google(text, int) from public, anon, authenticated;
grant execute on function public.ak_join(text, text, text, text, text, int, text) to anon;
grant execute on function public.ak_join_google(text, int) to authenticated;
commit;
