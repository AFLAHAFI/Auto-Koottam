# Switching on the field test

Steps 1 and 3 were run on the live project on 24 December 2026. On a new project, the new buttons stay hidden until step 1 is run.

## 1. Database (needed for all)

Run `supabase/3_people.sql` in the Supabase SQL editor. It runs as one transaction and only adds things. This switches on: poster QR, results page, the two questions, cancel reasons, landmark, fare table, delete my details, call button, driver PIN, a code for each stand, emergency fund record, WhatsApp number.

After that, in the app: Committee > Settings. Delete the practice rides, set the stand's own codes, print the poster.

## 2. Google login (free)

1. Google Cloud console > Google Auth Platform: make a project, fill in Branding and Audience, keep the scopes `openid`, email and profile.
2. Clients > Create > Web application. Authorized JavaScript origin: `https://auto-koottam.vercel.app`. Authorized redirect URI: copy the callback address shown on the Google provider page in Supabase.
3. Supabase > Authentication > Providers > Google: paste the client ID and secret there. Never put the secret in this repo.
4. Supabase > Authentication > URL Configuration: add `https://auto-koottam.vercel.app/?google=1` to the redirect URLs.
5. Set `GOOGLE_LOGIN = true` in `js/config.js`.

Google users are passengers only. A stand takes their bookings only after its committee switches that on in Settings.

## 3. Notification on a locked phone (free)

1. Deploy `supabase/functions/ride-push` with JWT checking off. It holds only the SHA-256 of the secret.
2. Switch on the `pg_net` extension.
3. Add three rows to `app.setting`: `push_url` (the function's address), `push_secret`, and `vapid` as JSON `{"pub": "...", "key": "..."}`. Never write these in this repo. The public key is also `VAPID_PUBLIC` in `js/config.js`.

On an iPhone it works only after the app is put on the home screen.

## Tested, and not tested

Tested on a local copy of the database: full rides with the old and the new site, all rules for numbers, PINs, codes and the fund, the Google step with a stand-in for Google, the database side of notifications.

Not tested: a real Google login, a real notification on a real phone, slow internet on the road.
