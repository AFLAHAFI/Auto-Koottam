// Sends "new ride" to a driver's locked phone. The database calls it (app.notify in 3_people.sql).
// Secrets: PUSH_SECRET, VAPID_PUBLIC, VAPID_PRIVATE, VAPID_SUBJECT (mailto: or https: address).
// Deploy with JWT checking off; the x-push-secret header protects it.
import webpush from "npm:web-push@3.6.7";
const env = (k: string) => Deno.env.get(k) ?? "";
webpush.setVapidDetails(env("VAPID_SUBJECT"), env("VAPID_PUBLIC"), env("VAPID_PRIVATE"));

Deno.serve(async (req) => {
  if (!env("PUSH_SECRET") || req.headers.get("x-push-secret") !== env("PUSH_SECRET")) return new Response("no", { status: 401 });
  const { subs = [], to, fare, ride } = await req.json();
  const text = JSON.stringify({ to: String(to ?? "").slice(0, 60), fare, ride });
  const done = await Promise.allSettled(subs.slice(0, 5).map((s: unknown) => webpush.sendNotification(s as never, text, { TTL: 20, urgency: "high" })));
  return Response.json({ sent: done.filter((d) => d.status === "fulfilled").length, of: done.length });
});
