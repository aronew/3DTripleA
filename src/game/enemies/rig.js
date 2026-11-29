// Model integration. Uses B's createEnemyModel/createBossModel (src/art/characters) when present; otherwise a simple
// placeholder rig implementing the CharacterRig contract (root, sockets, update(dt,state), setTint, attach/detach).
import * as THREE from 'three';

// import.meta.glob resolves at build time and yields {} for missing files → no hard dependency on B's folder.
const charMods = import.meta.glob('../../art/characters/*.js');
let factories = null; let loading = null;

/** Load B's model factories (browser only). Resolves to {createEnemyModel?, createBossModel?}. Never rejects. */
export function loadModelFactories() {
  if (factories) return Promise.resolve(factories);
  if (loading) return loading;
  if (typeof document === 'undefined') { factories = {}; return Promise.resolve(factories); }
  loading = (async () => {
    const out = {};
    const keys = Object.keys(charMods).sort((a, b) => (a.endsWith('/index.js') ? -1 : 0) - (b.endsWith('/index.js') ? -1 : 0));
    for (const k of keys) {
      try {
        const m = await charMods[k]();
        if (!out.createEnemyModel && typeof m.createEnemyModel === 'function') out.createEnemyModel = m.createEnemyModel;
        if (!out.createBossModel && typeof m.createBossModel === 'function') out.createBossModel = m.createBossModel;
      } catch (e) { console.warn('[enemies] model module failed', k, e); }
      if (out.createEnemyModel && out.createBossModel) break;
    }
    factories = out; return out;
  })();
  return loading;
}
export function modelFactoriesSync() { return factories; }

/** Create a rig for a type now (B's if loaded, else placeholder). */
export function createRig(type, { boss = false, def = null } = {}) {
  const f = factories;
  try {
    if (boss && f?.createBossModel) { const r = f.createBossModel(type); if (r?.root) return r; }
    if (!boss && f?.createEnemyModel) { const r = f.createEnemyModel(type, {}); if (r?.root) return r; }
  } catch (e) { console.warn('[enemies] model factory failed for', type, e); }
  return createPlaceholderRig(type, def, boss);
}

// ---------- placeholder ----------
const geoCache = new Map();
function geo(key, make) { let g = geoCache.get(key); if (!g) { g = make(); geoCache.set(key, g); } return g; }
const eyeMat = new THREE.MeshStandardMaterial({ color: 0x220800, emissive: 0xff6a1a, emissiveIntensity: 2.4 });

const SHAPES = {
  husk: { body: [0.36, 0.8], head: 0.24, scale: 1, hunch: 0.25 },
  warden_spitter: { body: [0.34, 0.7], head: 0.28, scale: 1, hunch: 0.4, maw: true },
  brute: { body: [0.75, 1.0], head: 0.32, scale: 1, hunch: 0.15, fists: true },
  swarmling: { body: [0.26, 0.12], head: 0.0, scale: 1, hunch: 0, core: true },
  sentinel: { body: [0.42, 1.1], head: 0.26, scale: 1, hunch: 0, shield: true, lance: true },
  anvil_sovereign: { body: [1.3, 2.2], head: 0.6, scale: 1, hunch: 0.1, fists: true, hammer: true },
};

export function createPlaceholderRig(type, def, boss) {
  const s = SHAPES[type] || SHAPES.husk; const color = def?.color ?? 0x5a4a40;
  const root = new THREE.Group(); root.name = 'enemy:' + type;
  const pivot = new THREE.Group(); root.add(pivot);
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.25, emissive: 0x000000 });
  const [br, bl] = s.body;
  const body = new THREE.Mesh(geo('body' + br + bl, () => new THREE.CapsuleGeometry(br, bl, 6, 12)), mat);
  body.position.y = br + bl / 2; body.castShadow = true; pivot.add(body);
  const sockets = { hand_r: new THREE.Group(), hand_l: new THREE.Group(), back: new THREE.Group(), head: new THREE.Group(), chest: new THREE.Group(), muzzle: new THREE.Group() };
  const top = br * 2 + bl;
  sockets.head.position.set(0, top + s.head * 0.6, s.hunch * 0.5); sockets.chest.position.set(0, top * 0.65, br * 0.9);
  sockets.hand_r.position.set(br + 0.12, top * 0.5, 0.1); sockets.hand_l.position.set(-br - 0.12, top * 0.5, 0.1);
  sockets.back.position.set(0, top * 0.7, -br); sockets.muzzle.position.set(0, top * 0.8, br + 0.15);
  for (const k in sockets) pivot.add(sockets[k]);
  if (s.head > 0) {
    const head = new THREE.Mesh(geo('head' + s.head, () => new THREE.SphereGeometry(s.head, 12, 10)), mat); sockets.head.add(head); head.castShadow = true;
    const eye = new THREE.Mesh(geo('eye' + s.head, () => new THREE.BoxGeometry(s.head * 1.1, s.head * 0.18, 0.06)), eyeMat); eye.position.set(0, s.head * 0.1, s.head * 0.9); sockets.head.add(eye);
  } else if (s.core) {
    const core = new THREE.Mesh(geo('core', () => new THREE.SphereGeometry(0.17, 10, 8)), eyeMat); core.position.set(0, br + bl / 2 + 0.05, br * 0.6); pivot.add(core);
  }
  if (s.maw) { const maw = new THREE.Mesh(geo('maw', () => new THREE.SphereGeometry(0.14, 10, 8)), eyeMat); sockets.muzzle.add(maw); }
  if (s.fists) for (const h of [sockets.hand_r, sockets.hand_l]) { const f = new THREE.Mesh(geo('fist' + br, () => new THREE.BoxGeometry(br * 0.55, br * 0.55, br * 0.55)), mat); f.castShadow = true; h.add(f); }
  if (s.shield) { const sh = new THREE.Mesh(geo('shield', () => new THREE.BoxGeometry(1.1, 1.4, 0.12)), mat); sh.position.set(-0.15, top * 0.5, br + 0.25); sh.castShadow = true; pivot.add(sh);
    const rim = new THREE.Mesh(geo('shieldrim', () => new THREE.BoxGeometry(1.14, 0.08, 0.14)), eyeMat); rim.position.set(-0.15, top * 0.5 + 0.7, br + 0.25); pivot.add(rim); }
  if (s.lance) { const l = new THREE.Mesh(geo('lance', () => new THREE.CylinderGeometry(0.05, 0.05, 2.6, 6).rotateX(Math.PI / 2)), mat); l.position.set(0, 0, 1.1); sockets.hand_r.add(l); }
  if (s.hammer) { const h = new THREE.Mesh(geo('hammer', () => new THREE.BoxGeometry(1.4, 1.0, 1.0)), mat); h.position.set(0, -0.6, 0.8); sockets.hand_r.add(h);
    const glow = new THREE.Mesh(geo('hglow', () => new THREE.BoxGeometry(1.42, 0.12, 1.02)), eyeMat); glow.position.set(0, -0.6, 0.8); sockets.hand_r.add(glow); }
  if (boss) root.scale.setScalar(1.0);
  let tintAmt = 0; const tintCol = new THREE.Color(); let t = 0;
  return {
    root, sockets, height: top + s.head, radius: br, clips: ['idle', 'run', 'windup', 'active', 'recover', 'stagger', 'death', 'spawn'],
    placeholder: true,
    attach(o, sock) { (sockets[sock] || root).add(o); }, detach(o) { o.parent?.remove(o); },
    setTint(c, a) { tintCol.set(c); tintAmt = a; mat.emissive.copy(tintCol).multiplyScalar(a); },
    update(dt, st) {
      t += dt; const a = st.action; let lean = 0, sq = 1, rot = 0;
      if (st.speed > 0.1) { pivot.position.y = Math.abs(Math.sin(t * 9 * Math.min(1.5, st.speed / Math.max(1, st.maxSpeed)))) * 0.06; lean = 0.12 * Math.min(1, st.speed / Math.max(1, st.maxSpeed)); } else pivot.position.y = 0;
      if (a) { if (a.phase === 'windup') { lean = -0.25; sq = 0.92 + 0.08 * Math.sin(t * 30) * (st.action.name === 'explode' ? 1 : 0); } else if (a.phase === 'active') { lean = 0.45; } else lean = 0.15; }
      if (st.stagger) rot = Math.sin(t * 18) * 0.15;
      if (st.hitReact) lean -= 0.2 * st.hitReact.strength * (1 - st.hitReact.t);
      pivot.rotation.x = lean; pivot.rotation.z = rot; pivot.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
      if (st.dead) { const d = Math.min(1, st.deathT / 0.8); pivot.rotation.x = -1.3 * d; pivot.position.y = -0.4 * d * d; }
      if (tintAmt > 0) { tintAmt = Math.max(0, tintAmt - dt * 6); mat.emissive.copy(tintCol).multiplyScalar(tintAmt); }
    },
    dispose() { mat.dispose(); },
  };
}
