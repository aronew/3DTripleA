// COMBAT LABORATORY arena (owner D): a ritual forge-platform inside a monumental hall, themed per planet.
//   const A = buildArena(THEMES.kharon, new RNG('lab'));
//   scene.add(A.group); A.colliders -> CollisionWorld; A.update(dt) each frame (animated materials).
//   const L = applyLighting(scene, theme, { bounds: A.bounds, renderer }); L.updateShadowFollow(player.pos) each frame.
// Layout (metres, Y up, north = -Z = top of screen):
//   walkable platform x∈[-11,11], z∈[-12,12] · low perimeter walls · 4 fire-pillars (cover) at (±6,-5),(±6,4.5)
//   molten channels outside E/W/S walls (non-walkable) · west gate (closed) · outer hall colonnade E/W
//   north: overlook onto a molten pit where the colossal landmark rises (seen when the player approaches the north edge)
import * as THREE from 'three';
import { getThemeMaterials, tickMaterials } from '../materials/index.js';
import { chamferBox, lathe, put, mergeStatic } from './geo.js';
import * as K from './kit.js';
const beamTo = (p, m, a, b, w, d) => K.beam(p, m, a, b, w, d, 0.1);
import { LANDMARKS } from './landmarks.js';
import { createParticles, hazeCard, createHeightFog, createBackdrop } from './atmosphere.js';

const PI = Math.PI;
export const ARENA = { PX: 11, PZ: 12, WALL_T: 0.8, WALL_H: 1.2, LAVA_Y: -0.95, CH_W: 2.8, PIT_Y: -10 };

export function buildArena(theme, rng, opts = {}) {
  const M = getThemeMaterials(theme); const { PX, PZ, WALL_T, WALL_H, LAVA_Y, CH_W, PIT_Y } = ARENA;
  const root = new THREE.Group(); root.name = 'arena:' + theme.id;
  const stat = new THREE.Group(); stat.name = 'arenaStatic'; // merged at the end
  const colliders = []; const occluders = [];
  const T = theme.id;
  const addCollider = (obj, x, z, ry = 0) => {
    if (obj.userData.collider) { const c = obj.userData.collider; colliders.push({ x: x + c.x, z: z + c.z, r: c.r }); }
  };

  // ---------------------------------------------------------------- floor
  const cells = [];
  for (let x = -PX + 1; x <= PX - 1; x += 2) for (let z = -PZ + 1; z <= PZ - 1; z += 2) {
    const border = Math.abs(x) === PX - 1 || Math.abs(z) === PZ - 1; const r = Math.hypot(x, z);
    let v = border ? 'alt' : 'plain';
    if (!border && r > 6.2 && rng.chance(0.1)) v = 'cracked';
    if (border && rng.chance(0.2)) v = 'cracked';
    cells.push({ x, z, variant: v });
  }
  root.add(K.floorField(theme, rng, { cells }));
  // outer hall floor strips (E/W) and south apron — separate fields so each grout plane stays under its own slabs
  const hx0 = PX + 0.8 + CH_W + 1;
  for (const s of [-1, 1]) { const h = []; for (let x = hx0; x <= hx0 + 4; x += 2) for (let z = -PZ + 1; z <= PZ + 3; z += 2) h.push({ x: s * x, z, variant: rng.chance(0.25) ? 'cracked' : 'alt' }); root.add(K.floorField(theme, rng, { cells: h, jitter: 2.5 })); }
  { const h = []; for (let x = -PX - 3; x <= PX + 3; x += 2) for (let z = PZ + 0.8 + CH_W + 1; z <= PZ + 0.8 + CH_W + 3; z += 2) h.push({ x, z, variant: rng.chance(0.3) ? 'cracked' : 'alt' }); root.add(K.floorField(theme, rng, { cells: h, jitter: 2.5 })); }


  // ---------------------------------------------------------------- ritual circle (bronze inlays + carved band)
  const ring = (r0, r1, mat, y = 0.012, h = 0.02) => put(stat, lathe([[r0, 0], [r1, 0], [r1, h], [r0, h]], 64, 0, false), mat, 0, y - h, 0, 0, { cast: false });
  ring(5.25, 5.55, M.metal, 0.014); ring(3.25, 3.42, M.metal, 0.014); ring(0.95, 1.08, M.metal, 0.014);
  ring(3.42, 5.25, M.carved, 0.006, 0.01); ring(0, 0.95, M.carved, 0.006, 0.01);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2 + PI / 8; put(stat, chamferBox(0.14, 0.02, 2.2, 0.005), M.metal, Math.sin(a) * 2.18, 0.004, Math.cos(a) * 2.18, a, { cast: false }); }
  for (let i = 0; i < 4; i++) { const a = (i / 4) * PI * 2; put(stat, chamferBox(0.5, 0.03, 0.5, 0.01), M.metal, Math.sin(a) * 5.4, 0.008, Math.cos(a) * 5.4, a + PI / 4, { cast: false }); }

  // ---------------------------------------------------------------- perimeter walls (low) + posts
  const wallRun = (x0, z0, x1, z1, skip) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / 2), ry = Math.atan2(-(z1 - z0), x1 - x0);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t; if (skip && skip(x, z)) continue;
      const w = K.wall(theme, rng, { length: len / n, height: WALL_H, thickness: WALL_T }); w.position.set(x, 0, z); w.rotation.y = ry; stat.add(w);
    }
  };
  const wx = PX + WALL_T / 2, wz = PZ + WALL_T / 2;
  const gateSkip = (x, z) => x < 0 && Math.abs(z) < 3.2;
  wallRun(-wx, -PZ, -wx, PZ, gateSkip); wallRun(wx, -PZ, wx, PZ);
  wallRun(-PX, wz, PX, wz);
  wallRun(-PX, -wz, -3.2, -wz); wallRun(3.2, -wz, PX, -wz);
  // north overlook balustrade (open view to the landmark)
  for (let x = -3; x <= 3.01; x += 0.75) { put(stat, lathe([[0.16, 0], [0.11, 0.2], [0.13, 0.5], [0.09, 0.75], [0.15, 0.85]], 6), M.coping, x, 0.12, -wz); }
  put(stat, chamferBox(6.8, 0.12, 0.6, 0.03), M.wall, 0, 0.06, -wz);
  put(stat, chamferBox(6.8, 0.18, 0.55, 0.05), M.coping, 0, 1.06, -wz);
  for (const s of [-1, 1]) for (const p of [[s * wx, -wz], [s * wx, wz], [s * wx, -4], [s * wx, 4], [s * 3.6, -wz], [s * 7.4, wz], [s * 7.4, -wz]]) {
    if (s < 0 && p[0] < 0 && Math.abs(p[1]) === 4) continue; // gate frame there
    const c = K.corner(theme, rng, { height: WALL_H + 0.35 }); c.position.set(p[0], 0, p[1]); stat.add(c);
  }
  // foundations down to the lava + glowing rim along the channel faces
  for (const s of [-1, 1]) {
    put(stat, chamferBox(WALL_T + 0.4, 1.6, 2 * PZ + 2.4, 0.05), M.wallDeep, s * (wx + 0.05), -0.8, 0, 0, { cast: false });
    put(stat, chamferBox(0.06, 0.06, 2 * PZ + 2), M.rim, s * (wx + WALL_T / 2 + 0.27), LAVA_Y + 0.25, 0, 0, { cast: false });
  }
  put(stat, chamferBox(2 * PX + 2.4, 1.6, WALL_T + 0.4, 0.05), M.wallDeep, 0, -0.8, wz + 0.05, 0, { cast: false });
  put(stat, chamferBox(2 * PX + 2, 0.06, 0.06), M.rim, 0, LAVA_Y + 0.25, wz + WALL_T / 2 + 0.27, 0, { cast: false });
  // north cliff into the pit
  put(stat, chamferBox(2 * PX + 2.4, -PIT_Y + 1.5, WALL_T + 0.6, 0.1), M.wallDeep, 0, PIT_Y / 2 - 0.4, -wz - 0.1, 0, { cast: false });
  for (let x = -PX; x <= PX; x += 4) put(stat, chamferBox(1.2, -PIT_Y, 0.6, 0.08), M.wall, x, PIT_Y / 2 - 0.6, -wz - 0.6, 0, { cast: false });

  // ---------------------------------------------------------------- channels (hazard) + outer edges
  const chX = wx + WALL_T / 2 + 0.2, outerX = chX + CH_W, chZ = wz + WALL_T / 2 + 0.2, outerZ = chZ + CH_W;
  const lava = (x, z, w, d, y = LAVA_Y) => put(stat, new THREE.PlaneGeometry(w, d).rotateX(-PI / 2), M.hazard, x, y, z, 0, { cast: false, receive: false });
  for (const s of [-1, 1]) {
    lava(s * (chX + CH_W / 2), 1.5, CH_W + 0.4, 2 * PZ + 7);
    for (let z = -PZ + 1; z <= PZ + 3; z += 2) { const e = K.pitEdge(theme, rng, { length: 2, depth: 1.1 }); e.position.set(s * outerX, 0, z); e.rotation.y = s * PI / 2; stat.add(e); }
    // lavafall into the north pit
    put(stat, new THREE.PlaneGeometry(CH_W, -PIT_Y + LAVA_Y).translate(0, (PIT_Y - LAVA_Y) / 2, 0), M.glowFlow, s * (chX + CH_W / 2), LAVA_Y, -PZ - 1.9, 0, { cast: false, receive: false });
    stat.add(hazeCard(theme, M, s * (chX + CH_W / 2), LAVA_Y + 0.45, 1.5, CH_W + 1, 2 * PZ + 6));
    const cd = K.emberConduit(theme, rng, { length: 2 * PZ, y: -0.42, supports: false, radius: 0.2 }); cd.position.set(s * (wx + WALL_T / 2 + 0.25), 0, 0); cd.rotation.y = PI / 2; stat.add(cd);
  }
  lava(0, chZ + CH_W / 2, 2 * outerX, CH_W + 0.4);
  stat.add(hazeCard(theme, M, 0, LAVA_Y + 0.45, chZ + CH_W / 2, 2 * outerX, CH_W + 1));
  for (let x = -PX - 3; x <= PX + 3; x += 2) { const e = K.pitEdge(theme, rng, { length: 2, depth: 1.1 }); e.position.set(x, 0, outerZ); e.rotation.y = PI; stat.add(e); }
  // south apron drop-off (no tall geometry near the camera)
  put(stat, chamferBox(2 * outerX + 8, 4, 1, 0.08), M.wallDeep, 0, -2.25, outerZ + 4.5, 0, { cast: false });

  // north pit: molten pool, haze, landmark
  lava(0, -PZ - 20, 80, 36, PIT_Y);
  stat.add(hazeCard(theme, M, 0, PIT_Y + 3, -PZ - 14, 50, 22, (theme.hazeIntensity ?? 0.3) * 1.4));
  for (const s of [-1, 1]) put(stat, chamferBox(4, -PIT_Y + 2, 30, 0.1), M.wallDeep, s * (outerX + 2), PIT_Y / 2, -PZ - 16, 0, { cast: false });
  const lmFn = LANDMARKS[theme.landmark] || LANDMARKS.forgeStatue; const lm = lmFn(theme, rng); lm.position.set(0, 0, -PZ - 9.5); root.add(lm);
  // abyss under everything (catches the eye where floors end)
  put(root, new THREE.PlaneGeometry(200, 200).rotateX(-PI / 2), M.abyss, 0, PIT_Y - 0.5, 0, 0, { cast: false, receive: false });

  // ---------------------------------------------------------------- D-004: the landmark reaches into gameplay framing
  // colossal bronze fingers grip over the north wall either side of the overlook; forge glow spills onto the north floor.
  if (theme.landmark === 'forgeStatue') {
    for (const s of [-1, 1]) for (let f = 0; f < 4; f++) {
      const x = s * (4.4 + f * 0.95), len = 2.4 + (f === 1 || f === 2 ? 0.4 : 0);
      beamTo(stat, M.metal, [x, 1.3, -wz - 1.6], [x + s * 0.1, 1.5, -wz + 0.1], 0.8, 0.75);
      beamTo(stat, M.metal, [x + s * 0.1, 1.5, -wz + 0.1], [x + s * 0.12, 0.15, -PZ + 0.85 - (len - 2.4)], 0.7, 0.66);
      put(stat, chamferBox(0.62, 0.12, 0.3, 0.03), M.metalDark, x + s * 0.1, 1.55, -wz + 0.05);
    }
    colliders.push({ minX: -8.4, maxX: -3.9, minZ: -PZ, maxZ: -PZ + 1.3 }, { minX: 3.9, maxX: 8.4, minZ: -PZ, maxZ: -PZ + 1.3 });
  }
  K.lightMarker(stat, 0, 1.2, -PZ + 0.8, { color: theme.palette.glow, intensity: 7, distance: 14, decay: 1.2, priority: 3.5, flicker: true });
  stat.add(hazeCard(theme, M, 0, 0.6, -PZ + 1.5, 2 * PX, 4, (theme.hazeIntensity ?? 0.3) * 0.5));

  // ---------------------------------------------------------------- west gate + bridge
  const gt = K.gate(theme, rng, { width: 4, height: 4, open: false }); gt.position.set(-wx, 0, 0); gt.rotation.y = PI / 2; root.add(gt); occluders.push(gt);
  for (let x = -chX - 1; x >= -outerX - 1; x -= 2) for (const z of [-1, 1]) { const t = K.floorTile(theme, rng, { variant: 'alt' }); t.position.set(x, 0, z); stat.add(t); }
  for (const s of [-1, 1]) put(stat, chamferBox(CH_W + 0.4, 0.5, 0.5, 0.05), M.coping, -chX - CH_W / 2, 0.25, s * 2.2);

  // ---------------------------------------------------------------- fire pillars (cover) + braziers
  for (const [x, z] of [[-6, -5], [6, -5], [-6, 4.5], [6, 4.5]]) {
    const p = K.pillar(theme, rng, { height: 3.8, fire: true }); p.position.set(x, 0, z); p.rotation.y = 0; root.add(p); occluders.push(p); addCollider(p, x, z);
  }
  for (const s of [-1, 1]) for (const z of [-3.6, 3.6]) {
    const b = K.brazier(theme, rng, { light: false }); const x = s * (PX - 1.3); b.position.set(x, 0, z); stat.add(b); addCollider(b, x, z);
  }
  K.lightMarker(stat, -PX + 1.3, 1.8, 0, { color: theme.fire?.outer || theme.palette.glow, intensity: 6, distance: 9, priority: 2.5 });
  K.lightMarker(stat, PX + 1.0, 1.0, 0, { color: theme.palette.glow, intensity: 7, distance: 12, priority: 2, minSpacing: 0 });
  K.lightMarker(stat, -PX - 3.2, 0.2, -6, { color: theme.hazard?.mid || theme.palette.glow, intensity: 7, distance: 12, priority: 2 });
  K.lightMarker(stat, PX + 3.2, 0.2, 7, { color: theme.hazard?.mid || theme.palette.glow, intensity: 7, distance: 12, priority: 1.9 });

  // ---------------------------------------------------------------- inner corner dressing (non-blocking, low)
  for (const [x, z] of [[-9.6, -10.6], [9.7, -10.4], [-9.8, 10.6], [9.5, 10.7]]) { const r = K.rubble(theme, rng, { radius: 0.9, count: 7, size: 0.28 }); r.position.set(x, 0, z); stat.add(r); }

  // ---------------------------------------------------------------- outer hall colonnade (E/W)
  const hallX = outerX + 3.2;
  for (const s of [-1, 1]) {
    for (const z of [-10, -3, 4, 11]) { const p = K.pillar(theme, rng, { height: 9, width: 2.2, broken: z === 11 && s > 0, runes: true }); p.userData.occluder = false; p.userData.unit = false; p.position.set(s * hallX, 0, z); stat.add(p); }
    wallRun(s * (hallX + 2.2), -PZ - 1, s * (hallX + 2.2), PZ + 4);
    const back = K.wall(theme, rng, { length: 2 * PZ + 5, height: 7, thickness: 1.2, runes: true }); back.userData.occluder = false; back.position.set(s * (hallX + 2.9), 0, 1.5); back.rotation.y = -s * PI / 2; stat.add(back);
    for (const z of [-6.5, 0.5, 7.5]) {
      const bn = K.banner(theme, rng, { height: 3.6, width: 1.3, top: 6.2 }); bn.position.set(s * (hallX + 2.1), 0, z); bn.rotation.y = -s * PI / 2; stat.add(bn);
    }
    // per-theme hall props
    const pz = s > 0 ? 8 : -7;
    let prop;
    if (T === 'ilyth') prop = K.crystalCluster(theme, rng, { radius: 1.1, height: 2.6, light: false });
    else if (T === 'varn') prop = K.monolith(theme, rng, { height: 4 });
    else if (T === 'ember') prop = K.consoleProp(theme, rng);
    else prop = s > 0 ? K.machinery(theme, rng, { scale: 1.1 }) : K.statue(theme, rng, { height: 4.8 });
    prop.userData.occluder = false; prop.position.set(s * (hallX - 0.2), 0, pz); prop.rotation.y = -s * PI / 2; stat.add(prop);
    const r2 = K.rubble(theme, rng, { radius: 1.2, count: 8, size: 0.35 }); r2.position.set(s * hallX, 0, s > 0 ? -6.5 : 7.5); stat.add(r2);
  }
  // theme accents inside the platform corners
  if (T === 'ilyth') for (const [x, z] of [[-9.4, -9.2], [9.3, 9.4]]) { const c = K.crystalCluster(theme, rng, { radius: 0.8, height: 1.7, light: false }); c.position.set(x, 0, z); stat.add(c); addCollider(c, x, z); }
  if (T === 'ember') for (const [x, z] of [[-9.2, -9.4], [9.2, -9.4]]) { const c = K.consoleProp(theme, rng); c.position.set(x, 0, z); stat.add(c); addCollider(c, x, z); }
  if (T === 'varn') for (const [x, z] of [[-9.3, -9.5], [9.3, -9.5]]) { const c = K.monolith(theme, rng, { height: 2.4 }); c.position.set(x, 0, z); stat.add(c); addCollider(c, x, z); }

  const merged = mergeStatic(stat); root.add(merged);

  // ---------------------------------------------------------------- atmosphere
  const particles = createParticles(theme, rng.fork('particles'), { bounds: { minX: -outerX - 4, maxX: outerX + 4, minZ: -PZ - 8, maxZ: outerZ + 2 }, floorY: -0.8 });
  root.add(particles);
  root.add(createHeightFog(theme, { bounds: { minX: -outerX - 6, maxX: outerX + 6, minZ: -PZ - 24, maxZ: outerZ + 4 }, layers: [{ y: -2.2, int: 0.06, s: 0.08 }, { y: -5.5, int: 0.1, s: 0.05 }] }));
  root.add(createBackdrop(theme, rng.fork('backdrop'), { bounds: { minX: -outerX - 6, maxX: outerX + 6, minZ: -PZ - 22, maxZ: outerZ }, near: 4, far: 22, count: 22 }));

  // ---------------------------------------------------------------- gameplay data
  colliders.push(
    { minX: -wx - WALL_T / 2, maxX: -PX, minZ: -PZ - 1, maxZ: PZ + 1 }, { minX: PX, maxX: wx + WALL_T / 2, minZ: -PZ - 1, maxZ: PZ + 1 },
    { minX: -PX - 1, maxX: PX + 1, minZ: -wz - WALL_T / 2, maxZ: -PZ }, { minX: -PX - 1, maxX: PX + 1, minZ: PZ, maxZ: wz + WALL_T / 2 },
  );
  const enemies = []; for (let i = 0; i < 8; i++) { const a = (i / 8) * PI * 2; enemies.push({ x: Math.round(Math.sin(a) * 8 * 10) / 10, z: Math.round((-2 + Math.cos(a) * 7) * 10) / 10 }); }
  const spawnPoints = { player: { x: 0, z: 7 }, center: { x: 0, z: 0 }, enemies, boss: { x: 0, z: -7 } };
  const bounds = { minX: -PX, maxX: PX, minZ: -PZ, maxZ: PZ };
  root.userData.arena = true;
  const update = (dt) => { tickMaterials(dt); };
  const dispose = () => { root.traverse((o) => { if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); }); root.removeFromParent(); };
  return { group: root, colliders, spawnPoints, bounds, occluders, gate: gt, particles, update, dispose };
}
