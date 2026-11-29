// Environment viewer (owner D): tools/viewers/d_env.html
//   ?theme=kharon|ilyth|varn|ember  &view=arena|kit  &cam=game|orbit|hero|top
//   &tx=0&tz=0 (gameplay-camera target)  &q=low|medium|high|ultra  &t=2 (pre-advance animation seconds)
//   &dummy=0 (hide the stand-in characters)  &yaw=deg &dist=m (orbit/hero)
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Settings } from '../../core/settings.js';
import { Graphics } from '../../render/renderer.js';
import { RNG } from '../../core/rng.js';
import { THEMES, getTheme } from './themes.js';
import { buildArena } from './arena.js';
import { applyLighting } from './lighting.js';
import { tickMaterials, getThemeMaterials } from '../materials/index.js';
import * as K from './kit.js';
import { createParticles } from './atmosphere.js';

const q = new URLSearchParams(location.search);
const theme = getTheme(q.get('theme') || 'kharon');
const VIEW = q.get('view') || 'arena', CAM = q.get('cam') || 'game';
const errors = []; window.addEventListener('error', (e) => errors.push(String(e.message)));
const link = (k, v) => { const p = new URLSearchParams(q); p.set(k, v); return `<a href="?${p}" class="${(q.get(k) || { theme: 'kharon', view: 'arena', cam: 'game' }[k]) === v ? 'on' : ''}">${v}</a>`; };
document.getElementById('hud').innerHTML = Object.keys(THEMES).map((t) => link('theme', t)).join('') + ' | ' + ['arena', 'kit'].map((v) => link('view', v)).join('') + ' | ' + ['game', 'hero', 'orbit', 'top'].map((v) => link('cam', v)).join('');

const mem = new Map(); const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
const settings = new Settings(storage); if (q.get('q')) settings.set('quality', q.get('q'));
const canvas = document.getElementById('game');
const gfx = new Graphics(canvas, settings);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.3, 260);
const rng = new RNG('lab:' + theme.id);

const tx = +(q.get('tx') || 0), tz = +(q.get('tz') || 0);
let arena = null; let focus = new THREE.Vector3();
if (VIEW === 'kit') buildKitShowcase(); else { arena = buildArena(theme, rng); scene.add(arena.group); }
if (q.get('dummy') !== '0') addDummies();
const L = applyLighting(scene, theme, { bounds: arena?.bounds || { minX: -12, maxX: 12, minZ: -10, maxZ: 10 }, renderer: gfx.renderer, shadowSize: gfx.quality.shadowSize, shadowHalf: VIEW === 'kit' ? 18 : 15 });

// cameras
let controls = null;
function setGameCam(x, z) { const pitch = THREE.MathUtils.degToRad(55), d = +(q.get('dist') || 20); camera.fov = 36; camera.position.set(x, Math.sin(pitch) * d, z + Math.cos(pitch) * d); camera.lookAt(x, 0, z); camera.updateProjectionMatrix(); }
if (CAM === 'game') setGameCam(tx, tz);
else if (CAM === 'top') { camera.fov = 40; camera.position.set(0, 62, 0.01); camera.lookAt(0, 0, 0); }
else { // hero / orbit: lower, wide establishing shot looking north at the landmark
  const yaw = THREE.MathUtils.degToRad(+(q.get('yaw') || 0)), d = +(q.get('dist') || 34);
  camera.fov = 42; camera.position.set(Math.sin(yaw) * d, VIEW === 'kit' ? 14 : 13, Math.cos(yaw) * d); camera.lookAt(0, VIEW === 'kit' ? 0.5 : -1, VIEW === 'kit' ? 0 : -6);
  if (CAM === 'orbit') { controls = new OrbitControls(camera, canvas); controls.target.set(0, 0, VIEW === 'kit' ? 0 : -4); controls.update(); }
}
camera.updateProjectionMatrix();
L.updateShadowFollow(new THREE.Vector3(tx, 0, tz));

function addDummies() {
  // Stand-in characters for value/readability checks: hunter (mid value, cyan accent) + enemy (crimson accent).
  const mk = (body, acc, x, z) => {
    const g = new THREE.Group();
    const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.38, 1.0, 6, 12), new THREE.MeshStandardMaterial({ color: body, roughness: 0.6, metalness: 0.2 })); b.position.y = 0.9; b.castShadow = true; g.add(b);
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.1), new THREE.MeshStandardMaterial({ color: 0x000000, emissive: acc, emissiveIntensity: 3 })); a.position.set(0, 1.45, 0.36); g.add(a);
    g.position.set(x, 0, z); scene.add(g); return g;
  };
  const p = arena?.spawnPoints.player || { x: 0, z: 2 };
  mk(0x8a8f98, 0x3fe3ff, VIEW === 'kit' ? 0 : tx + 0.5, VIEW === 'kit' ? 6 : tz + 1.5); void p;
  mk(0x6a5a55, 0xd2243a, (VIEW === 'kit' ? 2 : tx - 2.5), (VIEW === 'kit' ? 6 : tz - 1.5));
}

function buildKitShowcase() {
  const r = rng;
  // floor
  const cells = []; for (let x = -15; x <= 15; x += 2) for (let z = -11; z <= 9; z += 2) if (!(x >= 8 && z >= 5)) cells.push({ x, z, variant: (x + z) % 6 === 0 ? 'cracked' : (Math.abs(x) > 12 ? 'alt' : 'plain') });
  scene.add(K.floorField(theme, r, { cells }));
  const items = [
    // back row: tall architecture
    [K.wall(theme, r, { length: 4, height: 5, runes: true }), -12, -9], [K.wall(theme, r, { length: 4, height: 3 }), -7.5, -9], [K.wall(theme, r, { length: 4, height: 1.2 }), -3, -9],
    [K.corner(theme, r, { height: 1.2 }), -0.4, -9], [K.arch(theme, r, { width: 3, height: 3.2 }), 4, -9], [K.gate(theme, r, { width: 3.2, height: 3.6 }), 11, -9],
    // middle row
    [K.pillar(theme, r, { height: 4, fire: true }), -12, -3], [K.pillar(theme, r, { height: 4, broken: true }), -8.5, -3], [K.statue(theme, r, {}), -4.5, -3],
    [K.monolith(theme, r, {}), -1, -3], [K.stairs(theme, r, { width: 3, steps: 4 }), 3, -2], [K.machinery(theme, r, {}), 8, -3], [K.crystalCluster(theme, r, {}), 12.5, -3],
    // front row: props
    [K.brazier(theme, r, {}), -12, 3], [K.consoleProp(theme, r, {}), -9, 3], [K.rubble(theme, r, {}), -6, 3], [K.emberConduit(theme, r, { length: 4 }), -1.5, 3],
    [K.banner(theme, r, { top: 4, height: 2.8 }), 3, 2], [K.chain(theme, r, { length: 3, top: 4 }), 5, 3], [K.floorTile(theme, r, { variant: 'carved' }), 8, 3],
  ];
  for (const [o, x, z] of items) { o.position.set(x, 0, z); scene.add(o); }
  // wall-face detail strip (for generated rooms): back wall + dressing + floor inlays/border
  for (let x = -14; x <= 14; x += 4) { const w = K.wall(theme, r, { length: 4, height: 3 }); w.position.set(x, 0, -12.6); scene.add(w); }
  const wf = K.wallFace(theme, r, { length: 16, height: 3 }); wf.position.set(-6, 0, -12.2); scene.add(wf);
  const ap = K.archFrame(theme, r, {}); ap.position.set(6, 0, -12.2); scene.add(ap);
  const al = K.alcove(theme, r, { light: true }); al.position.set(10, 0, -12.2); scene.add(al);
  const inl = K.floorInlay(theme, r, { radius: 1.6, glow: true }); inl.position.set(-12, 0, 7); scene.add(inl);
  for (let x = -15; x <= -9; x += 2) { const bd = K.border(theme, r, {}); bd.position.set(x, 0, 9.3); scene.add(bd); }
  // pit edge + molten channel demo
  for (let x = 9; x <= 15; x += 2) { const e = K.pitEdge(theme, r, {}); e.position.set(x, 0, 4.0); e.rotation.y = Math.PI; scene.add(e); }
  const lava = new THREE.Mesh(new THREE.PlaneGeometry(8, 6).rotateX(-Math.PI / 2), getThemeMaterials(theme).hazard); lava.position.set(12, -1.0, 7); scene.add(lava);
  scene.add(createParticles(theme, r, { bounds: { minX: -16, maxX: 16, minZ: -12, maxZ: 10 }, floorY: 0, count: 200 }));
}

// loop
const statsEl = document.getElementById('stats');
gfx.renderer.info.autoReset = false;
let last = performance.now(), frames = 0, fpsAcc = 0, fps = 0, calls = 0, tris = 0;
const preT = +(q.get('t') || 1.5); tickMaterials(preT); L.update(preT);
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; frames++; fpsAcc += dt; if (fpsAcc > 1) { fps = frames / fpsAcc; frames = 0; fpsAcc = 0; }
  if (arena) arena.update(dt); else tickMaterials(dt);
  L.update(dt); controls?.update();
  gfx.renderer.info.reset();
  // measure the main scene pass (incl. shadow) separately from post
  gfx.render(scene, camera, dt);
  calls = gfx.renderer.info.render.calls; tris = gfx.renderer.info.render.triangles;
  statsEl.textContent = `${theme.name} · ${fps.toFixed(1)} fps · ${calls} calls · ${(tris / 1000).toFixed(0)}k tris (all passes)`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
// count main-pass draw calls once (scene only, no shadow, no post)
function mainPassStats() { const r = gfx.renderer; const se = r.shadowMap.enabled; r.shadowMap.enabled = false; r.info.reset(); r.render(scene, camera); const s = { calls: r.info.render.calls, triangles: r.info.render.triangles }; r.shadowMap.enabled = se; return s; }
window.__game = { errors, stats: () => ({ fps, callsAllPasses: calls, trisAllPasses: tris, main: mainPassStats(), theme: theme.id, view: VIEW, cam: CAM, lights: L.lights.length, practicalMarkers: L.markers.length }), scene, camera, arena, lighting: L };
setTimeout(() => { window.__ready = true; }, 300);
