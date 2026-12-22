-- Auto Koottam live demo: database.
-- Tables live in the private "app" schema. The website can only call the three public functions
-- ak_join, ak_state and ak_act. Join codes are NOT in this file; see README.
create extension if not exists pgcrypto with schema extensions;
create schema if not exists app;
revoke all on schema app from public;

create table app.stand (
  id int primary key default 1 check (id = 1),
  name text not null default 'Angadipuram Railway Station stand',
  lat double precision not null default 10.981228,
  lng double precision not null default 76.207931,
  geofence boolean not null default false,
  radius_m int not null default 300,
  fee int not null default 199,
  offer_secs int not null default 20,
  passenger_code text, driver_code text, committee_code text
);
insert into app.stand (id) values (1);

create table app.users (
  id uuid primary key default gen_random_uuid(),
  role text not null check (role in ('passenger','driver','committee')),
  name text not null, auto_no text, sticker text,
  status text not null default 'active' check (status in ('active','pending','rejected')),
  on_duty boolean not null default false,
  queued_at timestamptz, blocked_until timestamptz,
  use_gps boolean not null default false,
  last_seen timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create unique index users_auto_no on app.users (auto_no) where role = 'driver';

create table app.sessions (
  token_hash text primary key,
  user_id uuid not null references app.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '7 days'
);
create index sessions_user on app.sessions (user_id);

create table app.rides (
  id bigint generated always as identity primary key,
  passenger_id uuid not null references app.users(id) on delete cascade,
  driver_id uuid references app.users(id) on delete set null,
  offered_to uuid references app.users(id) on delete set null,
  offer_until timestamptz, skipped uuid[] not null default '{}',
  stage text not null default 'offer' check (stage in ('offer','none','coming','arrived','trip','reached','paid','cancelled')),
  pick jsonb not null, dest jsonb not null, km numeric not null, fare int not null,
  path_pick jsonb, path_trip jsonb, pos jsonb,
  accepted_at timestamptz, started_at timestamptz, paid_at timestamptz,
  pay_by text, rating int, closed boolean not null default false,
  created_at timestamptz not null default now()
);
create index rides_passenger on app.rides (passenger_id);
create index rides_driver on app.rides (driver_id);
create index rides_offered on app.rides (offered_to);

create table app.reports (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('report','sos')),
  ride_id bigint references app.rides(id) on delete cascade,
  driver_id uuid references app.users(id) on delete cascade,
  txt text not null, result text, created_at timestamptz not null default now()
);
create index reports_ride on app.reports (ride_id);
create index reports_driver on app.reports (driver_id);

create table app.polls (
  id bigint generated always as identity primary key,
  new_fee int not null, status text not null default 'open', created_at timestamptz not null default now()
);
create table app.votes (
  poll_id bigint references app.polls(id) on delete cascade,
  user_id uuid references app.users(id) on delete cascade,
  yes boolean not null, primary key (poll_id, user_id)
);
create index votes_user on app.votes (user_id);
create table app.login_fail (ip text not null, at timestamptz not null default now());
create index login_fail_ip on app.login_fail (ip, at);

-- Second lock: even if the schema were exposed, no row is readable without a policy.
alter table app.stand enable row level security;
alter table app.users enable row level security;
alter table app.sessions enable row level security;
alter table app.rides enable row level security;
alter table app.reports enable row level security;
alter table app.polls enable row level security;
alter table app.votes enable row level security;
alter table app.login_fail enable row level security;

create function app.fare(km numeric) returns int language sql immutable set search_path = '' as
$$ select case when km <= 1.5 then 30 else round(30 + (km - 1.5) * 15)::int end $$;

create function app.dist_m(a double precision, b double precision, c double precision, d double precision)
returns double precision language sql immutable set search_path = '' as
$$ select 12742000 * asin(least(1, sqrt(sin(radians(c - a) / 2) ^ 2 + cos(radians(a)) * cos(radians(c)) * sin(radians(d - b) / 2) ^ 2))) $$;

-- Tell every open screen to refresh. The message holds no data.
create function app.ping() returns void language plpgsql set search_path = '' as $$
begin
  perform realtime.send('{}'::jsonb, 'changed', 'stand', false);
exception when others then null;
end $$;

-- Drivers waiting at the stand, first come first.
create function app.queue() returns table (id uuid, name text, auto_no text, away boolean, pos bigint)
language sql stable set search_path = '' as $$
  select u.id, u.name, u.auto_no, u.last_seen < now() - interval '75 seconds',
         row_number() over (order by u.queued_at, u.id)
  from app.users u
  where u.role = 'driver' and u.status = 'active' and u.on_duty
    and coalesce(u.blocked_until, '-infinity') < now()
    and not exists (select 1 from app.rides r where r.driver_id = u.id and r.stage in ('coming','arrived','trip','reached'))
$$;

create function app.offer(rid bigint) returns void language plpgsql set search_path = '' as $$
declare r app.rides; d uuid; waiting boolean;
begin
  select * into r from app.rides where id = rid;
  select q.id into d from app.queue() q
    where not q.away and q.id <> all (r.skipped)
      and not exists (select 1 from app.rides o where o.stage = 'offer' and o.offered_to = q.id and o.id <> rid)
    order by q.pos limit 1;
  if d is not null then
    update app.rides set offered_to = d, stage = 'offer',
      offer_until = now() + make_interval(secs => (select offer_secs from app.stand)) where id = rid;
  else
    -- someone may still be free soon: they are only looking at another request
    select exists (select 1 from app.queue() q where not q.away and q.id <> all (r.skipped)) into waiting;
    update app.rides set offered_to = null, offer_until = null,
      stage = case when waiting then 'offer' else 'none' end where id = rid;
  end if;
end $$;

-- Pass expired requests to the next driver. Any open screen triggers this; no background job is needed.
create function app.tick() returns void language plpgsql set search_path = '' as $$
declare r record; changed boolean := false;
begin
  if not exists (select 1 from app.rides where stage = 'offer' and (offered_to is null or offer_until < now())) then return; end if;
  perform 1 from app.stand for update;
  for r in select id, offered_to from app.rides where stage = 'offer' and (offered_to is null or offer_until < now()) order by id loop
    if r.offered_to is not null then
      update app.rides set skipped = skipped || r.offered_to where id = r.id; changed := true;
    end if;
    perform app.offer(r.id);
    if exists (select 1 from app.rides where id = r.id and (offered_to is not null or stage = 'none')) then changed := true; end if;
  end loop;
  if changed then perform app.ping(); end if;
end $$;

create function app.whoami(p_token text) returns app.users language sql stable set search_path = '' as $$
  select u.* from app.sessions s join app.users u on u.id = s.user_id
  where s.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') and s.expires_at > now()
$$;

create function public.ak_join(p_role text, p_name text, p_code text, p_auto text default null, p_sticker text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s app.stand; h text; u app.users; tok text; nm text; plate text;
  v_h json := current_setting('request.headers', true)::json;
  v_ip text := coalesce(v_h ->> 'cf-connecting-ip', split_part(v_h ->> 'x-forwarded-for', ',', 1), 'unknown');
begin
  delete from app.login_fail where at < now() - interval '1 hour';
  if (select count(*) from app.login_fail f where f.ip = v_ip and f.at > now() - interval '10 minutes') >= 15 then
    return jsonb_build_object('error', 'Too many wrong codes. Wait 10 minutes.');
  end if;
  select * into s from app.stand;
  h := case p_role when 'passenger' then s.passenger_code when 'driver' then s.driver_code when 'committee' then s.committee_code end;
  if h is null or extensions.crypt(trim(coalesce(p_code, '')), h) <> h then
    insert into app.login_fail (ip) values (v_ip);
    return jsonb_build_object('error', 'Wrong code');
  end if;
  nm := left(trim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')), 30);
  if length(nm) < 2 then return jsonb_build_object('error', 'Enter your name'); end if;
  if p_role = 'driver' then
    plate := left(upper(regexp_replace(coalesce(p_auto, ''), '[^A-Za-z0-9]', '', 'g')), 12);
    if length(plate) < 4 then return jsonb_build_object('error', 'Enter the auto number'); end if;
    select * into u from app.users where role = 'driver' and auto_no = plate;
    if found and lower(u.name) <> lower(nm) then
      return jsonb_build_object('error', 'This auto number is already used with another name');
    end if;
    if not found then
      insert into app.users (role, name, auto_no, sticker, status)
      values ('driver', nm, plate, left(trim(coalesce(p_sticker, '')), 14), 'pending') returning * into u;
    end if;
  else
    insert into app.users (role, name) values (p_role, nm) returning * into u;
  end if;
  tok := encode(extensions.gen_random_bytes(24), 'hex');
  insert into app.sessions (token_hash, user_id) values (encode(sha256(convert_to(tok, 'UTF8')), 'hex'), u.id);
  perform app.ping();
  return jsonb_build_object('token', tok);
end $$;

create function public.ak_state(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me app.users; r app.rides; s app.stand; out jsonb; d app.users; p app.polls;
begin
  me := app.whoami(p_token);
  if me.id is null then return jsonb_build_object('error', 'signed_out'); end if;
  if me.last_seen < now() - interval '10 seconds' then update app.users set last_seen = now() where id = me.id; end if;
  perform app.tick();
  select * into s from app.stand;
  out := jsonb_build_object('now', extract(epoch from clock_timestamp()) * 1000,
    'stand', jsonb_build_object('name', s.name, 'lat', s.lat, 'lng', s.lng, 'geofence', s.geofence, 'radius', s.radius_m, 'fee', s.fee, 'secs', s.offer_secs),
    'me', jsonb_build_object('id', me.id, 'role', me.role, 'name', me.name, 'auto', me.auto_no, 'sticker', me.sticker, 'status', me.status,
      'on', me.on_duty, 'gps', me.use_gps, 'blocked', coalesce(me.blocked_until > now(), false)),
    'free', (select count(*) from app.queue() where not away));

  if me.role = 'passenger' then
    select * into r from app.rides where passenger_id = me.id and not closed and stage <> 'cancelled' order by id desc limit 1;
  elsif me.role = 'driver' then
    select * into r from app.rides where (driver_id = me.id and stage in ('coming','arrived','trip','reached'))
      or (offered_to = me.id and stage = 'offer') order by (driver_id is not null) desc, id limit 1;
    out := out || jsonb_build_object(
      'queue', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'auto', q.auto_no, 'away', q.away) order by q.pos) from app.queue() q), '[]'),
      'earn', (select coalesce(sum(fare), 0) from app.rides where driver_id = me.id and stage = 'paid' and paid_at > now() - interval '16 hours'),
      'trips', (select count(*) from app.rides where driver_id = me.id and stage = 'paid' and paid_at > now() - interval '16 hours'));
  else
    out := out || jsonb_build_object(
      'queue', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'auto', q.auto_no, 'away', q.away) order by q.pos) from app.queue() q), '[]'),
      'drivers', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'auto', auto_no, 'status', status, 'on', on_duty,
          'blocked', coalesce(blocked_until > now(), false)) order by created_at) from app.users where role = 'driver'), '[]'),
      'reports', coalesce((select jsonb_agg(x) from (select rp.id, rp.kind, rp.txt, rp.result, u.name as driver, pu.name as passenger, rd.pos
          from app.reports rp left join app.users u on u.id = rp.driver_id left join app.rides rd on rd.id = rp.ride_id
          left join app.users pu on pu.id = rd.passenger_id order by rp.id desc limit 15) x), '[]'),
      'rides', coalesce((select jsonb_agg(x) from (select rd.id, rd.stage, rd.fare, rd.km, rd.dest ->> 'label' as "to", rd.rating, pu.name as passenger, u.name as driver
          from app.rides rd join app.users pu on pu.id = rd.passenger_id left join app.users u on u.id = coalesce(rd.driver_id, rd.offered_to)
          order by rd.id desc limit 12) x), '[]'));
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
    select * into p from app.polls order by id desc limit 1;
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
      'accepted', extract(epoch from r.accepted_at) * 1000, 'started', extract(epoch from r.started_at) * 1000, 'payBy', r.pay_by, 'rating', r.rating,
      'passenger', (select name from app.users where id = r.passenger_id),
      'reported', exists (select 1 from app.reports where ride_id = r.id and kind = 'report'),
      'driver', case when d.id is not null then jsonb_build_object('id', d.id, 'name', d.name, 'auto', d.auto_no, 'sticker', d.sticker, 'gps', d.use_gps, 'stars', (select round(avg(rating), 1) from app.rides where driver_id = d.id),
        'pos', (select pos from app.queue() q where q.id = d.id)) end));
  end if;
  return out;
end $$;

create function public.ak_act(p_token text, p_do text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me app.users; s app.stand; r app.rides; k numeric; dist double precision; po app.polls; n int; t uuid;
begin
  me := app.whoami(p_token);
  if me.id is null then return jsonb_build_object('error', 'signed_out'); end if;
  if pg_column_size(p) > 60000 then return jsonb_build_object('error', 'Too much data'); end if;
  if p_do = 'leave' then
    delete from app.sessions where token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex');
    if me.role = 'driver' then update app.users set on_duty = false where id = me.id; end if;
    perform app.ping(); return jsonb_build_object('ok', true);
  end if;
  -- One change at a time, so two drivers can never get the same ride.
  select * into s from app.stand for update;

  if me.role = 'passenger' then
    select * into r from app.rides where passenger_id = me.id and not closed and stage <> 'cancelled' order by id desc limit 1;
    if p_do = 'book' then
      if r.id is not null and r.stage not in ('none','paid') then return jsonb_build_object('error', 'You already have a ride'); end if;
      k := (p ->> 'km')::numeric;
      dist := app.dist_m((p #>> '{pick,lat}')::float8, (p #>> '{pick,lng}')::float8, (p #>> '{dest,lat}')::float8, (p #>> '{dest,lng}')::float8) / 1000;
      if k is null or dist is null or k <= 0 or k > 60 or k < dist * 0.9 then return jsonb_build_object('error', 'Choose a place within 60 km'); end if;
      update app.rides set closed = true where passenger_id = me.id;
      insert into app.rides (passenger_id, pick, dest, km, fare, path_pick, path_trip)
      values (me.id,
        jsonb_build_object('lat', (p #>> '{pick,lat}')::float8, 'lng', (p #>> '{pick,lng}')::float8, 'label', left(p #>> '{pick,label}', 60)),
        jsonb_build_object('lat', (p #>> '{dest,lat}')::float8, 'lng', (p #>> '{dest,lng}')::float8, 'label', left(p #>> '{dest,label}', 60)),
        round(k, 1), app.fare(k), p -> 'pathPick', p -> 'pathTrip') returning * into r;
      perform app.offer(r.id);
    elsif r.id is null then return jsonb_build_object('error', 'No ride');
    elsif p_do = 'cancel' and r.stage in ('offer','none','coming','arrived') then
      update app.rides set stage = 'cancelled', closed = true, offered_to = null where id = r.id;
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
    if p_do = 'duty' then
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
        for r in select * from app.rides where offered_to = me.id and stage = 'offer' loop
          update app.rides set skipped = skipped || me.id where id = r.id; perform app.offer(r.id);
        end loop;
      end if;
    elsif p_do in ('accept','skip') then
      select * into r from app.rides where offered_to = me.id and stage = 'offer' and id = (p ->> 'id')::bigint;
      if r.id is null or r.offer_until < now() then return jsonb_build_object('error', 'This request has gone to the next driver'); end if;
      if p_do = 'accept' then
        update app.rides set driver_id = me.id, offered_to = null, offer_until = null, stage = 'coming', accepted_at = clock_timestamp() where id = r.id;
      else update app.rides set skipped = skipped || me.id where id = r.id; perform app.offer(r.id); end if;
    elsif p_do = 'gps' then update app.users set use_gps = (p ->> 'on')::boolean where id = me.id;
    elsif p_do = 'vote' then
      select * into po from app.polls where id = (p ->> 'id')::bigint and status = 'open';
      if po.id is null then return jsonb_build_object('error', 'Vote is closed'); end if;
      insert into app.votes values (po.id, me.id, (p ->> 'yes')::boolean) on conflict (poll_id, user_id) do update set yes = excluded.yes;
      select count(*) into n from app.users where role = 'driver' and status = 'active';
      if (select count(*) from app.votes where poll_id = po.id and yes) * 2 > n then
        update app.polls set status = 'passed' where id = po.id; update app.stand set fee = po.new_fee where id = 1;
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
      update app.users set status = case p_do when 'approve' then 'active' else 'rejected' end, on_duty = false where id = t and role = 'driver';
    elsif p_do = 'unblock' then update app.users set blocked_until = null where id = t and role = 'driver';
    elsif p_do in ('warn','block') then
      update app.reports set result = p_do where id = (p ->> 'id')::bigint and result is null returning driver_id into t;
      if p_do = 'block' and t is not null then
        update app.users set blocked_until = now() + interval '3 days', on_duty = false where id = t;
        for r in select * from app.rides where offered_to = t and stage = 'offer' loop
          update app.rides set skipped = skipped || t where id = r.id; perform app.offer(r.id);
        end loop;
      end if;
    elsif p_do = 'stand' then
      if not ((p ->> 'lat')::float8 between -90 and 90 and (p ->> 'lng')::float8 between -180 and 180) then return jsonb_build_object('error', 'Bad location'); end if;
      update app.stand set lat = (p ->> 'lat')::float8, lng = (p ->> 'lng')::float8, name = coalesce(nullif(left(trim(p ->> 'name'), 50), ''), name) where id = 1;
    elsif p_do = 'geofence' then update app.stand set geofence = (p ->> 'on')::boolean where id = 1;
    elsif p_do = 'poll' then
      n := (p ->> 'fee')::int;
      if n is null or n < 0 or n > 2000 then return jsonb_build_object('error', 'Fee must be 0 to 2000'); end if;
      update app.polls set status = 'closed' where status = 'open';
      insert into app.polls (new_fee) values (n);
    elsif p_do = 'clear' then -- wipe test rides, keep people
      delete from app.rides where true; delete from app.polls where true;
      update app.users set on_duty = false, blocked_until = null where role = 'driver';
      delete from app.users where role = 'passenger';
    else return jsonb_build_object('error', 'Not possible now'); end if;
  end if;
  perform app.ping();
  return jsonb_build_object('ok', true);
end $$;

revoke all on all functions in schema app from public;
revoke all on function public.ak_join(text, text, text, text, text), public.ak_state(text), public.ak_act(text, text, jsonb) from public, authenticated;
grant execute on function public.ak_join(text, text, text, text, text), public.ak_state(text), public.ak_act(text, text, jsonb) to anon;
