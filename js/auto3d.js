// The Auto Koottam 3D auto, shown with three.js: ready body model plus each driver's own sticker and number plate.
import * as THREE from "three";
import { RoomEnvironment } from "../vendor/RoomEnvironment.js";
import { APP } from "./data.js";

/* ---------- textures drawn on a canvas ---------- */
function canvasTex(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function stickerTex(text) {
  return canvasTex(512, 220, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = "#c62828"; g.beginPath(); g.roundRect(6, 6, w - 12, h - 12, 40); g.fill();
    g.strokeStyle = "#ffd54a"; g.lineWidth = 10; g.beginPath(); g.roundRect(20, 20, w - 40, h - 40, 30); g.stroke();
    g.fillStyle = "#ffffff"; g.textAlign = "center"; g.textBaseline = "middle";
    const size = text.length > 10 ? 64 : text.length > 7 ? 78 : 92;
    g.font = `800 ${size}px "Baloo Chettan 2", Inter, sans-serif`;
    g.fillText(text, w / 2, h / 2 + 6);
  });
}
function plateTex(text) {
  return canvasTex(512, 140, (g, w, h) => {
    g.fillStyle = "#ffffff"; g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 16); g.fill();
    g.strokeStyle = "#151515"; g.lineWidth = 8; g.stroke();
    g.fillStyle = "#151515"; g.textAlign = "center"; g.textBaseline = "middle";
    g.font = `700 64px Inter, Arial, sans-serif`;
    g.fillText(text, w / 2, h / 2 + 3);
  });
}
function brandTex(text) {
  return canvasTex(768, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = "#f5b800"; g.textAlign = "center"; g.textBaseline = "middle";
    g.font = `800 70px "Baloo Chettan 2", Inter, sans-serif`;
    g.fillText(text, w / 2, h / 2 + 6);
  });
}
function paintTex() { // the colourful hand-painted pattern on the rear fenders
  return canvasTex(512, 64, (g, w, h) => {
    const cols = ["#c62828", "#2e7d32", "#1565c0", "#ff8f00", "#6a1b9a"];
    g.fillStyle = "#f2b01e"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 5; i++) { g.fillStyle = cols[i]; g.fillRect(0, 6 + i * 11, w, 6); }
    g.fillStyle = "#ffffff";
    for (let x = 8; x < w; x += 26) { g.beginPath(); g.moveTo(x, 4); g.lineTo(x + 10, 30); g.lineTo(x + 20, 4); g.fill(); }
  });
}
function shadowTex() {
  return canvasTex(256, 256, (g) => {
    const grd = g.createRadialGradient(128, 128, 10, 128, 128, 126);
    grd.addColorStop(0, "rgba(0,0,0,.5)"); grd.addColorStop(.6, "rgba(0,0,0,.18)"); grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  });
}

/* ---------- the auto ---------- */
/* The body is a ready model (assets/auto.bin), the same auto as in the film.
   File: header length, JSON header, then positions (int16), normals (int8) and triangles for each colour. */
const SCALE = 2.2;
const model = await (async () => {
  const r = await fetch(new URL("../assets/auto.bin", import.meta.url));
  if (!r.ok) throw new Error("3D model " + r.status);
  const b = await r.arrayBuffer(), n = new DataView(b).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), at = 4 + n;
  const parts = head.meshes.map((m) => {
    const p = new Int16Array(b, at + m.p, m.v * 4), v = new Float32Array(m.v * 3);
    for (let i = 0; i < m.v; i++) for (let k = 0; k < 3; k++) v[i * 3 + k] = p[i * 4 + k] / 32767 * SCALE;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(v, 3));
    g.setAttribute("normal", new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(new Int8Array(b, at + m.n, m.v * 4), 4), 3, 0, true));
    g.setIndex(new THREE.BufferAttribute(m.big ? new Uint32Array(b, at + m.x, m.i) : new Uint16Array(b, at + m.x, m.i), 1));
    return { g, m: m.m, wheel: m.w };
  });
  return { parts, wheels: head.wheels };
})();
function material(m) {
  if (m.basic) return new THREE.MeshBasicMaterial({ color: m.color });
  const o = { color: m.color, roughness: m.rough, metalness: m.metal, emissive: m.em, emissiveIntensity: m.ei, transparent: m.tr, opacity: m.op, side: m.side };
  return m.cc ? new THREE.MeshPhysicalMaterial({ ...o, clearcoat: m.cc, clearcoatRoughness: m.ccr }) : new THREE.MeshStandardMaterial(o);
}

function buildAuto(sticker, plate) {
  const auto = new THREE.Group(), wheels = model.wheels.map((p) => { const g = new THREE.Group(); g.position.set(...p); auto.add(g); return g; });
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); auto.add(m); return m; };
  for (const p of model.parts) {
    const mat = material(p.m);
    for (const home of p.wheel ? wheels : [auto]) { const m = new THREE.Mesh(p.g, mat); m.castShadow = p.m.op > 0.5; m.receiveShadow = true; home.add(m); }
  }
  // painted fender edges, sticker, brand, badge and number plate
  const painted = new THREE.MeshStandardMaterial({ map: paintTex(), roughness: 0.4 });
  const flat = () => new THREE.MeshBasicMaterial({ transparent: true });
  const stickerMat = flat(), plateMat = flat(), brandMat = flat(), badgeMat = flat();
  for (const s of [1, -1]) {
    add(new THREE.TorusGeometry(0.385, 0.022, 8, 40, Math.PI * 0.86), painted, -0.95, 0.285, s * 0.742, 0, 0, Math.PI * 0.07);
    add(new THREE.PlaneGeometry(0.36, 0.155), stickerMat, -0.72, 0.965, s * 0.68, 0, s > 0 ? 0 : Math.PI);
    add(new THREE.PlaneGeometry(0.6, 0.1), brandMat, -1.06, 1.42, s * 0.706, -s * 0.03, s > 0 ? 0 : Math.PI);
  }
  add(new THREE.PlaneGeometry(0.46, 0.125), plateMat, -1.455, 0.8, 0, 0, -Math.PI / 2);
  const front = add(new THREE.PlaneGeometry(0.95, 0.158), brandMat, 0.8705, 1.963, 0); front.rotation.order = "YXZ"; front.rotation.set(-0.1, Math.PI / 2, 0);
  add(new THREE.PlaneGeometry(0.165, 0.142), badgeMat, 1.174, 0.82, 0, 0, Math.PI / 2);
  brandMat.map = brandTex(APP.name.toUpperCase());
  badgeMat.map = canvasTex(256, 220, (g, w, h) => {
    g.fillStyle = "#e9edf0"; g.beginPath(); g.roundRect(8, 8, w - 16, h - 16, 56); g.fill();
    g.fillStyle = "#17191c"; g.beginPath(); g.roundRect(20, 20, w - 40, h - 40, 46); g.fill();
    g.fillStyle = "#ffc21a"; g.font = `800 118px "Baloo Chettan 2", Inter, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("AK", w / 2, h / 2 + 10);
  });
  function setText(st, pl) {
    stickerMat.map?.dispose(); plateMat.map?.dispose();
    stickerMat.map = stickerTex(st || APP.name); plateMat.map = plateTex(pl || "KL-53");
    stickerMat.needsUpdate = plateMat.needsUpdate = true;
  }
  setText(sticker, plate);
  return { auto, wheels, setText };
}

export function createAuto3D(canvas, opts = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(opts.fov || 30, 1, 0.1, 50);
  camera.position.set(4.9, 2.3, 4.6);
  camera.lookAt(0, 0.95, 0);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x9c8a60, 0.55));
  const sun = new THREE.DirectionalLight(0xffffff, 1.9);
  sun.position.set(3.5, 7, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 1, far: 20 });
  sun.shadow.radius = 4;
  scene.add(sun);

  const ground = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.ShadowMaterial({ opacity: 0.22 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  scene.add(ground);
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.4), new THREE.MeshBasicMaterial({ map: shadowTex(), transparent: true, depthWrite: false }));
  blob.rotation.x = -Math.PI / 2; blob.position.y = 0.003;
  scene.add(blob);

  const { auto, wheels, setText } = buildAuto(opts.sticker, opts.plate);
  const holder = new THREE.Group();
  holder.add(auto);
  holder.rotation.y = opts.angle ?? -0.55;
  scene.add(holder);

  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let spin = !reduce && opts.spin !== false, driving = false, visible = true, raf = 0, dragging = false, lastX = 0, bounceT = 0, idle = 0;

  function size() {
    const w = canvas.clientWidth || 300, h = canvas.clientHeight || 200;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // keep the whole auto in view on tall or narrow boxes
    camera.fov = (opts.fov || 30) * Math.max(1, 1.25 / camera.aspect);
    camera.updateProjectionMatrix();
    start();
  }
  const ro = new ResizeObserver(size);

  let last = performance.now();
  function frame(t) {
    raf = 0;
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    if (!dragging) idle += dt;
    if (spin && !dragging && idle > 1.5) holder.rotation.y += dt * 0.3;
    if (driving) wheels.forEach((w) => (w.rotation.z -= dt * 10));
    if (bounceT > 0) { bounceT = Math.max(0, bounceT - dt); auto.position.y = Math.abs(Math.sin(bounceT * 14)) * 0.16 * (bounceT / 1.2); }
    else auto.position.y = driving && !reduce ? Math.sin(t / 80) * 0.01 : 0;
    renderer.render(scene, camera);
    if (visible && !document.hidden) raf = requestAnimationFrame(frame);
  }
  function start() { if (!raf && visible && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  const io = new IntersectionObserver((es) => { visible = es[0].isIntersecting; start(); });
  io.observe(canvas);
  ro.observe(canvas);
  const onVis = () => start();
  document.addEventListener("visibilitychange", onVis);

  canvas.style.touchAction = "pan-y";
  canvas.addEventListener("pointerdown", (e) => { dragging = true; idle = 0; lastX = e.clientX; try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } });
  canvas.addEventListener("pointermove", (e) => { if (!dragging) return; holder.rotation.y += (e.clientX - lastX) * 0.012; lastX = e.clientX; start(); });
  const up = () => { dragging = false; idle = 0; };
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  size();

  return {
    setSticker(st, pl) { setText(st, pl); start(); },
    drive(on) { driving = !!on; start(); },
    bounce() { bounceT = 1.2; start(); },
    dispose() { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); document.removeEventListener("visibilitychange", onVis); pmrem.dispose(); renderer.dispose(); renderer.forceContextLoss(); },
  };
}
