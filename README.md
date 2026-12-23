# Auto Koottam

A working demo of a driver-owned auto stand. Passenger, driver and committee use separate phones and see the same live data. Student prototype by Aflah, AKM HSS Kottoor. Invited testers only; it is not a public taxi service.

## Demo mode

**Try the demo, no code needed** on the first screen opens a demo. Add `?demo=1` to the address to open it directly. Sample drivers and passengers act by themselves, and the bar at the top switches between passenger, driver and committee. It runs only in that browser (`js/demo.js`): nothing is written to the database, and its QR is plain text that cannot take money.

## Several logins on one phone

Account > **Add another login** keeps up to 6 logins on one phone. Only the open login gets ride requests.

## Choices on each phone

Bigger letters, colours, reading rides aloud, the family number for SOS and recent places are kept only on that phone. The feedback form address is in `js/config.js`.

## How a ride works

1. Everyone joins with a name and a stand code. Each role has its own code.
2. The committee approves a new driver.
3. The driver switches duty ON and joins the end of the queue. The server decides the order.
4. A passenger books. The request goes to #1 for 20 seconds, then to the next driver.
5. The driver taps Accept, Arrived, Start, Reached, then Got cash or UPI QR.
6. Back at the stand, the driver switches ON again and joins the end.

Fare: Rs 30 up to 1.5 km, then Rs 15 per km. The server calculates it. The committee changes the numbers in Settings when the government fare changes.

## Field test

Committee > Results shows whether the idea is needed: 10 approved drivers, 50 finished rides, 6 of 10 passengers ride again. It also counts who would pay the monthly fee, who wanted an auto when none was free, and why rides were cancelled. Passengers scan the poster (Settings > Open the poster) and join without a code. See `SETUP-NEXT.md` for the database step.

## Stands

42 stands are listed: Malappuram towns and at least one place in every district. Each stand has its own queue, committee, fee vote and records. Railway and KSRTC stand places come from Wikipedia and OpenStreetMap. Town stands use the town centre and are marked "approximate". This is not a full list of Kerala stands.

"Camp college stand" has no place until a committee member stands there and presses **Set the stand here**. A committee can move any stand from Settings.

## UPI payment

The driver saves a UPI ID in Account. After the ride, **UPI - show QR** shows a QR with the driver's UPI ID and the exact fare on both phones. The passenger pays with any UPI app, straight to the driver. The app does not hold money and cannot see the bank, so the driver checks the UPI app and presses **Money received**.

## Languages

Malayalam and English. The button at the top right changes the language. Text is in `js/app.js` as `t("English", "Malayalam")`; server messages are in `js/lang.js`.

## Files

- `js/app.js`: all screens. `js/auto3d.js` and `assets/auto.bin`: the 3D auto. `js/lang.js`: languages. `js/config.js`: Supabase address and public key.
- `supabase/schema.sql`, then `supabase/2_stands.sql`: database tables and rules. Tables are private; the site can call only `ak_join`, `ak_stands`, `ak_state` and `ak_act`.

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

Use `passenger_code` or `committee_code` for the other roles. The codes on stand 1 open every stand.

## Limits

- Anyone with the driver code who knows a driver's name and auto number can sign in as that driver. Real use needs a phone check.
- Any passenger, driver or committee code works at every stand. Real use needs a separate code for each stand.
- Location comes from the driver's own phone, so it can be faked.
- Free Supabase projects pause after a period without use. Open the dashboard and restore it before a demo.
