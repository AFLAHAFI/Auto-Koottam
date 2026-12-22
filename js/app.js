import { APP, STAND, DEFAULT_PICKUP, PLACES, fareFor } from "./data.js";
import { route, search, townSearch, along, gmapsLink, haversineKm } from "./geo.js";
import { createMap } from "./map.js";
import { SUPABASE_URL, SUPABASE_KEY } from "./config.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rupee = (n) => "₹" + Math.round(n).toLocaleString("en-IN");
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });

/* ---------- session: add ?u=2 to the address to join twice on one device ---------- */
const KEY = "auto-koottam-live" + (new URLSearchParams(location.search).get("u") || "");
let token = null;
try { token = localStorage.getItem(KEY); } catch (e) { /* storage blocked */ }
function setToken(t) { token = t; try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY); } catch (e) { /* ignore */ } }

/* ---------- small helpers ---------- */
let modalOk = null;
function modal(title, html, ok) {
  $("mTitle").textContent = title; $("mBody").innerHTML = html;
  modalOk = ok || null; $("mNo").hidden = !ok; $("mOk").textContent = ok ? "Yes" : "OK";
  $("modal").hidden = false; $("mOk").focus();
}
$("mOk").onclick = () => { $("modal").hidden = true; const f = modalOk; modalOk = null; f && f(); };
$("mNo").onclick = () => { $("modal").hidden = true; modalOk = null; };
let toastT;
function toast(m) { const t = $("toast"); t.textContent = m; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 3000); }

let ac = null;
addEventListener("pointerdown", () => { try { ac = ac || new AudioContext(); if (ac.state === "suspended") ac.resume(); } catch (e) { ac = null; } }, { passive: true });
function beep(freqs, type, vol = 0.22) {
  if (!ac) return;
  freqs.forEach((f, i) => {
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * 0.3;
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 0.27);
  });
}
const getPos = () => new Promise((ok, no) => navigator.geolocation
  ? navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), no, { enableHighAccuracy: true, timeout: 10000 })
  : no(new Error("no location")));

/* ---------- server ---------- */
let S = null, skew = 0, loading = false, again = false, fails = 0;
const now = () => Date.now() + skew;
function net(cls, txt) { $("net").className = "net " + cls; $("net").textContent = txt; }

async function refresh() {
  if (!token) return;
  if (loading) { again = true; return; }
  loading = true;
  const asked = token;
  const { data, error } = await db.rpc("ak_state", { p_token: token });
  loading = false;
  if (asked !== token) return;
  if (error || !data) { if (++fails > 1) net("bad", "Offline"); }
  else if (data.error) { setToken(null); S = null; showJoin("You were signed out. Join again."); }
  else {
    fails = 0; net("ok", "● Live"); skew = data.now - Date.now();
    const prev = S; S = data; render(prev);
  }
  if (again) { again = false; refresh(); }
}
let busy = false;
async function act(what, p = {}, quiet) {
  if (busy && !quiet) return false;
  if (!quiet) busy = true;
  const { data, error } = await db.rpc("ak_act", { p_token: token, p_do: what, p });
  if (!quiet) busy = false;
  const msg = error ? "No connection. Try again." : data?.error;
  if (msg && !quiet) toast(msg === "signed_out" ? "Join again" : msg);
  if (!quiet) await refresh();
  return !msg;
}
// The server sends an empty "changed" message; polling covers missed messages.
let ch = null, pingT = 0;
function listen() {
  if (ch) return;
  ch = db.channel("stand").on("broadcast", { event: "changed" }, () => { clearTimeout(pingT); pingT = setTimeout(refresh, 80); }).subscribe();
}
setInterval(() => { if (token && !document.hidden) refresh(); }, 3000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { refresh(); wake(); } });

/* ---------- join ---------- */
let role = "passenger", make3D = null, hero = null, ride3D = null;
const load3D = () => (make3D ||= import("./auto3d.js").then((m) => m.createAuto3D).catch(() => null));
function setRole(r) {
  role = r;
  document.querySelectorAll("[data-role]").forEach((b) => b.setAttribute("aria-checked", b.dataset.role === r));
  $("drvOnly").hidden = r !== "driver"; $("jAuto").required = r === "driver";
}
document.querySelectorAll("[data-role]").forEach((b) => (b.onclick = () => setRole(b.dataset.role)));
if (["passenger", "driver", "committee"].includes(location.hash.slice(1))) setRole(location.hash.slice(1));
async function showJoin(msg = "") {
  $("app").hidden = true; $("join").hidden = false; document.body.classList.remove("in"); $("hdName").textContent = "Auto Koottam"; $("hdStand").textContent = "Student prototype · testers only"; $("jErr").textContent = msg; net("", "");
  if (!hero) { const f = await load3D(); try { hero = f && f($("heroCanvas"), { sticker: "Raju", plate: "KL-53", angle: -0.1, fov: 34 }); } catch (e) { hero = null; } }
}
$("joinForm").onsubmit = async (e) => {
  e.preventDefault();
  $("jGo").disabled = true; $("jErr").textContent = "";
  const { data, error } = await db.rpc("ak_join", { p_role: role, p_name: $("jName").value, p_code: $("jCode").value, p_auto: $("jAuto").value, p_sticker: $("jStick").value });
  $("jGo").disabled = false;
  if (error || data?.error) { $("jErr").textContent = data?.error || "No connection. Try again."; return; }
  $("jCode").value = ""; setToken(data.token); start();
};
const leave = () => modal("Leave the stand?", "<p>You can join again with your name and code.</p>", async () => { await act("leave", {}, true); setToken(null); location.reload(); });

/* ---------- main screen ---------- */
let map = null, sheetKey = "";
function start() { net("", "Connecting…"); listen(); refresh(); }
const P = { pick: { ...DEFAULT_PICKUP }, moved: false, drop: null, plan: null, planId: 0, tap: "drop", booking: false };

function render(prev) {
  const first = $("app").hidden, me = S.me;
  if (first) {
    $("join").hidden = true; $("app").hidden = false; document.body.classList.add("in"); $("app").dataset.role = me.role;
    $("mapwrap").hidden = me.role === "committee"; $("pTools").hidden = me.role !== "passenger";
    if (me.role !== "committee" && !map) {
      map = createMap($("map"), { onTap: me.role === "passenger" ? onTap : undefined });
      map?.invalidate(); map?.fit([S.stand], "stand");
    }
  }
  $("hdName").textContent = me.role === "driver" ? `${me.name} · ${me.auto}` : me.name;
  $("hdStand").textContent = S.stand.name;
  map?.setStand(S.stand);
  if (me.role === "driver" && S.ride?.stage === "offer" && prev?.ride?.id !== S.ride.id) tab = "home";
  if (me.role === "committee" && prev && openSos(S) > openSos(prev)) tab = "home";
  show();
  sounds(prev);
}
const openSos = (s) => s.reports.filter((r) => r.kind === "sos" && !r.result).length;
let tab = "home";
const ICON = {
  home: "M12 3 3 10.5V21h6v-6h6v6h6V10.5z", trips: "M6 2h12v20l-3-2-3 2-3-2-3 2zm3 5v2h6V7zm0 4v2h6v-2z", me: "M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0 2c-5 0-9 2.5-9 6v2h18v-2c0-3.5-4-6-9-6Z",
  queue: "M4 5h16v3H4zm0 5.5h16v3H4zM4 16h16v3H4z", flag: "M5 2h2v2h12l-3 5 3 5H7v8H5z", gear: "M19.4 13a7.6 7.6 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-1.7-1L15 3.5h-4L10.6 6a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.6 7.6 0 0 0 1.7-1l2.4 1 2-3.4zM13 15a3 3 0 1 1 0-6 3 3 0 0 1 0 6Z",
};
const TABS = {
  passenger: [["home", "Ride", "home"], ["trips", "Trips", "trips"], ["me", "Account", "me"]],
  driver: [["home", "Duty", "home"], ["queue", "Queue", "queue"], ["trips", "Earnings", "trips"], ["me", "Account", "me"]],
  committee: [["home", "Live", "home"], ["drivers", "Drivers", "me"], ["reports", "Reports", "flag"], ["me", "Settings", "gear"]],
};
function show() {
  const role = S.me.role, n = role === "committee" ? { drivers: S.drivers.filter((d) => d.status === "pending").length, reports: S.reports.filter((r) => r.kind === "report" && !r.result).length } : role === "driver" ? { me: S.poll?.status === "open" && !S.poll.voted ? 1 : 0 } : {};
  $("app").dataset.tab = tab;
  const h = TABS[role].map(([k, t, ic]) => `<button data-tab="${k}" ${k === tab ? 'aria-current="page"' : ""}><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="${ICON[ic]}"/></svg>${t}${n[k] ? `<em>${n[k]}</em>` : ""}</button>`).join("");
  if ($("tabs").dataset.h !== h) { $("tabs").innerHTML = h; $("tabs").dataset.h = h; }
  ({ passenger: renderPassenger, driver: renderDriver, committee: renderCommittee })[role]();
}
$("tabs").onclick = (e) => { const b = e.target.closest("[data-tab]"); if (!b || b.dataset.tab === tab) return; tab = b.dataset.tab; show(); $("sheet").scrollTop = 0; };

const when = (t) => new Date(+t).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const tripsHtml = () => `<h2 class="ttl">${S.me.role === "driver" ? "Earnings · വരുമാനം" : "Your trips · യാത്രകൾ"}</h2>
  ${S.me.role === "driver" ? `<div class="block row"><div class="grow"><span class="lbl">Today</span><div class="earn">${rupee(S.earn)}</div></div><span class="pill g">${S.trips} ride${S.trips === 1 ? "" : "s"}</span></div>` : ""}
  ${S.history.map((r) => `<div class="block tripc"><div class="row"><b class="grow">${esc(r.to)}</b><b>${r.stage === "paid" ? rupee(r.fare) : ""}</b></div>
    <span class="small">From ${esc(r.from)} · ${(+r.km).toFixed(1)} km</span><span class="small">${when(r.at)}${r.who ? " · " + esc(r.who) : ""}${r.auto ? " · " + esc(r.auto) : ""}</span>
    <div class="row" style="margin-top:6px">${r.stage === "paid" ? `<span class="pill g">Paid by ${esc(r.payBy)}</span>${r.rating ? `<span class="pill">${r.rating} ★</span>` : ""}` : `<span class="pill r">Cancelled</span>`}</div></div>`).join("") || `<div class="block empty"><p class="status">No trips yet</p><p class="small">Finished rides show here.</p></div>`}`;
const accountHtml = () => `<div class="block driver-row"><div class="av">${esc(S.me.name[0])}</div><div class="grow"><b class="h">${esc(S.me.name)}</b><span class="small">${{ passenger: "Passenger", driver: "Driver · " + esc(S.me.auto), committee: "Stand committee" }[S.me.role]}</span></div></div>`;
const footHtml = `<div class="block"><b>About this app</b><p class="small">Student prototype by Aflah, AKM HSS Kottoor. Invited testers only. We store your name and the places you pick. The committee can delete them.</p><p class="small">Map: OpenStreetMap, OpenFreeMap, MapLibre. Routes: OSRM. Search: Photon. Towns: GeoNames.</p></div><button class="btn gb wide" data-a="leave">Leave the stand</button>`;

// Redraw only when something changed, so buttons and typing are never lost.
function draw(html) { if (html === sheetKey) return false; sheetKey = html; $("sheet").innerHTML = html; return true; }
function sounds(prev) {
  if (!prev) return;
  const a = prev.ride, b = S.ride;
  if (S.me.role === "driver" && b?.stage === "offer" && a?.id !== b.id) { beep([880, 1320, 880, 1320], "sine"); navigator.vibrate?.([200, 100, 200]); }
  if (S.me.role === "passenger" && b?.stage === "arrived" && a?.stage === "coming") { beep([440, 440], "square"); map?.bounceMover(); ride3D?.bounce(); }
  if (S.me.role === "committee") {
    if (openSos(S) > openSos(prev)) beep([990, 660, 990, 660], "square");
  }
}
const stepBar = (st) => { const n = ["offer", "coming", "arrived", "trip", "reached", "paid"].indexOf(st); return `<div class="steps" aria-hidden="true">${[0, 1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? "on" : ""}"></i>`).join("")}</div>`; };

/* ---------- passenger ---------- */
const searchHtml = () => `
  <div class="block" id="pSearch">
    <label for="dest" class="lbl">Where to? · എവിടേക്ക്?</label>
    <div class="search"><input id="dest" autocomplete="off" placeholder="Search a place">
      <button class="btn kb mic" data-a="voice" id="voice" aria-label="Speak in Malayalam"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-2.1A7 7 0 0 0 19 12h-2Z"/></svg></button></div>
    <ul id="results" class="results" hidden></ul>
    <div class="chips">${PLACES.map((p) => `<button class="chip" data-place="${p.id}">${esc(p.n)}</button>`).join("")}</div>
    <p class="small" id="voiceMsg"></p><p class="small">Pickup: <b id="pickLbl"></b></p>
  </div><div id="pFare" class="block" hidden></div>`;

function renderPassenger() {
  const r = S.ride;
  if (tab !== "home") { if (draw(tab === "trips" ? tripsHtml() : `<h2 class="ttl">Account · അക്കൗണ്ട്</h2>${accountHtml()}${footHtml}`)) { ride3D?.dispose(); ride3D = null; } return; }
  $("pTools").hidden = !!r; map?.setQueue(S.free);
  if (!r) {
    // Pickup starts beside the stand, wherever the committee has put it.
    if (!P.moved && haversineKm(S.stand, STAND) > 0.05) P.pick = { lat: S.stand.lat + 0.002, lng: S.stand.lng + 0.002, label: "Near the stand" };
    if (draw(searchHtml())) { ride3D?.dispose(); ride3D = null; map?.setRoutes(null, null); map?.setMover(null); $("dest").value = P.drop?.label || ""; plan(); }
    renderFare(); return;
  }
  const d = r.driver, nm = d ? esc(d.name) : "";
  const msg = {
    offer: d ? `Request sent to #${d.pos || 1} in the queue: ${nm}…` : "All drivers are looking at other requests. Please wait…",
    none: S.free ? "Every free driver skipped this ride. Try again." : "No auto is on duty now. Try again in a minute.",
    coming: `${nm} accepted and is coming`, arrived: `${nm} is here. Beep beep!`, trip: `On the way to ${esc(r.dest.label)}`,
    reached: `Reached. Pay ${nm} ${rupee(r.fare)} directly`, paid: `Ride complete. ${rupee(r.fare)} by ${esc(r.payBy)}`,
  }[r.stage];
  const taken = d && !["offer", "none"].includes(r.stage);
  const top = `${taken ? `<div class="ride3d"><canvas id="rideCanvas" aria-label="3D view of your auto"></canvas><span class="hint">Drag to turn</span></div>` : ""}`;
  // The 3D view stays; only the text part is redrawn.
  if (draw(`<div class="block" data-r="${r.id}${taken ? "t" : ""}">${top}<div id="info"></div></div>`)) { ride3D?.dispose(); ride3D = null; if (taken) init3D(d); }
  const html = `${stepBar(r.stage)}<p class="status">${msg}</p>
    ${taken ? `<div class="driver-row"><div class="av">${esc(d.name[0])}</div><div class="grow"><b>${nm}</b><span class="small">${d.stars ? d.stars + " ★" : "New driver"}${d.sticker ? ` · “${esc(d.sticker)}”` : ""}</span></div><span class="plate">${esc(d.auto)}</span></div>` : ""}
    <div class="fare-mini"><span>${rupee(r.fare)}</span><span class="small">${(+r.km).toFixed(1)} km · meter fare, no commission</span></div>
    ${r.stage === "paid" ? `<p class="lbl">Rate your ride</p><div class="stars">${[1, 2, 3, 4, 5].map((n) => `<button class="star${r.rating >= n ? " on" : ""}" data-star="${n}" aria-label="${n} stars">★</button>`).join("")}</div>
      <button class="btn gb wide" data-a="report" ${r.reported ? "disabled" : ""}>${r.reported ? "Sent to the committee" : "Report refusal or overcharge"}</button>` : ""}
    ${["paid", "none"].includes(r.stage) ? `<button class="btn yb wide big" data-a="close">${r.stage === "paid" ? "Book another ride" : "Try again"}</button>` : ""}
    <div class="row">${["coming", "arrived", "trip"].includes(r.stage) ? `<button class="btn sos grow" data-a="sos">SOS</button><button class="btn gb grow" data-a="share">Share trip</button>` : ""}
    ${["offer", "coming", "arrived"].includes(r.stage) ? `<button class="btn gb grow" data-a="cancel">Cancel</button>` : ""}</div>`;
  if ($("info").dataset.h !== html) { $("info").innerHTML = html; $("info").dataset.h = html; }
  ride3D?.drive(["coming", "trip"].includes(r.stage));
  showRide(r);
}
async function init3D(d) {
  const f = await load3D(), c = $("rideCanvas"); if (!f || !c || ride3D) return;
  try { ride3D = f(c, { sticker: d.sticker || d.name, plate: d.auto, fov: 30, angle: -0.2 }); ride3D.drive(["coming", "trip"].includes(S.ride?.stage)); } catch (e) { ride3D = null; }
}
function showRide(r) {
  map?.setPick(r.pick); map?.setDrop(r.dest);
  map?.setRoutes(["offer", "coming", "arrived"].includes(r.stage) ? r.pathPick : null, r.pathTrip);
  map?.fit([S.stand, r.pick, r.dest], "r" + r.id);
}
function onTap(p) {
  if (S?.ride) return;
  if (P.tap === "pickup") { P.pick = { ...p, label: "Point on map" }; P.moved = true; } else { P.drop = { ...p, label: "Point on map" }; $("dest").value = "Point on map"; }
  plan();
}
$("tapMode").onclick = () => { P.tap = P.tap === "drop" ? "pickup" : "drop"; $("tapMode").textContent = "Tap map: " + P.tap; };
$("locBtn").onclick = async () => {
  try { P.pick = { ...(await getPos()), label: "Your location" }; P.moved = true; map?.setMe(P.pick); plan(); } catch (e) { toast("Location was refused. Tap the map to set pickup."); }
};
function setDrop(p) { document.activeElement?.blur(); P.drop = { lat: p.lat, lng: p.lng, label: p.n }; $("dest").value = p.n; $("results").hidden = true; plan(); }
async function plan() {
  map?.setPick(P.pick); map?.setDrop(P.drop);
  if ($("pickLbl")) $("pickLbl").textContent = P.pick.label;
  if (!P.drop) { P.plan = null; map?.fit([S.stand, P.pick], "p" + P.pick.lat); return renderFare(); }
  const id = ++P.planId; P.plan = null; renderFare();
  const r = await route(P.pick, P.drop);
  if (id !== P.planId || S?.ride) return;
  P.plan = r; map?.setRoutes(null, r.path); map?.fit([P.pick, P.drop], "plan" + id); renderFare();
}
function renderFare() {
  const box = $("pFare"); if (!box) return;
  box.hidden = !P.drop; $("pSearch").classList.toggle("has", !!P.drop && document.activeElement?.id !== "dest"); if (!P.drop) return;
  const far = P.plan && P.plan.km > 60;
  const html = !P.plan ? `<p class="status">Finding the road…</p>` : far ? `<p class="status">Too far. Choose a place within 60 km.</p>` : `
    <div class="fare"><div><span class="lbl">Meter fare, before you ride</span><div class="price">${rupee(fareFor(P.plan.km))}</div>
      <span class="small">${P.plan.km.toFixed(1)} km · about ${P.plan.min} min${P.plan.real ? "" : " (estimate)"}</span></div>
      <div class="badges"><span class="pill">No surge</span><span class="pill g">Full fare to driver</span></div></div>
    <p class="small">${S.free} auto${S.free === 1 ? "" : "s"} free at the stand. First in the queue gets your ride.</p>
    <button class="btn yb wide big" data-a="book" ${S.free && !P.booking ? "" : "disabled"}>${P.booking ? "Booking…" : S.free ? "Book auto · ബുക്ക് ചെയ്യുക" : "No auto free now"}</button>`;
  if (box.dataset.h !== html) { box.innerHTML = html; box.dataset.h = html; }
}
const thin = (path) => { const n = Math.ceil(path.length / 150); return path.filter((_, i) => i % n === 0 || i === path.length - 1).map((p) => p.map((v) => +v.toFixed(5))); };
async function book() {
  P.booking = true; renderFare();
  const a = await route(S.stand, P.pick);
  const ok = await act("book", { pick: P.pick, dest: P.drop, km: P.plan.km, pathPick: thin(a.path), pathTrip: thin(P.plan.path) });
  P.booking = false; if (ok) { P.drop = null; P.plan = null; } else renderFare();
}
let sT = 0, found = [];
$("sheet").addEventListener("focusin", (e) => { if (e.target.id === "dest") { $("pSearch").classList.remove("has"); e.target.select(); } });
$("sheet").addEventListener("input", (e) => {
  if (e.target.id !== "dest") return;
  const q = e.target.value.trim(); clearTimeout(sT);
  if (q.length < 2) { $("results").hidden = true; return; }
  const local = PLACES.filter((p) => (p.n + p.ml + p.keys.join(" ")).toLowerCase().includes(q.toLowerCase()));
  local.push(...townSearch(q, S.stand));
  const list = (l) => { if (!$("results")) return; found = l.slice(0, 8); $("results").hidden = !found.length; $("results").innerHTML = found.map((r, i) => `<li><button data-r="${i}"><b>${esc(r.n)}</b><span>${esc(r.ml || r.full)}</span></button></li>`).join(""); };
  list(local);
  sT = setTimeout(async () => { const r = await search(q, S.stand); if ($("dest")?.value.trim() === q) list([...local, ...r.filter((x) => !local.some((l) => l.n.toLowerCase() === x.n.toLowerCase()))]); }, 350);
});
function voice() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition, m = $("voiceMsg");
  if (!SR) { m.textContent = "Voice does not work in this browser. Use Chrome."; return; }
  const rec = new SR(); rec.lang = "ml-IN"; rec.maxAlternatives = 3;
  m.textContent = "Listening… “പെരിന്തൽമണ്ണ ടൗൺ”"; $("voice").classList.add("live");
  rec.onresult = (e) => {
    const alts = Array.from(e.results[0], (a) => a.transcript.toLowerCase());
    const hit = alts.map((t) => PLACES.find((p) => p.keys.some((k) => t.includes(k.toLowerCase())))).find(Boolean);
    m.textContent = `Heard: “${alts[0]}”` + (hit ? ` · ${hit.n}` : " · not in the list, type it"); if (hit) setDrop(hit);
  };
  rec.onerror = () => { m.textContent = "Could not hear. Try again or type."; };
  rec.onend = () => $("voice")?.classList.remove("live");
  try { rec.start(); } catch (e) { $("voice").classList.remove("live"); }
}

/* ---------- driver ---------- */
function pollHtml() {
  const p = S.poll; if (!p) return "";
  if (p.status !== "open") return p.status === "closed" ? "" : `<div class="block"><b>Fee vote ${p.status}</b><span class="small">₹${p.fee} a month · ${p.yes} yes, ${p.no} no</span></div>`;
  return `<div class="block"><b class="h">Vote: fee ₹${p.fee} a month?</b><span class="small">Now ₹${S.stand.fee}. ${p.yes} yes, ${p.no} no.</span>
    ${S.me.role === "driver" ? `<div class="row" style="margin-top:8px"><button class="btn gb grow" data-a="yes">Yes · അതെ</button><button class="btn gb grow" data-a="no">No · വേണ്ട</button></div>${p.voted ? `<p class="small">Your vote is counted. You can change it.</p>` : ""}` : ""}</div>`;
}
const queueHtml = () => `<div class="block"><span class="lbl">Stand queue · ക്യൂ · same list for everyone</span><ol class="qlist">${S.queue.map((x) => `<li class="${x.id === S.me.id ? "me" : ""}">${esc(x.name)} <span class="small" style="display:inline">${esc(x.auto)}${x.away ? " · phone away" : ""}</span></li>`).join("") || "<li class='small'>No one on duty</li>"}</ol></div>`;

const gpsHtml = (me) => `<div class="block toggle"><input type="checkbox" id="gps" data-a="gps" ${me.gps ? "checked" : ""} style="width:24px;min-height:24px"><label for="gps" class="grow">Share my real GPS during a ride<span class="small">Off: the passenger map shows demo movement, for use in a hall.</span></label></div>`;
function renderDriver() {
  const me = S.me, r = S.ride;
  map?.setQueue(S.queue.length); wake(); watch();
  if (me.status !== "active") {
    draw(`${tab === "me" ? accountHtml() : ""}<div class="block"><p class="status">${me.status === "pending" ? "Waiting for the committee to approve you · അനുമതിക്കായി കാത്തിരിക്കുന്നു" : "The committee did not approve this auto."}</p><p class="small">Licence and badge are checked at the stand.</p></div>${tab === "me" ? footHtml : ""}`);
    return;
  }
  if (tab === "queue") return void draw(`<h2 class="ttl">Stand queue · ക്യൂ</h2>${queueHtml()}`);
  if (tab === "trips") return void draw(tripsHtml());
  if (tab === "me") return void draw(`<h2 class="ttl">Account · അക്കൗണ്ട്</h2>${accountHtml()}${gpsHtml(me)}${pollHtml() || `<div class="block"><b>App fee</b><span class="small">₹${S.stand.fee} a month, the same for every driver. No commission on rides.</span></div>`}${footHtml}`);
  const pos = S.queue.findIndex((x) => x.id === me.id) + 1;
  let h = "";
  if (r?.stage === "offer") h = `<div class="block req">
      <div class="row"><b class="h grow">New ride · പുതിയ യാത്ര</b><b class="h" id="tmr"></b></div>
      <p>${esc(r.passenger)}<br>From <b>${esc(r.pick.label)}</b><br>To <b>${esc(r.dest.label)}</b><br>${(+r.km).toFixed(1)} km · <b>${rupee(r.fare)}</b>, all yours</p>
      <div class="row"><button class="btn yb grow huge" data-a="accept">Accept · സ്വീകരിക്കുക</button><button class="btn gb" data-a="skip">Skip</button></div></div>`;
  else if (r) {
    const [t, a, l] = { coming: ["Go to " + r.pick.label, "arrived", "I have arrived · എത്തി"], arrived: [r.passenger + " is waiting", "start", "Start ride · യാത്ര തുടങ്ങുക"],
      trip: ["Drive to " + r.dest.label, "reached", "Reached · സ്ഥലത്തെത്തി"], reached: ["Collect " + rupee(r.fare) + " from " + r.passenger, "", ""] }[r.stage];
    h = `<div class="block trip">${stepBar(r.stage)}<p class="status">${esc(t)}</p>
      ${a ? `<button class="btn yb wide huge" data-a="${a}">${l}</button><a class="btn gb wide" target="_blank" rel="noopener" href="${gmapsLink(["coming", "arrived"].includes(r.stage) ? r.pick : r.dest)}">Open in Google Maps</a>`
      : `<div class="row"><button class="btn yb grow huge" data-a="cash">Got cash</button><button class="btn kb grow huge" data-a="upi">Got UPI</button></div><p class="small">This only records it. The app does not move money.</p>`}</div>`;
  } else h = `<div class="block row"><div class="grow"><b class="h">Duty · ഡ്യൂട്ടി</b><span class="small">${me.blocked ? "Blocked by the committee" : me.on ? "You are in the queue" : "Switch ON at the stand to join the end of the queue"}</span></div>
      <button class="switch" data-a="duty" role="switch" aria-label="Duty" aria-checked="${me.on}" ${me.blocked ? "disabled" : ""}><span></span></button></div>
      <div class="block qbox"><span class="lbl">Your place · ക്യൂ നമ്പർ</span><div class="qnum${me.on ? "" : " word"}">${me.on ? "#" + pos : "Off"}</div><span class="small">${!me.on ? "" : pos === 1 ? "You get the next ride" : `${pos - 1} ahead of you`}</span></div>`;
  h += `<div class="block row"><div class="grow"><span class="lbl">Today · ഇന്നത്തെ വരുമാനം</span><div class="earn">${rupee(S.earn)}</div></div><span class="pill g">${S.trips} ride${S.trips === 1 ? "" : "s"}</span></div>`;
  draw(h);
  if (r) showRide(r);
  else { map?.setPick(null); map?.setDrop(null); map?.setRoutes(null, null); map?.fit([S.stand], "stand" + S.stand.lat); }
}
// Keep the driver's screen on while on duty.
let lock = null;
async function wake() {
  const want = S?.me.role === "driver" && (S.me.on || S.ride);
  try { if (want && (!lock || lock.released)) lock = await navigator.wakeLock?.request("screen"); else if (!want && lock) { lock.release(); lock = null; } } catch (e) { lock = null; }
}
let wid = null, lastSent = 0;
function watch() {
  const want = S.me.gps && S.ride && S.ride.stage !== "offer";
  if (want && wid == null && navigator.geolocation) wid = navigator.geolocation.watchPosition((p) => {
    if (Date.now() - lastSent < 3000) return; lastSent = Date.now();
    act("pos", { lat: p.coords.latitude, lng: p.coords.longitude }, true);
  }, () => {}, { enableHighAccuracy: true });
  if (!want && wid != null) { navigator.geolocation.clearWatch(wid); wid = null; }
}

/* ---------- committee ---------- */
function renderCommittee() {
  const pend = S.drivers.filter((d) => d.status === "pending"), act_ = S.drivers.filter((d) => d.status === "active"), sos = S.reports.filter((r) => r.kind === "sos" && !r.result);
  const live = { offer: "asking", none: "no auto", coming: "coming", arrived: "at pickup", trip: "on ride", reached: "paying", paid: "done", cancelled: "cancelled" };
  const pendHtml = pend.length ? `<div class="block"><b class="h">New drivers</b>${pend.map((d) => `<div class="item"><div class="grow"><b>${esc(d.name)}</b><span class="small">${esc(d.auto)} · check licence and badge</span></div><button class="btn sm yb" data-a="approve" data-u="${d.id}">Approve</button><button class="btn sm gb" data-a="reject" data-u="${d.id}">Reject</button></div>`).join("")}</div>` : "";
  if (tab === "home") draw(`${sos.map((r) => `<div class="block alarm"><b class="h">SOS from ${esc(r.passenger)}</b><p>${esc(r.txt)}<br>Driver: <b>${esc(r.driver)}</b></p>${r.pos ? `<a class="btn gb wide" target="_blank" rel="noopener" href="${gmapsLink(r.pos)}">Last GPS position</a>` : ""}<button class="btn sos wide" data-a="warn" data-id="${r.id}" style="margin-top:8px">Handled</button></div>`).join("")}
    <div class="kpis"><div class="block"><span class="lbl">On duty</span><div class="kpi">${act_.filter((d) => d.on).length}<small>/${act_.length}</small></div></div><div class="block"><span class="lbl">Rides done</span><div class="kpi">${S.rides.filter((r) => r.stage === "paid").length}</div></div></div>
    ${pendHtml}
    <div class="block"><b class="h">Live rides</b>${S.rides.map((r) => `<div class="item"><div class="grow"><b>${esc(r.passenger)}</b><span class="small">to ${esc(r.to)}${r.driver ? " · " + esc(r.driver) : ""}${r.rating ? " · " + r.rating + "★" : ""}</span></div><span class="pill ${r.stage === "paid" ? "g" : r.stage === "cancelled" ? "r" : ""}">${live[r.stage]}</span><b>${rupee(r.fare)}</b></div>`).join("") || `<p class="small">No rides yet</p>`}</div>
    ${queueHtml()}`);
  if (tab === "drivers") draw(`<h2 class="ttl">Drivers · ഡ്രൈവർമാർ</h2>${pendHtml}
    <div class="block">${act_.map((d) => `<div class="item"><div class="av">${esc(d.name[0])}</div><div class="grow"><b>${esc(d.name)}</b><span class="small">${esc(d.auto)}</span></div>${d.blocked ? `<span class="pill r">Blocked</span><button class="btn sm gb" data-a="unblock" data-u="${d.id}">Unblock</button>` : `<span class="pill ${d.on ? "g" : "off"}">${d.on ? "On duty" : "Off"}</span>`}</div>`).join("") || `<p class="small">No approved drivers yet</p>`}</div>`);
  if (tab === "reports") draw(`<h2 class="ttl">Reports · പരാതികൾ</h2>
    <div class="block">${S.reports.filter((r) => r.kind === "report").map((r) => `<div class="item"><div class="grow"><b>${esc(r.driver)}</b><span class="small">${esc(r.txt)}</span></div>${r.result ? `<span class="pill ${r.result === "block" ? "r" : "g"}">${r.result === "block" ? "Blocked 3 days" : "Warned"}</span>` : `<button class="btn sm gb" data-a="warn" data-id="${r.id}">Warn</button><button class="btn sm kb" data-a="block" data-id="${r.id}">Block</button>`}</div>`).join("") || `<p class="small">No complaints</p>`}</div>`);
  if (tab === "me") draw(`<h2 class="ttl">Settings · ക്രമീകരണം</h2>${accountHtml()}${pollHtml()}
    <div class="block"><b class="h">Stand</b><p class="small">${esc(S.stand.name)}. Fee now ₹${S.stand.fee} a month. Drivers change it by vote.</p>
      <div class="row" style="margin-top:10px"><button class="btn gb grow" data-a="poll">Start a fee vote</button><button class="btn gb grow" data-a="here">Move stand to my location</button></div>
      <div class="toggle" style="margin-top:12px"><input type="checkbox" id="geo" data-a="geofence" ${S.stand.geofence ? "checked" : ""} style="width:24px;min-height:24px"><label for="geo" class="grow">Drivers must be within ${S.stand.radius} m to join the queue</label></div>
      <button class="btn gb wide" data-a="clear" style="margin-top:12px">Delete test rides and passengers</button></div>${footHtml}`);
}

/* ---------- clicks ---------- */
$("sheet").addEventListener("click", async (e) => {
  const b = e.target.closest("button, input[type=checkbox]"); if (!b || b.disabled) return;
  if (b.dataset.place) return setDrop(PLACES.find((p) => p.id === b.dataset.place));
  if (b.dataset.r) return setDrop(found[+b.dataset.r]);
  if (b.dataset.star) return act("rate", { n: +b.dataset.star });
  const a = b.dataset.a, id = b.dataset.id, user = b.dataset.u;
  if (!a) return;
  if (a === "voice") return voice();
  if (a === "leave") return leave();
  if (a === "share") {
    const r = S.ride, text = `I am in an auto to ${r.dest.label}. Driver ${r.driver.name}, auto ${r.driver.auto}. Fare ${rupee(r.fare)}. (Auto Koottam test)`;
    try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); toast("Trip details copied"); } } catch (x) { /* closed by the user */ }
    return;
  }
  if (a === "book") return P.booking || book();
  if (a === "cancel") return modal("Cancel this ride?", "<p>The driver will be told.</p>", () => act("cancel"));
  if (a === "sos") { await act("sos"); return modal("SOS sent", `<p>The stand committee screen shows your alert now.</p><p>This test does not call the police. In danger, call <a href="tel:112"><b>112</b></a>.</p>`); }
  if (a === "report") return (await act("report")) && toast("Sent to the committee");
  if (a === "duty") {
    if (S.me.on) return act("duty", { on: false });
    let p = {}; if (S.stand.geofence) { try { p = await getPos(); } catch (x) { return toast("Allow location to join the queue"); } }
    return act("duty", { on: true, ...p });
  }
  if (a === "accept" || a === "skip") return S.ride && act(a, { id: S.ride.id });
  if (a === "cash" || a === "upi") return act("paid", { by: a === "upi" ? "UPI" : "Cash" });
  if (a === "yes" || a === "no") return act("vote", { id: S.poll.id, yes: a === "yes" });
  if (a === "gps" || a === "geofence") return act(a, { on: b.checked });
  if (a === "poll") return modal("New monthly fee", `<label class="lbl" for="fee">Rupees a month</label><input id="fee" type="number" min="0" max="2000" value="${S.stand.fee}">`, () => act("poll", { fee: Math.round(+$("fee").value) }));
  if (a === "here") { try { const p = await getPos(); return modal("Move the stand here?", `<label class="lbl" for="sn">Stand name</label><input id="sn" maxlength="50" value="${esc(S.stand.name)}">`, () => act("stand", { ...p, name: $("sn").value })); } catch (x) { return toast("Allow location first"); } }
  if (a === "clear") return modal("Delete test data?", "<p>All rides, complaints, votes and passengers are deleted. Drivers stay. This cannot be undone.</p>", () => act("clear"));
  if (a === "block") return modal("Block this driver for 3 days?", "<p>They cannot join the queue until then.</p>", () => act("block", { id }));
  act(a, { id, user });
});

/* ---------- moving auto and countdown ---------- */
let simOn = false;
(function frame() {
  const r = S?.ride;
  if (r && map) {
    let p = null, sim = false;
    if (r.driver?.gps && r.pos) p = { ...r.pos, deg: 0 };
    else if (r.driver && r.stage !== "offer") {
      sim = ["coming", "trip"].includes(r.stage);
      // Demo movement slows near the end and never arrives before the driver taps the button.
      const f = (t0, ms) => 0.94 * (1 - Math.exp(-2.5 * Math.max(0, now() - t0) / ms));
      p = r.stage === "coming" ? along(r.pathPick, f(r.accepted, APP.demoPickupMs)) : r.stage === "arrived" ? along(r.pathPick, 1)
        : r.stage === "trip" ? along(r.pathTrip, f(r.started, APP.demoTripMs)) : along(r.pathTrip, 1);
    }
    map.setMover(p); if (sim !== simOn) $("simtag").hidden = !(simOn = sim);
    if (r.stage === "offer" && $("tmr")) { const n = Math.max(0, Math.ceil((r.until - now()) / 1000)) + "s"; if ($("tmr").textContent !== n) $("tmr").textContent = n; }
  } else if (map) { map.setMover(null); if (simOn) $("simtag").hidden = !(simOn = false); }
  requestAnimationFrame(frame);
})();

token ? start() : showJoin();
