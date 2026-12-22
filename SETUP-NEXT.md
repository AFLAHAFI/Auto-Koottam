# Switching on the next six features

Branch `next-features` is built on `demo-mode`. Without the database step below the site works as before and the new buttons stay hidden.

## 1. Database (needed for all six)

Run `supabase/3_people.sql` in the Supabase SQL editor. It runs as one transaction and only adds things, so the older site keeps working. This switches on: call button, driver PIN, a code for each stand, emergency fund record, WhatsApp number.

After that, in the app: Committee > Settings. Set the stand's own codes and its WhatsApp number there. Someone at the stand must agree to give the number and to read the messages.

## 2. Google login (free)

1. Google Cloud console > Google Auth Platform: make a project, fill in Branding and Audience, keep the scopes `openid`, email and profile.
2. Clients > Create > Web application. Authorized JavaScript origin: `https://auto-koottam.vercel.app`. Authorized redirect URI: copy the callback address shown on the Google provider page in Supabase.
3. Supabase > Authentication > Providers > Google: paste the client ID and secret there. Never put the secret in this repo.
4. Supabase > Authentication > URL Configuration: add `https://auto-koottam.vercel.app/?google=1` to the redirect URLs.
5. Set `GOOGLE_LOGIN = true` in `js/config.js`.

Google users are passengers only. A stand takes their bookings only after its committee switches that on in Settings.

## 3. Notification on a locked phone (free)

1. Make a key pair: `npx web-push generate-vapid-keys`.
2. Supabase > Edge Functions > Secrets: `PUSH_SECRET` (a long random text), `VAPID_PUBLIC`, `VAPID_PRIVATE`, `VAPID_SUBJECT` (`https://auto-koottam.vercel.app`).
3. Deploy `supabase/functions/ride-push` with JWT checking off.
4. Switch on the `pg_net` extension, then in the SQL editor add two rows to `app.setting`: `push_url` (the function's address) and `push_secret` (the same random text).
5. Put the public key in `VAPID_PUBLIC` in `js/config.js`.

On an iPhone it works only after the app is put on the home screen.

## Tested, and not tested

Tested on a local copy of the database: full rides with the old and the new site, all rules for numbers, PINs, codes and the fund, the Google step with a stand-in for Google, the database side of notifications.

Not tested: a real Google login, a real notification on a real phone, how the new screens look.
