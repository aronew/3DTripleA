// Character inspection viewer (owner: B).  http://localhost:5173/tools/viewers/b_turntable.html
// URL params:
//   model   hunter (default) | husk | warden_spitter | brute | swarmling | sentinel | anvil_sovereign | weapons | lineup
//   clip    clip/action name (omit = locomotion/idle)       t     freeze at normalized time (0..1)
//   speed   locomotion speed m/s     dir   fwd|strafe|back    path  line|circle
//   view    both (default: gameplay cam left + close-up right) | game | close | side
//   strip   N  -> filmstrip grid of N frames (clip: t evenly spaced over 0..1; locomotion: every `step` seconds)
//   dur     clip duration in seconds when animating (default 0.9)    step   strip time step (s, default 0.05)
//   weapon  ember_glaive | riftbreaker_hammer | none     yaw   model yaw (deg)     bloom 1   dissolve 0..1   tint 0..1
//   stagger 1 | dead 1 (with t = deathT) | hit 0..1 (hit react t, from the left)
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import * as C from '../index.js';
import { getSurfaceTextures } from '../rig/textures.js';

const Q = new URLSearchParams(location.search);
const num = (k, d) => (Q.has(k) ? +Q.get(k) : d);
const model = Q.get('model') || 'hunter';
const clipName = Q.get('clip') || null;
const freezeT = Q.has('t') ? +Q.get('t') : null;
const speed = num('speed', 0), dur = num('dur', 0.9), strip = num('strip', 0), stepS = num('step', 0.05);
const view = Q.get('view') || (strip ? 'game' : 'both');
const dirName = Q.get('dir') || 'fwd'; const path = Q.get('path') || 'line';
const moveDir = dirName === 'strafe' ? { x: 1, z: 0 } : dirName === 'back' ? { x: 0, z: -1 } : { x: 0, z: 1 };

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.autoClear = false;

const scene = new THREE.Scene(); scene.background = new THREE.Color(0x07090c); scene.fog = new THREE.FogExp2(0x07090c, 0.018);
scene.add(new THREE.HemisphereLight(0x5a7a90, 0x1a1008, 0.65));
const sun = new THREE.DirectionalLight(0xffd6a8, 2.3); sun.position.set(8, 18, 6); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 50 }); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02;
scene.add(sun); scene.add(sun.target);
const ember = new THREE.PointLight(0xff7a1a, 6, 10, 2); ember.position.set(-3, 1.2, -2); scene.add(ember);

// dark stone floor: 2 m tiles with bevel gaps
{
  const t = getSurfaceTextures('stone');
  const mat = new THREE.MeshStandardMaterial({ color: 0x2a2c31, roughness: 0.85, map: t?.map, roughnessMap: t?.roughnessMap, normalMap: t?.normalMap });
  const geo = new THREE.BoxGeometry(1.96, 0.2, 1.96); const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2, uv.getY(i) * 2);
  const N = 14; const inst = new THREE.InstancedMesh(geo, mat, N * N); const m = new THREE.Matrix4(); let k = 0;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { m.makeTranslation((i - N / 2) * 2 + 1, -0.1 - ((i * 7 + j * 3) % 5) * 0.002, (j - N / 2) * 2 + 1); inst.setMatrixAt(k++, m); }
  inst.receiveShadow = true; scene.add(inst);
  const under = new THREE.Mesh(new THREE.PlaneGeometry(200, 200), new THREE.MeshBasicMaterial({ color: 0x020203 })); under.rotation.x = -Math.PI / 2; under.position.y = -0.2; scene.add(under);
}

// ---------------------------------------------------------------------------------------------
const rigs = []; let main = null;
function make(type) {
  if (type === 'hunter') { const w = Q.get('weapon'); return C.createHunter({ weapon: w === 'none' ? null : w || 'ember_glaive' }); }
  if (type === 'anvil_sovereign') return C.createBossModel?.(type);
  return C.createEnemyModel?.(type);
}
if (model === 'weapons') {
  ['ember_glaive', 'riftbreaker_hammer', 'arc_pistol', 'ember_rifle', 'scatter_cannon', 'void_lance_beam'].forEach((id, i) => {
    const w = C.createWeaponModel(id); const gun = i >= 2; w.position.set(gun ? 0.35 : (i - 0.5) * 0.7, gun ? 1.55 - (i - 2) * 0.32 : 0.55, gun ? 0.3 : -0.3); w.rotation.z = gun ? 0 : -0.15; w.rotation.y = gun ? -Math.PI / 2 + 0.3 : -Math.PI / 2 + 0.5; scene.add(w);
  });
} else if (model === 'lineup') {
  const list = ['swarmling', 'husk', 'warden_spitter', 'hunter', 'sentinel', 'brute', 'anvil_sovereign'];
  let x = -9;
  for (const ty of list) { const r = make(ty); if (!r) continue; const rad = Math.max(0.5, r.radius); x += rad + 0.6; r.root.position.x = x; x += rad + 0.6; scene.add(r.root); rigs.push(r); if (ty === 'hunter') main = r; }
  const cx = (x - 9) / 2 - 9 + 9; rigs.forEach((r) => (r.root.position.x -= (x + -9) / 2));
} else { main = make(model); if (main) { scene.add(main.root); rigs.push(main); } }
if (main) main.root.rotation.y = num('yaw', 0) * Math.PI / 180;

const cams = { game: new THREE.PerspectiveCamera(38, 1, 0.1, 200), close: new THREE.PerspectiveCamera(30, 1, 0.05, 100) };
const height = main?.height || 1.8;
function placeCams(target) {
  const tgt = target || new THREE.Vector3();
  const pitch = 55 * Math.PI / 180, dist = model === 'lineup' ? 26 : view === 'zoom' ? 6.5 + height : 20;
  cams.game.position.set(tgt.x, tgt.y + Math.sin(pitch) * dist, tgt.z + Math.cos(pitch) * dist); cams.game.lookAt(tgt.x, tgt.y + 0.6, tgt.z);
  const h = model === 'weapons' ? 1.8 : height; const cd = model === 'weapons' ? 3.8 : Math.max(4.2, h * 2.5);
  if (view === 'side') { cams.close.position.set(tgt.x + cd, tgt.y + h * 0.5, tgt.z); }
  else cams.close.position.set(tgt.x + cd * 0.55, tgt.y + h * 0.72, tgt.z + cd * 0.85);
  cams.close.lookAt(tgt.x, tgt.y + h * 0.48, tgt.z);
}

let composer = null;
function size() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false);
  if (Q.get('bloom') === '1') { composer = new EffectComposer(renderer); composer.addPass(new RenderPass(scene, cams.game)); composer.addPass(new UnrealBloomPass(new THREE.Vector2(w, h), 0.55, 0.45, 0.82)); composer.addPass(new OutputPass()); }
}
size();

// ---------------------------------------------------------------------------------------------
const state = { speed: 0, maxSpeed: 7, moveLocal: { x: 0, z: 0 }, turnRate: 0, grounded: true, action: null, hitReact: null, stagger: false, dead: false, deathT: 0, dash: null };
let simT = 0;
function setStateAt(time, clipT) {
  state.action = null; state.dash = null; state.dead = false; state.stagger = false; state.hitReact = null;
  state.speed = speed; state.moveLocal = speed > 0 ? moveDir : { x: 0, z: 0 }; if (Q.has('aim')) { const a = +Q.get('aim') * Math.PI / 180; state.aimLocal = { x: Math.sin(a), z: Math.cos(a) }; }
  if (Q.get('stagger') === '1') state.stagger = true;
  if (Q.get('dead') === '1') { state.dead = true; state.deathT = clipT ?? 1; }
  if (Q.has('hit')) state.hitReact = { dirLocal: { x: -1, z: 0 }, strength: 1, t: clipT ?? +Q.get('hit') };
  if (clipName && clipT != null) {
    if (clipName === 'dash') state.dash = { t: clipT };
    else state.action = { name: clipName, t: clipT, phase: clipT < 0.3 ? 'windup' : clipT < 0.55 ? 'active' : 'recover', charge: 1 };
  }
}
function moveRoot(r, dt) {
  if (!speed || !r) return;
  if (path === 'circle') { const R = 5, w = speed / R; r.root.rotation.y += w * dt; state.turnRate = w; }
  const f = r.root.rotation.y, d = state.moveLocal; const wx = d.x * Math.cos(f) + d.z * Math.sin(f), wz = -d.x * Math.sin(f) + d.z * Math.cos(f);
  r.root.position.x += wx * speed * dt; r.root.position.z += wz * speed * dt;
  if (path === 'line' && Math.hypot(r.root.position.x, r.root.position.z) > 9) r.root.position.set(0, 0, 0);
}
function advance(sec, clipTFn) {
  const dt = 1 / 60; const n = Math.max(1, Math.round(sec / dt));
  for (let i = 0; i < n; i++) {
    simT += dt; setStateAt(simT, clipTFn ? clipTFn(simT) : null); moveRoot(main, dt);
    for (const r of rigs) r.update(dt, r === main ? state : { ...state, action: null, speed: 0, moveLocal: { x: 0, z: 0 } });
  }
}
function clipTAt(time) {
  if (freezeT != null) return freezeT;
  if (!clipName && !Q.get('dead') && !Q.has('hit')) return null;
  const cyc = dur + 0.6; const k = time % cyc; return k < dur ? k / dur : null;
}

function renderView(cam, x, y, w, h) {
  cam.aspect = w / h; cam.updateProjectionMatrix();
  renderer.setViewport(x, y, w, h); renderer.setScissor(x, y, w, h); renderer.setScissorTest(true);
  renderer.render(scene, cam);
}
function frame() {
  if (Q.has('flash')) for (const r of rigs) { r.setTint(0xff7a1a, 0); r.setTint(0xff7a1a, +Q.get('flash')); }
  const W = renderer.domElement.width, H = renderer.domElement.height;
  const tgt = main ? main.root.position.clone() : new THREE.Vector3();
  if (path === 'circle' && speed && model !== 'lineup') tgt.set(0, 0, 0).add(main.root.position).multiplyScalar(1);
  placeCams(tgt);
  sun.position.set(tgt.x + 8, 18, tgt.z + 6); sun.target.position.copy(tgt);
  renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H); renderer.clear();
  if (composer && view === 'game') { composer.render(); return; }
  if (view === 'both') { renderView(cams.game, 0, 0, W / 2, H); renderView(cams.close, W / 2, 0, W / 2, H); }
  else renderView(view === 'game' || view === 'zoom' ? cams.game : cams.close, 0, 0, W, H);
}

function renderStrip(n) {
  const W = renderer.domElement.width, H = renderer.domElement.height; const cols = Math.ceil(Math.sqrt(n * W / H * 0.5)), rows = Math.ceil(n / cols);
  const cw = Math.floor(W / cols), ch = Math.floor(H / rows);
  renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H); renderer.clear();
  const isClip = !!clipName || Q.get('dead') === '1';
  advance(isClip ? 0.5 : 1.5, () => (isClip ? 0 : null)); // settle
  const cam = view === 'close' || view === 'side' ? cams.close : cams.game; if (view === 'zoom') cams.game.fov = 38;
  for (let i = 0; i < n; i++) {
    if (isClip) { const t = i / (n - 1); const prevT = Math.max(0, (i - 1) / (n - 1)); const seg = Math.max(1, Math.round((t - prevT) * dur * 60)); for (let k = 1; k <= seg; k++) advance(1 / 60, () => prevT + (t - prevT) * (k / seg)); }
    else if (i > 0) advance(stepS);
    const tgt = main.root.position.clone(); if (view === 'side' || view === 'close') { /* keep camera fixed relative to start for slide inspection */ }
    placeCams(Q.get('fixcam') ? new THREE.Vector3() : tgt);
    const c = i % cols, r = Math.floor(i / cols);
    renderView(cam, c * cw, H - (r + 1) * ch, cw, ch);
  }
}

// API for capture scripts
window.__b = {
  rigs, main, scene, state, advance: (s) => { advance(s, clipTAt); frame(); },
  footContact: () => main?.debugFootContact, metrics: () => main?.metrics,
  info: () => ({ model, tris: rigs.map((r) => r.tris), clips: main?.clips, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }),
};
window.__game = { errors: [], stats: () => ({ drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }) };
addEventListener('error', (e) => window.__game.errors.push(String(e.message)));
if (main && Q.has('tint')) main.setTint(0xffffff, +Q.get('tint'));
if (main && Q.has('dissolve')) main.setDissolve(+Q.get('dissolve'));

const hud = document.getElementById('hud');
hud.textContent = `model=${model} clip=${clipName ?? '-'} ${freezeT != null ? 't=' + freezeT : ''} speed=${speed}  tris=${rigs.map((r) => Math.round(r.tris)).join(',')}`;
if (strip) { renderStrip(strip); window.__ready = true; }
else {
  advance(freezeT != null ? 0.6 : 0.3, clipTAt); frame(); window.__ready = true;
  if (!Q.has('still')) {
    let last = performance.now();
    const loop = (now) => { const dt = Math.min(0.05, (now - last) / 1000); last = now; advance(dt, clipTAt); frame(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
}
