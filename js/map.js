// Kerala map: OpenStreetMap data drawn by MapLibre from OpenFreeMap (open source, no key).
// If that server or WebGL is not available, plain OpenStreetMap pictures are used.
// Leaflet map with the stand, queue autos, pickup, drop, route and the moving auto.
/* global L */
import { STAND } from "./data.js";
import { t } from "./lang.js";

const STYLE = "https://tiles.openfreemap.org/styles/liberty";
const KERALA = [[8.0, 74.6], [13.0, 77.7]];
const TILE = "https://tile.openstreetmap.org/{z}/{x}/{y}.png";
const ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

export function autoIconHtml(deg = 0, label = "", glow = false) {
  return `<div class="auto-pin${glow ? " glow" : ""}" style="--deg:${deg}deg">
    <svg viewBox="0 0 64 64" width="40" height="40" aria-hidden="true">
      <ellipse cx="32" cy="56" rx="20" ry="5" fill="rgba(0,0,0,.25)"/>
      <g class="rot">
        <rect x="18" y="10" width="28" height="40" rx="10" fill="#f5b800" stroke="#151515" stroke-width="3"/>
        <rect x="20" y="22" width="24" height="26" rx="7" fill="#151515"/>
        <path d="M22 14 Q32 6 42 14 L40 20 H24 Z" fill="#cfe9ff" stroke="#151515" stroke-width="2"/>
        <circle cx="32" cy="9" r="3" fill="#fff6c2"/>
      </g>
    </svg>${label ? `<b>${label}</b>` : ""}</div>`;
}
const autoIcon = (deg, label, glow) => L.divIcon({ className: "", html: autoIconHtml(deg, label, glow), iconSize: [40, 40], iconAnchor: [20, 24] });
const pin = (cls, txt) => L.divIcon({ className: "", html: `<div class="pin ${cls}"><span>${txt}</span></div>`, iconSize: [30, 40], iconAnchor: [15, 38] });

let base = "";
export const baseName = () => base;
function baseMap(map) {
  let gl = null, done = false;
  const plain = (why) => {
    if (done) return; done = true; base = "OpenStreetMap (" + why + ")";
    try { gl && gl.remove(); } catch (e) { /* it never started */ }
    // A half-started layer must not keep listening, or every zoom fails.
    if (gl) { map.off(gl.getEvents(), gl); delete map._layers[L.stamp(gl)]; gl._container?.remove(); }
    L.tileLayer(TILE, { attribution: ATTR, maxZoom: 19 }).on("load", () => map.getContainer().classList.add("ready")).addTo(map);
  };
  try {
    gl = L.maplibreGL({ style: STYLE, attribution: '<a href="https://openfreemap.org">OpenFreeMap</a> © OpenMapTiles ' + ATTR });
    gl.addTo(map);
    const m = gl.getMaplibreMap();
    m.once("idle", () => map.getContainer().classList.add("ready"));
    m.on("style.load", () => {
      if (done) return; done = true; base = "OpenFreeMap";
      // English place names only: the map engine cannot join Malayalam letters correctly.
      for (const l of m.getStyle().layers) {
        if (l.type === "symbol" && JSON.stringify(l.layout?.["text-field"] || "").includes("name")) m.setLayoutProperty(l.id, "text-field", ["coalesce", ["get", "name:en"], ["get", "name:latin"], ["get", "name"]]);
      }
    });
    setTimeout(() => plain("map server slow"), 9000);
  } catch (e) { plain(/webgl/i.test(String(e?.message)) || !document.createElement("canvas").getContext("webgl2") ? "no 3D graphics here" : "map engine error"); }
}

export function createMap(el, { onTap } = {}) {
  if (!window.L) { el.innerHTML = '<p class="map-off">Map could not load. Check the internet connection.</p>'; return null; }
  const map = L.map(el, { zoomControl: false, attributionControl: true, minZoom: 7, maxZoom: 19, maxBounds: KERALA, maxBoundsViscosity: 1 }).setView([STAND.lat, STAND.lng], 15);
  map.attributionControl.setPrefix(false);
  baseMap(map);
  L.control.zoom({ position: "bottomright" }).addTo(map);

  let stand = STAND;
  const standM = L.marker([STAND.lat, STAND.lng], { icon: L.divIcon({ className: "", html: '<div class="stand-pin"></div>', iconSize: [76, 22], iconAnchor: [38, -6] }), interactive: false }).addTo(map);
  const names = () => {
    const s = standM.getElement()?.querySelector(".stand-pin"); if (s) s.textContent = t("STAND", "സ്റ്റാൻഡ്");
    for (const [m, x] of [[pickM, t("You", "നിങ്ങൾ")], [dropM, t("Drop", "ഇറങ്ങാൻ")]]) { const e = m?.getElement()?.querySelector("span"); if (e) e.textContent = x; }
  };
  const queueLayer = L.layerGroup().addTo(map);
  let pickM = null, dropM = null, line = null, line2 = null, mover = null, meM = null, lastFitKey = "", lastPts = [];
  const doFit = () => {
    if (!el.clientWidth) return;
    if (lastPts.length > 1) map.fitBounds(lastPts, { paddingTopLeft: [72, 84], paddingBottomRight: [84, 58], maxZoom: 16, animate: false });
    else if (lastPts.length === 1) map.setView(lastPts[0], 15, { animate: false });
  };

  // The bottom panel changes height, so the map must follow its new size.
  let rT = 0;
  new ResizeObserver(() => { clearTimeout(rT); rT = setTimeout(() => { if (el.clientWidth) { map.invalidateSize({ pan: false }); doFit(); } }, 120); }).observe(el);

  if (onTap) map.on("click", (e) => onTap({ lat: e.latlng.lat, lng: e.latlng.lng }));

  names();
  return {
    map, names,
    invalidate() { setTimeout(() => { map.invalidateSize(); doFit(); }, 80); },
    setStand(p) {
      if (p.lat === stand.lat && p.lng === stand.lng) return;
      stand = p; standM.setLatLng([p.lat, p.lng]);
    },
    setQueue(n) {
      queueLayer.clearLayers();
      for (let i = 0; i < Math.min(n, 3); i++) {
        // Side by side in screen pixels, so the autos never overlap at any zoom.
        const icon = L.divIcon({ className: "", html: autoIconHtml(90, "#" + (i + 1), i === 0), iconSize: [40, 40], iconAnchor: [62 - i * 42, 34] });
        L.marker([stand.lat, stand.lng], { icon, interactive: false, zIndexOffset: -10 }).addTo(queueLayer);
      }
    },
    setPick(p) {
      if (!p) { pickM && pickM.remove(); pickM = null; return; }
      if (!pickM) pickM = L.marker([p.lat, p.lng], { icon: pin("pick", "") }).addTo(map);
      else pickM.setLatLng([p.lat, p.lng]);
      names();
    },
    setDrop(p) {
      if (!p) { dropM && dropM.remove(); dropM = null; return; }
      if (!dropM) dropM = L.marker([p.lat, p.lng], { icon: pin("drop", "") }).addTo(map);
      else dropM.setLatLng([p.lat, p.lng]);
      names();
    },
    setMe(p) {
      if (!p) return;
      if (!meM) meM = L.circleMarker([p.lat, p.lng], { radius: 7, color: "#fff", weight: 3, fillColor: "#1565c0", fillOpacity: 1 }).addTo(map);
      else meM.setLatLng([p.lat, p.lng]);
    },
    setRoutes(toPick, trip) {
      line && line.remove(); line2 && line2.remove(); line = line2 = null;
      if (toPick && toPick.length > 1) line2 = L.polyline(toPick, { color: "#151515", weight: 4, opacity: 0.55, dashArray: "6 8" }).addTo(map);
      if (trip && trip.length > 1) line = L.polyline(trip, { color: "#f5b800", weight: 7, opacity: 0.95 }).addTo(map);
    },
    setMover(p) {
      if (!p) { mover && mover.remove(); mover = null; return; }
      if (!mover) mover = L.marker([p.lat, p.lng], { icon: autoIcon(p.deg), zIndexOffset: 1000, interactive: false }).addTo(map);
      else {
        mover.setLatLng([p.lat, p.lng]);
        const r = mover.getElement()?.querySelector(".auto-pin");
        if (r) r.style.setProperty("--deg", p.deg + "deg");
      }
    },
    bounceMover() {
      const el = mover?.getElement()?.querySelector(".auto-pin");
      if (el) { el.classList.remove("bounce"); void el.offsetWidth; el.classList.add("bounce"); }
    },
    fit(points, key) {
      if (key && key === lastFitKey) return;
      lastFitKey = key || "";
      lastPts = points.filter(Boolean).map((p) => (Array.isArray(p) ? p : [p.lat, p.lng]));
      doFit();
    },
  };
}
