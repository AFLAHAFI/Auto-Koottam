# Auto Koottam

A working demo of a driver-owned auto stand. Passenger, driver and committee use separate phones and see the same live data. Student prototype by Aflah, AKM HSS Kottoor. Invited testers only; it is not a public taxi service.

## How a ride works

1. Everyone joins with a name and a stand code. Each role has its own code.
2. The committee approves a new driver.
3. The driver switches duty ON and joins the end of the queue. The server decides the order.
4. A passenger books. The request goes to #1 for 20 seconds, then to the next driver.
5. The driver taps Accept, Arrived, Start, Reached, then Got cash or Got UPI. The app only records the payment.
6. Back at the stand, the driver switches ON again and joins the end.

Fare: Rs 30 up to 1.5 km, then Rs 15 per km. The server calculates it.

## Files

- `js/app.js`: all screens. `js/config.js`: Supabase address and public key.
- `supabase/schema.sql`: database tables and rules. Tables are private; the site can call only `ak_join`, `ak_state` and `ak_act`.

## Map

Kerala only. Data: OpenStreetMap. Drawing: MapLibre with OpenFreeMap tiles. Search: Photon, with a built-in town list from GeoNames (CC BY 4.0) as backup. Routes: OSRM public server. All are open source and need no key. The public servers are for light use, so a real launch needs its own servers.

## Host on Vercel

Import this repo, choose the preset **Other**, leave the build command empty, and deploy.

Open `/check` before a demo. It tests the database, live updates, map, route and search.

## Change a stand code

Run this in the Supabase SQL editor. Codes are stored only as hashes. Do not write them in this repo.

```sql
update app.stand set driver_code = extensions.crypt('NEW-CODE', extensions.gen_salt('bf', 8)) where id = 1;
```

Use `passenger_code` or `committee_code` for the other roles.

## Limits

- Anyone with the driver code who knows a driver's name and auto number can sign in as that driver. Real use needs a phone check.
- Location comes from the driver's own phone, so it can be faked.
- Free Supabase projects pause after a period without use. Open the dashboard and restore it before a demo.
