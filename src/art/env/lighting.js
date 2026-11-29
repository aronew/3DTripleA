// Scene lighting for environment themes (owner D).
//   const L = applyLighting(scene, theme, { bounds, renderer, shadowSize });
//   L.updateShadowFollow(playerPos)   // each frame: fits the key light's tight shadow frustum around the target
//   L.update(dt)                      // practical flicker
//   L.dispose()
// One shadowed key directional, one unshadowed cool rim directional, hemisphere fill, PMREM environment from a procedural
// "room" (metal reflections), and ≤ 8 shadowless practical point lights chosen from userData.lightSpec markers.
import * as THREE from 'three';

const MAX_PRACTICALS = 8;

function buildEnvScene(theme) {
  const E = theme.lights.env; const s = new THREE.Scene();
  const base = new THREE.Color(E.base);
  const room = new THREE.Mesh(new THREE.BoxGeometry(40, 20, 40), new THREE.MeshBasicMaterial({ color: base, side: THREE.BackSide }));
  room.position.y = 6; s.add(room);
  const panel = (color, k, x, y, z, w, h, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.rotation.y = ry; s.add(m); };
  // warm glow low (lava / fires) and cool high window: gives bronze its two-tone sheen
  panel(E.warm, 3.0, 0, 0.5, -15, 30, 3, 0); panel(E.warm, 1.6, 15, 0.5, 0, 30, 3, -Math.PI / 2); panel(E.warm, 1.6, -15, 0.5, 0, 30, 3, Math.PI / 2);
  panel(E.cool, 2.2, -8, 12, 8, 10, 4, Math.PI * 0.75); panel(theme.lights.key.color, 3.0, -10, 14, 6, 6, 6, Math.PI * 0.7);
  const top = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(E.cool).multiplyScalar(0.6) })); top.rotation.x = Math.PI / 2; top.position.y = 15.9; s.add(top);
  return s;
}

const envCache = new Map(); // theme.id -> {rt, renderer}

/** Procedural PMREM environment for metal/gloss reflections (cached per theme). Use directly in scenes that build their own
 *  lights (e.g. dungeon): applyEnvironment(scene, theme, renderer). Returns the env texture. */
export function getEnvironmentMap(theme, renderer) {
  let e = envCache.get(theme.id);
  if (!e || e.renderer !== renderer) {
    const pm = new THREE.PMREMGenerator(renderer); const es = buildEnvScene(theme);
    e = { rt: pm.fromScene(es, 0.04), renderer }; pm.dispose();
    es.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
    envCache.set(theme.id, e);
  }
  return e.rt.texture;
}
export function applyEnvironment(scene, theme, renderer) {
  if (!renderer) return null; const t = getEnvironmentMap(theme, renderer);
  scene.environment = t; scene.environmentIntensity = theme.lights?.env?.intensity ?? 0.6; return t;
}

/** Adds the theme's cool rim + fill directionals to a scene that builds its own key/hemi (no shadows). Returns the group. */
export function addRimAndFill(scene, theme) {
  const Lt = theme.lights || {}; const g = new THREE.Group(); g.name = 'rimFill';
  for (const L of [Lt.rim, Lt.fill]) { if (!L) continue; const d = new THREE.DirectionalLight(new THREE.Color(L.color), L.intensity); d.position.set(...L.dir).multiplyScalar(30); g.add(d, d.target); }
  scene.add(g); return g;
}

/** Picks up to `max` practical light specs, best priority first, then spread out spatially. */
export function selectPracticals(markers, max = MAX_PRACTICALS) {
  const sorted = [...markers].sort((a, b) => (b.spec.priority ?? 1) - (a.spec.priority ?? 1) || (b.spec.intensity ?? 0) - (a.spec.intensity ?? 0));
  const out = [];
  for (const m of sorted) {
    if (out.length >= max) break;
    if (out.some((o) => o.pos.distanceTo(m.pos) < (m.spec.minSpacing ?? 2.5))) continue;
    out.push(m);
  }
  return out;
}

export function applyLighting(scene, theme, opts = {}) {
  const Lt = theme.lights; const b = opts.bounds || { minX: -15, maxX: 15, minZ: -15, maxZ: 15 };
  scene.background = new THREE.Color(theme.background);
  scene.fog = new THREE.FogExp2(new THREE.Color(theme.fog.color), theme.fog.density);
  scene.userData.grade = theme.grade; scene.userData.bloom = theme.bloom; scene.userData.exposure = theme.exposure;
  const group = new THREE.Group(); group.name = 'lighting'; scene.add(group);

  const hemi = new THREE.HemisphereLight(new THREE.Color(Lt.hemi.sky), new THREE.Color(Lt.hemi.ground), Lt.hemi.intensity); group.add(hemi);

  const key = new THREE.DirectionalLight(new THREE.Color(Lt.key.color), Lt.key.intensity);
  const keyDir = new THREE.Vector3(...Lt.key.dir).normalize();
  key.castShadow = true; const ss = opts.shadowSize || 2048; key.shadow.mapSize.set(ss, ss);
  const half = opts.shadowHalf ?? 15; const sc = key.shadow.camera; sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.near = 1; sc.far = 80;
  key.shadow.bias = -0.0005; key.shadow.normalBias = 0.035; key.shadow.radius = 2;
  group.add(key); group.add(key.target);

  // cool back-rim (character silhouette separation from the dark floor) + cool side fill opposite the warm key
  const rim = new THREE.DirectionalLight(new THREE.Color(Lt.rim.color), Lt.rim.intensity); rim.position.set(...Lt.rim.dir).multiplyScalar(30); group.add(rim); group.add(rim.target);
  let fill = null; if (Lt.fill) { fill = new THREE.DirectionalLight(new THREE.Color(Lt.fill.color), Lt.fill.intensity); fill.position.set(...Lt.fill.dir).multiplyScalar(30); group.add(fill); group.add(fill.target); }

  // environment (PMREM of a procedural room), cached per theme+renderer
  if (opts.renderer) applyEnvironment(scene, theme, opts.renderer);

  // practicals
  const markers = []; scene.updateMatrixWorld(true);
  scene.traverse((o) => { if (o.userData.lightSpec) markers.push({ obj: o, spec: o.userData.lightSpec, pos: o.getWorldPosition(new THREE.Vector3()) }); });
  const chosen = selectPracticals(markers, opts.maxPracticals ?? MAX_PRACTICALS);
  const pk = Lt.practical?.intensity ?? 1;
  const lights = chosen.map((m, i) => {
    const s = m.spec; const l = new THREE.PointLight(new THREE.Color(s.color), s.intensity * pk * 2.4, s.distance, s.decay ?? 1.6);
    l.castShadow = false; l.position.copy(m.pos); l.userData.base = l.intensity; l.userData.flicker = s.flicker !== false; l.userData.phase = i * 1.37 + m.pos.x * 0.3;
    group.add(l); return l;
  });

  const target = new THREE.Vector3((b.minX + b.maxX) / 2, 0, (b.minZ + b.maxZ) / 2);
  const texel = (half * 2) / ss;
  const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _inv = new THREE.Matrix4();
  _m.lookAt(keyDir, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 1, 0)); _inv.copy(_m).invert();
  /** Fit the shadow frustum around `t` (Vector3 or {x,z}); snapped to shadow texels to avoid swimming edges. */
  function updateShadowFollow(t) {
    if (t) target.set(t.x, 0, t.z);
    _p.copy(target).applyMatrix4(_inv); _p.x = Math.round(_p.x / texel) * texel; _p.y = Math.round(_p.y / texel) * texel; _p.applyMatrix4(_m);
    key.target.position.copy(_p); key.position.copy(_p).addScaledVector(keyDir, 35); key.target.updateMatrixWorld();
  }
  updateShadowFollow();
  let time = 0;
  function update(dt) {
    time += dt;
    for (const l of lights) if (l.userData.flicker) { const p = l.userData.phase; l.intensity = l.userData.base * (0.86 + 0.08 * Math.sin(time * 11.3 + p) + 0.06 * Math.sin(time * 23.7 + p * 2.1)); }
  }
  function dispose() { group.removeFromParent(); key.shadow.map?.dispose(); scene.environment = null; delete scene.userData.lighting; }
  const handle = { group, key, rim, fill, hemi, lights, markers, updateShadowFollow, update, dispose };
  scene.userData.lighting = handle;
  return handle;
}

/** Dispose cached PMREM environments (call on full teardown). */
export function disposeEnvMaps() { envCache.forEach((e) => e.rt.dispose()); envCache.clear(); }
