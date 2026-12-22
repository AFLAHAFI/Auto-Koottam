// Demo mode: everything happens inside this browser. It never talks to the database.
// Sample drivers and passengers act by themselves, so one person can try all three roles.
// demo.rpc() answers in the same shape as ak_state and ak_act in supabase/2_stands.sql.
import { STAND, PLACES, fareFor } from "./data.js";
import { route, haversineKm } from "./geo.js";

const LIVE = ["coming", "arrived", "trip", "reached"];
const STEP = { coming: ["arrived", 8000], arrived: ["trip", 3500], trip: ["reached", 13000] }; // sample driver: next stage and wait
const OFFER_MS = 20000, SAMPLE_ANSWER_MS = 3000;

export function createDemo(getStands) {
  let seq = 1, role = "passenger", nextGuest = 0;
  const t0 = Date.now(), HOUR = 3600e3;
  // KL-00 is not a real RTO code, so these can never be somebody's auto.
  const sample = (id, name, sticker, stars, extra = {}) => ({ id, name, auto: "KL00D" + id.slice(1), sticker, stars, status: "active", on: true, at: t0 + +id.slice(1), sample: true, ...extra });
  const drivers = [sample("s1", "Raju", "Raju", 4.8), sample("s2", "Biju", "Minnal", 4.6), sample("s3", "Shafi", "", 4.9, { on: false }), sample("s4", "Suresh", "", null, { on: false, status: "pending" }),
    { id: "you", name: "Demo driver", auto: "KL00D9", sticker: "", stars: null, status: "active", on: false, at: 0, upi: null, gps: false }];
  const stand = { id: 1, name: STAND.label, ml: null, ready: true, approx: false, lat: STAND.lat, lng: STAND.lng, geofence: false, radius: 300, fee: 199, secs: OFFER_MS / 1000 };
  const setStand = (id) => { const s = getStands().find((x) => x.id === id); if (s) Object.assign(stand, { id: s.id, name: s.name, ml: s.ml, lat: s.lat, lng: s.lng, approx: s.approx, ready: true }); };
  setStand(1);
  const you = drivers[4], rides = [], reports = [];
  let poll = null, votes = {};
  const fund = [{ id: 1, amount: 5970, note: "Monthly fees left over (sample)", by: "Demo committee", at: t0 - 72 * HOUR }, { id: 2, amount: -1500, note: "Tyre help for a driver (sample)", by: "Demo committee", at: t0 - 24 * HOUR }];
  const past = (guest, d, to, km, ago, rating) => rides.push({ id: seq++, guest, driver: d, stage: "paid", pick: { label: "Near the stand" }, dest: { label: to }, km, fare: fareFor(km), payBy: "Cash", rating, created: t0 - ago, paidAt: t0 - ago, closed: true, skipped: [] });
  past("Anu", "s1", "Perinthalmanna Town", 2.4, 2 * HOUR, 5); past("Fathima", "s2", "Angadipuram Town", 1.9, HOUR, 4);
  reports.push({ id: 1, kind: "report", txt: "Refusal or overcharge, ride to Angadipuram Town", driver: "s2", passenger: "Fathima", result: null });

  const drv = (id) => drivers.find((d) => d.id === id);
  const busy = (id) => rides.some((r) => r.driver === id && LIVE.includes(r.stage));
  const queue = () => drivers.filter((d) => d.status === "active" && d.on && !d.blocked && !busy(d.id)).sort((a, b) => a.at - b.at);
  const mine = () => rides.filter((r) => r.guest === "you" && !r.closed && r.stage !== "cancelled").pop();
  const job = () => rides.find((r) => r.driver === "you" && LIVE.includes(r.stage)) || rides.find((r) => r.offered === "you" && r.stage === "offer");
  const go = (r, stage) => { r.stage = stage; r.since = Date.now(); };

  function offer(r) {
    const d = queue().find((x) => !r.skipped.includes(x.id) && !rides.some((o) => o !== r && o.stage === "offer" && o.offered === x.id));
    go(r, "offer"); r.offered = d?.id || null; r.until = d ? Date.now() + OFFER_MS : null;
    if (!d && !queue().some((x) => !r.skipped.includes(x.id))) r.stage = "none";
  }
  function accept(r) { r.driver = r.offered; r.offered = null; r.accepted = Date.now(); go(r, "coming"); }
  function finish(r, by) { r.payBy = by; r.paidAt = Date.now(); go(r, "paid"); const d = drv(r.driver); d.on = false; d.back = Date.now() + 6000; if (r.guest !== "you") r.closed = true; }
  function add(guest, pick, dest, km, pathPick, pathTrip) {
    const r = { id: seq++, guest, pick, dest, km, fare: fareFor(km), pathPick, pathTrip, from: { name: stand.name, ml: stand.ml, lat: stand.lat, lng: stand.lng }, standId: stand.id, skipped: [], created: Date.now() };
    rides.push(r); offer(r); return r;
  }
  // A sample passenger near the stand, going to a real place 1 to 12 km away.
  function guest() {
    const far = (p) => haversineKm(stand, p), all = [...PLACES, ...getStands().filter((s) => s.ready).map((s) => ({ n: s.name, lat: s.lat, lng: s.lng }))].filter((p) => far(p) > 1).sort((a, b) => far(a) - far(b));
    const l = all.filter((p) => far(p) < 12), to = (l.length ? l : all.slice(0, 2))[seq % (l.length || 2)], pick = { lat: stand.lat + 0.002, lng: stand.lng + 0.002, label: "Near the stand" };
    const line = (a, b) => [[a.lat, a.lng], [b.lat, b.lng]];
    const r = add(["Anu", "Fathima", "Joseph", "Meera"][seq % 4], pick, { lat: to.lat, lng: to.lng, label: to.n }, Math.round(far(to) * 13) / 10, line(stand, pick), line(pick, to));
    route(stand, pick).then((x) => { r.pathPick = x.path; }); route(pick, to).then((x) => { r.pathTrip = x.path; });
  }

  function step() {
    const now = Date.now();
    for (const d of drivers) if (d.sample && d.back && now > d.back) { d.back = 0; if (!d.blocked) { d.on = true; d.at = now; } }
    for (const r of rides) {
      const ago = now - r.since, d = drv(r.driver);
      if (r.stage === "offer") {
        if (!r.offered) offer(r);
        else if (now > r.until) { r.skipped.push(r.offered); offer(r); }
        else if (drv(r.offered).sample && ago > SAMPLE_ANSWER_MS) accept(r);
      } else if (d?.sample && STEP[r.stage] && ago > STEP[r.stage][1]) { if (r.stage === "arrived") r.started = now; go(r, STEP[r.stage][0]); }
      else if (r.stage === "reached") {
        if (d.sample && r.guest !== "you") { if (ago > 3000) finish(r, "Cash"); }
        else if (d.sample) { if (!r.payBy && ago > 1500) r.payBy = "UPI"; else if (r.claimed && now - r.claimed > 2500) finish(r, "UPI"); }
        else if (r.guest !== "you" && r.payBy === "UPI" && !r.claimed && now - r.asked > 4000) r.claimed = now;
      }
    }
    if (you.on && !job() && !rides.some((r) => r.stage === "offer")) { nextGuest ||= now + 3500; if (now > nextGuest) { nextGuest = 0; guest(); } } else nextGuest = 0;
  }

  const guestName = (r) => (r.guest === "you" ? "Demo passenger" : r.guest);
  function state() {
    step();
    const q = queue(), n = q.length, me = role === "driver" ? you : { name: role === "passenger" ? "Demo passenger" : "Demo committee", status: "active" };
    const qs = q.map((d) => ({ id: d.id, name: d.name, auto: d.auto, away: false }));
    const out = { now: Date.now(), demo: true, stand: { ...stand }, free: n, frees: Object.fromEntries([stand, ...getStands()].map((s) => [s.id, n])),
      me: { id: role === "driver" ? "you" : role, role, name: me.name, auto: me.auto, sticker: me.sticker, status: me.status, upi: me.upi || null, on: !!me.on, gps: !!me.gps, blocked: !!me.blocked } };
    const r = role === "passenger" ? mine() : role === "driver" ? job() : null;
    if (role !== "passenger") {
      out.x = { fund: { total: fund.reduce((a, y) => a + y.amount, 0), list: [...fund].reverse() } };
      out.queue = qs;
      if (poll) out.poll = { ...poll, yes: Object.values(votes).filter(Boolean).length, no: Object.values(votes).filter((x) => !x).length, voted: "you" in votes };
    }
    if (role === "driver") { const l = rides.filter((x) => x.driver === "you" && x.stage === "paid"); out.earn = l.reduce((a, x) => a + x.fare, 0); out.trips = l.length; }
    if (role === "committee") {
      out.drivers = drivers.filter((d) => d.status !== "rejected").map((d) => ({ id: d.id, name: d.name, auto: d.auto, status: d.status, on: d.on, blocked: !!d.blocked }));
      out.reports = reports.map((x) => ({ ...x, driver: drv(x.driver)?.name, pos: null })).reverse();
      out.rides = [...rides].reverse().slice(0, 20).map((x) => ({ id: x.id, stage: x.stage, fare: x.fare, km: x.km, to: x.dest.label, rating: x.rating, passenger: guestName(x), driver: drv(x.driver || x.offered)?.name }));
      out.done = rides.filter((x) => x.stage === "paid").length;
    } else out.history = rides.filter((x) => (role === "driver" ? x.driver === "you" : x.guest === "you") && ["paid", "cancelled"].includes(x.stage)).reverse()
      .map((x) => ({ id: x.id, stage: x.stage, fare: x.fare, km: x.km, rating: x.rating, payBy: x.payBy, from: x.pick.label, to: x.dest.label, at: x.created, who: role === "driver" ? guestName(x) : drv(x.driver)?.name, auto: role === "driver" ? null : drv(x.driver)?.auto }));
    if (r) {
      const d = drv(r.driver || r.offered), pos = q.findIndex((x) => x.id === d?.id) + 1;
      out.ride = { id: r.id, stage: r.stage, pick: r.pick, dest: r.dest, km: r.km, fare: r.fare, pathPick: r.pathPick, pathTrip: r.pathTrip, pos: r.pos || null, until: r.until, accepted: r.accepted, started: r.started, payBy: r.payBy, claimed: !!r.claimed, standId: r.standId, rating: r.rating,
        upi: r.stage === "reached" && r.payBy === "UPI" ? d.upi || "demo, not a real UPI ID" : null, from: r.from, passenger: guestName(r), reported: reports.some((x) => x.ride === r.id && x.kind === "report"),
        driver: d ? { id: d.id, name: d.name, auto: d.auto, sticker: d.sticker, gps: d.gps, stars: d.stars, pos: pos || null } : null };
    }
    return JSON.parse(JSON.stringify(out));
  }

  const no = (error = "Not possible now") => ({ error });
  function act(what, p) {
    step();
    const r = role === "passenger" ? mine() : role === "driver" ? job() : null;
    if (what === "mystand") { if (role === "driver" && (you.on || busy("you"))) return no("Switch duty OFF before you change the stand"); setStand(p.id); return null; }
    if (role === "passenger") {
      if (what === "book") {
        if (r && !["none", "paid"].includes(r.stage)) return no("You already have a ride");
        if (r) r.closed = true;
        setStand(p.stand); add("you", p.pick, p.dest, Math.round(p.km * 10) / 10, p.pathPick, p.pathTrip);
      } else if (!r) return no("No ride");
      else if (what === "cancel" && ["offer", "none", "coming", "arrived"].includes(r.stage)) { r.stage = "cancelled"; r.closed = true; }
      else if (what === "claim" && r.payBy === "UPI") r.claimed = Date.now();
      else if (what === "rate" && r.stage === "paid") r.rating = p.n;
      else if (what === "close" && ["paid", "none"].includes(r.stage)) r.closed = true;
      else if (["sos", "report"].includes(what) && r.driver) reports.push({ id: reports.length + 1, ride: r.id, kind: what, driver: r.driver, passenger: guestName(r), result: null, txt: (what === "sos" ? "SOS on the way to " : "Refusal or overcharge, ride to ") + r.dest.label });
      else return no();
      return null;
    }
    if (role === "driver") {
      if (what === "duty") {
        if (busy("you")) return no("Finish the ride first"); if (you.blocked) return no("Blocked by the committee");
        if (p.on && !you.on) you.at = Date.now();
        you.on = p.on; if (!p.on && r) { r.skipped.push("you"); offer(r); }
      } else if (what === "upi") you.upi = p.id || null; // stays in this browser, see payCode in app.js
      else if (what === "gps") you.gps = p.on;
      else if (what === "vote") { if (poll?.status !== "open") return no("Vote is closed"); votes = { you: p.yes, s1: p.yes, s2: p.yes, s3: !p.yes }; poll.status = p.yes ? "passed" : "failed"; if (p.yes) stand.fee = poll.fee; }
      else if (!r) return no(["accept", "skip"].includes(what) ? "This request has gone to the next driver" : "No ride");
      else if (what === "accept" && r.stage === "offer") accept(r);
      else if (what === "skip" && r.stage === "offer") { r.skipped.push("you"); offer(r); }
      else if (what === "giveup" && ["coming", "arrived"].includes(r.stage)) { r.driver = null; r.pos = null; r.skipped.push("you"); you.at = Date.now(); offer(r); }
      else if (what === "pos" && LIVE.includes(r.stage)) r.pos = { lat: p.lat, lng: p.lng };
      else if (what === "arrived" && r.stage === "coming") go(r, "arrived");
      else if (what === "start" && r.stage === "arrived") { r.started = Date.now(); go(r, "trip"); }
      else if (what === "reached" && r.stage === "trip") go(r, "reached");
      else if (what === "payqr" && r.stage === "reached") { r.payBy = p.on ? "UPI" : null; r.claimed = 0; r.asked = Date.now(); }
      else if (what === "paid" && r.stage === "reached") finish(r, p.by);
      else return no();
      return null;
    }
    const d = drv(p.user), x = reports.find((y) => y.id === +p.id);
    if (what === "fund") {
      if (!p.amount) return no("Write an amount up to 500000"); if ((p.note || "").trim().length < 3) return no("Write what it was for");
      if (p.amount < 0 && fund.reduce((a, y) => a + y.amount, 0) + p.amount < 0) return no("The fund does not have that much");
      fund.push({ id: fund.length + 1, amount: p.amount, note: p.note.trim(), by: "Demo committee", at: Date.now() }); return null;
    }
    if (what === "approve" && d) d.status = "active", d.back = d.sample ? Date.now() + 3000 : 0;
    else if (what === "reject" && d) d.status = "rejected";
    else if (what === "remove" && d) { if (busy(d.id)) return no("This driver is on a ride. Try after it ends."); d.status = "rejected"; d.on = false; }
    else if (what === "unblock" && d) { d.blocked = false; d.back = d.sample ? Date.now() + 3000 : 0; }
    else if (["warn", "block"].includes(what) && x) { x.result = what; const w = drv(x.driver); if (what === "block" && w) { w.blocked = true; w.on = false; } }
    else if (what === "geofence") stand.geofence = p.on;
    else if (what === "stand") Object.assign(stand, { lat: p.lat, lng: p.lng, name: p.name || stand.name, approx: false });
    else if (what === "poll") { if (!(p.fee >= 0 && p.fee <= 2000)) return no("Fee must be 0 to 2000"); poll = { id: Date.now(), fee: p.fee, status: "open" }; votes = {}; }
    else if (what === "clear") { rides.length = 0; reports.length = 0; poll = null; }
    else return no();
    return null;
  }
  return {
    role: () => role,
    setRole(r) { role = r; },
    async rpc(name, a) {
      if (name === "ak_state") return { data: state() };
      const bad = act(a.p_do, a.p || {});
      return { data: bad || { ok: true, state: state() } };
    },
  };
}
