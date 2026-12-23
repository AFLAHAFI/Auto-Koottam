import { APP, STAND, DEFAULT_PICKUP, PLACES, FARE, fareFor } from "./data.js";
import { route, search, townSearch, along, gmapsLink, haversineKm } from "./geo.js";
import { createMap } from "./map.js";
import { t, getLang, setLang, paint, serverText } from "./lang.js";
import { createDemo } from "./demo.js";
import { SUPABASE_URL, SUPABASE_KEY, FEEDBACK_URL, GOOGLE_LOGIN, VAPID_PUBLIC } from "./config.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const rupee = (n) => "₹" + Math.round(n).toLocaleString("en-IN");
const km1 = (n) => (+n).toFixed(1) + " " + t("km", "കി.മീ.");
const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
const ride_on = ["coming", "arrived", "trip", "reached"];

/* ---------- session: add ?u=2 to the address to join twice on one device ---------- */
const KEY = "auto-koottam-live" + (new URLSearchParams(location.search).get("u") || "");
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } },
};
let token = store.get(KEY);
function setToken(x) { token = x; if (!demo) store.set(KEY, x); }
let demo = null; // set while demo mode is on: then nothing goes to the database

/* ---------- several logins on one phone ---------- */
const ACC = KEY + "-logins";
let logins = []; try { logins = JSON.parse(store.get(ACC)) || []; } catch (e) { /* start empty */ }
const saveLogins = () => store.set(ACC, JSON.stringify(logins));
function keepLogin(me) {
  if (demo || !token) return;
  const x = { t: token, n: me.name, r: me.role, a: me.auto || "" }, i = logins.findIndex((l) => l.t === token || (x.a && l.a === x.a));
  if (i >= 0 && JSON.stringify(logins[i]) === JSON.stringify(x)) return;
  if (i >= 0) logins[i] = x; else logins = [...logins, x].slice(-6);
  saveLogins();
}
function dropLogin(tk) { logins = logins.filter((l) => l.t !== tk); saveLogins(); }

/* ---------- small helpers ---------- */
let modalOk = null;
// ok() may return a text: it is shown in the box as an error and the box stays open.
function modal(title, html, ok, yes) {
  $("mTitle").textContent = title; $("mBody").innerHTML = html; $("mErr").hidden = true;
  modalOk = ok || null; $("mNo").hidden = !ok; $("mNo").textContent = t("Back", "തിരികെ"); $("mOk").textContent = ok ? yes || t("Yes", "അതെ") : t("OK", "ശരി");
  $("mOk").hidden = ok === false; $("mNo").hidden = ok === undefined || ok === null;
  $("modal").hidden = false; ($("mBody").querySelector("input") || $("mOk")).focus();
}
const closeModal = () => { $("modal").hidden = true; modalOk = null; };
$("mOk").onclick = async () => {
  const f = modalOk; if (!f) return closeModal();
  $("mErr").hidden = true; wait($("mOk"), true);
  const bad = await f(); wait($("mOk"), false);
  if (bad && typeof bad === "string") { $("mErr").textContent = bad; $("mErr").hidden = false; } else if (modalOk === f) closeModal();
};
$("mNo").onclick = closeModal;
$("modal").addEventListener("keydown", (e) => { if (e.key === "Escape") closeModal(); if (e.key === "Enter" && e.target.tagName === "INPUT" && modalOk) $("mOk").click(); });
let toastT;
function toast(m) { const x = $("toast"); x.textContent = m; x.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => x.classList.remove("show"), 3500); }
function wait(b, on) { if (!b) return; b.classList.toggle("wait", on); b.disabled = on; b.setAttribute("aria-busy", on); }

let ac = null;
addEventListener("pointerdown", () => { try { ac = ac || new AudioContext(); if (ac.state === "suspended") ac.resume(); } catch (e) { ac = null; } }, { passive: true });
function beep(freqs, type, vol = 0.22) {
  if (!ac) return;
  freqs.forEach((f, i) => {
    const o = ac.createOscillator(), g = ac.createGain(), x = ac.currentTime + i * 0.3;
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, x); g.gain.exponentialRampToValueAtTime(vol, x + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, x + 0.25);
    o.connect(g).connect(ac.destination); o.start(x); o.stop(x + 0.27);
  });
}
const getPos = () => new Promise((ok, no) => navigator.geolocation
  ? navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), no, { enableHighAccuracy: true, timeout: 10000 })
  : no(new Error("no location")));

/* ---------- names in both languages ---------- */
let STANDS = [];
const sName = (s) => (s ? t(s.name, s.ml) : "");
const FIXED = { [DEFAULT_PICKUP.label]: "അങ്ങാടിപ്പുറം ജംഗ്ഷനു സമീപം", "Near the stand": "സ്റ്റാൻഡിനു സമീപം", "Point on map": "മാപ്പിലെ സ്ഥലം", "Your location": "നിങ്ങളുടെ ലൊക്കേഷൻ" };
const place = (l) => t(l, PLACES.find((p) => p.n === l)?.ml || FIXED[l]);

/* ---------- choices kept on this phone ---------- */
const PREFS = "auto-koottam-prefs";
let prefs = {}; try { prefs = JSON.parse(store.get(PREFS)) || {}; } catch (e) { /* start empty */ }
function pref(k, v) { prefs[k] = v; store.set(PREFS, JSON.stringify(prefs)); looks(); }
function looks() { const h = document.documentElement; h.toggleAttribute("data-big", !!prefs.big); if (prefs.theme) h.dataset.theme = prefs.theme; else delete h.dataset.theme; }
looks();
const toggle = (k, on, en, ml, en2, ml2) => `<div class="block toggle"><input type="checkbox" id="t-${k}" data-a="${k}" ${on ? "checked" : ""}><label for="t-${k}" class="grow">${t(en, ml)}<span class="small">${t(en2, ml2)}</span></label></div>`;
const feedHtml = () => `<a class="btn gb wide" target="_blank" rel="noopener" href="${FEEDBACK_URL}">${t("Give feedback", "അഭിപ്രായം അറിയിക്കുക")}</a>`;
let installer = null;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installer = e; });
const installed = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone;
async function install() {
  if (installer) { const x = installer; installer = null; return x.prompt(); }
  modal(t("Put the app on your home screen", "ആപ്പ് ഹോം സ്ക്രീനിൽ വെക്കുക"), `<p>${t("Android: Chrome menu ⋮, then Add to Home screen.", "Android: Chrome മെനു ⋮, ശേഷം Add to Home screen.")}</p><p>${t("iPhone: Share button in Safari, then Add to Home Screen.", "iPhone: Safari-യിലെ Share ബട്ടൺ, ശേഷം Add to Home Screen.")}</p>`);
}
const choicesHtml = () => `${toggle("big", prefs.big, "Bigger letters and buttons", "വലിയ അക്ഷരവും ബട്ടണും", "Easier to read", "വായിക്കാൻ എളുപ്പം")}
  <button class="btn gb wide" data-a="theme">${t("Colours: ", "നിറം: ")}${{ dark: t("dark", "ഇരുണ്ടത്"), light: t("light", "വെളുത്തത്") }[prefs.theme] || t("same as phone", "ഫോണിലെ പോലെ")}</button>
  ${installed() ? "" : `<button class="btn gb wide" data-a="install">${t("Put on home screen", "ഹോം സ്ക്രീനിൽ വെക്കുക")}</button>`}${feedHtml()}`;
// The family number never leaves this phone.
const homeHtml = () => `<div class="block row"><div class="grow"><span class="lbl">${t("Family number for SOS", "SOS-നുള്ള വീട്ടിലെ നമ്പർ")}</span><b>${prefs.home ? esc(prefs.home) : t("Not added", "ചേർത്തിട്ടില്ല")}</b><span class="small">${t("Kept only on this phone.", "ഈ ഫോണിൽ മാത്രം സൂക്ഷിക്കും.")}</span></div><button class="btn sm gb" data-a="homeno">${prefs.home ? t("Change", "മാറ്റുക") : t("Add", "ചേർക്കുക")}</button></div>`;
const askHome = () => modal(t("Family number", "വീട്ടിലെ നമ്പർ"), `<label class="lbl" for="hno">${t("10-digit mobile number. Leave empty to remove.", "10 അക്ക മൊബൈൽ നമ്പർ. ഒഴിവാക്കാൻ ശൂന്യമാക്കുക.")}</label><input id="hno" inputmode="numeric" maxlength="14" value="${esc(prefs.home || "")}">`, () => {
  const n = $("hno").value.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
  if (n && !/^[6-9]\d{9}$/.test(n)) return t("Write a 10-digit mobile number", "10 അക്ക മൊബൈൽ നമ്പർ എഴുതുക");
  pref("home", n); sheetKey = ""; show();
}, t("Save", "സേവ് ചെയ്യുക"));
const sosHome = (r) => (prefs.home && r ? `<p><a class="btn kb wide" href="tel:+91${prefs.home}">${t("Call home", "വീട്ടിലേക്ക് വിളിക്കുക")}</a></p><p><a class="btn gb wide" target="_blank" rel="noopener" href="https://wa.me/91${prefs.home}?text=${encodeURIComponent("SOS! " + tripText(r))}">${t("Send my trip on WhatsApp", "യാത്രാ വിവരം WhatsApp-ൽ അയക്കുക")}</a></p>` : "");
function tripText(r) {
  const p = r.pos || r.pick, at = `https://www.google.com/maps?q=${p.lat},${p.lng}`;
  return `${t(`I am in an auto to ${r.dest.label}. Driver ${r.driver.name}, auto ${r.driver.auto}. Fare ${rupee(r.fare)}. (Auto Koottam test)`, `ഞാൻ ഓട്ടോയിൽ ${place(r.dest.label)} ലേക്ക് പോകുന്നു. ഡ്രൈവർ ${r.driver.name}, വണ്ടി ${r.driver.auto}. നിരക്ക് ${rupee(r.fare)}. (Auto Koottam പരീക്ഷണം)`)}\n${r.pos ? t("Now at: ", "ഇപ്പോൾ: ") : t("Started from: ", "കയറിയ സ്ഥലം: ")}${at}`;
}
async function shareText(text) { try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); toast(t("Copied", "പകർത്തി")); } } catch (x) { /* closed by the user */ } }
const billText = (r) => `Auto Koottam${demo ? " (DEMO)" : ""}\n${place(r.pick.label)} → ${place(r.dest.label)}\n${km1(r.km)} · ${rupee(r.fare)} · ${paidBy(r.payBy)}\n${t("Driver", "ഡ്രൈവർ")}: ${r.driver.name}, ${r.driver.auto}\n${when(now())}`;

/* places booked before, only on this phone */
const REC = "auto-koottam-recent";
let recent = []; try { recent = JSON.parse(store.get(REC)) || []; } catch (e) { /* start empty */ }
function keepPlace(d) {
  if (demo || FIXED[d.label] || PLACES.some((p) => p.n === d.label)) return;
  recent = [{ n: d.label, lat: d.lat, lng: d.lng }, ...recent.filter((x) => x.n !== d.label)].slice(0, 4); store.set(REC, JSON.stringify(recent));
}

/* a ride request rings until the driver answers */
let ring = 0;
const asking = () => S?.me.role === "driver" && S.ride?.stage === "offer";
function alarm() {
  if (asking() && !ring) ring = setInterval(() => { if (asking()) { beep([880, 1320, 880, 1320], "sine"); navigator.vibrate?.([200, 100, 200]); } }, 2600);
  else if (!asking() && ring) { clearInterval(ring); ring = 0; }
}
function sayRide(r) {
  const sp = window.speechSynthesis; if (!prefs.say || !sp || !window.SpeechSynthesisUtterance) return;
  const ml = sp.getVoices().find((v) => v.lang.replace("_", "-").toLowerCase().startsWith("ml"));
  const u = new SpeechSynthesisUtterance(ml ? `പുതിയ യാത്ര. ${PLACES.find((p) => p.n === r.dest.label)?.ml || FIXED[r.dest.label] || r.dest.label}. ${Math.round(r.fare)} രൂപ.` : `New ride. ${r.dest.label}. ${Math.round(r.fare)} rupees.`);
  u.lang = ml ? ml.lang : "en-IN"; if (ml) u.voice = ml; sp.cancel(); sp.speak(u);
}

/* ---------- server ---------- */
let S = null, skew = 0, loading = false, again = false, fails = 0;
const now = () => Date.now() + skew;
function net(cls) { $("net").className = "net " + cls; $("net").textContent = { ok: t("● Live", "● ലൈവ്"), bad: t("Offline", "ഓഫ്‌ലൈൻ"), wait: "…" }[cls] || ""; }
async function rpc(name, args) {
  const c = new AbortController(), x = setTimeout(() => c.abort(), 15000);
  if (demo && name !== "ak_stands") { clearTimeout(x); return demo.rpc(name, args); }
  try { return await db.rpc(name, args).abortSignal(c.signal); } catch (error) { return { error }; } finally { clearTimeout(x); }
}
function apply(data) {
  if (S && data.now < S.now) return; // an older answer that came late
  fails = 0; skew = data.now - Date.now(); net("ok");
  const prev = S; S = data; keepLogin(data.me); render(prev);
}
async function refresh() {
  if (!token) return;
  if (loading) { again = true; return; }
  loading = true;
  const asked = token, { data, error } = await rpc("ak_state", { p_token: token });
  loading = false;
  if (asked !== token) return;
  if (error || !data) { if (++fails > 1) { net("bad"); if (!S) boot(t("No internet. Trying again…", "ഇന്റർനെറ്റ് ഇല്ല. വീണ്ടും ശ്രമിക്കുന്നു…")); } }
  else if (data.error) { dropLogin(asked); setToken(null); S = null; showJoin(t("You were signed out. Join again.", "നിങ്ങൾ പുറത്തായി. വീണ്ടും ചേരുക.")); }
  else apply(data);
  if (again) { again = false; refresh(); }
}
let busy = false;
// Returns "" when done, or the reason in the chosen language.
async function send(what, p = {}, quiet) {
  if (busy && !quiet) return t("Wait…", "കാത്തിരിക്കുക…");
  if (!quiet) busy = true;
  const asked = token, { data, error } = await rpc("ak_act", { p_token: asked, p_do: what, p });
  if (!quiet) busy = false;
  if (asked !== token) return ""; // another login was opened meanwhile
  if (error || !data) return t("No connection. Try again.", "കണക്ഷൻ ഇല്ല. വീണ്ടും ശ്രമിക്കുക.");
  if (data.error === "signed_out") { refresh(); return t("Join again", "വീണ്ടും ചേരുക"); }
  if (data.error) { if (!quiet) refresh(); return serverText(data.error); }
  if (data.state && token) apply(data.state);
  return "";
}
async function act(what, p, b) {
  wait(b, true);
  const bad = await send(what, p);
  if (b?.isConnected) wait(b, false);
  if (bad) toast(bad);
  return !bad;
}
async function loadStands() {
  const { data } = await rpc("ak_stands", {});
  if (Array.isArray(data)) { STANDS = data; if (!$("join").hidden) fillStands(); else if (S) render(S); }
}
// The server sends an empty "changed" message; polling covers missed messages.
let ch = null, pingT = 0;
function listen() {
  if (ch) return;
  ch = db.channel("stand").on("broadcast", { event: "changed" }, () => { clearTimeout(pingT); pingT = setTimeout(refresh, 80); }).subscribe();
}
setInterval(() => { if (token && !document.hidden) refresh(); }, 3000);
setInterval(() => { if (!document.hidden) loadStands(); }, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { refresh(); wake(); } });
addEventListener("online", refresh);

/* ---------- 3D auto: a picture is shown first and stays if 3D cannot start ---------- */
let make3D = null, hero = null, ride3D = null;
const canGL = (() => { try { const g = document.createElement("canvas").getContext("webgl2"); g?.getExtension("WEBGL_lose_context")?.loseContext(); return !!g; } catch (e) { return false; } })();
async function start3D(canvas, opts) {
  const box = canvas.parentElement, end = (ok) => { box.classList.add(ok ? "ok" : "flat"); };
  if (!canGL) { end(false); return null; }
  make3D ||= import("./auto3d.js").then((m) => m.createAuto3D).catch(() => { make3D = null; return null; });
  const f = await make3D;
  if (!f || !canvas.isConnected) { end(false); return null; }
  try { const a = f(canvas, opts); setTimeout(() => end(true), 250); return a; } catch (e) { end(false); return null; }
}

/* ---------- changing the login, and demo mode ---------- */
const boot = (m) => { $("bootMsg").textContent = m; $("boot").hidden = !m; };
function clearScreen() { S = null; sheetKey = ""; ride3D?.dispose(); ride3D = null; Object.assign(P, { drop: null, plan: null, stand: 0, moved: false, booking: false }); P.planId++; $("app").hidden = true; }
function useLogin(x) { clearScreen(); hero?.dispose(); hero = null; $("join").hidden = true; setToken(x); net("wait"); boot(t("Connecting…", "ബന്ധിപ്പിക്കുന്നു…")); listen(); refresh(); }
const roleName = (r) => ({ passenger: t("Passenger", "യാത്രക്കാർ"), driver: t("Driver", "ഡ്രൈവർ"), committee: t("Committee", "കമ്മിറ്റി") }[r]);
const loginRows = (l) => l.map((x) => `<div class="item"><div class="av">${esc(x.n[0])}</div><div class="grow"><b>${esc(x.n)}</b><span class="small">${roleName(x.r)}${x.a ? " · " + esc(x.a) : ""}</span></div><button type="button" class="btn sm gb" data-login="${esc(x.t)}">${t("Open", "തുറക്കുക")}</button></div>`).join("");
const loginsHtml = () => (demo ? "" : `<div class="block"><b class="h">${t("Logins on this phone", "ഈ ഫോണിലെ ലോഗിനുകൾ")}</b><span class="small">${t("Only the open login gets ride requests.", "തുറന്നിരിക്കുന്ന ലോഗിനിൽ മാത്രമേ യാത്രകൾ വരൂ.")}</span>${loginRows(logins.filter((l) => l.t !== token))}<button class="btn gb wide" data-a="addlogin">${t("Add another login", "മറ്റൊരു ലോഗിൻ ചേർക്കുക")}</button></div>`);
document.addEventListener("click", (e) => { const b = e.target.closest("[data-login]"); if (b) useLogin(b.dataset.login); });
function startDemo(r = "passenger") {
  clearScreen(); hero?.dispose(); hero = null; $("join").hidden = true;
  demo ||= createDemo(() => STANDS); demo.setRole(r); token = "demo:" + r;
  $("demobar").hidden = false; document.querySelectorAll("[data-demo]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.demo === r));
  refresh();
}
const endDemo = () => location.replace(location.pathname);
document.querySelectorAll("[data-demo]").forEach((b) => (b.onclick = () => startDemo(b.dataset.demo)));
$("gGo").onclick = googleStart; $("demoGo").onclick = () => startDemo(); $("demoEnd").onclick = endDemo;
setInterval(() => { if (demo && !document.hidden) refresh(); }, 700);

/* ---------- join ---------- */
// A passenger who scans the stand's poster opens <site>/?s=<stand>-<its QR text> and needs only a name.
const scan = /^(\d+)-([0-9a-f]{16})$/.exec(new URLSearchParams(location.search).get("s") || "");
function scanned(on) {
  for (const id of ["roleSeg", "jStand", "jStandLbl", "jCode", "jCodeLbl"]) $(id).hidden = on;
  $("scanBox").hidden = !on; $("demoGo").hidden = on;
  if (on) { const s = STANDS.find((x) => x.id === +scan[1]); $("scanName").textContent = s ? sName(s) : "…"; }
}
let role = "passenger";
function setRole(r) {
  role = r;
  document.querySelectorAll("[data-role]").forEach((b) => b.setAttribute("aria-checked", b.dataset.role === r));
  $("drvOnly").hidden = r !== "driver"; $("gBox").hidden = !GOOGLE_LOGIN || r !== "passenger"; $("jErr").textContent = "";
  fillStands();
}
function fillStands() {
  const cur = $("jStand").value || store.get("auto-koottam-stand") || "1", by = {};
  for (const s of STANDS) if (s.ready || role === "committee") (by[s.district] ||= []).push(s);
  $("jStandLbl").textContent = role === "passenger" ? t("Nearest auto stand", "അടുത്തുള്ള ഓട്ടോ സ്റ്റാൻഡ്") : t("Your auto stand", "നിങ്ങളുടെ ഓട്ടോ സ്റ്റാൻഡ്");
  $("jStand").innerHTML = Object.entries(by).map(([d, l]) => `<optgroup label="${esc(d)}">${l.map((s) => `<option value="${s.id}">${esc(sName(s))}${s.ready ? "" : t(" (location not set)", " (സ്ഥാനം നൽകിയിട്ടില്ല)")}</option>`).join("")}</optgroup>`).join("") || `<option value="">${t("Loading stands…", "സ്റ്റാൻഡുകൾ ലോഡ് ചെയ്യുന്നു…")}</option>`;
  if (scan) scanned(true);
  if (STANDS.length) { $("jStand").value = cur; if (!$("jStand").value) $("jStand").value = "1"; }
}
document.querySelectorAll("[data-role]").forEach((b) => (b.onclick = () => setRole(b.dataset.role)));
async function showJoin(msg = "") {
  boot(""); $("app").hidden = true; $("join").hidden = false; put($("saved"), logins.length ? `<b>${t("Continue as", "തുടരുക")}</b>${loginRows(logins)}` : ""); document.body.classList.remove("in"); net("");
  $("hdName").textContent = APP.name; $("hdStand").textContent = t("Student prototype · testers only", "വിദ്യാർത്ഥി പ്രോട്ടോടൈപ്പ് · പരീക്ഷണത്തിനു മാത്രം"); $("jErr").textContent = msg;
  fillStands();
  if (!hero) hero = await start3D($("heroCanvas"), { sticker: "Raju", plate: "KL-53", angle: -0.1, fov: 24 });
}
$("joinForm").onsubmit = async (e) => {
  e.preventDefault();
  const fail = (m, el) => { $("jErr").textContent = m; el?.focus(); };
  const name = $("jName").value.trim(), auto = $("jAuto").value.toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (name.length < 2) return fail(serverText("Enter your name"), $("jName"));
  if (role === "driver" && !/^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{1,4}$/.test(auto)) return fail(serverText("Use format KL-53 A 1021"), $("jAuto"));
  if (!scan && !$("jCode").value.trim()) return fail(t("Enter the stand code", "സ്റ്റാൻഡ് കോഡ് എഴുതുക"), $("jCode"));
  $("jErr").textContent = ""; $("jGo").textContent = t("Joining…", "ചേരുന്നു…"); wait($("jGo"), true);
  const { data, error } = await rpc("ak_join", { p_role: role, p_name: name, p_code: scan ? scan[2] : $("jCode").value, p_auto: auto, p_sticker: $("jStick").value, p_stand: scan ? +scan[1] : +$("jStand").value || null, ...($("jPin").value ? { p_pin: $("jPin").value } : {}) });
  if (error || !data || data.error) { wait($("jGo"), false); $("jGo").textContent = t("Join", "ചേരുക"); if (/PIN/.test(data?.error)) $("pinBox").hidden = false; return fail(data?.error ? (scan && data.error === "Wrong code" ? t("This poster is old. Ask the stand for the new one.", "ഈ പോസ്റ്റർ പഴയതാണ്. സ്റ്റാൻഡിൽ പുതിയത് ചോദിക്കുക.") : serverText(data.error)) : t("No connection. Try again.", "കണക്ഷൻ ഇല്ല. വീണ്ടും ശ്രമിക്കുക.")); }
  $("jCode").value = ""; $("jPin").value = ""; $("pinBox").hidden = true; store.set("auto-koottam-stand", scan ? scan[1] : $("jStand").value); setToken(data.token);
  if (scan) history.replaceState(null, "", location.pathname);
  listen(); await refresh();
  wait($("jGo"), false); $("jGo").textContent = t("Join", "ചേരുക");
};
const leave = () => demo ? endDemo() : S.me.role === "passenger" && ["trip", "reached"].includes(S.ride?.stage) ? modal(t("Finish the ride first", "ആദ്യം യാത്ര പൂർത്തിയാക്കുക"), `<p>${t("You are on a ride now. You can leave after you pay.", "നിങ്ങൾ ഇപ്പോൾ യാത്രയിലാണ്. പണം നൽകിയ ശേഷം പുറത്തുപോകാം.")}</p>`) : modal(t("Leave the stand?", "സ്റ്റാൻഡിൽ നിന്ന് പുറത്തുപോകണോ?"), `<p>${t("You can join again with your name and code.", "പേരും കോഡും നൽകി വീണ്ടും ചേരാം.")}</p>`, async () => {
  // A waiting ride is cancelled first, or a driver would come for nobody.
  if (S.me.role === "passenger" && ["offer", "coming", "arrived"].includes(S.ride?.stage)) { const bad = await send("cancel"); if (bad) return bad; }
  await send("leave", {}, true); dropLogin(token); setToken(null); location.reload();
});
$("langBtn").onclick = () => switchLang();
function switchLang() { setLang(getLang() === "ml" ? "en" : "ml"); texts(); boot(""); if (S) { sheetKey = ""; render(S); map?.names(); } else showJoin(); }
function texts() {
  $("langBtn").textContent = getLang() === "ml" ? "EN" : innerWidth < 480 ? "മല" : "മലയാളം"; $("langBtn").setAttribute("aria-label", getLang() === "ml" ? "Change to English" : "മലയാളത്തിലേക്ക് മാറ്റുക");
  $("tapMode").textContent = P.tap === "drop" ? t("Tap map: drop", "മാപ്പ്: ഇറങ്ങാൻ") : t("Tap map: pickup", "മാപ്പ്: കയറാൻ");
}

/* ---------- main screen ---------- */
let map = null, sheetKey = "", tab = "home";
const P = { pick: { ...DEFAULT_PICKUP }, moved: false, drop: null, plan: null, planId: 0, tap: "drop", booking: false, stand: 0, note: "", watch: false };
const openSos = (s) => (s.reports || []).filter((r) => r.kind === "sos" && !r.result).length;

function render(prev) {
  const first = $("app").hidden, me = S.me;
  const mine = STANDS.find((s) => s.id === S.stand.id); if (mine) Object.assign(mine, { name: S.stand.name, ml: S.stand.ml, lat: S.stand.lat, lng: S.stand.lng, ready: S.stand.ready, approx: S.stand.approx });
  if (first) {
    boot("");
    hero?.dispose(); hero = null;
    $("join").hidden = true; $("app").hidden = false; document.body.classList.add("in"); $("app").dataset.role = me.role;
    $("mapwrap").hidden = me.role === "committee"; tab = "home";
    if (me.role !== "committee" && !map) {
      map = createMap($("map"), { onTap });
      map?.invalidate(); map?.fit([S.stand], "stand");
    }
  }
  $("hdName").textContent = me.role === "driver" ? `${me.name} · ${me.auto}` : me.name;
  $("hdStand").textContent = sName(me.role === "passenger" ? (S.ride?.from || pStand()) : S.stand);
  map?.setStand(me.role === "passenger" ? (S.ride?.from || pStand()) : S.stand);
  if (me.role === "driver" && S.ride?.stage === "offer" && prev?.ride?.id !== S.ride.id) tab = "home";
  if (me.role === "committee" && prev && openSos(S) > openSos(prev)) tab = "home";
  show(); sounds(prev); alarm();
}
const ICON = {
  chart: "M4 20V10h4v10zm6 0V4h4v16zm6 0v-7h4v7z",
  home: "M12 3 3 10.5V21h6v-6h6v6h6V10.5z", trips: "M6 2h12v20l-3-2-3 2-3-2-3 2zm3 5v2h6V7zm0 4v2h6v-2z", me: "M12 12a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm0 2c-5 0-9 2.5-9 6v2h18v-2c0-3.5-4-6-9-6Z",
  queue: "M4 5h16v3H4zm0 5.5h16v3H4zM4 16h16v3H4z", flag: "M5 2h2v2h12l-3 5 3 5H7v8H5z", gear: "M19.4 13a7.6 7.6 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-1.7-1L15 3.5h-4L10.6 6a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.6 7.6 0 0 0 1.7-1l2.4 1 2-3.4zM13 15a3 3 0 1 1 0-6 3 3 0 0 1 0 6Z",
};
const TABS = {
  passenger: [["home", "Ride", "യാത്ര", "home"], ["trips", "Trips", "കഴിഞ്ഞവ", "trips"], ["me", "Account", "അക്കൗണ്ട്", "me"]],
  driver: [["home", "Duty", "ഡ്യൂട്ടി", "home"], ["queue", "Queue", "ക്യൂ", "queue"], ["trips", "Earnings", "വരുമാനം", "trips"], ["me", "Account", "അക്കൗണ്ട്", "me"]],
  committee: [["home", "Live", "ലൈവ്", "home"], ["drivers", "Drivers", "ഡ്രൈവർമാർ", "me"], ["reports", "Reports", "പരാതികൾ", "flag"], ["results", "Results", "ഫലം", "chart"], ["me", "Settings", "ക്രമീകരണം", "gear"]],
};
function show() {
  const r = S.me.role, n = r === "committee" ? { drivers: S.drivers.filter((d) => d.status === "pending").length, reports: S.reports.filter((x) => x.kind === "report" && !x.result).length } : r === "driver" ? { me: S.poll?.status === "open" && !S.poll.voted ? 1 : 0 } : {};
  $("app").dataset.tab = tab;
  const h = TABS[r].filter(([k]) => k !== "results" || S.x?.results).map(([k, en, ml, ic]) => `<button data-tab="${k}" ${k === tab ? 'aria-current="page"' : ""}><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="${ICON[ic]}"/></svg><span>${t(en, ml)}</span>${n[k] ? `<em>${n[k]}</em>` : ""}</button>`).join("");
  if ($("tabs").dataset.h !== h) { $("tabs").innerHTML = h; $("tabs").dataset.h = h; }
  $("pTools").hidden = r !== "passenger" || !!S.ride;
  ({ passenger: renderPassenger, driver: renderDriver, committee: renderCommittee })[r]();
}
$("tabs").onclick = (e) => { const b = e.target.closest("[data-tab]"); if (!b || b.dataset.tab === tab) return; tab = b.dataset.tab; show(); $("sheet").scrollTop = 0; };

// Redraw only when something changed, so buttons and typing are never lost.
function draw(html) { if (html === sheetKey) return false; sheetKey = html; $("sheet").innerHTML = html; return true; }
function sounds(prev) {
  if (!prev || prev === S) return;
  const a = prev.ride, b = S.ride;
  if (S.me.role === "driver" && b?.stage === "offer" && a?.id !== b.id) { beep([880, 1320, 880, 1320], "sine"); navigator.vibrate?.([200, 100, 200]); sayRide(b); }
  if (S.me.role === "driver" && b?.claimed && !a?.claimed) beep([660, 880], "sine");
  if (S.me.role === "passenger" && b?.stage === "arrived" && a?.stage === "coming") { beep([440, 440], "square"); map?.bounceMover(); ride3D?.bounce(); }
  if (S.me.role === "passenger" && b?.upi && !a?.upi) $("sheet").scrollTop = 0;
  if (S.me.role === "committee" && openSos(S) > openSos(prev)) beep([990, 660, 990, 660], "square");
}
const stepBar = (st) => { const n = ["offer", "coming", "arrived", "trip", "reached", "paid"].indexOf(st); return `<div class="steps" aria-hidden="true">${[0, 1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? "on" : ""}"></i>`).join("")}</div>`; };
const when = (x) => new Date(+x).toLocaleString(getLang() === "ml" ? "ml-IN" : "en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const paidBy = (p) => (p === "UPI" ? t("Paid by UPI", "UPI വഴി നൽകി") : t("Paid in cash", "പണമായി നൽകി"));
const ridesN = (n) => t(`${n} ride${n === 1 ? "" : "s"}`, `${n} യാത്ര`);
const earnHtml = () => `<div class="block row"><div class="grow"><span class="lbl">${t("Today's earnings", "ഇന്നത്തെ വരുമാനം")}</span><div class="earn">${rupee(S.earn)}</div></div><span class="pill g">${ridesN(S.trips)}</span></div>`;

const tripsHtml = () => `<h2 class="ttl">${S.me.role === "driver" ? t("Earnings", "വരുമാനം") : t("Your trips", "നിങ്ങളുടെ യാത്രകൾ")}</h2>
  ${S.me.role === "driver" ? earnHtml() : ""}
  ${S.history.map((r) => `<div class="block tripc"><div class="row"><b class="grow">${esc(place(r.to))}</b><b>${r.stage === "paid" ? rupee(r.fare) : ""}</b></div>
    <span class="small">${t("From", "തുടക്കം:")} ${esc(place(r.from))} · ${km1(r.km)}</span><span class="small">${when(r.at)}${r.who ? " · " + esc(r.who) : ""}${r.auto ? " · " + esc(r.auto) : ""}</span>
    <div class="row" style="margin-top:6px">${r.stage === "paid" ? `<span class="pill g">${paidBy(r.payBy)}</span>${r.rating ? `<span class="pill">${r.rating} ★</span>` : ""}` : `<span class="pill r">${t("Cancelled", "റദ്ദാക്കി")}</span>`}</div></div>`).join("") || `<div class="block empty"><p class="status">${t("No trips yet", "യാത്രകൾ ഇല്ല")}</p><p class="small">${t("Finished rides show here.", "പൂർത്തിയായ യാത്രകൾ ഇവിടെ കാണാം.")}</p></div>`}`;
const accountHtml = () => `<div class="block driver-row"><div class="av">${esc(S.me.name[0])}</div><div class="grow"><b class="h">${esc(S.me.name)}</b><span class="small">${{ passenger: t("Passenger", "യാത്രക്കാർ"), driver: t("Driver", "ഡ്രൈവർ") + " · " + esc(S.me.auto), committee: t("Stand committee", "സ്റ്റാൻഡ് കമ്മിറ്റി") }[S.me.role]}</span></div></div>`;
const standHtml = (s) => `<div class="block row"><div class="grow"><span class="lbl">${t("Auto stand", "ഓട്ടോ സ്റ്റാൻഡ്")}</span><b>${esc(sName(s))}</b>${s.approx ? `<span class="small">${t("Town centre, approximate place", "ടൗൺ സെന്റർ, ഏകദേശ സ്ഥാനം")}</span>` : ""}</div><button class="btn sm gb" data-a="stands">${t("Change", "മാറ്റുക")}</button></div>`;
const footHtml = () => `${choicesHtml()}<button class="btn gb wide" data-a="lang">${getLang() === "ml" ? "Change to English" : "മലയാളത്തിലേക്ക് മാറ്റുക"}</button>
  <div class="block"><b>${t("About this app", "ഈ ആപ്പിനെക്കുറിച്ച്")}</b><p class="small">${t("Student prototype by Aflah, AKM HSS Kottoor. Invited testers only. We store your name and the places you pick. The committee can delete them.", "AKM HSS കോട്ടൂരിലെ അഫ്‌ലഹിന്റെ വിദ്യാർത്ഥി പ്രോട്ടോടൈപ്പ്. ക്ഷണിച്ചവർക്കു മാത്രം. നിങ്ങളുടെ പേരും തിരഞ്ഞെടുത്ത സ്ഥലങ്ങളും സൂക്ഷിക്കും. കമ്മിറ്റിക്ക് അവ മായ്ക്കാം.")}</p><p class="small">Map: OpenStreetMap, OpenFreeMap, MapLibre. Routes: OSRM. Search: Photon. Towns: GeoNames.</p></div>
  <button class="btn gb wide" data-a="privacy">${t("Your details and privacy", "നിങ്ങളുടെ വിവരങ്ങളും സ്വകാര്യതയും")}</button>
  ${S.x && !demo && S.me.role !== "committee" ? `<button class="btn gb wide" data-a="forget">${t("Delete my details", "എന്റെ വിവരങ്ങൾ മായ്ക്കുക")}</button>` : ""}
  <button class="btn gb wide" data-a="leave">${demo ? t("Close the demo", "ഡെമോ അടയ്ക്കുക") : t("Leave the stand", "പുറത്തുപോകുക")}</button>`;
const privacyText = () => `<ul class="plain">${[
  ["We keep: your name, the places and times of your rides, your answers, and your phone number only if you add it.", "സൂക്ഷിക്കുന്നത്: പേര്, യാത്രയുടെ സ്ഥലവും സമയവും, നിങ്ങളുടെ ഉത്തരങ്ങൾ, നിങ്ങൾ ചേർത്താൽ മാത്രം ഫോൺ നമ്പർ."],
  ["During a ride the driver's position is shown to that passenger.", "യാത്രാ സമയത്ത് ഡ്രൈവറുടെ സ്ഥാനം ആ യാത്രക്കാർക്ക് കാണാം."],
  ["The driver, the passenger and the stand committee see the ride. It is not sold or given to advertisers.", "ഡ്രൈവർ, യാത്രക്കാർ, സ്റ്റാൻഡ് കമ്മിറ്റി എന്നിവർക്ക് യാത്ര കാണാം. വിൽക്കുകയോ പരസ്യക്കാർക്ക് നൽകുകയോ ഇല്ല."],
  ["It is used only to see whether this idea is useful.", "ഈ ആശയം ഉപകാരമുള്ളതാണോ എന്ന് അറിയാൻ മാത്രം ഉപയോഗിക്കുന്നു."],
  ["You can delete it yourself in Account. The map, route and place search are done by outside open services.", "അക്കൗണ്ടിൽ നിങ്ങൾക്ക് തന്നെ മായ്ക്കാം. മാപ്പ്, വഴി, സ്ഥലം തിരയൽ എന്നിവ പുറത്തുള്ള ഓപ്പൺ സേവനങ്ങളാണ്."],
].map((x) => `<li>${t(...x)}</li>`).join("")}</ul><p class="small">Aflah, AKM HSS Kottoor · <a href="mailto:aflahmanningal.afi@gmail.com">aflahmanningal.afi@gmail.com</a></p>`;
const showPrivacy = () => modal(t("Your details", "നിങ്ങളുടെ വിവരങ്ങൾ"), privacyText());
$("jPriv").onclick = showPrivacy;
const askForget = () => modal(t("Delete my details?", "എന്റെ വിവരങ്ങൾ മായ്ക്കണോ?"), `<p>${t("Your name, phone number and places are deleted, and you are signed out. This cannot be undone.", "പേരും ഫോൺ നമ്പറും സ്ഥലങ്ങളും മായും, നിങ്ങൾ പുറത്താകും. തിരിച്ചെടുക്കാനാവില്ല.")}</p>`, async () => {
  const bad = await send("forget"); if (bad) return bad;
  dropLogin(token); setToken(null); store.set(REC, null); location.reload();
}, t("Delete", "മായ്ക്കുക"));
const accTitle = () => `<h2 class="ttl">${t("Account", "അക്കൗണ്ട്")}</h2>`;

/* ---------- step 3 of the database: shown only when the server sends S.x ---------- */
const num10 = (v) => v.replace(/\D/g, "").replace(/^(91|0)(?=\d{10}$)/, "");
const callHtml = () => (S.x?.call ? `<a class="btn gb grow" href="tel:+91${esc(S.x.call)}">${t("Call", "വിളിക്കുക")}</a>` : "");
const rowHtml = (lbl, val, sm, a, btn) => `<div class="block row"><div class="grow"><span class="lbl">${lbl}</span><b>${val}</b><span class="small">${sm}</span></div><button class="btn sm gb" data-a="${a}">${btn}</button></div>`;
const phoneHtml = () => (!S.x || demo ? "" : rowHtml(t("My phone number", "എന്റെ ഫോൺ നമ്പർ"), S.x.phone ? esc(S.x.phone) : t("Not added", "ചേർത്തിട്ടില്ല"), t("Only the other person sees it, only during a ride.", "യാത്രാ സമയത്ത് മറ്റേയാൾ മാത്രം കാണും."), "myphone", S.x.phone ? t("Change", "മാറ്റുക") : t("Add", "ചേർക്കുക")));
const askPhone = () => modal(t("My phone number", "എന്റെ ഫോൺ നമ്പർ"), `<label class="lbl" for="ph">${t("10-digit mobile number. Leave empty to delete.", "10 അക്ക മൊബൈൽ നമ്പർ. മായ്ക്കാൻ ശൂന്യമാക്കുക.")}</label><input id="ph" inputmode="numeric" maxlength="14" autocomplete="tel" value="${esc(S.x.phone || "")}">
  <div class="toggle" style="margin-top:10px"><input type="checkbox" id="phOk"><label for="phOk" class="grow">${t("I agree that Auto Koottam keeps my number and shows it to my driver or passenger during a ride.", "എന്റെ നമ്പർ Auto Koottam സൂക്ഷിക്കാനും യാത്രാ സമയത്ത് ഡ്രൈവർക്ക് / യാത്രക്കാർക്ക് കാണിക്കാനും ഞാൻ സമ്മതിക്കുന്നു.")}</label></div>`,
  () => send("phone", { n: num10($("ph").value), agree: $("phOk").checked }), t("Save", "സേവ് ചെയ്യുക"));
const pinHtml = () => (!S.x || demo ? "" : rowHtml(t("My PIN", "എന്റെ PIN"), S.x.pin ? "••••" : t("Not set", "നൽകിയിട്ടില്ല"), t("Without it, anyone who knows your auto number can open your login.", "PIN ഇല്ലെങ്കിൽ വണ്ടി നമ്പർ അറിയുന്ന ആർക്കും നിങ്ങളുടെ ലോഗിൻ തുറക്കാം."), "mypin", S.x.pin ? t("Change", "മാറ്റുക") : t("Set", "നൽകുക")));
const askPin = () => modal(t("Choose a PIN", "ഒരു PIN തിരഞ്ഞെടുക്കുക"), `<label class="lbl" for="np">${t("4 to 6 numbers. The committee can reset it.", "4 മുതൽ 6 വരെ അക്കം. കമ്മിറ്റിക്ക് മായ്ക്കാം.")}</label><input id="np" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password">`, () => send("pin", { pin: $("np").value }), t("Save", "സേവ് ചെയ്യുക"));
const fundHtml = () => { const f = S.x?.fund; return !f ? "" : `<div class="block"><b class="h">${t("Emergency fund", "അടിയന്തര ഫണ്ട്")}</b><div class="earn">${f.total < 0 ? "−" : ""}${rupee(Math.abs(f.total))}</div><span class="small">${demo ? t("Sample numbers.", "സാമ്പിൾ കണക്ക്.") : t("A written record. The app does not hold money.", "ഇത് കണക്ക് മാത്രം. ആപ്പ് പണം സൂക്ഷിക്കുന്നില്ല.")}</span>
  ${f.list.map((y) => `<div class="item"><div class="grow"><b class="brk">${esc(y.note)}</b><span class="small">${when(y.at)} · ${esc(y.by)}</span></div><span class="pill ${y.amount > 0 ? "g" : "r"}">${y.amount > 0 ? "+" : "−"}${rupee(Math.abs(y.amount))}</span></div>`).join("") || `<p class="small">${t("No entries yet", "ഇതുവരെ ഒന്നുമില്ല")}</p>`}
  ${S.me.role === "committee" ? `<div class="row" style="margin-top:10px"><button class="btn gb grow" data-a="fundin">${t("Money in", "വരവ്")}</button><button class="btn gb grow" data-a="fundout">${t("Money out", "ചെലവ്")}</button></div>` : ""}</div>`; };
const askFund = (sign) => modal(sign > 0 ? t("Money in", "വരവ്") : t("Money out", "ചെലവ്"), `<label class="lbl" for="fa">${t("Rupees", "രൂപ")}</label><input id="fa" type="number" min="1" max="500000"><label class="lbl" for="fn" style="margin-top:8px">${t("What for? Do not write private health details.", "എന്തിന്? സ്വകാര്യ ആരോഗ്യ വിവരം എഴുതരുത്.")}</label><input id="fn" maxlength="60">
  <p class="small">${t("It cannot be deleted. Fix a mistake with an opposite entry.", "മായ്ക്കാനാവില്ല. തെറ്റിയാൽ എതിർ കണക്ക് ചേർക്കുക.")}</p>`, () => send("fund", { amount: sign * Math.abs(Math.round(+$("fa").value)), note: $("fn").value }), t("Save", "സേവ് ചെയ്യുക"));
const standMoreHtml = () => { const x = S.x; if (!x?.codes || demo) return ""; const own = (k) => (x.codes[k] ? t("own code", "സ്വന്തം കോഡ്") : t("common code", "പൊതു കോഡ്"));
  return `<div class="block"><b class="h">${t("Codes of this stand", "ഈ സ്റ്റാൻഡിന്റെ കോഡുകൾ")}</b>${S.stand.id === 1 ? `<p class="small">${t("These codes also open every stand that has no code of its own.", "സ്വന്തം കോഡില്ലാത്ത എല്ലാ സ്റ്റാൻഡുകളും ഈ കോഡിൽ തുറക്കും.")}</p>` : ""}
    ${["passenger", "driver", "committee"].map((k) => `<div class="item"><div class="grow"><b>${roleName(k)}</b><span class="small">${own(k)}</span></div><button class="btn sm gb" data-a="newcode" data-id="${k}">${t("Change", "മാറ്റുക")}</button></div>`).join("")}</div>
  ${rowHtml(t("Stand's WhatsApp number", "സ്റ്റാൻഡിന്റെ WhatsApp നമ്പർ"), x.wa ? esc(x.wa) : t("Not added", "ചേർത്തിട്ടില്ല"), t("Everyone can see it. Someone at the stand must read the messages.", "എല്ലാവർക്കും കാണാം. സന്ദേശം വായിക്കാൻ സ്റ്റാൻഡിൽ ഒരാൾ വേണം."), "standwa", x.wa ? t("Change", "മാറ്റുക") : t("Add", "ചേർക്കുക"))}
  <div class="block toggle"><input type="checkbox" id="opn" data-a="open" ${x.open ? "checked" : ""}><label for="opn" class="grow">${t("Take bookings from people who sign in with Google", "Google വഴി കയറുന്നവരുടെ ബുക്കിംഗ് എടുക്കുക")}<span class="small">${t("Off: only people with the stand code can book.", "ഓഫ്: സ്റ്റാൻഡ് കോഡ് ഉള്ളവർക്ക് മാത്രം.")}</span></label></div>`; };
const askWa = () => modal(t("Stand's WhatsApp number", "സ്റ്റാൻഡിന്റെ WhatsApp നമ്പർ"), `<label class="lbl" for="wn">${t("10-digit number. Leave empty to remove. Ask its owner first.", "10 അക്ക നമ്പർ. ഒഴിവാക്കാൻ ശൂന്യമാക്കുക. ഉടമയോട് ആദ്യം ചോദിക്കുക.")}</label><input id="wn" inputmode="numeric" maxlength="14" value="${esc(S.x.wa || "")}">`, async () => { const bad = await send("wa", { n: num10($("wn").value) }); if (bad) return bad; loadStands(); }, t("Save", "സേവ് ചെയ്യുക"));
const askCode = (k) => modal(t(`New ${k} code`, `പുതിയ കോഡ്: ${roleName(k)}`), `<label class="lbl" for="nc">${t("6 to 12 letters or numbers. Write it down: it cannot be shown again.", "6 മുതൽ 12 വരെ അക്ഷരമോ അക്കമോ. എഴുതി വെക്കുക, പിന്നീട് കാണാനാവില്ല.")}</label><input id="nc" maxlength="12" autocomplete="off" autocapitalize="off">`, () => send("code", { role: k, code: $("nc").value }), t("Save", "സേവ് ചെയ്യുക"));
function waHtml(s) {
  if (!s.wa || !P.plan || !P.drop) return "";
  const m = `${t("Auto needed (Auto Koottam)", "ഓട്ടോ വേണം (Auto Koottam)")}\n${t("From", "കയറുന്നത്")}: ${place(P.pick.label)} https://www.google.com/maps?q=${P.pick.lat},${P.pick.lng}\n${t("To", "ഇറങ്ങുന്നത്")}: ${place(P.drop.label)}\n${km1(P.plan.km)} · ${rupee(fareFor(P.plan.km, fareOf(s)))}`;
  return `<a class="btn gb wide" style="margin-top:8px" target="_blank" rel="noopener" href="https://wa.me/91${esc(s.wa)}?text=${encodeURIComponent(m)}">${t("Ask the stand on WhatsApp", "WhatsApp-ൽ സ്റ്റാൻഡിനോട് ചോദിക്കുക")}</a>`;
}

/* what the field test wants to know */
const askHtml = (q, en, ml) => { if (!S.x?.ans || demo) return ""; const v = S.x.ans[q];
  return `<div class="block ask"><b>${t(en, ml)}</b><div class="row">${[[true, t("Yes", "അതെ")], [false, t("No", "ഇല്ല")]].map(([y, l]) => `<button class="btn ${v === y ? "kb" : "gb"} grow" data-a="answer" data-q="${q}" data-y="${y}" aria-pressed="${v === y}">${l}</button>`).join("")}</div>${v === undefined ? "" : `<span class="small">${t("Thank you. You can change it.", "നന്ദി. മാറ്റാം.")}</span>`}</div>`; };
const WHY = { late: ["The auto was late", "ഓട്ടോ വൈകി"], other_auto: ["Got another auto", "മറ്റൊരു ഓട്ടോ കിട്ടി"], far: ["The driver is too far", "ഡ്രൈവർ ദൂരെയാണ്"], plan: ["My plan changed", "പ്ലാൻ മാറി"], other: ["Other", "മറ്റുള്ളവ"] };
const GOAL = { drivers: 10, rides: 50, again: 60 }; // the same goals as in the pitch
function resultsHtml() {
  const x = S.x.results, pct = (a, b) => (b ? Math.round(a / b * 100) : 0), back = pct(x.repeat, x.riders);
  const bar = (l, v, goal, txt) => `<div class="goal"><div class="row"><b class="grow">${l}</b><span class="pill ${v >= goal ? "g" : ""}">${txt}</span></div><div class="cd"><i style="width:${Math.min(100, v / goal * 100)}%"></i></div></div>`;
  const line = (l, v) => `<div class="item"><span class="grow">${l}</span><b>${v}</b></div>`, yes = ([y, n]) => (n ? t(`${y} of ${n}`, `${n} ൽ ${y}`) : t("no answers yet", "ഉത്തരമില്ല"));
  const ok = [x.drivers >= GOAL.drivers, x.paid >= GOAL.rides, x.riders > 0 && back >= GOAL.again].filter(Boolean).length;
  return `<h2 class="ttl">${t("Is it needed?", "ഇത് വേണോ?")}</h2>
  <div class="block wide-row"><p class="status">${ok === 3 ? t("All 3 goals reached. Go on.", "3 ലക്ഷ്യവും എത്തി. മുന്നോട്ട് പോകാം.") : t(`${ok} of 3 goals reached`, `3 ൽ ${ok} ലക്ഷ്യം എത്തി`)}</p>
    ${bar(t("Approved drivers", "അംഗീകരിച്ച ഡ്രൈവർമാർ"), x.drivers, GOAL.drivers, `${x.drivers} / ${GOAL.drivers}`)}${bar(t("Rides finished", "പൂർത്തിയായ യാത്രകൾ"), x.paid, GOAL.rides, `${x.paid} / ${GOAL.rides}`)}
    ${bar(t("Passengers who rode again", "വീണ്ടും യാത്ര ചെയ്തവർ"), back, GOAL.again, `${x.repeat} / ${x.riders} · ${back}%`)}
    <span class="small">${x.since ? t("Since ", "തുടക്കം: ") + when(x.since) + ". " : ""}${t("Goals: 10 drivers, 50 rides, 6 of 10 passengers ride again. Delete your own practice rides in Settings before the test starts.", "ലക്ഷ്യം: 10 ഡ്രൈവർ, 50 യാത്ര, 10 ൽ 6 പേർ വീണ്ടും. ടെസ്റ്റ് തുടങ്ങും മുമ്പ് നിങ്ങളുടെ പരിശീലന യാത്രകൾ ക്രമീകരണത്തിൽ മായ്ക്കുക.")}</span></div>
  <div class="block"><b class="h">${t("What people say", "ആളുകൾ പറയുന്നത്")}</b>${line(t("Passengers: would book again", "യാത്രക്കാർ: വീണ്ടും ബുക്ക് ചെയ്യും"), yes(x.again))}${line(t(`Drivers: would pay ₹${S.stand.fee} a month`, `ഡ്രൈവർമാർ: മാസം ₹${S.stand.fee} നൽകും`), yes(x.pay))}${line(t("Average rating", "ശരാശരി റേറ്റിംഗ്"), x.stars ? x.stars + " ★" : "–")}</div>
  <div class="block"><b class="h">${t("How it went", "എങ്ങനെ പോയി")}</b>${line(t("Rides asked", "ചോദിച്ച യാത്രകൾ"), x.asked)}${line(t("Drivers who gave a ride", "യാത്ര നൽകിയ ഡ്രൈവർമാർ"), x.drove)}${line(t("Average time until a driver accepts", "ഡ്രൈവർ സ്വീകരിക്കാൻ ശരാശരി സമയം"), x.wait == null ? "–" : `${x.wait} ${t("s", "സെ.")}`)}${line(t("No driver took it", "ആരും എടുത്തില്ല"), x.none)}${line(t("Wanted an auto when none was free", "ഓട്ടോ ഇല്ലാത്തപ്പോൾ ചോദിച്ചത്"), x.wants)}${line(t("Cancelled", "റദ്ദാക്കിയത്"), x.cancelled)}${Object.entries(x.why).map(([k, n]) => line(`<span class="small">· ${t(...(WHY[k] || WHY.other))}</span>`, n)).join("")}</div>
  <div class="block"><button class="btn kb wide" data-a="sharesum">${t("Share these results", "ഫലം പങ്കിടുക")}</button></div>`;
}
const resultsText = () => { const x = S.x.results; return `Auto Koottam test, ${S.stand.name}\nDrivers ${x.drivers}/${GOAL.drivers}, rides ${x.paid}/${GOAL.rides}, passengers who rode again ${x.repeat}/${x.riders}\nWould book again: ${x.again.join("/")}. Drivers who would pay Rs ${S.stand.fee}: ${x.pay.join("/")}\nAsked ${x.asked}, no driver ${x.none}, cancelled ${x.cancelled}, wanted when no auto ${x.wants}`; };

/* poster with the stand's QR */
const posterUrl = () => `${location.origin}/?s=${S.stand.id}-${S.x.qr}`;
const showPoster = () => modal(t("Poster for the stand", "സ്റ്റാൻഡിലെ പോസ്റ്റർ"), `<div class="poster" id="poster"><b class="pt">Auto <span>Koottam</span></b><p class="p1">ഓട്ടോ വേണോ? സ്കാൻ ചെയ്യൂ</p><div class="qr">${qrSvg(posterUrl())}</div><p class="p2">Need an auto? Scan and book</p><p class="p3">${esc(S.stand.ml || S.stand.name)}<br>യാത്രയ്ക്കു മുമ്പേ മീറ്റർ നിരക്ക് · Meter fare before you ride</p><p class="p4">Student test · AKM HSS Kottoor</p></div>
  <div class="row"><button class="btn yb grow" id="pPrint">${t("Print", "പ്രിന്റ്")}</button><button class="btn gb grow" id="pShare">${t("Share the link", "ലിങ്ക് പങ്കിടുക")}</button></div><button class="btn gb wide" id="pNew" style="margin-top:8px">${t("Make a new QR (the old one stops)", "പുതിയ QR (പഴയത് പ്രവർത്തിക്കില്ല)")}</button><p class="small">${t("Anyone who scans it can book here without a code. If somebody misuses it, make a new QR.", "സ്കാൻ ചെയ്യുന്ന ആർക്കും കോഡില്ലാതെ ഇവിടെ ബുക്ക് ചെയ്യാം. ദുരുപയോഗം കണ്ടാൽ പുതിയ QR ഉണ്ടാക്കുക.")}</p>`);
$("mBody").addEventListener("click", async (e) => {
  const id = e.target.closest("button")?.id;
  if (id === "pPrint") print();
  if (id === "pShare") shareText(posterUrl());
  if (id === "pNew") { const bad = await send("newqr"); bad ? toast(bad) : showPoster(); }
});
const fareOf = (s) => s?.fare || S?.stand.fare || FARE;
const fareTxt = ([m, b, k]) => t(`₹${m} up to ${b} km, then ₹${k} a km`, `${b} കി.മീ. വരെ ₹${m}, ശേഷം കി.മീ. ₹${k}`);
const testHtml = () => (S.x?.qr ? `<div class="block"><b class="h">${t("Poster with QR", "QR പോസ്റ്റർ")}</b><p class="small">${t("Passengers scan it and book without a code.", "യാത്രക്കാർക്ക് സ്കാൻ ചെയ്ത് കോഡില്ലാതെ ബുക്ക് ചെയ്യാം.")}</p><button class="btn yb wide" data-a="poster">${t("Open the poster", "പോസ്റ്റർ തുറക്കുക")}</button></div>
  ${rowHtml(t("Government meter fare", "സർക്കാർ മീറ്റർ നിരക്ക്"), fareTxt(fareOf(S.stand)), t("Change it only when the government fare changes.", "സർക്കാർ നിരക്ക് മാറുമ്പോൾ മാത്രം മാറ്റുക."), "fareset", t("Change", "മാറ്റുക"))}` : "");
const askFare = () => { const [m, b, k] = fareOf(S.stand), f = (id, l, v) => `<label class="lbl" for="${id}">${l}</label><input id="${id}" type="number" step="any" value="${v}">`;
  modal(t("Government meter fare", "സർക്കാർ മീറ്റർ നിരക്ക്"), `${f("f1", t("Minimum fare ₹", "കുറഞ്ഞ നിരക്ക് ₹"), m)}${f("f2", t("Km in the minimum fare", "കുറഞ്ഞ നിരക്കിലെ കി.മീ."), b)}${f("f3", t("₹ for each km after that", "ശേഷം ഓരോ കി.മീ. ₹"), k)}`, async () => { const bad = await send("fare", { min: +$("f1").value, base: +$("f2").value, km: +$("f3").value }); if (bad) return bad; loadStands(); }, t("Save", "സേവ് ചെയ്യുക")); };
const approve = (u) => modal(t("Seen the papers?", "രേഖകൾ നോക്കിയോ?"), `<p class="small">${t("Look at the real papers of this driver. The app does not keep copies.", "ഡ്രൈവറുടെ യഥാർത്ഥ രേഖകൾ നോക്കുക. ആപ്പ് പകർപ്പ് സൂക്ഷിക്കുന്നില്ല.")}</p>${[t("Driving licence and badge", "ലൈസൻസും ബാഡ്ജും"), t("Permit", "പെർമിറ്റ്"), t("Insurance", "ഇൻഷുറൻസ്")].map((l, i) => `<div class="toggle"><input type="checkbox" class="doc" id="doc${i}"><label for="doc${i}" class="grow">${l}</label></div>`).join("")}`,
  () => ([...document.querySelectorAll(".doc")].every((x) => x.checked) ? send("approve", { user: u }) : t("Tick all three first", "മൂന്നും ടിക്ക് ചെയ്യുക")), t("Approve", "അംഗീകരിക്കുക"));
const askCancel = () => modal(t("Cancel this ride?", "ഈ യാത്ര റദ്ദാക്കണോ?"), `<p>${t("Why?", "എന്തുകൊണ്ട്?")}</p>${Object.entries(WHY).map(([k, l], i) => `<div class="toggle"><input type="radio" name="why" id="w-${k}" value="${k}"><label for="w-${k}" class="grow">${t(...l)}</label></div>`).join("")}`, () => send("cancel", { why: document.querySelector("[name=why]:checked")?.value }), t("Cancel ride", "റദ്ദാക്കുക"));

/* notifications for a locked phone */
const canPush = () => !demo && VAPID_PUBLIC && S?.x && "serviceWorker" in navigator && "PushManager" in window;
const pushHtml = () => (canPush() ? toggle("push", S.x.push, "Tell me when the phone is locked", "ഫോൺ ലോക്ക് ആയാലും അറിയിക്കുക", "Keeps your place in the queue for 30 minutes.", "30 മിനിറ്റ് വരെ ക്യൂവിലെ സ്ഥാനം നിലനിർത്തും.") : "");
async function setPush(on) {
  if (!on) { const g = await navigator.serviceWorker.getRegistration(); await (await g?.pushManager.getSubscription())?.unsubscribe(); return send("push", {}); }
  if ((await Notification.requestPermission()) !== "granted") return t("Notifications are blocked on this phone", "ഈ ഫോണിൽ അറിയിപ്പുകൾ തടഞ്ഞിരിക്കുന്നു");
  try {
    await navigator.serviceWorker.register("sw.js"); const g = await navigator.serviceWorker.ready;
    const k = Uint8Array.from(atob(VAPID_PUBLIC.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const j = (await g.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k })).toJSON();
    return send("push", { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth });
  } catch (e) { return t("Could not switch on notifications", "അറിയിപ്പ് ഓൺ ചെയ്യാനായില്ല"); }
}

/* Google login, for passengers only. Google is used once; after that the app's own login is used. */
const googleClient = () => window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: "auto-koottam-google", flowType: "pkce" } });
async function googleStart() {
  wait($("gGo"), true); store.set("auto-koottam-stand", $("jStand").value);
  const { error } = await googleClient().auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + "/?google=1" } });
  if (error) { wait($("gGo"), false); $("jErr").textContent = t("Google login did not start. Try again.", "Google ലോഗിൻ തുടങ്ങിയില്ല. വീണ്ടും ശ്രമിക്കുക."); }
}
async function googleBack() {
  boot(t("Connecting…", "ബന്ധിപ്പിക്കുന്നു…"));
  let bad = t("Google login did not finish. Try again.", "Google ലോഗിൻ പൂർത്തിയായില്ല. വീണ്ടും ശ്രമിക്കുക.");
  try {
    const g = googleClient(), u = (await g.auth.getSession()).data.session?.user;
    if (u) {
      const { data } = await g.rpc("ak_join_google", { p_name: u.user_metadata?.full_name || u.user_metadata?.name || "", p_stand: +store.get("auto-koottam-stand") || null });
      await g.auth.signOut({ scope: "local" });
      if (data?.token) { history.replaceState(null, "", location.pathname); return useLogin(data.token); }
      if (data?.error) bad = serverText(data.error);
    }
  } catch (e) { /* the message below is shown */ }
  history.replaceState(null, "", location.pathname); showJoin(bad);
}

/* ---------- choosing a stand ---------- */
const frees = (id) => (S?.frees?.[id] | 0);
function standList(q = "") {
  const from = S.me.role === "passenger" ? P.pick : S.stand, k = q.trim().toLowerCase();
  const l = STANDS.filter((s) => (s.ready || S.me.role === "committee") && (!k || (s.name + (s.ml || "") + s.district).toLowerCase().includes(k))).map((s) => ({ s, d: haversineKm(from, s) }));
  l.sort((a, b) => a.d - b.d);
  return l.map(({ s, d }) => `<li><button data-stand="${s.id}"><b>${esc(sName(s))}</b><span>${s.ready ? `${s.district} · ${km1(d)}${S.me.role === "passenger" ? " · " + t(`${frees(s.id)} free`, `${frees(s.id)} ഓട്ടോ`) : ""}` : t("Location not set", "സ്ഥാനം നൽകിയിട്ടില്ല")}</span></button></li>`).join("") || `<li class="none">${t("No stand found", "സ്റ്റാൻഡ് കണ്ടെത്തിയില്ല")}</li>`;
}
function openStands() {
  modal(t("Choose a stand", "സ്റ്റാൻഡ് തിരഞ്ഞെടുക്കുക"), `<input id="sq" autocomplete="off" placeholder="${t("Search a stand", "സ്റ്റാൻഡ് തിരയുക")}"><ul class="results stands" id="slist">${standList()}</ul>${S.me.role === "driver" ? `<p class="small">${t("The new stand's committee must approve you.", "പുതിയ സ്റ്റാൻഡിലെ കമ്മിറ്റി നിങ്ങളെ അംഗീകരിക്കണം.")}</p>` : ""}`, false);
  $("sq").oninput = () => { $("slist").innerHTML = standList($("sq").value); };
  $("slist").onclick = async (e) => {
    const b = e.target.closest("[data-stand]"); if (!b) return;
    const id = +b.dataset.stand;
    if (S.me.role === "passenger") { closeModal(); return pickStand(id); }
    if (await act("mystand", { id }, b)) { store.set("auto-koottam-stand", id); closeModal(); map?.fit([S.stand], "s" + S.stand.lat); }
  };
}

/* ---------- passenger ---------- */
const pStand = () => STANDS.find((s) => s.id === (P.stand || S.stand.id)) || S.stand;
function pickStand(id) {
  P.stand = id; store.set("auto-koottam-stand", id);
  if (!P.moved) homePick();
  map?.setStand(pStand()); $("hdStand").textContent = sName(pStand()); plan();
}
function homePick() { const s = pStand(); P.pick = haversineKm(s, STAND) < 0.05 ? { ...DEFAULT_PICKUP } : { lat: s.lat + 0.002, lng: s.lng + 0.002, label: "Near the stand" }; }
const near = (f = () => true) => STANDS.filter((s) => s.ready && f(s)).map((s) => ({ s, d: haversineKm(P.pick, s) })).sort((a, b) => a.d - b.d)[0];

const searchHtml = () => `
  <div class="block" id="pSearch">
    <label for="dest" class="lbl">${t("Where to?", "എവിടേക്ക്?")}</label>
    <div class="search"><input id="dest" autocomplete="off" enterkeyhint="search" placeholder="${t("Search a place", "സ്ഥലം തിരയുക")}">
      <button class="btn kb mic" data-a="voice" id="voice" aria-label="${t("Speak in Malayalam", "മലയാളത്തിൽ പറയുക")}"><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-2.1A7 7 0 0 0 19 12h-2Z"/></svg></button></div>
    <ul id="results" class="results" hidden></ul>
    <div class="chips">${PLACES.map((p) => `<button class="chip" data-place="${p.id}">${esc(t(p.n, p.ml))}</button>`).join("")}${recent.map((p, i) => `<button class="chip" data-rec="${i}">↺ ${esc(place(p.n))}</button>`).join("")}</div>
    <p class="small" id="voiceMsg"></p><p class="small">${t("Pickup", "കയറുന്ന സ്ഥലം")}: <b id="pickLbl"></b></p>
  </div><div id="pFare" class="block" hidden></div><div id="pStandBox"></div>`;

function renderPassenger() {
  const r = S.ride;
  if (tab !== "home") { if (draw(tab === "trips" ? tripsHtml() : `${accTitle()}${accountHtml()}${r ? "" : standHtml(pStand())}${phoneHtml()}${homeHtml()}${loginsHtml()}${footHtml()}`)) { ride3D?.dispose(); ride3D = null; } return; }
  map?.setQueue(r ? S.free : frees(pStand().id));
  if (!r) {
    if (!P.moved) homePick();
    if (draw(searchHtml())) { ride3D?.dispose(); ride3D = null; map?.setRoutes(null, null); map?.setMover(null); $("dest").value = P.drop ? place(P.drop.label) : ""; plan(); }
    renderFare(); return;
  }
  const d = r.driver, nm = d ? esc(d.name) : "", to = esc(place(r.dest.label));
  const msg = {
    offer: d ? t(`Request sent to #${d.pos || 1} in the queue: ${nm}…`, `ക്യൂവിലെ #${d.pos || 1} ${nm} ന് അയച്ചു…`) : t("All drivers are looking at other requests. Please wait…", "എല്ലാ ഡ്രൈവർമാരും മറ്റ് യാത്രകൾ നോക്കുകയാണ്. കാത്തിരിക്കുക…"),
    none: S.free ? t("Every free driver skipped this ride. Try again.", "ആരും ഈ യാത്ര എടുത്തില്ല. വീണ്ടും ശ്രമിക്കുക.") : t("No auto is on duty now. Try again in a minute.", "ഇപ്പോൾ ഓട്ടോ ഇല്ല. അൽപ്പം കഴിഞ്ഞ് ശ്രമിക്കുക."),
    coming: t(`${nm} accepted and is coming`, `${nm} വരുന്നു`), arrived: t(`${nm} is here. Beep beep!`, `${nm} എത്തി. ബീപ് ബീപ്!`), trip: t(`On the way to ${to}`, `${to} വരെ യാത്രയിലാണ്`),
    reached: r.upi ? t(`Pay ${nm} by UPI`, `${nm} ന് UPI വഴി നൽകുക`) : t(`Reached. Pay ${nm} ${rupee(r.fare)}`, `എത്തി. ${nm} ന് ${rupee(r.fare)} നൽകുക`), paid: t("Ride complete", "യാത്ര പൂർത്തിയായി") + " · " + paidBy(r.payBy),
  }[r.stage];
  const live = d && ["coming", "arrived", "trip"].includes(r.stage), see = live || r.stage === "offer", taken = d && !["offer", "none"].includes(r.stage);
  // The 3D view stays; only the text part is redrawn.
  if (draw(`<div class="block" data-r="${r.id}${see ? "t" : ""}">${see ? `<div class="ride3d stage3d ${r.stage === "offer" ? "find" : ""}" id="r3"><img src="assets/auto.png" alt=""><canvas id="rideCanvas" aria-label="3D auto"></canvas><span class="spin" aria-hidden="true"></span></div>` : ""}<div id="info"></div></div>`)) { ride3D?.dispose(); ride3D = null; if (see) init3D(taken ? d : null); }
  const html = `${stepBar(r.stage)}<p class="status">${msg}</p>
    ${r.upi ? payHtml(r, true) : ""}
    ${taken ? `<div class="driver-row"><div class="av">${esc(d.name[0])}</div><div class="grow"><b>${nm}</b><span class="small">${d.stars ? d.stars + " ★" : t("New driver", "പുതിയ ഡ്രൈവർ")}${d.sticker ? ` · “${esc(d.sticker)}”` : ""}</span></div><span class="plate">${esc(d.auto)}</span></div>` : ""}
    ${r.upi ? "" : `<div class="fare-mini"><span>${rupee(r.fare)}</span><span class="small">${km1(r.km)} · ${t("meter fare, no commission", "മീറ്റർ നിരക്ക്, കമ്മീഷൻ ഇല്ല")}</span></div>`}
    ${r.stage === "paid" ? `<p class="lbl">${t("Rate your ride", "യാത്ര എങ്ങനെയുണ്ടായിരുന്നു?")}</p><div class="stars">${[1, 2, 3, 4, 5].map((n) => `<button class="star${r.rating >= n ? " on" : ""}" data-star="${n}" aria-label="${n} ★">★</button>`).join("")}</div>
      <button class="btn gb wide" data-a="report" ${r.reported ? "disabled" : ""}>${r.reported ? t("Sent to the committee", "കമ്മിറ്റിക്ക് അയച്ചു") : t("Report refusal or overcharge", "പരാതി: യാത്ര നിരസിച്ചു / അധിക നിരക്ക്")}</button>
      <div class="row"><button class="btn gb grow" data-a="bill">${t("Share the bill", "ബിൽ പങ്കിടുക")}</button>${feedHtml().replace("wide", "grow")}</div>` : ""}
    ${r.stage === "paid" ? askHtml("again", "Would you book with this app again?", "ഇനിയും ഈ ആപ്പിൽ ബുക്ക് ചെയ്യുമോ?") : ""}
    ${["paid", "none"].includes(r.stage) ? `<button class="btn yb wide big" data-a="close">${r.stage === "paid" ? t("Book another ride", "മറ്റൊരു യാത്ര") : t("Try again", "വീണ്ടും ശ്രമിക്കുക")}</button>` : ""}
    <div class="row acts">${live ? `<button class="btn sos grow" data-a="sos">SOS</button><button class="btn gb grow" data-a="share">${t("Share trip", "പങ്കിടുക")}</button>` : ""}${callHtml()}
    ${["offer", "coming", "arrived"].includes(r.stage) ? `<button class="btn gb grow" data-a="cancel">${t("Cancel", "റദ്ദാക്കുക")}</button>` : ""}</div>`;
  if ($("info").dataset.h !== html) { $("info").innerHTML = html; $("info").dataset.h = html; }
  $("r3")?.classList.toggle("find", r.stage === "offer");
  if (ride3D) { ride3D.drive(["offer", "coming", "trip"].includes(r.stage)); const k = taken ? d.auto : ""; if (k !== auto3) { auto3 = k; ride3D.setSticker(taken ? d.sticker || d.name : "", taken ? d.auto : ""); } }
  showRide(r);
}
let auto3 = ""; // number plate on the 3D auto now
async function init3D(d) {
  auto3 = d?.auto || "";
  const c = $("rideCanvas"), a = await start3D(c, { sticker: d ? d.sticker || d.name : "", plate: d?.auto || "", fov: 23, angle: -0.2 });
  if (!a) return; if (!c.isConnected || ride3D) return a.dispose();
  ride3D = a; ride3D.drive(["offer", "coming", "trip"].includes(S.ride?.stage));
}
function showRide(r) {
  map?.setPick(r.pick); map?.setDrop(r.dest);
  map?.setRoutes(["offer", "coming", "arrived"].includes(r.stage) ? r.pathPick : null, r.pathTrip);
  map?.fit([r.from, r.pick, r.dest, ...(r.pathTrip || [])], "r" + r.id);
}

/* ---------- UPI: the QR carries the driver's UPI ID and the fare; money goes straight to the driver ---------- */
const upiLink = (r) => `upi://pay?pa=${r.upi}&pn=${encodeURIComponent(r.driver.name)}&am=${(+r.fare).toFixed(2)}&cu=INR&tn=${encodeURIComponent("Auto Koottam ride " + r.id)}`;
// In demo mode the QR is plain text, so no UPI app can send money with it.
const payCode = (r) => (demo ? `AUTO KOOTTAM DEMO. Not a payment. Rs ${r.fare}` : upiLink(r));
function qrSvg(text) { const q = window.qrcode(0, "M"); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 12, scalable: true }); }
const phone = matchMedia("(pointer: coarse)").matches;
function payHtml(r, passenger) {
  return `<div class="pay"><div class="payamt">${rupee(r.fare)}</div><div class="qr" role="img" aria-label="UPI QR ${rupee(r.fare)}">${qrSvg(payCode(r))}</div>
    <b>${esc(r.driver.name)}</b><span class="small">${esc(r.upi)}</span>
    ${demo ? `<p class="claimed">${t("Demo QR: it cannot take money.", "ഡെമോ QR: ഇതിൽ പണം പോകില്ല.")}</p>` : ""}
    ${passenger ? `${phone && !demo ? `<a class="btn kb wide" href="${esc(upiLink(r))}">${t("Open my UPI app", "എന്റെ UPI ആപ്പ് തുറക്കുക")}</a>` : ""}
      <p class="small">${demo ? t("Press the button to see the next step.", "അടുത്ത ഘട്ടം കാണാൻ ബട്ടൺ അമർത്തുക.") : t("Scan with any UPI app. Check the name and the amount before you pay.", "ഏത് UPI ആപ്പിലും സ്കാൻ ചെയ്യാം. പേരും തുകയും നോക്കിയ ശേഷം നൽകുക.")}</p>
      <button class="btn yb wide big" data-a="claim" ${r.claimed ? "disabled" : ""}>${r.claimed ? t("Waiting for the driver to confirm…", "ഡ്രൈവർ ഉറപ്പാക്കാൻ കാത്തിരിക്കുന്നു…") : t("I have paid", "ഞാൻ പണം നൽകി")}</button>`
    : `<p class="small">${t("Ask the passenger to scan this.", "യാത്രക്കാരോട് ഇത് സ്കാൻ ചെയ്യാൻ പറയുക.")}</p>`}</div>`;
}

function dropPlace() { P.drop = null; P.plan = null; P.planId++; map?.setDrop(null); map?.setRoutes(null, null); renderFare(); }
function onTap(p) {
  if (S?.ride || tab !== "home" || !$("dest")) return;
  if (P.tap === "pickup") { P.pick = { ...p, label: "Point on map" }; P.moved = true; nearestStand(); }
  else { P.drop = { ...p, label: "Point on map" }; $("dest").value = place("Point on map"); $("results").hidden = true; }
  plan();
}
// When the pickup moves far from the chosen stand, use the nearest stand.
function nearestStand() { const n = near(); if (n && n.s.id !== pStand().id) { P.stand = n.s.id; map?.setStand(n.s); $("hdStand").textContent = sName(n.s); toast(t("Nearest stand: ", "അടുത്തുള്ള സ്റ്റാൻഡ്: ") + sName(n.s)); } }
$("tapMode").onclick = () => { P.tap = P.tap === "drop" ? "pickup" : "drop"; texts(); };
$("locBtn").onclick = async () => {
  wait($("locBtn"), true);
  try { P.pick = { ...(await getPos()), label: "Your location" }; P.moved = true; map?.setMe(P.pick); nearestStand(); plan(); } catch (e) { toast(t("Location was refused. Tap the map to set pickup.", "ലൊക്കേഷൻ കിട്ടിയില്ല. മാപ്പിൽ തൊട്ട് കയറുന്ന സ്ഥലം നൽകുക.")); }
  wait($("locBtn"), false);
};
function setDrop(p) { document.activeElement?.blur(); P.drop = { lat: p.lat, lng: p.lng, label: p.n }; $("dest").value = place(p.n); $("results").hidden = true; plan(); }
async function plan() {
  map?.setPick(P.pick); map?.setDrop(P.drop); map?.setRoutes(null, null);
  if ($("pickLbl")) $("pickLbl").textContent = place(P.pick.label);
  const s = pStand();
  if (!P.drop) { P.plan = null; map?.fit([s, P.pick], "p" + s.id + P.pick.lat); return renderFare(); }
  const id = ++P.planId; P.plan = null; renderFare();
  map?.fit([s, P.pick, P.drop], "wait" + id);
  const r = await route(P.pick, P.drop);
  if (id !== P.planId || S?.ride) return;
  P.plan = r; map?.setRoutes(null, r.path); map?.fit([s, P.pick, P.drop, ...r.path], "plan" + id); renderFare();
}
function put(box, html) { if (box && box.dataset.h !== html) { box.innerHTML = html; box.dataset.h = html; } }
function renderFare() {
  const box = $("pFare"); if (!box || !S) return;
  const s = pStand(), free = frees(s.id), d = haversineKm(P.pick, s), other = free ? null : near((x) => frees(x.id) > 0), tooFar = d > 25;
  put($("pStandBox"), `<div class="block row"><div class="grow"><span class="lbl">${t("Auto comes from", "ഓട്ടോ വരുന്നത്")}</span><b>${esc(sName(s))}</b><span class="small">${t(`${free} auto${free === 1 ? "" : "s"} free`, `${free} ഓട്ടോ ഒഴിവുണ്ട്`)} · ${km1(d)}${s.approx ? " · " + t("approximate place", "ഏകദേശ സ്ഥാനം") : ""}</span></div><button class="btn sm gb" data-a="stands">${t("Change", "മാറ്റുക")}</button></div>
    ${other && other.d <= 25 ? `<button class="btn gb wide" data-a="use" data-id="${other.s.id}" style="margin-top:10px">${t(`Use ${esc(sName(other.s))}: ${frees(other.s.id)} free, ${km1(other.d)}`, `${esc(sName(other.s))}: ${frees(other.s.id)} ഓട്ടോ, ${km1(other.d)}`)}</button>` : ""}`);
  box.hidden = !P.drop; $("pSearch").classList.toggle("has", !!P.drop && document.activeElement?.id !== "dest"); if (!P.drop) return;
  if (P.watch && free) { P.watch = false; beep([660, 880, 1100], "sine"); navigator.vibrate?.([200, 100, 200]); toast(t("An auto is free now. Book it.", "ഇപ്പോൾ ഓട്ടോ ഉണ്ട്. ബുക്ക് ചെയ്യൂ.")); }
  const fr = fareOf(s), far = P.plan && P.plan.km > 60, can = free && !P.booking && !tooFar;
  put(box, !P.plan ? `<p class="status"><span class="dotload"></span> ${t("Finding the road…", "വഴി കണ്ടെത്തുന്നു…")}</p>` : far ? `<p class="status">${t("Too far. Choose a place within 60 km.", "ദൂരം കൂടുതലാണ്. 60 കി.മീ. ഉള്ളിലുള്ള സ്ഥലം തിരഞ്ഞെടുക്കുക.")}</p>` : `
    <div class="fare"><div><span class="lbl">${t("Meter fare, before you ride", "യാത്രയ്ക്കു മുമ്പേ മീറ്റർ നിരക്ക്")}</span><div class="price">${rupee(fareFor(P.plan.km, fr))}</div>
      <span class="small">${km1(P.plan.km)} · ${t(`about ${P.plan.min} min`, `ഏകദേശം ${P.plan.min} മിനിറ്റ്`)}${P.plan.real ? "" : t(" (estimate)", " (ഏകദേശം)")}</span></div>
      <div class="badges"><span class="pill">${t("No surge", "അധിക നിരക്കില്ല")}</span><span class="pill g">${t("Full fare to driver", "മുഴുവൻ തുകയും ഡ്രൈവർക്ക്")}</span></div></div>
    <details class="how"><summary>${t("How is this counted?", "ഇത് എങ്ങനെ കണക്കാക്കി?")}</summary><p class="small">${P.plan.km <= fr[1] ? t(`Minimum fare up to ${fr[1]} km: ₹${fr[0]}`, `${fr[1]} കി.മീ. വരെ കുറഞ്ഞ നിരക്ക്: ₹${fr[0]}`) : t(`₹${fr[0]} for the first ${fr[1]} km + ${(P.plan.km - fr[1]).toFixed(2)} km × ₹${fr[2]}`, `ആദ്യ ${fr[1]} കി.മീ. ₹${fr[0]} + ${(P.plan.km - fr[1]).toFixed(2)} കി.മീ. × ₹${fr[2]}`)}</p></details>
    <input id="pNote" class="note" maxlength="60" autocomplete="off" placeholder="${t("Landmark, if you like: near the mosque", "അടയാളം (വേണമെങ്കിൽ): പള്ളിക്കു മുന്നിൽ")}" aria-label="${t("Landmark at the pickup", "കയറുന്ന സ്ഥലത്തെ അടയാളം")}">
    ${!free && !tooFar && !P.booking ? `<button class="btn yb wide big" data-a="want" ${P.watch ? "disabled" : ""}>${P.watch ? `<span class="dotload"></span> ${t("Waiting for a free auto. Keep this open.", "ഓട്ടോ കാത്തിരിക്കുന്നു. ഇത് തുറന്നു വെക്കുക.")}` : t("No auto now. Tell me when one is free", "ഇപ്പോൾ ഓട്ടോ ഇല്ല. വരുമ്പോൾ അറിയിക്കൂ")}</button>` : `<button class="btn yb wide big${P.booking ? " wait" : ""}" data-a="book" ${can ? "" : "disabled"}>${P.booking ? t("Booking…", "ബുക്ക് ചെയ്യുന്നു…") : tooFar ? t("Stand is too far", "സ്റ്റാൻഡ് ദൂരെയാണ്") : free ? t("Book auto", "ഓട്ടോ ബുക്ക് ചെയ്യുക") : ""}</button>`}${waHtml(s)}`);
  if ($("pNote") && $("pNote") !== document.activeElement) $("pNote").value = P.note;
}
const thin = (path) => { const n = Math.ceil(path.length / 150); return path.filter((_, i) => i % n === 0 || i === path.length - 1).map((p) => p.map((v) => +v.toFixed(5))); };
async function book() {
  const s = pStand(), pick = P.pick, drop = P.drop, pl = P.plan; if (!drop || !pl) return;
  const fare = fareFor(Math.round(pl.km * 1e6) / 1e6, fareOf(s));
  P.booking = true; renderFare();
  const a = await route(s, pick);
  const bad = P.drop !== drop ? " " : await send("book", { stand: s.id, pick: { ...pick, note: P.note }, dest: drop, km: Math.round(pl.km * 1e6) / 1e6, fare, pathPick: thin(a.path), pathTrip: thin(pl.path) });
  P.booking = false;
  if (!bad) { keepPlace(drop); P.drop = null; P.plan = null; P.stand = 0; P.note = ""; } else { if (/^The fare|^നിരക്ക് മാറി/.test(bad)) loadStands(); if (bad.trim()) toast(bad); renderFare(); }
}
let sT = 0, found = [];
$("sheet").addEventListener("focusin", (e) => { if (e.target.id === "dest") { $("pSearch").classList.remove("has"); e.target.select(); } });
$("sheet").addEventListener("focusout", (e) => { if (e.target.id === "dest") setTimeout(renderFare, 200); });
$("sheet").addEventListener("keydown", (e) => { if (e.target.id === "dest" && e.key === "Enter" && found.length && !$("results").hidden) setDrop(found[0]); });
$("sheet").addEventListener("input", (e) => {
  if (e.target.id === "pNote") { P.note = e.target.value; return; }
  if (e.target.id !== "dest") return;
  const q = e.target.value.trim(); clearTimeout(sT);
  dropPlace(); // the old fare must never stay under a new name
  if (q.length < 2) { found = []; $("results").hidden = true; return; }
  const local = PLACES.filter((p) => (p.n + p.ml + p.keys.join(" ")).toLowerCase().includes(q.toLowerCase()));
  local.push(...STANDS.filter((s) => s.ready && ((s.ml || "") + s.name).toLowerCase().includes(q.toLowerCase()) && !local.some((l) => haversineKm(l, s) < 0.3)).map((s) => ({ n: s.name, ml: s.ml, lat: s.lat, lng: s.lng })).slice(0, 4));
  local.push(...townSearch(q, P.pick).filter((x) => !local.some((l) => haversineKm(l, x) < 2)));
  const list = (l, last, down) => {
    if (!$("results")) return; found = l.slice(0, 8); $("results").hidden = !found.length && !last;
    $("results").innerHTML = found.map((r, i) => `<li><button data-r="${i}"><b>${esc(t(r.n, r.ml))}</b><span>${esc(r.ml ? t(r.ml, r.n) : r.full)}</span></button></li>`).join("") || `<li class="none">${down ? t("Place search is not answering now. Tap the place on the map.", "സ്ഥലം തിരയൽ ഇപ്പോൾ പ്രവർത്തിക്കുന്നില്ല. മാപ്പിൽ സ്ഥലം തൊടുക.") : t("Not found. Tap the place on the map.", "കണ്ടെത്തിയില്ല. മാപ്പിൽ സ്ഥലം തൊടുക.")}</li>`;
  };
  list(local);
  sT = setTimeout(async () => { const x = await search(q, P.pick), r = x || []; if ($("dest")?.value.trim() === q && !P.drop) list([...local, ...r.filter((x) => !local.some((l) => l.n.toLowerCase() === x.n.toLowerCase()))], true, !x); }, 350);
});
function voice() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition, m = $("voiceMsg");
  if (!SR) { m.textContent = t("Voice does not work in this browser. Use Chrome.", "ഈ ബ്രൗസറിൽ ശബ്ദം പ്രവർത്തിക്കില്ല. Chrome ഉപയോഗിക്കുക."); return; }
  const rec = new SR(); rec.lang = "ml-IN"; rec.maxAlternatives = 3;
  m.textContent = t("Listening… “പെരിന്തൽമണ്ണ ടൗൺ”", "കേൾക്കുന്നു… “പെരിന്തൽമണ്ണ ടൗൺ”"); $("voice").classList.add("live");
  rec.onresult = (e) => {
    const alts = Array.from(e.results[0], (a) => a.transcript.toLowerCase());
    const hit = alts.map((x) => PLACES.find((p) => p.keys.some((k) => x.includes(k.toLowerCase())))).find(Boolean);
    m.textContent = t("Heard", "കേട്ടത്") + `: “${alts[0]}”`;
    if (hit) setDrop(hit); else { $("dest").value = alts[0]; $("dest").dispatchEvent(new Event("input", { bubbles: true })); }
  };
  rec.onerror = () => { m.textContent = t("Could not hear. Try again or type.", "കേട്ടില്ല. വീണ്ടും പറയുക അല്ലെങ്കിൽ എഴുതുക."); };
  rec.onend = () => $("voice")?.classList.remove("live");
  try { rec.start(); } catch (e) { $("voice").classList.remove("live"); }
}

/* ---------- driver ---------- */
function pollHtml() {
  const p = S.poll; if (!p) return "";
  if (p.status !== "open") return p.status === "closed" ? "" : `<div class="block"><b>${p.status === "passed" ? t("Fee vote passed", "ഫീസ് വോട്ട് പാസായി") : t("Fee vote failed", "ഫീസ് വോട്ട് പരാജയപ്പെട്ടു")}</b><span class="small">₹${p.fee} ${t("a month", "മാസം")} · ${p.yes} ${t("yes", "അതെ")}, ${p.no} ${t("no", "വേണ്ട")}</span></div>`;
  return `<div class="block"><b class="h">${t(`Vote: fee ₹${p.fee} a month?`, `വോട്ട്: മാസം ₹${p.fee} ഫീസ്?`)}</b><span class="small">${t("Now", "ഇപ്പോൾ")} ₹${S.stand.fee}. ${p.yes} ${t("yes", "അതെ")}, ${p.no} ${t("no", "വേണ്ട")}.</span>
    ${S.me.role === "driver" ? `<div class="row" style="margin-top:8px"><button class="btn gb grow" data-a="yes">${t("Yes", "അതെ")}</button><button class="btn gb grow" data-a="no">${t("No", "വേണ്ട")}</button></div>${p.voted ? `<p class="small">${t("Your vote is counted. You can change it.", "നിങ്ങളുടെ വോട്ട് രേഖപ്പെടുത്തി. മാറ്റാം.")}</p>` : ""}` : ""}</div>`;
}
const queueHtml = () => `<div class="block"><b class="h">${t("Stand queue", "സ്റ്റാൻഡ് ക്യൂ")}</b><span class="small">${t("Same list for everyone", "എല്ലാവർക്കും ഒരേ ലിസ്റ്റ്")}</span><ol class="qlist">${S.queue.map((x) => `<li class="${x.id === S.me.id ? "me" : ""}">${esc(x.name)} <span class="small" style="display:inline">${esc(x.auto)}${x.away ? " · " + t("phone away", "ഫോൺ ഓഫ്") : ""}</span></li>`).join("") || `<li class="none small">${t("No one on duty", "ആരും ഡ്യൂട്ടിയിലില്ല")}</li>`}</ol></div>`;
const gpsHtml = (me) => `<div class="block toggle"><input type="checkbox" id="gps" data-a="gps" ${me.gps ? "checked" : ""}><label for="gps" class="grow">${t("Share my real GPS during a ride", "യാത്രയിൽ എന്റെ യഥാർത്ഥ GPS കാണിക്കുക")}<span class="small">${t("Off: the passenger map shows demo movement, for use in a hall.", "ഓഫ്: യാത്രക്കാരുടെ മാപ്പിൽ ഡെമോ ചലനം കാണിക്കും.")}</span></label></div>`;
const upiHtml = (me) => `<div class="block row"><div class="grow"><span class="lbl">${t("My UPI ID", "എന്റെ UPI ID")}</span><b class="brk">${me.upi ? esc(me.upi) : t("Not added", "ചേർത്തിട്ടില്ല")}</b><span class="small">${t("Used for the payment QR. Money comes straight to you.", "പണമടയ്ക്കാനുള്ള QR-ന്. പണം നേരിട്ട് നിങ്ങൾക്ക്.")}</span></div><button class="btn sm gb" data-a="upiid">${me.upi ? t("Change", "മാറ്റുക") : t("Add", "ചേർക്കുക")}</button></div>`;
const askUpi = (after) => modal(t("Your UPI ID", "നിങ്ങളുടെ UPI ID"), `<label class="lbl" for="upi">${t("Find it in your UPI app's profile", "നിങ്ങളുടെ UPI ആപ്പിലെ പ്രൊഫൈലിൽ കാണാം")}</label><input id="upi" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="email" placeholder="name@okaxis" value="${esc(S.me.upi || "")}"><p class="small">${t("Passengers see it only when they pay you.", "പണം നൽകുമ്പോൾ മാത്രം യാത്രക്കാർ ഇത് കാണും.")}</p>`,
  async () => { const v = $("upi").value.trim(); if (after && !v) return serverText("Add your UPI ID first"); const bad = await send("upi", { id: v }); return bad || (after ? (await send("payqr", { on: true })) || undefined : undefined); }, t("Save", "സേവ് ചെയ്യുക"));

const noteHtml = (r) => (r.pick.note ? ` <span class="pill">${esc(r.pick.note)}</span>` : "");
function renderDriver() {
  const me = S.me, r = S.ride;
  map?.setQueue(S.queue.length); wake(); watch();
  if (me.status !== "active") {
    if (tab === "me") return void draw(`${accTitle()}${accountHtml()}${standHtml(S.stand)}${loginsHtml()}${footHtml()}`);
    draw(`<div class="block"><p class="status">${me.status === "pending" ? t("Waiting for the committee to approve you", "കമ്മിറ്റിയുടെ അനുമതിക്കായി കാത്തിരിക്കുന്നു") : t("The committee did not approve this auto.", "കമ്മിറ്റി ഈ വണ്ടി അംഗീകരിച്ചില്ല.")}</p><p class="small">${me.status === "pending" ? t("Licence and badge are checked at the stand.", "ലൈസൻസും ബാഡ്ജും സ്റ്റാൻഡിൽ പരിശോധിക്കും.") : t("Leave and join again to ask once more.", "വീണ്ടും അപേക്ഷിക്കാൻ പുറത്തുപോയി വീണ്ടും ചേരുക.")}</p></div>${standHtml(S.stand)}`);
    return;
  }
  if (tab === "queue") return void draw(`<h2 class="ttl">${t("Queue", "ക്യൂ")}</h2>${queueHtml()}`);
  if (tab === "trips") return void draw(tripsHtml());
  if (tab === "me") return void draw(`${accTitle()}${accountHtml()}${upiHtml(me)}${phoneHtml()}${pinHtml()}${pushHtml()}${fundHtml()}${standHtml(S.stand)}${gpsHtml(me)}${toggle("say", prefs.say, "Read new rides aloud", "പുതിയ യാത്ര ഉറക്കെ വായിക്കുക", "In Malayalam if the phone has that voice", "ഫോണിൽ മലയാളം ശബ്ദം ഉണ്ടെങ്കിൽ മലയാളത്തിൽ")}${pollHtml() || `<div class="block"><b>${t("App fee", "ആപ്പ് ഫീസ്")}</b><span class="small">${t(`₹${S.stand.fee} a month, the same for every driver. No commission on rides.`, `മാസം ₹${S.stand.fee}, എല്ലാവർക്കും ഒരുപോലെ. യാത്രയ്ക്ക് കമ്മീഷൻ ഇല്ല.`)}</span></div>`}${loginsHtml()}${footHtml()}`);
  const pos = S.queue.findIndex((x) => x.id === me.id) + 1;
  let h = "";
  if (r?.stage === "offer") h = `<div class="block req">
      <div class="row"><b class="h grow">${t("New ride", "പുതിയ യാത്ര")}</b><b class="h" id="tmr"></b></div><div class="cd" aria-hidden="true"><i id="cdb"></i></div>
      <p>${esc(r.passenger)}<br>${t("From", "തുടക്കം:")} <b>${esc(place(r.pick.label))}</b>${noteHtml(r)}<br>${t("To", "ഇറങ്ങുന്നത്:")} <b>${esc(place(r.dest.label))}</b><br>${km1(r.km)} · <b>${rupee(r.fare)}</b>, ${t("all yours", "മുഴുവനും നിങ്ങൾക്ക്")}</p>
      <div class="row"><button class="btn yb grow huge" data-a="accept">${t("Accept", "സ്വീകരിക്കുക")}</button><button class="btn gb huge" data-a="skip">${t("Skip", "വേണ്ട")}</button></div></div>`;
  else if (r) {
    const [ti, a, l] = { coming: [t("Go to ", "പോകേണ്ടത്: ") + place(r.pick.label), "arrived", t("I have arrived", "ഞാൻ എത്തി")], arrived: [t(r.passenger + " is waiting", r.passenger + " കാത്തിരിക്കുന്നു"), "start", t("Start ride", "യാത്ര തുടങ്ങുക")],
      trip: [t("Drive to ", "പോകേണ്ടത്: ") + place(r.dest.label), "reached", t("Reached", "സ്ഥലത്തെത്തി")], reached: [t(`Collect ${rupee(r.fare)} from ${r.passenger}`, `${r.passenger} ൽ നിന്ന് ${rupee(r.fare)} വാങ്ങുക`), "", ""] }[r.stage];
    h = `<div class="block trip">${stepBar(r.stage)}<p class="status">${esc(ti)}</p>${["coming", "arrived"].includes(r.stage) && r.pick.note ? `<p>${noteHtml(r)}</p>` : ""}
      ${a ? `<button class="btn yb wide huge" data-a="${a}">${l}</button><a class="btn gb wide" target="_blank" rel="noopener" href="${gmapsLink(["coming", "arrived"].includes(r.stage) ? r.pick : r.dest)}">${t("Open in Google Maps", "Google Maps-ൽ തുറക്കുക")}</a>${callHtml().replace("grow", "wide")}
        ${["coming", "arrived"].includes(r.stage) ? `<button class="btn gb wide" data-a="giveup">${t("I cannot go, give to the next driver", "എനിക്ക് പറ്റില്ല, അടുത്തയാൾക്ക് നൽകുക")}</button>` : ""}`
      : r.upi ? `${payHtml(r, false)}${r.claimed ? `<p class="claimed">${t(`${esc(r.passenger)} says it is paid. Check your UPI app first.`, `${esc(r.passenger)} പണം നൽകിയെന്ന് പറയുന്നു. ആദ്യം UPI ആപ്പ് നോക്കുക.`)}</p>` : ""}
        <button class="btn yb wide huge" data-a="upi">${t("Money received", "പണം കിട്ടി")}</button><button class="btn gb wide" data-a="nocash">${t("Back: take cash", "തിരികെ: പണമായി വാങ്ങാം")}</button>`
      : `<div class="row"><button class="btn yb grow huge" data-a="cash">${t("Got cash", "പണം കിട്ടി")}</button><button class="btn kb grow huge" data-a="qr">${t("UPI · show QR", "UPI · QR കാണിക്കുക")}</button></div>`}</div>`;
  } else h = `<div class="block row"><div class="grow"><b class="h">${t("Duty", "ഡ്യൂട്ടി")}</b><span class="small">${me.blocked ? t("Blocked by the committee", "കമ്മിറ്റി തടഞ്ഞിരിക്കുന്നു") : me.on ? t("You are in the queue", "നിങ്ങൾ ക്യൂവിലുണ്ട്") : t("Switch ON at the stand to join the end of the queue", "ക്യൂവിന്റെ അവസാനം ചേരാൻ സ്റ്റാൻഡിൽ വെച്ച് ഓൺ ചെയ്യുക")}</span></div>
      <button class="switch" data-a="duty" role="switch" aria-label="${t("Duty", "ഡ്യൂട്ടി")}" aria-checked="${me.on}" ${me.blocked ? "disabled" : ""}><span></span></button></div>
      <div class="block qbox"><span class="lbl">${t("Your place in the queue", "ക്യൂവിൽ നിങ്ങളുടെ സ്ഥാനം")}</span><div class="qnum${me.on ? "" : " word"}">${me.on ? "#" + pos : t("Off", "ഓഫ്")}</div><span class="small">${!me.on ? "" : pos === 1 ? t("You get the next ride", "അടുത്ത യാത്ര നിങ്ങൾക്ക്") : t(`${pos - 1} ahead of you`, `മുന്നിൽ ${pos - 1} പേർ`)}</span></div>`;
  draw(h + (r?.stage === "reached" ? "" : earnHtml()) + (!r && S.x?.push === 0 && canPush() ? `<button class="btn kb wide" data-a="tellme">${t("Tell me about rides when the phone is locked", "ഫോൺ ലോക്ക് ആയാലും യാത്ര അറിയിക്കുക")}</button>` : "") + (!r && S.trips ? askHtml("pay", `Would you pay ₹${S.stand.fee} a month for this app?`, `മാസം ₹${S.stand.fee} നൽകി ഈ ആപ്പ് ഉപയോഗിക്കുമോ?`) : ""));
  if (r) showRide(r);
  else { map?.setPick(null); map?.setDrop(null); map?.setRoutes(null, null); map?.fit([S.stand], "s" + S.stand.lat); }
}
// Keep the driver's screen on while on duty.
let lock = null;
async function wake() {
  const want = S?.me.role === "driver" && (S.me.on || S.ride);
  try { if (want && (!lock || lock.released)) lock = await navigator.wakeLock?.request("screen"); else if (!want && lock) { lock.release(); lock = null; } } catch (e) { lock = null; }
}
let wid = null, lastSent = 0, noGps = false;
function watch() {
  const want = S.me.gps && S.ride && S.ride.stage !== "offer";
  if (want && wid == null && navigator.geolocation) wid = navigator.geolocation.watchPosition((p) => {
    if (Date.now() - lastSent < 3000) return; lastSent = Date.now();
    send("pos", { lat: p.coords.latitude, lng: p.coords.longitude }, true);
  }, () => { if (!noGps) { noGps = true; toast(t("Allow location. The passenger cannot see your auto.", "ലൊക്കേഷൻ അനുവദിക്കുക. യാത്രക്കാർക്ക് നിങ്ങളുടെ ഓട്ടോ കാണുന്നില്ല.")); } }, { enableHighAccuracy: true });
  if (!want && wid != null) { navigator.geolocation.clearWatch(wid); wid = null; }
}

/* ---------- committee ---------- */
const LIVE = { offer: ["asking", "ചോദിക്കുന്നു"], none: ["no auto", "ഓട്ടോ ഇല്ല"], coming: ["coming", "വരുന്നു"], arrived: ["at pickup", "എത്തി"], trip: ["on ride", "യാത്രയിൽ"], reached: ["paying", "പണം നൽകുന്നു"], paid: ["done", "കഴിഞ്ഞു"], cancelled: ["cancelled", "റദ്ദാക്കി"] };
const repTxt = (x) => { const m = /^(SOS on the way to|Refusal or overcharge, ride to) (.*)$/.exec(x); return !m ? x : m[1][0] === "S" ? t(x, `${place(m[2])} യാത്രയിൽ SOS`) : t(x, `യാത്ര നിരസിച്ചു / അധിക നിരക്ക്: ${place(m[2])}`); };
const rideRow = (r) => `<div class="item"><div class="grow"><b>${esc(r.passenger)}</b><span class="small">${esc(place(r.to))}${r.driver ? " · " + esc(r.driver) : ""}${r.rating ? " · " + r.rating + "★" : ""}</span></div><span class="pill ${r.stage === "paid" ? "g" : ["cancelled", "none"].includes(r.stage) ? "r" : ""}">${t(...LIVE[r.stage])}</span><b>${rupee(r.fare)}</b></div>`;
function renderCommittee() {
  const pend = S.drivers.filter((d) => d.status === "pending"), act_ = S.drivers.filter((d) => d.status === "active"), sos = S.reports.filter((r) => r.kind === "sos" && !r.result);
  const going = S.rides.filter((r) => ["offer", ...ride_on].includes(r.stage)), past = S.rides.filter((r) => !going.includes(r)).slice(0, 10), none = (x) => `<p class="small">${x}</p>`;
  const pendHtml = pend.length ? `<div class="block"><b class="h">${t("New drivers", "പുതിയ ഡ്രൈവർമാർ")}</b>${pend.map((d) => `<div class="item"><div class="grow"><b>${esc(d.name)}</b><span class="small">${esc(d.auto)} · ${t("check licence and badge", "ലൈസൻസും ബാഡ്ജും നോക്കുക")}</span></div><button class="btn sm yb" data-a="approve" data-u="${d.id}">${t("Approve", "അംഗീകരിക്കുക")}</button><button class="btn sm gb" data-a="reject" data-u="${d.id}">${t("Reject", "നിരസിക്കുക")}</button></div>`).join("")}</div>` : "";
  const setPlace = S.stand.ready ? "" : `<div class="block req wide-row"><b class="h">${t("This stand has no place yet", "ഈ സ്റ്റാൻഡിന് സ്ഥാനം നൽകിയിട്ടില്ല")}</b><p>${t("Stand at the auto stand and press the button. Then drivers and passengers can use it.", "ഓട്ടോ സ്റ്റാൻഡിൽ നിന്ന് ബട്ടൺ അമർത്തുക. ശേഷം എല്ലാവർക്കും ഉപയോഗിക്കാം.")}</p><button class="btn yb wide big" data-a="here">${t("Set the stand here", "സ്റ്റാൻഡ് ഇവിടെ നൽകുക")}</button></div>`;
  if (tab === "home") draw(`${sos.map((r) => `<div class="block alarm wide-row"><b class="h">${t("SOS from", "SOS:")} ${esc(r.passenger)}</b><p>${esc(repTxt(r.txt))}<br>${t("Driver", "ഡ്രൈവർ")}: <b>${esc(r.driver)}</b></p>${r.pos ? `<a class="btn gb wide" target="_blank" rel="noopener" href="${gmapsLink(r.pos)}">${t("Last GPS position", "അവസാന GPS സ്ഥാനം")}</a>` : ""}<button class="btn sos wide" data-a="warn" data-id="${r.id}" style="margin-top:8px">${t("Handled", "പരിഹരിച്ചു")}</button></div>`).join("")}${setPlace}
    <div class="kpis wide-row"><div class="block"><span class="lbl">${t("On duty", "ഡ്യൂട്ടിയിൽ")}</span><div class="kpi">${act_.filter((d) => d.on).length}<small>/${act_.length}</small></div></div><div class="block"><span class="lbl">${t("Rides done", "പൂർത്തിയായ യാത്രകൾ")}</span><div class="kpi">${S.done}</div></div></div>
    ${pendHtml}
    <div class="block"><b class="h">${t("Live rides", "ഇപ്പോഴുള്ള യാത്രകൾ")}</b>${going.map(rideRow).join("") || none(t("No ride right now", "ഇപ്പോൾ യാത്രകളില്ല"))}</div>
    ${queueHtml()}
    <div class="block"><b class="h">${t("Recent rides", "കഴിഞ്ഞ യാത്രകൾ")}</b>${past.map(rideRow).join("") || none(t("No rides yet", "യാത്രകൾ ഇല്ല"))}</div>`);
  if (tab === "drivers") draw(`<h2 class="ttl">${t("Drivers", "ഡ്രൈവർമാർ")}</h2>${pendHtml}
    <div class="block">${act_.map((d) => `<div class="item"><div class="av">${esc(d.name[0])}</div><div class="grow"><b>${esc(d.name)}</b><span class="small">${esc(d.auto)}</span></div>${d.blocked ? `<span class="pill r">${t("Blocked", "തടഞ്ഞു")}</span><button class="btn sm gb" data-a="unblock" data-u="${d.id}">${t("Unblock", "തടയൽ മാറ്റുക")}</button>` : `<span class="pill ${d.on ? "g" : "off"}">${d.on ? t("On duty", "ഡ്യൂട്ടിയിൽ") : t("Off", "ഓഫ്")}</span>`}<button class="btn sm gb" data-a="remove" data-u="${d.id}" data-n="${esc(d.name)}">${t("Remove", "നീക്കുക")}</button>${S.x?.pins?.includes(d.id) ? `<button class="btn sm gb" data-a="clearpin" data-u="${d.id}">${t("Reset PIN", "PIN മായ്ക്കുക")}</button>` : ""}</div>`).join("") || none(t("No approved drivers yet", "അംഗീകരിച്ച ഡ്രൈവർമാർ ഇല്ല"))}</div>`);
  if (tab === "reports") draw(`<h2 class="ttl">${t("Reports", "പരാതികൾ")}</h2>
    <div class="block">${S.reports.filter((r) => r.kind === "report").map((r) => `<div class="item"><div class="grow"><b>${esc(r.driver)}</b><span class="small">${esc(repTxt(r.txt))}</span></div>${r.result ? `<span class="pill ${r.result === "block" ? "r" : "g"}">${r.result === "block" ? t("Blocked 3 days", "3 ദിവസം തടഞ്ഞു") : t("Warned", "മുന്നറിയിപ്പ് നൽകി")}</span>` : `<button class="btn sm gb" data-a="warn" data-id="${r.id}">${t("Warn", "മുന്നറിയിപ്പ്")}</button><button class="btn sm kb" data-a="block" data-id="${r.id}">${t("Block", "തടയുക")}</button>`}</div>`).join("") || none(t("No complaints", "പരാതികളില്ല"))}</div>`);
  if (tab === "results") draw(resultsHtml());
  if (tab === "me") draw(`<h2 class="ttl">${t("Settings", "ക്രമീകരണം")}</h2>${accountHtml()}${standHtml(S.stand)}${testHtml()}${fundHtml()}${standMoreHtml()}${pollHtml()}
    <div class="block"><b class="h">${t("Stand", "സ്റ്റാൻഡ്")}</b><p class="small">${t(`Fee now ₹${S.stand.fee} a month. Drivers change it by vote.`, `ഇപ്പോൾ മാസം ₹${S.stand.fee}. ഡ്രൈവർമാർ വോട്ടിലൂടെ മാറ്റും.`)}</p>
      <div class="row" style="margin-top:10px"><button class="btn gb grow" data-a="poll">${t("Start a fee vote", "ഫീസ് വോട്ട് തുടങ്ങുക")}</button><button class="btn gb grow" data-a="here">${t("Move stand to my location", "സ്റ്റാൻഡ് എന്റെ സ്ഥലത്തേക്ക് മാറ്റുക")}</button></div>
      <div class="toggle" style="margin-top:12px"><input type="checkbox" id="geo" data-a="geofence" ${S.stand.geofence ? "checked" : ""}><label for="geo" class="grow">${t(`Drivers must be within ${S.stand.radius} m to join the queue`, `ക്യൂവിൽ ചേരാൻ ഡ്രൈവർ ${S.stand.radius} മീറ്ററിനുള്ളിൽ വേണം`)}</label></div>
      <button class="btn gb wide" data-a="clear" style="margin-top:12px">${t("Delete test rides and passengers", "പരീക്ഷണ യാത്രകൾ മായ്ക്കുക")}</button></div>${loginsHtml()}${footHtml()}`);
}
async function moveStand(b) {
  wait(b, true); let p = null; try { p = await getPos(); } catch (e) { /* type it instead */ } wait(b, false);
  modal(t("Place of this stand", "ഈ സ്റ്റാൻഡിന്റെ സ്ഥാനം"), `<label class="lbl" for="sn">${t("Stand name", "സ്റ്റാൻഡിന്റെ പേര്")}</label><input id="sn" maxlength="50" value="${esc(sName(S.stand))}">
    <label class="lbl" for="sl" style="margin-top:8px">${p ? t("Your location now", "നിങ്ങളുടെ ഇപ്പോഴത്തെ സ്ഥാനം") : t("Location was not given. Paste it from Google Maps", "ലൊക്കേഷൻ കിട്ടിയില്ല. Google Maps-ൽ നിന്ന് പകർത്തുക")}</label><input id="sl" inputmode="text" placeholder="11.0414, 76.0792" value="${p ? p.lat.toFixed(6) + ", " + p.lng.toFixed(6) : ""}">`,
  async () => {
    const m = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec($("sl").value), lat = m && +m[1], lng = m && +m[2];
    if (!m || lat < 8 || lat > 13 || lng < 74.6 || lng > 77.7) return t("Write it like 11.0414, 76.0792. It must be in Kerala.", "11.0414, 76.0792 എന്ന രീതിയിൽ എഴുതുക. കേരളത്തിനുള്ളിൽ ആയിരിക്കണം.");
    const bad = await send("stand", { lat, lng, name: $("sn").value }); if (bad) return bad; loadStands();
  }, t("Save", "സേവ് ചെയ്യുക"));
}

/* ---------- clicks ---------- */
$("sheet").addEventListener("click", async (e) => {
  const b = e.target.closest("button, input[type=checkbox]"); if (!b || b.disabled) return;
  if (b.dataset.place) return setDrop(PLACES.find((p) => p.id === b.dataset.place));
  if (b.dataset.rec) return setDrop(recent[+b.dataset.rec]);
  if (b.dataset.r) return setDrop(found[+b.dataset.r]);
  if (b.dataset.star) return act("rate", { n: +b.dataset.star }, b);
  const a = b.dataset.a, id = b.dataset.id, user = b.dataset.u;
  if (!a) return;
  if (a === "big" || a === "say") { pref(a, b.checked); if (a === "say" && b.checked) sayRide({ dest: { label: "Perinthalmanna Town" }, fare: 44 }); return; }
  if (a === "theme") { pref("theme", { undefined: "light", "": "light", light: "dark", dark: "" }[prefs.theme]); return show(); }
  if (a === "install") return install();
  if (a === "homeno") return askHome();
  if (a === "myphone") return askPhone();
  if (a === "mypin") return askPin();
  if (a === "fundin" || a === "fundout") return askFund(a === "fundin" ? 1 : -1);
  if (a === "newcode") return askCode(id);
  if (a === "standwa") return askWa();
  if (a === "push") { const on = b.checked, bad = await setPush(on); if (bad) { toast(bad); if (b.isConnected) b.checked = !on; } return; }
  if (a === "bill") return shareText(billText(S.ride));
  if (a === "voice") return voice();
  if (a === "leave") return leave();
  if (a === "addlogin") { clearScreen(); setToken(null); return showJoin(); }
  if (a === "lang") return switchLang();
  if (a === "stands") return openStands();
  if (a === "use") return pickStand(+id);
  if (a === "upiid") return askUpi();
  if (a === "here") return moveStand(b);
  if (a === "share") return shareText(tripText(S.ride));
  if (a === "book") return P.booking || book();
  if (a === "cancel") return askCancel();
  if (a === "approve" && !demo) return approve(user);
  if (a === "answer") return act("answer", { q: b.dataset.q, yes: b.dataset.y === "true" }, b);
  if (a === "want") { P.watch = true; renderFare(); if (!demo && S.x) send("want", { stand: pStand().id }, true); return; }
  if (a === "privacy") return showPrivacy();
  if (a === "forget") return askForget();
  if (a === "poster") return showPoster();
  if (a === "fareset") return askFare();
  if (a === "sharesum") return shareText(resultsText());
  if (a === "tellme") { wait(b, true); const bad = await setPush(true); if (b.isConnected) wait(b, false); return toast(bad || t("Done", "ശരി")); }
  if (a === "giveup") return modal(t("Give this ride away?", "ഈ യാത്ര വിട്ടുകൊടുക്കണോ?"), `<p>${t("It goes to the next driver. You go to the end of the queue.", "ഇത് അടുത്ത ഡ്രൈവർക്ക് പോകും. നിങ്ങൾ ക്യൂവിന്റെ അവസാനത്തേക്ക് മാറും.")}</p>`, () => send("giveup"));
  if (a === "sos") { if (await act("sos", {}, b)) modal(t("SOS sent", "SOS അയച്ചു"), `<p>${t("The stand committee screen shows your alert now.", "സ്റ്റാൻഡ് കമ്മിറ്റിയുടെ സ്ക്രീനിൽ ഇപ്പോൾ കാണാം.")}</p><p>${t("This test does not call the police. In danger, call", "ഈ പരീക്ഷണ ആപ്പ് പോലീസിനെ വിളിക്കില്ല. അപകടമുണ്ടെങ്കിൽ വിളിക്കുക:")} <a href="tel:112"><b>112</b></a>.</p>${sosHome(S.ride)}`); else modal("112", `<p>${t("The alert was not sent. In danger, call", "അറിയിപ്പ് അയയ്ക്കാനായില്ല. അപകടമുണ്ടെങ്കിൽ വിളിക്കുക:")} <a href="tel:112"><b>112</b></a>.</p>${sosHome(S.ride)}`); return; }
  if (a === "report") return (await act("report", {}, b)) && toast(t("Sent to the committee", "കമ്മിറ്റിക്ക് അയച്ചു"));
  if (a === "duty") {
    if (S.me.on) return act("duty", { on: false }, b);
    let p = {}; wait(b, true); if (S.stand.geofence) { try { p = await getPos(); } catch (x) { wait(b, false); return toast(serverText("Location is needed to join the queue")); } }
    return act("duty", { on: true, ...p }, b);
  }
  if (a === "accept" || a === "skip") return S.ride && act(a, { id: S.ride.id }, b);
  if (a === "cash" || a === "upi") return act("paid", { by: a === "upi" ? "UPI" : "Cash" }, b);
  if (a === "qr") return S.me.upi || demo ? act("payqr", { on: true }, b) : askUpi(true);
  if (a === "nocash") return act("payqr", { on: false }, b);
  if (a === "yes" || a === "no") return act("vote", { id: S.poll.id, yes: a === "yes" }, b);
  if (a === "gps" || a === "geofence" || a === "open") { const on = b.checked; if (!(await act(a, { on }, b)) && b.isConnected) b.checked = !on; return; }
  if (a === "poll") return modal(t("New monthly fee", "പുതിയ മാസ ഫീസ്"), `<label class="lbl" for="fee">${t("Rupees a month", "മാസം എത്ര രൂപ")}</label><input id="fee" type="number" min="0" max="2000" value="${S.stand.fee}">`, () => send("poll", { fee: Math.round(+$("fee").value) }), t("Start vote", "വോട്ട് തുടങ്ങുക"));
  if (a === "clear" && S.rides.some((r) => ["offer", ...ride_on].includes(r.stage))) return modal(t("A ride is going on", "ഒരു യാത്ര നടക്കുന്നു"), `<p>${t("Delete the test data after it ends.", "അത് കഴിഞ്ഞ ശേഷം മായ്ക്കുക.")}</p>`);
  if (a === "clear") return modal(t("Delete test data?", "പരീക്ഷണ വിവരം മായ്ക്കണോ?"), `<p>${t("All rides, complaints, votes and passengers of this stand are deleted. Drivers stay. This cannot be undone.", "ഈ സ്റ്റാൻഡിലെ യാത്രകൾ, പരാതികൾ, വോട്ടുകൾ, യാത്രക്കാർ എല്ലാം മായും. ഡ്രൈവർമാർ തുടരും. തിരിച്ചെടുക്കാനാവില്ല.")}</p>`, () => send("clear"));
  if (a === "block") return modal(t("Block this driver for 3 days?", "ഈ ഡ്രൈവറെ 3 ദിവസം തടയണോ?"), `<p>${t("They cannot join the queue until then.", "അതുവരെ ക്യൂവിൽ ചേരാനാവില്ല.")}</p>`, () => send("block", { id }));
  if (a === "remove") return modal(t(`Remove ${b.dataset.n}?`, `${b.dataset.n} നെ നീക്കണോ?`), `<p>${t("The driver and complaints about them are deleted. They must join and be approved again. This cannot be undone.", "ഡ്രൈവറും അവരെക്കുറിച്ചുള്ള പരാതികളും മായും. വീണ്ടും ചേർന്ന് അനുമതി വാങ്ങണം. തിരിച്ചെടുക്കാനാവില്ല.")}</p>`, () => send("remove", { user }), t("Remove", "നീക്കുക"));
  act(a, { id, user }, b);
});

/* ---------- moving auto and countdown ---------- */
let simOn = false;
(function frame() {
  const r = S?.ride;
  if (r?.stage === "offer" && $("tmr")) { const n = Math.max(0, Math.ceil((r.until - now()) / 1000)) + t("s", " സെ."); if ($("tmr").textContent !== n) $("tmr").textContent = n; if ($("cdb")) $("cdb").style.width = Math.max(0, Math.min(100, (r.until - now()) / (S.stand.secs || 20) / 10)) + "%"; }
  if (r && map) {
    let p = null, sim = false;
    if (r.driver?.gps) p = r.pos && r.stage !== "offer" ? { ...r.pos, deg: 0 } : null; // real position only, never a made-up one
    else if (r.driver && r.stage !== "offer") {
      sim = ["coming", "trip"].includes(r.stage);
      // Demo movement slows near the end and never arrives before the driver taps the button.
      const f = (t0, ms) => 0.94 * (1 - Math.exp(-2.5 * Math.max(0, now() - t0) / ms));
      p = r.stage === "coming" ? along(r.pathPick, f(r.accepted, APP.demoPickupMs)) : r.stage === "arrived" ? along(r.pathPick, 1)
        : r.stage === "trip" ? along(r.pathTrip, f(r.started, APP.demoTripMs)) : along(r.pathTrip, 1);
    }
    map.setMover(p); if (sim !== simOn) $("simtag").hidden = !(simOn = sim);
  } else if (map) { map.setMover(null); if (simOn) $("simtag").hidden = !(simOn = false); }
  requestAnimationFrame(frame);
})();

$("jFeed").href = FEEDBACK_URL;
addEventListener("resize", texts);
paint(); texts();
const h0 = location.hash.slice(1); setRole(["passenger", "driver", "committee"].includes(h0) ? h0 : "passenger");
loadStands();
if (new URLSearchParams(location.search).has("demo")) startDemo(); // share <address>?demo=1 to open the demo directly
else if (GOOGLE_LOGIN && new URLSearchParams(location.search).has("google")) googleBack();
else if (token) useLogin(token); else showJoin();
