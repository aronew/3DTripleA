// buildDungeon(layout, ctx, art) → renderable + collidable dungeon.
//  - floors / walls / coping / pits / hazards: one InstancedMesh per material per room (room = culling unit)
//  - props, landmarks, braziers: D's kit pieces (src/art/env/kit.js) when available, merged per room; else clean fallbacks
//  - CollisionWorld populated from the tile grid (walls, pillars-as-circles, pits solid for walking, breakables, locked doors)
//  - LightPool: ≤ 8 (default 6) shadowless point lights reassigned to the anchors nearest the player
//  - doors (gates that lock during combat), interactables (chests, shrines, exit portal, breakable walls)
// `art` (optional, injected by the scene after dynamic imports): { theme, materials (role → Material), kit, geo }
import * as THREE from 'three';
import { CollisionWorld } from '../core/collision.js';
import { RNG } from '../core/rng.js';
import { T, CELL, isWalkableTile } from './tiles.js';

export const WALL_H = 2.6;     // full-height wall (coping included)
export const LOW_WALL_H = 0.9; // camera-facing (south) cut-away walls
export const PIT_DEPTH = 5;
export const MAX_POOL_LIGHTS = 8;

const PI = Math.PI;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler();

// ─────────────────────────────────────────────────────────────────────────────── fallback materials
function fallbackMaterials(planet) {
  const glow = { kharon: 0xff7a1a, ilyth: 0x3fe3ff, varn: 0xb06bff }[planet] || 0xff7a1a;
  const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, ...o });
  const M = {
    floor: std(0x3a3d44), floorAlt: std(0x33363c), floorCracked: std(0x30333a), floorTrim: std(0x5b4a3a, { metalness: 0.8, roughness: 0.5 }),
    wall: std(0x1b1d22), wallDeep: std(0x121317), coping: std(0x4a4a4e), carved: std(0x26282e),
    metal: std(0x5b4a3a, { metalness: 0.85, roughness: 0.5 }), metalDark: std(0x3c3f44, { metalness: 0.85, roughness: 0.55 }),
    glow: std(0x000000, { emissive: new THREE.Color(glow), emissiveIntensity: 3 }), rim: std(0x000000, { emissive: new THREE.Color(glow), emissiveIntensity: 2.4 }),
    energy: std(0x000000, { emissive: new THREE.Color(0x3fe3ff), emissiveIntensity: 3 }), hazard: std(0x000000, { emissive: new THREE.Color(glow), emissiveIntensity: 2.2 }),
    abyss: new THREE.MeshBasicMaterial({ color: 0x020203 }), grout: std(0x060608, { roughness: 1 }), crystal: std(0x103040, { emissive: new THREE.Color(0x3fe3ff), emissiveIntensity: 1.2, roughness: 0.2 }),
    fire: new THREE.MeshBasicMaterial({ color: glow, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
  };
  M._owned = true; return M;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);

// ─────────────────────────────────────────────────────────────────────────────── light pool
/** Reassigns a fixed set of point lights to the anchors nearest a focus point. Light count never changes (no shader recompiles). */
export class LightPool {
  constructor(scene, anchors, { size = 6, decay = 1.6 } = {}) {
    this.size = Math.min(MAX_POOL_LIGHTS, size); this.anchors = anchors; this.lights = []; this._t = 1e9; this._order = [];
    for (let i = 0; i < this.size; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 10, decay); l.castShadow = false; l.userData.target = 0; l.userData.anchor = null; scene.add(l); this.lights.push(l);
    }
    this._d = new Float32Array(anchors.length); this._idx = anchors.map((_, i) => i);
  }
  /** Pure selection helper (testable): indices of the `n` anchors nearest (x,z) within maxDist. */
  static nearest(anchors, x, z, n, maxDist = 30, out = []) {
    out.length = 0; const md2 = maxDist * maxDist;
    for (let i = 0; i < anchors.length; i++) { const a = anchors[i]; const dx = a.pos[0] - x, dz = a.pos[1] - z, d2 = dx * dx + dz * dz; if (d2 > md2) continue; out.push(i); a._d2 = d2; }
    out.sort((a, b) => (anchors[a]._d2 - (anchors[a].priority || 0) * 4) - (anchors[b]._d2 - (anchors[b].priority || 0) * 4) || a - b);
    if (out.length > n) out.length = n; return out;
  }
  update(dt, x, z, time = 0) {
    dt = Math.max(0, dt); this._t += dt;
    if (this._t > 0.2) { // reassign 5×/s
      this._t = 0; const sel = LightPool.nearest(this.anchors, x, z, this.size, 28, this._order);
      const assigned = new Set(sel); const free = [];
      for (const l of this.lights) { if (l.userData.anchor !== null && assigned.has(l.userData.anchor)) assigned.delete(l.userData.anchor); else free.push(l); }
      for (const l of this.lights) if (l.userData.anchor !== null && !sel.includes(l.userData.anchor)) l.userData.target = 0;
      for (const i of assigned) {
        const l = free.find((f) => f.intensity < 0.05) || null; if (!l) continue; free.splice(free.indexOf(l), 1);
        const a = this.anchors[i]; l.userData.anchor = i; l.userData.target = a.intensity; l.position.set(a.pos[0], a.y ?? 1.8, a.pos[1]); l.color.setHex(a.color); l.distance = a.distance; l.userData.flicker = a.kind === 'brazier';
      }
    }
    for (const l of this.lights) {
      const tgt = l.userData.target * (l.userData.flicker ? 0.9 + 0.1 * Math.sin(time * 13 + l.position.x * 3.1) * Math.sin(time * 7.3 + l.position.z) : 1);
      l.intensity = Math.max(0, l.intensity + (tgt - l.intensity) * Math.min(1, dt * 6));
      if (l.userData.target === 0 && l.intensity < 0.05) { l.intensity = 0; l.userData.anchor = null; }
      l.visible = true; // keep light count constant
    }
  }
  dispose() { for (const l of this.lights) l.removeFromParent(); }
}

// ─────────────────────────────────────────────────────────────────────────────── collision
/** CollisionWorld from the tile grid. Pits are solid for walking; hazard layer marks pits (1) and hazard tiles (2). */
export function buildCollision(layout) {
  const { width: W, height: H, tiles } = layout;
  const col = new CollisionWorld({ cellSize: CELL, width: W, height: H, originX: 0, originZ: 0 });
  for (let i = 0; i < W * H; i++) {
    const t = tiles[i]; const x = i % W, z = (i / W) | 0;
    if (isWalkableTile(t)) col.setCell(x, z, false);
    if (t === T.PILLAR) { col.setCell(x, z, false); col.circles.push({ x: x * CELL + 1, z: z * CELL + 1, r: 0.72, pillar: true }); }
    if (t === T.PIT) col.hazard[i] = 1; else if (t === T.HAZARD) col.hazard[i] = 2;
  }
  return col;
}

// ─────────────────────────────────────────────────────────────────────────────── main builder
export function buildDungeon(layout, ctx = {}, art = {}) {
  const { width: W, height: H, tiles, cellRoom } = layout; const at = (x, y) => y * W + x;
  const tileAt = (x, y) => (x < 0 || y < 0 || x >= W || y >= H ? T.VOID : tiles[at(x, y)]);
  const rng = new RNG((layout.attemptSeed || 1) ^ 0x5bd1e995);
  const theme = art.theme || null;
  const M = art.materials || fallbackMaterials(layout.planet);
  const kit = art.kit || null, geo = art.geo || null;
  const cham = (w, h, d, c) => (geo?.chamferBox ? geo.chamferBox(w, h, d, c) : box(w, h, d));
  const ownedGeos = new Set(); const own = (g) => { if (!g.userData?.shared) ownedGeos.add(g); return g; };

  const group = new THREE.Group(); group.name = 'dungeon';
  const collision = buildCollision(layout);
  const rooms = layout.rooms.map((r) => { const g = new THREE.Group(); g.name = `room${r.id}:${r.template}`; group.add(g); return { id: r.id, group: g, bounds: r.bounds, type: r.type, buckets: new Map(), dynamic: [] }; });

  // instanced buckets per room per (geometry, material)
  const pushInst = (roomId, key, geom, mat, matrix, opts = {}) => {
    const R = rooms[roomId] || rooms[0]; let b = R.buckets.get(key);
    if (!b) { b = { geom, mat, mats: [], cast: opts.cast ?? true, receive: opts.receive ?? true }; R.buckets.set(key, b); }
    b.mats.push(matrix.clone());
  };
  const mat4 = (x, y, z, ry = 0, sx = 1, sy = 1, sz = 1) => { _e.set(0, ry, 0); _q.setFromEuler(_e); _p.set(x, y, z); _s.set(sx, sy, sz); return _m.compose(_p, _q, _s); };

  // geometry set
  const G = {
    slab: cham(1.94, 0.3, 1.94, 0.05), grout: own(new THREE.PlaneGeometry(2, 2).rotateX(-PI / 2)),
    wall: cham(2, WALL_H - 0.24, 2, 0.06), wallLow: cham(2, LOW_WALL_H - 0.2, 2, 0.05),
    cope: cham(2.0, 0.24, 2.0, 0.06), copeLow: cham(2.0, 0.2, 2.0, 0.05),
    hazard: own(new THREE.PlaneGeometry(2, 2).rotateX(-PI / 2)), abyss: own(new THREE.PlaneGeometry(2, 2).rotateX(-PI / 2)),
    pitSide: cham(2, PIT_DEPTH, 0.36, 0.03), rim: cham(2, 0.06, 0.08, 0.01), lip: cham(2, 0.14, 0.4, 0.04),
    bridge: cham(1.96, 0.26, 1.9, 0.04), rail: cham(1.96, 0.1, 0.12, 0.02), post: cham(0.16, 0.95, 0.16, 0.02),
    breakable: cham(2, WALL_H - 0.24, 2, 0.08), crack: cham(0.08, 1.5, 0.06, 0.01),
  };

  const walkOrPit = (t) => isWalkableTile(t) || t === T.PIT || t === T.PILLAR;
  const floorVariant = (x, y) => { const h = ((x * 73856093) ^ (y * 19349663)) >>> 0; return h % 11 === 0 ? 'cracked' : (h >> 3) % 3 === 0 ? 'alt' : 'plain'; };
  const floorMat = { plain: M.floor, alt: M.floorAlt || M.floor, cracked: M.floorCracked || M.floor };

  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = tiles[at(x, y)]; if (t === T.VOID) continue;
    const rid = cellRoom[at(x, y)] >= 0 ? cellRoom[at(x, y)] : 0; const cx = x * CELL + 1, cz = y * CELL + 1;
    if (t === T.FLOOR || t === T.DOOR || t === T.PILLAR) {
      const v = t === T.DOOR ? 'plain' : floorVariant(x, y);
      pushInst(rid, 'slab:' + v, G.slab, floorMat[v], mat4(cx, -0.15 - ((x * 7 + y * 13) % 5) * 0.003, cz, ((x + y * 3) % 4) * PI / 2), { cast: false });
      pushInst(rid, 'grout', G.grout, M.grout, mat4(cx, -0.1, cz), { cast: false });
    } else if (t === T.HAZARD) {
      pushInst(rid, 'hazard', G.hazard, M.hazard, mat4(cx, -0.16, cz), { cast: false, receive: false });
      // lips toward non-hazard walkable neighbours (sunken channel read)
      for (const [dx, dy, ry] of [[0, -1, 0], [0, 1, PI], [1, 0, -PI / 2], [-1, 0, PI / 2]]) {
        const n = tileAt(x + dx, y + dy); if (n === T.HAZARD || !walkOrPit(n)) continue;
        pushInst(rid, 'lip', G.lip, M.coping || M.wall, mat4(cx + dx * 0.8, -0.07, cz + dy * 0.8, ry), { cast: false });
      }
    } else if (t === T.PIT || t === T.BRIDGE) {
      pushInst(rid, 'abyss', G.abyss, M.abyss, mat4(cx, -PIT_DEPTH, cz), { cast: false, receive: false });
      if (t === T.BRIDGE) {
        pushInst(rid, 'bridge', G.bridge, M.metal, mat4(cx, -0.13, cz), { cast: true });
        for (const [dx, dy, ry] of [[0, -1, 0], [0, 1, PI], [1, 0, -PI / 2], [-1, 0, PI / 2]]) {
          if (tileAt(x + dx, y + dy) !== T.PIT) continue;
          pushInst(rid, 'rail', G.rail, M.metalDark || M.metal, mat4(cx + dx * 0.88, 0.95, cz + dy * 0.88, ry));
          for (const o of [-0.8, 0.8]) pushInst(rid, 'post', G.post, M.metalDark || M.metal, mat4(cx + dx * 0.88 + (dy ? o : 0), 0.47, cz + dy * 0.88 + (dx ? o : 0), ry));
        }
      }
      for (const [dx, dy, ry] of [[0, -1, 0], [0, 1, PI], [1, 0, -PI / 2], [-1, 0, PI / 2]]) {
        const n = tileAt(x + dx, y + dy); if (n === T.PIT || n === T.BRIDGE) continue;
        // side face sits inside the pit cell against the edge (no overlap with the neighbouring slab)
        pushInst(rid, 'pitSide', G.pitSide, M.wallDeep || M.wall, mat4(cx + dx * 0.82, -PIT_DEPTH / 2 - 0.02, cz + dy * 0.82, ry), { cast: false });
        if (t === T.PIT && isWalkableTile(n)) pushInst(rid, 'rim', G.rim, M.rim, mat4(cx + dx * 0.6, -0.22, cz + dy * 0.6, ry), { cast: false, receive: false });
      }
    } else if (t === T.WALL) {
      // only walls that face something walkable; camera-facing walls (open cell to the north) are cut down
      let faces = false; for (let dy = -1; dy <= 1 && !faces; dy++) for (let dx = -1; dx <= 1; dx++) if (walkOrPit(tileAt(x + dx, y + dy)) || tileAt(x + dx, y + dy) === T.BREAKABLE) { faces = true; break; }
      if (!faces) continue;
      const north = tileAt(x, y - 1), south = tileAt(x, y + 1);
      const low = walkOrPit(north) && !walkOrPit(south);
      if (low) { pushInst(rid, 'wallLow', G.wallLow, M.wall, mat4(cx, (LOW_WALL_H - 0.2) / 2, cz)); pushInst(rid, 'copeLow', G.copeLow, M.coping, mat4(cx, LOW_WALL_H - 0.1, cz)); }
      else { pushInst(rid, 'wall', G.wall, M.wall, mat4(cx, (WALL_H - 0.24) / 2, cz)); pushInst(rid, 'cope', G.cope, M.coping, mat4(cx, WALL_H - 0.12, cz)); }
    }
  }

  // flush instanced buckets
  for (const R of rooms) {
    for (const [key, b] of R.buckets) {
      const im = new THREE.InstancedMesh(b.geom, b.mat, b.mats.length); im.name = key;
      b.mats.forEach((m, i) => im.setMatrixAt(i, m)); im.castShadow = b.cast; im.receiveShadow = b.receive;
      im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.computeBoundingBox?.(); R.group.add(im);
    }
    R.buckets.clear();
  }

  // ── props / landmarks / braziers ──
  const propPieces = (id) => {
    if (/statue|shrine|choir|idol|warden/.test(id)) return 'statue';
    if (/forge|anvil|machin|hammer|orrery|ingot/.test(id)) return 'machinery';
    if (/crystal|coral|lantern/.test(id)) return 'crystal';
    if (/stack|bookcase|lectern|scroll|sarcoph|reliquary|slag|heap|censer|brazier/.test(id)) return 'console';
    return 'rubble';
  };
  const staticGroups = rooms.map(() => new THREE.Group());
  const addCollider = (x, z, r) => { if (r > 0) collision.circles.push({ x, z, r }); };
  for (const p of layout.props) {
    const kind = propPieces(p.id); let obj = null, r = 0.5;
    if (kind === 'statue') { // statues are big: shrink so they fit a single 2 m cell
      if (kit?.statue) { obj = kit.statue(theme, rng, { height: 2.6 }); r = obj.userData.collider?.r ?? 0.7; } else { obj = fbStatue(M); r = 0.6; }
    } else if (kind === 'machinery') { if (kit?.machinery) { obj = kit.machinery(theme, rng, { scale: 0.6 }); r = obj.userData.collider?.r ?? 0.7; } else { obj = fbBlock(M, 1.1, 0.9); r = 0.6; } }
    else if (kind === 'crystal') { if (kit?.crystalCluster) { obj = kit.crystalCluster(theme, rng, { radius: 0.6, height: 1.5, light: false }); r = 0.5; } else { obj = fbCrystal(M); r = 0.45; } }
    else if (kind === 'console') { if (kit?.consoleProp) { obj = kit.consoleProp(theme, rng, {}); r = obj.userData.collider?.r ?? 0.6; } else { obj = fbBlock(M, 0.9, 1.2); r = 0.5; } }
    else { if (kit?.rubble) { obj = kit.rubble(theme, rng, { radius: 0.8, count: 6, size: 0.3 }); r = 0; } else { obj = fbBlock(M, 0.6, 0.4); r = 0; } }
    r = Math.min(r, 0.8);
    obj.position.set(p.pos[0], 0, p.pos[1]); obj.rotation.y = p.rot; staticGroups[p.room].add(obj); addCollider(p.pos[0], p.pos[1], r);
  }
  for (const lm of layout.landmarks) {
    const obj = kit?.monolith ? kit.monolith(theme, rng, { height: 3.6 }) : fbObelisk(M);
    obj.position.set(lm.pos[0], 0, lm.pos[1]); obj.rotation.y = rng.int(0, 3) * PI / 2; staticGroups[lm.room].add(obj); addCollider(lm.pos[0], lm.pos[1], 0.9);
  }
  const lightAnchors = [];
  for (const l of layout.lights) {
    const a = { ...l, y: 1.9, priority: l.kind === 'portal' ? 2 : l.kind === 'shrine' ? 1 : 0 };
    if (l.kind === 'brazier') {
      // braziers hug the nearest wall side of their cell so they never block a lane
      let ox = 0, oz = 0; for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) if (!isWalkableTile(tileAt(l.cell[0] + dx, l.cell[1] + dy))) { ox += dx * 0.35; oz += dy * 0.35; }
      const x = l.pos[0] + ox, z = l.pos[1] + oz;
      const obj = kit?.brazier ? kit.brazier(theme, rng, { light: false }) : fbBrazier(M);
      obj.position.set(x, 0, z); staticGroups[l.room].add(obj); addCollider(x, z, 0.42);
      a.pos = [x, z]; a.y = 1.9;
    }
    lightAnchors.push(a);
  }
  for (let i = 0; i < rooms.length; i++) {
    const sg = staticGroups[i]; if (!sg.children.length) continue;
    const merged = geo?.mergeStatic ? geo.mergeStatic(sg) : sg; merged.name = 'props'; rooms[i].group.add(merged);
  }

  // ── doors (one gate per room side of each connection; secrets get a breakable wall instead) ──
  const doors = []; const breakables = [];
  for (const c of layout.connections) {
    if (c.kind === 'secret') {
      const cells = c.aCells; const g = new THREE.Group(); g.name = 'breakable';
      for (const [x, y] of cells) {
        g.add(meshAt(G.breakable, M.carved || M.wall, x * CELL + 1, (WALL_H - 0.24) / 2, y * CELL + 1));
        g.add(meshAt(G.cope, M.coping, x * CELL + 1, WALL_H - 0.12, y * CELL + 1));
      }
      // faint glowing cracks on both faces: the tell
      const [dx, dy] = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] }[c.dir];
      const mx = (cells[0][0] + cells[1][0]) / 2 * CELL + 1, mz = (cells[0][1] + cells[1][1]) / 2 * CELL + 1;
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
        const m = meshAt(G.crack, M.glow || M.rim, mx + (dy ? (k - 1) * 0.9 : s * 1.03), 0.9 + (k % 2) * 0.3, mz + (dx ? (k - 1) * 0.9 : s * 1.03));
        m.rotation.set(0, dx ? PI / 2 : 0, (k - 1) * 0.5); m.castShadow = false; g.add(m);
      }
      rooms[c.a].group.add(g);
      breakables.push({ conn: c.id, room: c.a, secretRoom: c.b, cells, pos: [mx, mz], mesh: g, broken: false });
      continue;
    }
    for (const side of ['a', 'b']) {
      const roomId = c[side], cells = side === 'a' ? c.aCells : c.bCells;
      const ax = (cells[0][0] + cells[1][0]) / 2 * CELL + 1, az = (cells[0][1] + cells[1][1]) / 2 * CELL + 1;
      const alongX = cells[0][1] === cells[1][1];
      const gate = makeGate(M, G, cham, alongX); gate.position.set(ax, 0, az); rooms[roomId].group.add(gate);
      doors.push({ conn: c.id, room: roomId, other: side === 'a' ? c.b : c.a, cells, pos: [ax, az], alongX, mesh: gate, bars: gate.userData.bars, locked: false, lockedBy: c.locked ? 'boss' : null, t: 0 });
    }
  }
  const setCellsSolid = (cells, solid) => { for (const [x, y] of cells) collision.setCell(x, y, solid); };
  for (const d of doors) if (d.lockedBy) { d.locked = true; d.t = 1; setCellsSolid(d.cells, true); }
  for (const b of breakables) setCellsSolid(b.cells, true);

  // ── interactables ──
  const interactables = [];
  for (const rw of layout.rewards) {
    let mesh;
    if (rw.kind === 'shrine') mesh = makeShrine(M, cham);
    else mesh = makeChest(M, cham, rw.rarityBias || 0);
    mesh.position.set(rw.pos[0], 0, rw.pos[1]);
    const hidden = !!rw.onClear || rw.kind === 'boss_reward';
    mesh.visible = !hidden; rooms[rw.room].group.add(mesh);
    const it = { kind: rw.kind, reward: rw, room: rw.room, pos: rw.pos, radius: 2.0, mesh, used: false, active: !hidden };
    interactables.push(it);
    if (!hidden) addCollider(rw.pos[0], rw.pos[1], rw.kind === 'shrine' ? 0.8 : 0.55);
  }
  const exitRoom = layout.rooms[layout.exitRoom];
  if (exitRoom?.portal) {
    const mesh = makePortal(M, cham); mesh.position.set(exitRoom.portal.pos[0], 0, exitRoom.portal.pos[1]); rooms[exitRoom.id].group.add(mesh);
    interactables.push({ kind: 'portal', room: exitRoom.id, pos: exitRoom.portal.pos, radius: 2.4, mesh, used: false, active: true });
  }
  for (const b of breakables) interactables.push({ kind: 'breakable', room: b.room, pos: b.pos, radius: 2.6, mesh: b.mesh, used: false, active: true, breakable: b });

  // ── lights: pool + key directional + hemi ──
  const lightRoot = new THREE.Group(); lightRoot.name = 'lights'; group.add(lightRoot);
  const pool = new LightPool(lightRoot, lightAnchors, { size: art.lightPoolSize ?? 6 });

  // ── per-frame ──
  let time = 0; const cullDist = art.cullDistance ?? 30;
  function distToBounds(b, x, z) { const dx = Math.max(b.minX - x, 0, x - b.maxX), dz = Math.max(b.minZ - z, 0, z - b.maxZ); return Math.hypot(dx, dz); }
  function update(dt, px, pz) {
    time += dt;
    for (const R of rooms) R.group.visible = distToBounds(R.bounds, px, pz) < cullDist;
    pool.update(dt, px, pz, time);
    for (const d of doors) {
      const tgt = d.locked ? 1 : 0; d.t += Math.sign(tgt - d.t) * Math.min(Math.abs(tgt - d.t), dt * 3.5);
      d.bars.position.y = -2.3 * (1 - d.t); d.bars.visible = d.t > 0.01; d.mesh.userData.barrier.visible = d.t > 0.98;
      if (d.mesh.userData.barrier.visible) d.mesh.userData.barrier.material.opacity = 0.35 + 0.15 * Math.sin(time * 6);
    }
    for (const it of interactables) {
      if (it.kind === 'shrine' && it.mesh.userData.crystal) { it.mesh.userData.crystal.position.y = 1.55 + Math.sin(time * 1.8) * 0.12; it.mesh.userData.crystal.rotation.y += dt * 0.8; }
      if (it.kind === 'portal' && it.mesh.userData.disc) it.mesh.userData.disc.rotation.z += dt * (it.active ? 1.4 : 0.2);
      if (it.mesh.userData.lid && it.used) it.mesh.userData.lid.rotation.x += (-1.9 - it.mesh.userData.lid.rotation.x) * Math.min(1, dt * 6);
    }
  }
  function setRoomLocked(roomId, locked) {
    for (const d of doors) if (d.room === roomId && !d.lockedBy) { d.locked = locked; setCellsSolid(d.cells, locked); }
  }
  function unlockBossDoors() { for (const d of doors) if (d.lockedBy === 'boss') { d.lockedBy = null; d.locked = false; setCellsSolid(d.cells, false); } }
  function breakWall(b) {
    if (b.broken) return false; b.broken = true; setCellsSolid(b.cells, false);
    b.mesh.visible = false;
    for (const [x, y] of b.cells) layout.tiles[y * W + x] = T.FLOOR; // the map now shows the opening
    const rub = kit?.rubble ? kit.rubble(theme, rng, { radius: 1.2, count: 9, size: 0.35 }) : fbBlock(M, 0.7, 0.3);
    rub.position.set(b.pos[0], 0, b.pos[1]); rooms[b.room].group.add(rub);
    return true;
  }
  function activateReward(it) { if (it.active) return; it.active = true; it.mesh.visible = true; addCollider(it.pos[0], it.pos[1], 0.55); }
  function dispose() {
    pool.dispose();
    group.traverse((o) => { if (o.isInstancedMesh) o.dispose(); if (o.geometry && !o.geometry.userData?.shared) ownedGeos.add(o.geometry); if (o.material && M._owned) { /* fallback materials disposed below */ } });
    for (const g of ownedGeos) g.dispose();
    if (M._owned) for (const m of Object.values(M)) m?.dispose?.();
    for (const m of fxMats) m.dispose();
    group.removeFromParent();
  }
  return { group, collision, rooms, roomBounds: layout.rooms.map((r) => r.bounds), doors, breakables, interactables, lights: pool, lightAnchors, occluders: [], update, setRoomLocked, unlockBossDoors, breakWall, activateReward, dispose };

  function meshAt(g, m, x, y, z) { const mesh = new THREE.Mesh(g, m); mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; return mesh; }
}

// ─────────────────────────────────────────────────────────────────────────────── piece builders (fallback-friendly)
const fxMats = new Set();
function barrierMaterial() { const m = new THREE.MeshBasicMaterial({ color: 0xd2243a, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }); fxMats.add(m); return m; }
function makeGate(M, G, cham, alongX) {
  const g = new THREE.Group(); g.name = 'gate';
  const bars = new THREE.Group(); bars.name = 'bars';
  const barGeo = cham(0.14, 2.3, 0.14, 0.02), railGeo = cham(3.9, 0.14, 0.18, 0.02);
  for (let i = 0; i < 7; i++) { const m = new THREE.Mesh(barGeo, M.metalDark || M.metal); m.position.set(-1.65 + i * 0.55, 1.15, 0); m.castShadow = true; bars.add(m); }
  for (const y of [0.35, 1.95]) { const m = new THREE.Mesh(railGeo, M.metal); m.position.set(0, y, 0); bars.add(m); }
  const tip = new THREE.Mesh(cham(3.9, 0.06, 0.06, 0.01), M.rim || M.glow); tip.position.set(0, 2.32, 0); bars.add(tip);
  const barrier = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 2.2), barrierMaterial()); barrier.position.set(0, 1.12, 0); barrier.visible = false; barrier.renderOrder = 3;
  bars.add(barrier); g.add(bars);
  // floor threshold plate (sits just above the slabs)
  const sill = new THREE.Mesh(cham(4, 0.06, 0.5, 0.02), M.metal); sill.position.set(0, 0.03, 0); sill.receiveShadow = true; g.add(sill);
  if (!alongX) g.rotation.y = PI / 2;
  g.userData.bars = bars; g.userData.barrier = barrier;
  return g;
}
function makeChest(M, cham, rarity) {
  const g = new THREE.Group(); g.name = 'chest';
  const body = new THREE.Mesh(cham(1.2, 0.6, 0.8, 0.05), M.metalDark || M.metal); body.position.y = 0.3; body.castShadow = true; g.add(body);
  for (const x of [-0.45, 0.45]) { const band = new THREE.Mesh(cham(0.12, 0.64, 0.84, 0.02), M.metal); band.position.set(x, 0.32, 0); g.add(band); }
  const lid = new THREE.Group(); lid.position.set(0, 0.6, -0.4);
  const lm = new THREE.Mesh(cham(1.22, 0.26, 0.82, 0.06), M.metal); lm.position.set(0, 0.13, 0.4); lm.castShadow = true; lid.add(lm); g.add(lid);
  const glowMat = rarity >= 2 ? (M.crystal || M.energy) : M.energy || M.glow;
  const seam = new THREE.Mesh(cham(1.0, 0.05, 0.05, 0.01), glowMat); seam.position.set(0, 0.6, 0.41); g.add(seam);
  g.userData.lid = lid; return g;
}
function makeShrine(M, cham) {
  const g = new THREE.Group(); g.name = 'shrine';
  const base = new THREE.Mesh(cham(2.2, 0.3, 2.2, 0.06), M.wall); base.position.y = 0.15; base.receiveShadow = true; g.add(base);
  const ped = new THREE.Mesh(cham(1.2, 0.9, 1.2, 0.06), M.carved || M.wall); ped.position.y = 0.75; ped.castShadow = true; g.add(ped);
  const cap = new THREE.Mesh(cham(1.5, 0.16, 1.5, 0.04), M.coping); cap.position.y = 1.28; g.add(cap);
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.34, 0), M.crystal || M.energy); crystal.scale.set(1, 1.6, 1); crystal.position.y = 1.55; g.add(crystal);
  g.userData.crystal = crystal; return g;
}
function makePortal(M, cham) {
  const g = new THREE.Group(); g.name = 'portal';
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.16, 8, 32), M.metal); ring.position.y = 1.75; ring.castShadow = true; g.add(ring);
  const inner = new THREE.Mesh(new THREE.TorusGeometry(1.3, 0.05, 6, 32), M.energy || M.glow); inner.position.y = 1.75; g.add(inner);
  const dm = new THREE.MeshBasicMaterial({ color: 0x3fe3ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }); fxMats.add(dm);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(1.28, 32), dm); disc.position.y = 1.75; g.add(disc);
  const base = new THREE.Mesh(cham(3.4, 0.24, 1.2, 0.05), M.wall); base.position.y = 0.12; g.add(base);
  for (const s of [-1, 1]) { const p = new THREE.Mesh(cham(0.4, 1.0, 0.5, 0.04), M.carved || M.wall); p.position.set(s * 1.5, 0.5, 0); g.add(p); }
  g.userData.disc = disc; return g;
}
function fbStatue(M) { const g = new THREE.Group(); const b = new THREE.Mesh(box(1.2, 0.4, 1.2), M.wall); b.position.y = 0.2; g.add(b); const s = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.45, 1.8, 8), M.coping); s.position.y = 1.3; g.add(s); const h = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.6, 8), M.coping); h.position.y = 2.5; g.add(h); return g; }
function fbBlock(M, w, h) { const m = new THREE.Mesh(box(w, h, w * 0.8), M.metalDark || M.wall); m.position.y = h / 2; m.castShadow = true; const g = new THREE.Group(); g.add(m); return g; }
function fbCrystal(M) { const g = new THREE.Group(); for (let i = 0; i < 4; i++) { const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.25 + i * 0.05, 0), M.crystal || M.energy); c.scale.y = 2.4; c.position.set(Math.cos(i * 1.7) * 0.3, 0.5, Math.sin(i * 1.7) * 0.3); g.add(c); } return g; }
function fbObelisk(M) { const g = new THREE.Group(); const b = new THREE.Mesh(box(1.6, 0.3, 1.6), M.wall); b.position.y = 0.15; g.add(b); const o = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, 3.4, 4), M.carved || M.wall); o.position.y = 2; o.rotation.y = PI / 4; o.castShadow = true; g.add(o); const r = new THREE.Mesh(box(0.1, 2.2, 0.1), M.glow); r.position.set(0, 2, 0.42); g.add(r); return g; }
function fbBrazier(M) { const g = new THREE.Group(); const s = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 0.9, 8), M.metalDark || M.metal); s.position.y = 0.45; g.add(s); const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.25, 0.3, 8), M.metal); bowl.position.y = 1.0; g.add(bowl); const f = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.7, 6), M.fire || M.glow); f.position.y = 1.45; g.add(f); return g; }
