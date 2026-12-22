-- Step 2: many stands, UPI QR, driver removal and driver cancel. Run after schema.sql.
-- Only adds columns, so an older copy of the site keeps working.

alter table app.stand drop constraint if exists stand_id_check;
alter table app.stand alter column id drop default;
alter table app.stand add column name_ml text, add column district text not null default 'Malappuram',
  add column approx boolean not null default false, add column ready boolean not null default true;
alter table app.users add column stand_id int not null default 1 references app.stand(id), add column upi text;
alter table app.rides add column stand_id int not null default 1 references app.stand(id), add column claimed boolean not null default false;
alter table app.polls add column stand_id int not null default 1 references app.stand(id);
create index users_stand on app.users (stand_id);
create index rides_stand on app.rides (stand_id);
create index polls_stand on app.polls (stand_id);
-- Join codes stay on stand 1 and open every stand.

update app.stand set name_ml = 'അങ്ങാടിപ്പുറം റെയിൽവേ സ്റ്റേഷൻ' where id = 1;
-- Places: railway and KSRTC stands from Wikipedia and OpenStreetMap; towns are the town centre (approx = true).
-- Stand 2 has no place yet: the committee sets it on the spot with "Move stand to my location".
insert into app.stand (id, name, name_ml, district, lat, lng, approx, ready) values
  (2, 'Camp college stand', 'ക്യാമ്പ് കോളേജ് സ്റ്റാൻഡ്', 'Malappuram', 10.98, 76.2, false, false),
  (3, 'Perinthalmanna Town', 'പെരിന്തൽമണ്ണ ടൗൺ', 'Malappuram', 10.97654, 76.22692, true, true),
  (4, 'Malappuram KSRTC stand', 'മലപ്പുറം കെഎസ്ആർടിസി', 'Malappuram', 11.04142, 76.07917, false, true),
  (5, 'Manjeri Town', 'മഞ്ചേരി ടൗൺ', 'Malappuram', 11.12, 76.12, true, true),
  (6, 'Kottakkal Town', 'കോട്ടക്കൽ ടൗൺ', 'Malappuram', 10.999, 75.9918, true, true),
  (7, 'Tirur Town', 'തിരൂർ ടൗൺ', 'Malappuram', 10.9137, 75.9212, true, true),
  (8, 'Nilambur Road Railway Station', 'നിലമ്പൂർ റോഡ് റെയിൽവേ സ്റ്റേഷൻ', 'Malappuram', 11.2824, 76.2511, false, true),
  (9, 'Kondotty Town', 'കൊണ്ടോട്ടി ടൗൺ', 'Malappuram', 11.1458, 75.9636, true, true),
  (10, 'Ponnani Town', 'പൊന്നാനി ടൗൺ', 'Malappuram', 10.76768, 75.92539, true, true),
  (11, 'Edappal Town', 'എടപ്പാൾ ടൗൺ', 'Malappuram', 10.7837, 76.0076, true, true),
  (12, 'Valanchery Town', 'വളാഞ്ചേരി ടൗൺ', 'Malappuram', 10.88333, 76.06667, true, true),
  (13, 'Wandoor Town', 'വണ്ടൂർ ടൗൺ', 'Malappuram', 11.19556, 76.23583, true, true),
  (14, 'Tanur Town', 'താനൂർ ടൗൺ', 'Malappuram', 10.97722, 75.88028, true, true),
  (15, 'Melattur Town', 'മേലാറ്റൂർ ടൗൺ', 'Malappuram', 11.06001, 76.27471, true, true),
  (16, 'Thiruvananthapuram Central Station', 'തിരുവനന്തപുരം സെൻട്രൽ', 'Thiruvananthapuram', 8.4874, 76.952, false, true),
  (17, 'Kollam Junction Station', 'കൊല്ലം ജംഗ്ഷൻ സ്റ്റേഷൻ', 'Kollam', 8.886, 76.5951, false, true),
  (18, 'Pathanamthitta Town', 'പത്തനംതിട്ട ടൗൺ', 'Pathanamthitta', 9.2648, 76.787, true, true),
  (19, 'Tiruvalla Railway Station', 'തിരുവല്ല റെയിൽവേ സ്റ്റേഷൻ', 'Pathanamthitta', 9.3918, 76.5799, false, true),
  (20, 'Alappuzha Railway Station', 'ആലപ്പുഴ റെയിൽവേ സ്റ്റേഷൻ', 'Alappuzha', 9.4846, 76.3223, false, true),
  (21, 'Chengannur Railway Station', 'ചെങ്ങന്നൂർ റെയിൽവേ സ്റ്റേഷൻ', 'Alappuzha', 9.31944, 76.60833, false, true),
  (22, 'Kottayam Town', 'കോട്ടയം ടൗൺ', 'Kottayam', 9.5869, 76.5213, true, true),
  (23, 'Pala Town', 'പാലാ ടൗൺ', 'Kottayam', 9.71306, 76.68333, true, true),
  (24, 'Thodupuzha Town', 'തൊടുപുഴ ടൗൺ', 'Idukki', 9.89998, 76.7192, true, true),
  (25, 'Kattappana Town', 'കട്ടപ്പന ടൗൺ', 'Idukki', 9.75417, 77.11583, true, true),
  (26, 'Munnar Town', 'മൂന്നാർ ടൗൺ', 'Idukki', 10.08917, 77.05972, true, true),
  (27, 'Ernakulam Junction Station', 'എറണാകുളം ജംഗ്ഷൻ സ്റ്റേഷൻ', 'Ernakulam', 9.96885, 76.2916, false, true),
  (28, 'Aluva Railway Station', 'ആലുവ റെയിൽവേ സ്റ്റേഷൻ', 'Ernakulam', 10.108, 76.356, false, true),
  (29, 'Perumbavoor Town', 'പെരുമ്പാവൂർ ടൗൺ', 'Ernakulam', 10.11422, 76.47749, true, true),
  (30, 'Thrissur Town', 'തൃശ്ശൂർ ടൗൺ', 'Thrissur', 10.5167, 76.2167, true, true),
  (31, 'Mala Town', 'മാള ടൗൺ', 'Thrissur', 10.24018, 76.26119, true, true),
  (32, 'Kunnamkulam Town', 'കുന്നംകുളം ടൗൺ', 'Thrissur', 10.6508, 76.0693, true, true),
  (33, 'Palakkad Town', 'പാലക്കാട് ടൗൺ', 'Palakkad', 10.7732, 76.6537, true, true),
  (34, 'Mannarkkad Town', 'മണ്ണാർക്കാട് ടൗൺ', 'Palakkad', 10.9932, 76.461, true, true),
  (35, 'Kozhikode Railway Station', 'കോഴിക്കോട് റെയിൽവേ സ്റ്റേഷൻ', 'Kozhikode', 11.2465, 75.7805, false, true),
  (36, 'Kozhikode KSRTC stand', 'കോഴിക്കോട് കെഎസ്ആർടിസി', 'Kozhikode', 11.2594, 75.78255, false, true),
  (37, 'Vadakara Town', 'വടകര ടൗൺ', 'Kozhikode', 11.5978, 75.5814, true, true),
  (38, 'Kalpetta Town', 'കൽപ്പറ്റ ടൗൺ', 'Wayanad', 11.61032, 76.08278, true, true),
  (39, 'Sultan Bathery Town', 'സുൽത്താൻ ബത്തേരി ടൗൺ', 'Wayanad', 11.6629, 76.25702, true, true),
  (40, 'Kannur Railway Station', 'കണ്ണൂർ റെയിൽവേ സ്റ്റേഷൻ', 'Kannur', 11.8689, 75.3555, false, true),
  (41, 'Thalassery Town', 'തലശ്ശേരി ടൗൺ', 'Kannur', 11.7481, 75.4929, true, true),
  (42, 'Kasaragod Town', 'കാസർഗോഡ് ടൗൺ', 'Kasaragod', 12.4984, 74.9896, true, true);

create or replace function app.whoami(p_token text) returns app.users language sql stable set search_path = '' as $$
  select u.* from app.sessions s join app.users u on u.id = s.user_id
  where s.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') and s.expires_at > now()
$$;

drop function app.queue();
create function app.queue(sid int) returns table (id uuid, name text, auto_no text, away boolean, pos bigint)
language sql stable set search_path = '' as $$
  select u.id, u.name, u.auto_no, u.last_seen < now() - interval '75 seconds',
         row_number() over (order by u.queued_at, u.id)
  from app.users u
  where u.role = 'driver' and u.status = 'active' and u.on_duty and u.stand_id = sid
    and coalesce(u.blocked_until, '-infinity') < now()
    and not exists (select 1 from app.rides r where r.driver_id = u.id and r.stage in ('coming','arrived','trip','reached'))
$$;

-- Open requests that were offered to one driver move on to the next driver.
create function app.pass_on(did uuid) returns void language plpgsql set search_path = '' as $$
declare r record;
begin
  for r in select id from app.rides where offered_to = did and stage = 'offer' order by id loop
    update app.rides set skipped = skipped || did where id = r.id; perform app.offer(r.id);
  end loop;
end $$;

create or replace function app.offer(rid bigint) returns void language plpgsql set search_path = '' as $$
declare r app.rides; d uuid; waiting boolean;
begin
  select * into r from app.rides where id = rid;
  select q.id into d from app.queue(r.stand_id) q
    where not q.away and q.id <> all (r.skipped)
      and not exists (select 1 from app.rides o where o.stage = 'offer' and o.offered_to = q.id and o.id <> rid)
    order by q.pos limit 1;
  if d is not null then
    update app.rides set offered_to = d, stage = 'offer',
      offer_until = now() + make_interval(secs => (select offer_secs from app.stand where id = r.stand_id)) where id = rid;
  else
    -- someone may still be free soon: they are only looking at another request
    select exists (select 1 from app.queue(r.stand_id) q where not q.away and q.id <> all (r.skipped)) into waiting;
    update app.rides set offered_to = null, offer_until = null,
      stage = case when waiting then 'offer' else 'none' end where id = rid;
  end if;
end $$;

drop function app.tick();
create or replace function app.tick(sid int) returns void language plpgsql set search_path = '' as $$
declare r record; changed boolean := false;
begin
  if not exists (select 1 from app.rides where stage = 'offer' and stand_id = sid and (offered_to is null or offer_until < now())) then return; end if;
  perform 1 from app.stand where id = sid for update;
  for r in select id, offered_to from app.rides where stage = 'offer' and stand_id = sid and (offered_to is null or offer_until < now()) order by id loop
    if r.offered_to is not null then
      update app.rides set skipped = skipped || r.offered_to where id = r.id; changed := true;
    end if;
    perform app.offer(r.id);
    if exists (select 1 from app.rides where id = r.id and (offered_to is not null or stage = 'none')) then changed := true; end if;
  end loop;
  if changed then perform app.ping(); end if;
end $$;

-- The stand list has no private data, so it can be read before joining.
create or replace function public.ak_stands() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'ml', name_ml, 'district', district, 'lat', lat, 'lng', lng, 'approx', approx, 'ready', ready) order by id) from app.stand
$$;

drop function public.ak_join(text, text, text, text, text);
create or replace function public.ak_join(p_role text, p_name text, p_code text, p_auto text default null, p_sticker text default null, p_stand int default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare s app.stand; h text; u app.users; tok text; nm text; plate text;
  v_h json := current_setting('request.headers', true)::json;
  v_ip text := coalesce(v_h ->> 'cf-connecting-ip', split_part(v_h ->> 'x-forwarded-for', ',', 1), 'unknown');
begin
  delete from app.login_fail where at < now() - interval '1 hour';
  if (select count(*) from app.login_fail f where f.ip = v_ip and f.at > now() - interval '10 minutes') >= 15 then
    return jsonb_build_object('error', 'Too many wrong codes. Wait 10 minutes.');
  end if;
  select * into s from app.stand where id = 1;
  h := case p_role when 'passenger' then s.passenger_code when 'driver' then s.driver_code when 'committee' then s.committee_code end;
  if h is null or extensions.crypt(trim(coalesce(p_code, '')), h) <> h then
    insert into app.login_fail (ip) values (v_ip);
    return jsonb_build_object('error', 'Wrong code');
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
    if not found then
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
    'stand', jsonb_build_object('id', s.id, 'name', s.name, 'ml', s.name_ml, 'ready', s.ready, 'approx', s.approx, 'lat', s.lat, 'lng', s.lng, 'geofence', s.geofence, 'radius', s.radius_m, 'fee', s.fee, 'secs', s.offer_secs),
    'me', jsonb_build_object('id', me.id, 'role', me.role, 'name', me.name, 'auto', me.auto_no, 'sticker', me.sticker, 'status', me.status,
      'upi', me.upi, 'on', me.on_duty, 'gps', me.use_gps, 'blocked', coalesce(me.blocked_until > now(), false)),
    'free', (select count(*) from app.queue(me.stand_id) where not away),
    'frees', coalesce((select jsonb_object_agg(x.stand_id, x.n) from (select u.stand_id, count(*) n from app.users u where u.role = 'driver' and u.status = 'active' and u.on_duty
        and u.last_seen > now() - interval '75 seconds' and coalesce(u.blocked_until, '-infinity') < now()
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
  return out;
end $$;

create or replace function public.ak_act(p_token text, p_do text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare me app.users; s app.stand; r app.rides; k numeric; dist double precision; po app.polls; n int; t uuid; sid int;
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
  sid := me.stand_id;
  if me.role = 'passenger' and p_do = 'book' and p ? 'stand' then sid := (p ->> 'stand')::int; end if;
  select * into s from app.stand where id = sid for update;
  if s.id is null then return jsonb_build_object('error', 'Choose a stand'); end if;

  if p_do = 'mystand' then
    sid := (p ->> 'id')::int;
    if sid is null or not exists (select 1 from app.stand where id = sid and (ready or me.role = 'committee')) then return jsonb_build_object('error', 'Choose a stand'); end if;
    if sid <> me.stand_id then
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

  if me.role = 'passenger' then
    select * into r from app.rides where passenger_id = me.id and not closed and stage <> 'cancelled' order by id desc limit 1;
    if p_do = 'book' then
      if r.id is not null and r.stage not in ('none','paid') then return jsonb_build_object('error', 'You already have a ride'); end if;
      k := (p ->> 'km')::numeric;
      dist := app.dist_m((p #>> '{pick,lat}')::float8, (p #>> '{pick,lng}')::float8, (p #>> '{dest,lat}')::float8, (p #>> '{dest,lng}')::float8) / 1000;
      if k is null or dist is null or k <= 0 or k > 60 or k < dist * 0.9 then return jsonb_build_object('error', 'Choose a place within 60 km'); end if;
      if p ? 'stand' and (not s.ready or app.dist_m((p #>> '{pick,lat}')::float8, (p #>> '{pick,lng}')::float8, s.lat, s.lng) > 25000) then
        return jsonb_build_object('error', 'This stand is too far from your pickup. Choose a nearer stand.');
      end if;
      update app.users set stand_id = sid where id = me.id;
      update app.rides set closed = true where passenger_id = me.id;
      insert into app.rides (stand_id, passenger_id, pick, dest, km, fare, path_pick, path_trip)
      values (sid, me.id,
        jsonb_build_object('lat', (p #>> '{pick,lat}')::float8, 'lng', (p #>> '{pick,lng}')::float8, 'label', left(p #>> '{pick,label}', 60)),
        jsonb_build_object('lat', (p #>> '{dest,lat}')::float8, 'lng', (p #>> '{dest,lng}')::float8, 'label', left(p #>> '{dest,label}', 60)),
        round(k, 1), app.fare(k), p -> 'pathPick', p -> 'pathTrip') returning * into r;
      perform app.offer(r.id);
    elsif r.id is null then return jsonb_build_object('error', 'No ride');
    elsif p_do = 'cancel' and r.stage in ('offer','none','coming','arrived') then
      update app.rides set stage = 'cancelled', closed = true, offered_to = null where id = r.id;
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
      delete from app.rides where stand_id = sid; delete from app.polls where stand_id = sid;
      update app.users set on_duty = false, blocked_until = null where role = 'driver' and stand_id = sid;
      delete from app.users u where role = 'passenger' and stand_id = sid and not exists (select 1 from app.rides where passenger_id = u.id);
    else return jsonb_build_object('error', 'Not possible now'); end if;
  end if;
  perform app.ping();
  if p_do = 'pos' then return jsonb_build_object('ok', true); end if;
  return jsonb_build_object('ok', true, 'state', public.ak_state(p_token));
end $$;

revoke all on all functions in schema app from public;
revoke all on function public.ak_join(text, text, text, text, text, int), public.ak_stands() from public, authenticated;
grant execute on function public.ak_join(text, text, text, text, text, int), public.ak_stands() to anon;
