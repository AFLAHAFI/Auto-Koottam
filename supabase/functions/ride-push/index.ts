// Sends "new ride" to a driver's locked phone. The database calls it (app.notify in 3_people.sql).
// Deploy with JWT checking off. The caller must know the secret; only its SHA-256 is written here.
// The notification keys come from the private table app.setting with each call.
import webpush from "npm:web-push@3.6.7";
const HASH = "964c65732dc044bab387665c5ef26151f14066e6cc4261b6982a8aeb9320bbf2";
const sha = async (t: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, "0")).join("");

Deno.serve(async (req) => {
  if ((await sha(req.headers.get("x-push-secret") ?? "")) !== HASH) return new Response("no", { status: 401 });
  const { vapid, subs = [], to, fare, ride } = await req.json();
  const vapidDetails = { subject: "https://auto-koottam.vercel.app", publicKey: vapid.pub, privateKey: vapid.key };
  const text = JSON.stringify({ to: String(to ?? "").slice(0, 60), fare, ride });
  const done = await Promise.allSettled(subs.slice(0, 5).map((s: unknown) => webpush.sendNotification(s as never, text, { TTL: 20, urgency: "high", vapidDetails })));
  return Response.json({ sent: done.filter((d) => d.status === "fulfilled").length, of: done.length, status: done.map((d) => d.status === "fulfilled" ? 201 : (d.reason?.statusCode ?? String(d.reason).slice(0, 80))) });
});
