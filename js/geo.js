import { TOWNS } from "./towns.js";
// Routing (OSRM), place search (Photon) and route helpers.
const OSRM = "https://router.project-osrm.org/route/v1/driving/";
const PHOTON = "https://photon.komoot.io/api/";
const NOMINATIM = "https://nominatim.openstreetmap.org/search"; // used only when Photon is down

export function haversineKm(a, b) {
  const R = 6371, t = Math.PI / 180;
  const dLat = (b.lat - a.lat) * t, dLng = (b.lng - a.lng) * t;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// The routing server answers for a car. An auto keeps about 25 km an hour on our roads.
const autoMin = (km, carMin = 0) => Math.max(1, Math.round(Math.max(carMin, km / 25 * 60)));

// Road route between two points. Falls back to a straight line if the routing server is unreachable.
export async function route(a, b) {
  const url = `${OSRM}${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`;
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 7000);
    const r = await fetch(url, { signal: ctrl.signal });
    clearTimeout(t);
    if (!r.ok) throw new Error("route " + r.status);
    const j = await r.json();
    const rt = j.routes && j.routes[0];
    if (!rt) throw new Error("no route");
    return {
      km: rt.distance / 1000,
      min: autoMin(rt.distance / 1000, rt.duration / 60),
      path: rt.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
      real: true,
    };
  } catch (e) {
    const km = haversineKm(a, b) * 1.3;
    return { km, min: autoMin(km), path: [[a.lat, a.lng], [b.lat, b.lng]], real: false };
  }
}

// Towns kept in the app, nearest first. Needs no server.
export function townSearch(q, near) {
  return TOWNS.filter(([n]) => n.toLowerCase().includes(q.toLowerCase())).map(([n, lat, lng]) => ({ n, lat, lng, d: haversineKm(near, { lat, lng }) }))
    .sort((a, b) => a.d - b.d).slice(0, 5).map((t) => ({ ...t, full: "Kerala · " + Math.round(t.d) + " km away" }));
}

// OpenStreetMap public search: at most one call a second is allowed.
let lastNom = 0;
async function searchBackup(q) {
  if (Date.now() - lastNom < 1100) await new Promise((r) => setTimeout(r, 1100));
  lastNom = Date.now();
  const p = new URLSearchParams({ q, format: "json", limit: "6", countrycodes: "in", viewbox: "74.8,12.8,77.5,8.2", bounded: "1", "accept-language": "en" });
  try {
    const j = await (await fetch(`${NOMINATIM}?${p}`)).json();
    return j.map((x) => { const [n, ...rest] = x.display_name.split(", "); return { lat: +x.lat, lng: +x.lon, n, full: rest.slice(0, 3).join(", ") }; });
  } catch (e) { return null; } // no answer: not the same as "nothing found"
}

// Search places in Kerala, nearest to the given point first.
export async function search(q, near) {
  const p = new URLSearchParams({ q, limit: "8", lang: "en", lat: near.lat, lon: near.lng, bbox: "74.8,8.2,77.5,12.8" });
  try {
    const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 4000);
    const r = await fetch(`${PHOTON}?${p}`, { signal: ctrl.signal });
    clearTimeout(t);
    if (!r.ok) throw new Error("search " + r.status);
    const j = await r.json(), seen = new Set();
    return j.features.filter((f) => f.properties.state === "Kerala" && (f.properties.name || f.properties.street)).map((f) => {
      const a = f.properties, n = a.name || a.street;
      return { lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], n, full: [a.street, a.locality, a.city, a.county, a.district].filter((x, i, l) => x && x !== n && l.indexOf(x) === i).slice(0, 3).join(", ") || "Kerala" };
    }).filter((x) => { const k = x.n + "|" + x.lat.toFixed(2) + x.lng.toFixed(2); return !seen.has(k) && seen.add(k); });
  } catch (e) { return searchBackup(q); }
}

// Point along a path at fraction f (0..1), plus heading in degrees.
export function along(path, f) {
  if (!path || path.length === 0) return null;
  if (path.length === 1) return { lat: path[0][0], lng: path[0][1], deg: 0 };
  const seg = [];
  let total = 0;
  for (let i = 1; i < path.length; i++) {
    const d = haversineKm({ lat: path[i - 1][0], lng: path[i - 1][1] }, { lat: path[i][0], lng: path[i][1] });
    seg.push(d); total += d;
  }
  let want = Math.min(1, Math.max(0, f)) * total;
  for (let i = 0; i < seg.length; i++) {
    if (want <= seg[i] || i === seg.length - 1) {
      const k = seg[i] ? want / seg[i] : 0;
      const [aLat, aLng] = path[i], [bLat, bLng] = path[i + 1];
      const deg = Math.atan2(bLng - aLng, bLat - aLat) * 180 / Math.PI;
      return { lat: aLat + (bLat - aLat) * k, lng: aLng + (bLng - aLng) * k, deg };
    }
    want -= seg[i];
  }
  return null;
}

export const gmapsLink = (p) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&travelmode=driving`;
