// A Kerala auto-rickshaw (Bajaj RE style) built from 3D shapes with three.js.
// Mustard-yellow body, black canvas hood, twin headlights, chrome strip, painted fenders,
// jasmine garland, and each driver's own sticker and number plate.
import * as THREE from "three";
import { RoundedBoxGeometry } from "../vendor/RoundedBoxGeometry.js";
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
function buildAuto(sticker, plate) {
  const auto = new THREE.Group();
  const M = {
    paint: new THREE.MeshPhysicalMaterial({ color: 0xf2b01e, roughness: 0.32, metalness: 0.05, clearcoat: 0.8, clearcoatRoughness: 0.18 }),
    canvas: new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.85, side: THREE.DoubleSide }),
    black: new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.45 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x101010, roughness: 0.9 }),
    seat: new THREE.MeshStandardMaterial({ color: 0x1e1e1e, roughness: 0.55 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.12, metalness: 1 }),
    steel: new THREE.MeshStandardMaterial({ color: 0xbdbdbd, roughness: 0.35, metalness: 0.8 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0xdff2ff, roughness: 0.02, metalness: 0, transparent: true, opacity: 0.28, side: THREE.DoubleSide }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4c8, emissiveIntensity: 0.55, roughness: 0.1, metalness: 0.3 }),
    amber: new THREE.MeshStandardMaterial({ color: 0xff9800, emissive: 0xff6d00, emissiveIntensity: 0.35, roughness: 0.2 }),
    jasmine: new THREE.MeshStandardMaterial({ color: 0xfffdf2, roughness: 0.6 }),
    marigold: new THREE.MeshStandardMaterial({ color: 0xff8f00, roughness: 0.6 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x6d3b1e, roughness: 0.7 }),
    painted: new THREE.MeshStandardMaterial({ map: paintTex(), roughness: 0.4, side: THREE.DoubleSide }),
  };
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0, parent = auto) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = true; m.receiveShadow = true;
    parent.add(m); return m;
  };
  const rbox = (w, h, d, r = 0.05) => new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2, h / 2, d / 2) * 0.999);
  const extrude = (pts, depth, bevel = 0.05) => {
    const s = new THREE.Shape();
    s.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i];
      if (p.length === 4) s.quadraticCurveTo(p[0], p[1], p[2], p[3]); else s.lineTo(p[0], p[1]);
    }
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 16 });
    g.translate(0, 0, -depth / 2);
    return g;
  };

  /* front body: tall rounded nose with the face */
  add(extrude([[0.42, 0.46], [0.92, 0.46], [1.10, 0.50, 1.13, 0.64], [1.16, 1.12], [1.14, 1.24, 1.02, 1.26], [0.52, 1.26], [0.42, 1.2], [0.42, 0.46]], 0.98, 0.07), M.paint, 0, 0, 0);
  // chrome strip around the nose
  add(rbox(0.05, 0.035, 1.12, 0.015), M.chrome, 1.215, 1.13, 0);
  [0.66, -0.66].forEach((z) => add(rbox(0.7, 0.03, 0.03, 0.012), M.chrome, 0.85, 1.13, z * 0.86));
  // number box above the face lights
  add(rbox(0.03, 0.12, 0.2, 0.02), M.paint, 1.23, 1.05, 0.18);
  // twin headlight housings with lamps, amber indicator on one side
  [0.3, -0.3].forEach((z, i) => {
    add(rbox(0.08, 0.22, 0.34, 0.06), M.black, 1.22, 0.93, z);
    add(new THREE.CylinderGeometry(0.075, 0.075, 0.04, 28), M.chrome, 1.265, 0.93, z + (i ? 0.06 : -0.06), 0, 0, Math.PI / 2);
    add(new THREE.SphereGeometry(0.06, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2), M.lamp, 1.28, 0.93, z + (i ? 0.06 : -0.06), 0, 0, -Math.PI / 2);
    if (i === 0) add(rbox(0.03, 0.13, 0.09, 0.02), M.amber, 1.265, 0.93, z + 0.1);
  });
  // black centre grille and badge
  add(rbox(0.06, 0.46, 0.16, 0.05), M.black, 1.205, 0.72, 0);
  add(rbox(0.02, 0.05, 0.08, 0.01), M.chrome, 1.24, 0.9, 0);
  for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(0.02, 0.012, 0.1), M.steel, 1.238, 0.62 + i * 0.035, 0);

  /* floor, driver step, rear body */
  add(rbox(1.75, 0.1, 1.28, 0.04), M.paint, -0.35, 0.44, 0);
  add(rbox(0.5, 0.05, 0.3, 0.02), M.black, 0.15, 0.37, 0.62);
  add(rbox(0.5, 0.05, 0.3, 0.02), M.black, 0.15, 0.37, -0.62);
  add(rbox(0.95, 0.62, 1.42, 0.1), M.paint, -0.8, 0.78, 0);       // rear tub
  add(rbox(0.45, 0.36, 1.1, 0.05), M.paint, -0.15, 0.66, 0);      // seat base box behind driver
  add(rbox(0.02, 0.22, 0.22, 0.02), M.paint, 0.08, 0.66, 0.4);    // little door on the box

  /* fenders: front mudguard and painted rear arches */
  const arch = (r, w, start, len) => new THREE.CylinderGeometry(r, r, w, 30, 1, true, start, len);
  M.paint.side = THREE.DoubleSide;
  add(arch(0.33, 0.26, Math.PI * 0.42, Math.PI * 0.92), M.paint, 1.07, 0.285, 0, Math.PI / 2, 0, 0);
  add(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 24), M.chrome, 1.3, 0.62, 0, 0, 0, Math.PI / 2);
  add(new THREE.SphereGeometry(0.065, 20, 14, 0, Math.PI * 2, 0, Math.PI / 2), M.lamp, 1.32, 0.62, 0, 0, 0, -Math.PI / 2);
  add(rbox(0.12, 0.12, 0.14, 0.04), M.black, 1.22, 0.62, 0);
  [0.7, -0.7].forEach((z) => {
    add(arch(0.37, 0.2, Math.PI * 0.5, Math.PI * 0.78), M.paint, -0.9, 0.285, z, Math.PI / 2, 0, 0);
    add(new THREE.TorusGeometry(0.37, 0.035, 8, 28, Math.PI * 0.75), M.painted, -0.9, 0.285, z + Math.sign(z) * 0.1, 0, 0, Math.PI * 0.07);
    add(rbox(0.04, 0.3, 0.14, 0.02), M.rubber, -1.27, 0.25, z); // mud flap
  });

  /* wheels */
  const wheels = [];
  const wheel = (x, z) => {
    const w = new THREE.Group();
    add(new THREE.TorusGeometry(0.2, 0.085, 16, 32), M.rubber, 0, 0, 0, 0, 0, 0, w);
    add(new THREE.CylinderGeometry(0.15, 0.15, 0.12, 28), M.steel, 0, 0, 0, Math.PI / 2, 0, 0, w);
    add(new THREE.CylinderGeometry(0.05, 0.05, 0.16, 16), M.chrome, 0, 0, 0, Math.PI / 2, 0, 0, w);
    for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; add(new THREE.CylinderGeometry(0.012, 0.012, 0.14, 8), M.black, Math.cos(a) * 0.09, Math.sin(a) * 0.09, 0, Math.PI / 2, 0, 0, w); }
    w.position.set(x, 0.285, z); auto.add(w); wheels.push(w);
  };
  wheel(1.07, 0); wheel(-0.9, 0.7); wheel(-0.9, -0.7);
  add(new THREE.CylinderGeometry(0.035, 0.035, 0.36, 10), M.black, 1.07, 0.48, 0.12, 0, 0, -0.12); // fork

  /* seats and cabin */
  add(rbox(0.42, 0.1, 0.5, 0.05), M.seat, 0.25, 0.9, 0);
  add(rbox(0.08, 0.36, 0.48, 0.04), M.seat, 0.02, 1.08, 0);
  add(rbox(0.6, 0.14, 1.26, 0.06), M.seat, -0.85, 1.14, 0);
  add(rbox(0.12, 0.5, 1.26, 0.06), M.seat, -1.2, 1.45, 0);
  add(new THREE.TorusGeometry(0.28, 0.022, 8, 24, Math.PI), M.chrome, 0.66, 1.25, 0, -Math.PI / 2, 0, Math.PI / 2); // handlebar
  add(new THREE.CylinderGeometry(0.012, 0.012, 0.55, 8), M.chrome, -0.1, 1.3, 0, Math.PI / 2, 0, 0); // grab bar

  /* canvas hood: one curved shell from the back over the windshield */
  add(extrude([[-1.36, 1.92], [0.55, 1.98], [1.02, 1.98, 1.14, 1.80], [1.17, 1.74], [1.10, 1.72], [0.98, 1.90, 0.52, 1.92], [-1.36, 1.86], [-1.36, 1.92]], 1.46, 0.035), M.canvas, 0, 0, 0);
  add(rbox(1.95, 0.04, 1.5, 0.02), M.black, -0.35, 1.97, 0); // roof edge band
  add(rbox(0.06, 0.95, 1.46, 0.03), M.canvas, -1.35, 1.42, 0); // rear wall
  [0.73, -0.73].forEach((z) => {
    add(new THREE.BoxGeometry(0.62, 0.82, 0.02), M.canvas, -1.02, 1.5, z);  // side curtains at the back
    add(rbox(0.62, 0.03, 0.03, 0.012), M.chrome, -1.02, 1.08, z);        // curtain rod
    add(new THREE.CylinderGeometry(0.022, 0.022, 0.7, 10), M.black, 0.55, 1.6, z * 0.93, 0, 0, -0.1); // front pillars
    add(new THREE.CylinderGeometry(0.02, 0.02, 0.86, 10), M.black, -0.32, 1.53, z * 0.97);          // middle pillars
  });

  /* windshield, frame, wiper, mirrors */
  const ws = add(new THREE.PlaneGeometry(0.92, 0.5), M.glass, 1.12, 1.5, 0);
  ws.rotation.order = "YXZ"; ws.rotation.set(-0.16, Math.PI / 2, 0);
  [[1.15, 1.27, 0.98], [1.1, 1.74, 0.98]].forEach(([x, y, w]) => add(rbox(0.04, 0.04, w, 0.015), M.black, x, y, 0));
  [0.47, -0.47, 0.12].forEach((z) => add(new THREE.CylinderGeometry(0.016, 0.016, 0.5, 8), M.black, 1.125, 1.5, z, 0, 0, -0.16));
  add(new THREE.BoxGeometry(0.012, 0.012, 0.4), M.black, 1.16, 1.4, 0.08, 0.6, 0, 0);
  [0.56, -0.56].forEach((z) => {
    add(new THREE.CylinderGeometry(0.01, 0.01, 0.22, 6), M.chrome, 1.12, 1.4, z * 1.06, Math.sign(z) * 0.6, 0, 0);
    add(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 20), M.chrome, 1.12, 1.5, z * 1.22, 0, 0, Math.PI / 2);
  });

  /* jasmine garland hanging inside the windshield, and at the middle pillar */
  const flower = new THREE.SphereGeometry(0.018, 8, 6);
  const garland = (x, y, z, n, spread) => {
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), side = t < 0.5 ? -1 : 1, k = t < 0.5 ? t * 2 : (1 - t) * 2;
      add(flower, M.jasmine, x, y - k * 0.26, z + side * (1 - k) * spread);
    }
    add(new THREE.SphereGeometry(0.03, 10, 8), M.marigold, x, y - 0.3, z);
  };
  garland(1.04, 1.68, 0.12, 22, 0.06);
  garland(-0.3, 1.5, 0.7, 18, 0.04);
  add(rbox(0.07, 0.1, 0.07, 0.02), M.wood, -0.3, 1.58, 0.7);

  /* driver's sticker, plate and brand */
  const stickerMat = new THREE.MeshBasicMaterial({ transparent: true });
  const plateMat = new THREE.MeshBasicMaterial({ transparent: true });
  const brandMat = new THREE.MeshBasicMaterial({ transparent: true });
  add(new THREE.PlaneGeometry(0.62, 0.27), stickerMat, -0.85, 0.82, 0.715);
  add(new THREE.PlaneGeometry(0.62, 0.27), stickerMat, -0.85, 0.82, -0.715, 0, Math.PI, 0);
  add(new THREE.PlaneGeometry(0.52, 0.14), plateMat, -1.283, 0.72, 0, 0, -Math.PI / 2, 0);
  const brand = add(new THREE.PlaneGeometry(1.2, 0.2), brandMat, 1.172, 1.84, 0);
  brand.rotation.order = "YXZ"; brand.rotation.set(-0.62, Math.PI / 2, 0);
  auto.traverse((o) => { if (o.isMesh && o.material?.isMeshBasicMaterial) { o.castShadow = false; } });

  function setText(st, pl) {
    [stickerMat, plateMat, brandMat].forEach((m) => m.map && m.map.dispose());
    stickerMat.map = stickerTex(st || APP.name);
    plateMat.map = plateTex(pl || "KL-53");
    brandMat.map = brandTex(APP.name.toUpperCase());
    [stickerMat, plateMat, brandMat].forEach((m) => (m.needsUpdate = true));
  }
  let cur = [sticker, plate];
  setText(sticker, plate);
  // fonts may arrive after the first draw
  if (document.fonts?.ready) document.fonts.ready.then(() => setText(cur[0], cur[1]));
  return { auto, wheels, setText: (a, b) => { cur = [a, b]; setText(a, b); } };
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
