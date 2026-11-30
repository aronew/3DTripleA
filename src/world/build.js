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

export const WALL_H = 3.0;     // side walls (coping included)
export const NORTH_WALL_H = 4.4; // walls whose face looks at the camera (south face) — the room's 'backdrop'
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
    if (t === T.PILLAR) { col.setCell(x, z, false); col.circles.push({ x: x * CELL + 1, z: z * CELL + 1, r: 0.8, pillar: true }); }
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
    wallN: cham(2, NORTH_WALL_H - 0.24, 2, 0.06), foundation: cham(2, 12, 2, 0.08),
    plinth: cham(2.0, 0.34, 0.34, 0.05), panel: cham(1.42, 2.4, 0.14, 0.04), runeStrip: cham(0.12, 1.9, 0.06, 0.015),
    pilaster: cham(0.6, NORTH_WALL_H + 0.25, 0.46, 0.05), pilasterS: cham(0.56, WALL_H + 0.2, 0.42, 0.05),
    band: cham(0.68, 0.16, 0.54, 0.03), capital: cham(0.78, 0.26, 0.62, 0.05), topTrim: cham(2.0, 0.06, 0.06, 0.01),
    guide: cham(1.25, 0.03, 0.07, 0.01), border: cham(1.94, 0.3, 1.94, 0.05),
  };
  const P = layout.planet;
  const accentMat = (P === 'varn' ? M.gold : P === 'ilyth' ? M.bone : M.metal) || M.metal;
  const wallMat = (P === 'varn' ? M.voidStone : M.wall) || M.wall; // varn: dark polished void-stone, distinct from the floor stone
  const runeMat = getRuneMat(layout.planet, theme); const guideMat = M.guide || getGuideMat(layout.planet, theme);
  const dressedRoom = (rid) => { const ty = layout.rooms[rid]?.type; return ty && ty !== 'corridor' && ty !== 'secret'; };

  const walkOrPit = (t) => isWalkableTile(t) || t === T.PIT || t === T.PILLAR;
  const floorVariant = (x, y) => { const h = ((x * 73856093) ^ (y * 19349663)) >>> 0; return h % 11 === 0 ? 'cracked' : (h >> 3) % 3 === 0 ? 'alt' : 'plain'; };
  const floorMat = { plain: M.floor, alt: M.floorAlt || M.floor, cracked: M.floorCracked || M.floor, border: M.carved || M.floorAlt || M.floor, aisle: M.floorAlt || M.floor };

  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = tiles[at(x, y)]; if (t === T.VOID) continue;
    const rid = cellRoom[at(x, y)] >= 0 ? cellRoom[at(x, y)] : 0; const cx = x * CELL + 1, cz = y * CELL + 1;
    if (t === T.FLOOR || t === T.DOOR || t === T.PILLAR) {
      let v = t === T.DOOR ? 'plain' : floorVariant(x, y);
      // carved border ring along the walls of designed rooms (reads as an intentional floor plan)
      if (t === T.FLOOR && dressedRoom(rid)) {
        const rr = layout.rooms[rid]; const mx = rr.x + rr.w / 2, my = rr.y + rr.h / 2;
        if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => tileAt(x + dx, y + dy) === T.WALL)) v = 'border';
        else if ((Math.abs(x + 0.5 - mx) < 1 || Math.abs(y + 0.5 - my) < 1) && rr.type !== 'start') v = 'aisle'; // cross-aisles of trim plates
      }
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
        if (t === T.PIT && isWalkableTile(n)) pushInst(rid, 'rim', G.rim, M.guide || M.rim, mat4(cx + dx * 0.6, -0.22, cz + dy * 0.6, ry), { cast: false, receive: false });
      }
    } else if (t === T.WALL) {
      // only walls that face something walkable
      let faces = false; for (let dy = -1; dy <= 1 && !faces; dy++) for (let dx = -1; dx <= 1; dx++) if (walkOrPit(tileAt(x + dx, y + dy)) || tileAt(x + dx, y + dy) === T.BREAKABLE) { faces = true; break; }
      if (!faces) continue;
      const openN = walkOrPit(tileAt(x, y - 1)), openS = walkOrPit(tileAt(x, y + 1)), openE = walkOrPit(tileAt(x + 1, y)), openW = walkOrPit(tileAt(x - 1, y));
      // massive foundations where the shell meets the void: the dungeon reads as a structure hanging over an abyss
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => tileAt(x + dx, y + dy) === T.VOID)) pushInst(rid, 'foundation', G.foundation, M.wallDeep || M.wall, mat4(cx, -6.1, cz), { cast: false });
      if (openN && !openS) { // camera-facing south wall: cut-away
        pushInst(rid, 'wallLow', G.wallLow, wallMat, mat4(cx, (LOW_WALL_H - 0.2) / 2, cz)); pushInst(rid, 'copeLow', G.copeLow, M.coping, mat4(cx, LOW_WALL_H - 0.1, cz));
        continue;
      }
      const tall = openS; const h = tall ? NORTH_WALL_H : WALL_H;
      pushInst(rid, tall ? 'wallN' : 'wall', tall ? G.wallN : G.wall, wallMat, mat4(cx, (h - 0.24) / 2, cz)); pushInst(rid, tall ? 'copeN' : 'cope', G.cope, M.coping, mat4(cx, h - 0.12, cz));
      const dressed = dressedRoom(rid) && !kit?.wallFace; // D's wallFace dresses runs below when available
      if (openS) { // backdrop face (south face, seen by the camera): plinth, carved panels, rune strips, pilasters, lit top trim
        const zf = cz + 1;
        if (!kit?.wallFace) pushInst(rid, 'plinth', G.plinth, M.coping, mat4(cx, 0.17, zf + 0.17), { cast: false });
        if (dressed) {
          if (x % 2 === 1) { pushInst(rid, 'panel', G.panel, M.carved || wallMat, mat4(cx, 1.75, zf + 0.06), { cast: false }); if (x % 4 === 1) pushInst(rid, 'rune', G.runeStrip, runeMat, mat4(cx, 1.75, zf + 0.14), { cast: false, receive: false }); }
          if (x % 2 === 0 && walkOrPit(tileAt(x - 1, y + 1)) && tileAt(x - 1, y) === T.WALL) {
            const px = cx - 1; pushInst(rid, 'pilaster', G.pilaster, wallMat, mat4(px, (NORTH_WALL_H + 0.25) / 2, zf + 0.2));
            pushInst(rid, 'band', G.band, accentMat, mat4(px, 3.1, zf + 0.2), { cast: false }); pushInst(rid, 'band', G.band, accentMat, mat4(px, 0.55, zf + 0.2), { cast: false });
            pushInst(rid, 'capital', G.capital, M.coping, mat4(px, NORTH_WALL_H + 0.25, zf + 0.2), { cast: false });
          }
          pushInst(rid, 'topTrim', G.topTrim, runeMat, mat4(cx, h - 0.42, zf + 0.04), { cast: false, receive: false });
          pushInst(rid, 'guide', G.guide, guideMat, mat4(cx, 0.015, zf + 0.62), { cast: false, receive: false });
        }
      }
      for (const [open, dx] of [[openE, 1], [openW, -1]]) { // side faces
        if (!open || openS || kit?.wallFace) continue; const xf = cx + dx;
        pushInst(rid, 'plinth', G.plinth, M.coping, mat4(xf + dx * 0.17, 0.17, cz, PI / 2), { cast: false });
        if (!dressed) continue;
        if (y % 2 === 0 && walkOrPit(tileAt(x + dx, y - 1)) && tileAt(x, y - 1) === T.WALL) {
          pushInst(rid, 'pilasterS', G.pilasterS, wallMat, mat4(xf + dx * 0.18, (WALL_H + 0.2) / 2, cz - 1, PI / 2));
          pushInst(rid, 'band', G.band, accentMat, mat4(xf + dx * 0.18, 2.2, cz - 1, PI / 2), { cast: false });
        }
        pushInst(rid, 'guide', G.guide, guideMat, mat4(xf + dx * 0.62, 0.015, cz, PI / 2), { cast: false, receive: false });
      }
    }
  }

  // flush instanced buckets (called twice: base geometry, then dressing)
  function flushBuckets(R) {
    for (const [key, b] of R.buckets) {
      const im = new THREE.InstancedMesh(b.geom, b.mat, b.mats.length); im.name = key;
      b.mats.forEach((m, i) => im.setMatrixAt(i, m)); im.castShadow = b.cast; im.receiveShadow = b.receive;
      im.instanceMatrix.needsUpdate = true; im.computeBoundingSphere(); im.computeBoundingBox?.(); R.group.add(im);
    }
    R.buckets.clear();
  }
  for (const R of rooms) flushBuckets(R);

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
    const isBoss = layout.rooms[lm.room]?.type === 'boss';
    const obj = isBoss && kit?.statue ? kit.statue(theme, rng, { height: 6.2 }) : kit?.monolith ? kit.monolith(theme, rng, { height: 3.6 }) : fbObelisk(M);
    obj.position.set(lm.pos[0], 0, lm.pos[1]); obj.rotation.y = isBoss ? 0 : rng.int(0, 3) * PI / 2; staticGroups[lm.room].add(obj); addCollider(lm.pos[0], lm.pos[1], isBoss ? 1.4 : 0.9);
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
  // ───────────── set dressing (architecture, scatter, floor motifs, guide channels, depth) ─────────────
  const reserved = new Set(); // cells that must stay clear (spawns, anchors, door approaches)
  const keyOf = (x, y) => y * W + x;
  for (const r of layout.rooms) {
    for (const sp of r.spawnPoints) { const sx = Math.floor(sp[0] / CELL), sy = Math.floor(sp[1] / CELL); for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) reserved.add(keyOf(sx + dx, sy + dy)); }
    for (const d of r.doors) for (const [x, y] of d.cells) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) reserved.add(keyOf(x + dx, y + dy));
  }
  for (const list of [layout.props, layout.landmarks, layout.lights, layout.rewards]) for (const a of list) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) reserved.add(keyOf(a.cell[0] + dx, a.cell[1] + dy));
  for (const r of layout.rooms) if (r.startPos) reserved.add(keyOf(Math.floor(r.startPos[0] / CELL), Math.floor(r.startPos[1] / CELL)));

  // pillars: kit pillars (fire basins on some, always in boss arenas)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (tiles[at(x, y)] !== T.PILLAR) continue; const rid = Math.max(0, cellRoom[at(x, y)]); const boss = layout.rooms[rid]?.type === 'boss';
    const fire = boss || ((x * 31 + y * 17) % 3 === 0);
    const obj = kit?.pillar ? kit.pillar(theme, rng, { height: boss ? 5.2 : 3.8, width: 1.5, fire }) : fbObelisk(M);
    obj.position.set(x * CELL + 1, 0, y * CELL + 1); staticGroups[rid].add(obj);
    if (fire) lightAnchors.push({ room: rid, cell: [x, y], pos: [x * CELL + 1, y * CELL + 1], y: boss ? 6.2 : 4.8, color: layout.planet === 'ilyth' ? 0x4fe6ff : 0xff8a3a, intensity: 7, distance: 10, kind: 'brazier', priority: 0 });
  }

  // doorway arches (north-side and side doors; south doors stay low so they never hide the player)
  if (kit?.arch) for (const c of layout.connections) {
    if (c.kind === 'secret') continue;
    for (const side of ['a', 'b']) {
      const cells = side === 'a' ? c.aCells : c.bCells; const dir = side === 'a' ? c.dir : ({ N: 'S', S: 'N', E: 'W', W: 'E' })[c.dir];
      if (dir === 'S') continue; if ((dir === 'E' || dir === 'W') && side === 'b') continue;
      const ax = (cells[0][0] + cells[1][0]) / 2 * CELL + 1, az = (cells[0][1] + cells[1][1]) / 2 * CELL + 1;
      const arch = kit.arch(theme, rng, { width: 4.0, height: dir === 'N' ? 3.3 : 2.9, depth: 1.2 }); arch.position.set(ax, 0, az); arch.rotation.y = dir === 'N' ? 0 : PI / 2;
      staticGroups[side === 'a' ? c.a : c.b].add(arch);
    }
  }

  // D's wall-face dressing on straight wall runs (camera-facing backdrops + side walls)
  if (kit?.wallFace) {
    const isFaceWall = (x, y, ox, oy) => { if (tileAt(x, y) !== T.WALL || !walkOrPit(tileAt(x + ox, y + oy))) return false; const rid = cellRoom[at(x, y)]; return rid >= 0 && dressedRoom(rid) && !(oy === 0 && walkOrPit(tileAt(x, y + 1))) && !(ox === 0 && oy === 1 && walkOrPit(tileAt(x, y - 1))); };
    const emitRun = (cells, ox, oy) => {
      const rid = cellRoom[at(cells[0][0], cells[0][1])]; const n = cells.length; if (n < 1) return;
      const fx = oy ? ((cells[0][0] + cells[n - 1][0]) / 2) * CELL + 1 : cells[0][0] * CELL + 1 + ox, fz = oy ? cells[0][1] * CELL + 1 + oy : ((cells[0][1] + cells[n - 1][1]) / 2) * CELL + 1;
      const h = oy === 1 ? NORTH_WALL_H : WALL_H;
      const wf = kit.wallFace(theme, rng, { length: n * CELL, height: h - 0.3, trim: true }); wf.position.set(fx, 0, fz); wf.rotation.y = oy === 1 ? 0 : ox === 1 ? PI / 2 : -PI / 2;
      staticGroups[rid].add(wf);
    };
    for (let y = 0; y < H; y++) { let run = []; for (let x = 0; x <= W; x++) { const f = x < W && isFaceWall(x, y, 0, 1); if (f && (!run.length || cellRoom[at(x, y)] === cellRoom[at(run[0][0], y)])) run.push([x, y]); else { if (run.length) emitRun(run, 0, 1); run = f ? [[x, y]] : []; } } }
    for (const ox of [1, -1]) for (let x = 0; x < W; x++) { let run = []; for (let y = 0; y <= H; y++) { const f = y < H && isFaceWall(x, y, ox, 0); if (f && (!run.length || cellRoom[at(x, y)] === cellRoom[at(x, run[0][1])])) run.push([x, y]); else { if (run.length) emitRun(run, ox, 0); run = f ? [[x, y]] : []; } } }
  }

  // wall banners on the backdrop walls of designed rooms
  if (kit?.banner) for (let y = 1; y < H - 1; y++) for (let x = 0; x < W; x++) {
    const rid = cellRoom[at(x, y)]; if (rid < 0 || tiles[at(x, y)] !== T.WALL || !walkOrPit(tileAt(x, y + 1)) || walkOrPit(tileAt(x, y - 1))) continue;
    const rt = layout.rooms[rid].type; if (rt === 'corridor' || rt === 'secret' || (kit.wallFace && rt !== 'boss' && rt !== 'shrine')) continue;
    if ((x % 4 !== 3) || reserved.has(keyOf(x, y + 1)) && layout.rooms[rid].doors.some((d) => d.cells.some(([cx2, cy2]) => Math.abs(cx2 - x) <= 1 && Math.abs(cy2 - y) <= 1))) continue;
    const b = kit.banner(theme, rng, { height: rt === 'boss' ? 3.2 : 2.4, width: 1.1, top: rt === 'boss' ? 4.1 : 3.7 }); b.position.set(x * CELL + 1, 0, y * CELL + 2.1); staticGroups[rid].add(b);
  }

  // procedural scatter along room edges, with clearance rules (never on spawns, doors, anchors or within 2 cells of another scatter)
  const SCATTER = { kharon: ['machinery', 'conduit', 'rubble', 'conduit', 'rubble'], ilyth: ['crystal', 'crystal', 'rubble', 'statue', 'rubble'], varn: ['console', 'rubble', 'crystal', 'console', 'rubble'] }[layout.planet] || ['rubble'];
  const taken = [];
  for (const r of layout.rooms) {
    if (r.type === 'corridor' || r.type === 'exit') continue;
    const cands = [];
    for (let y = r.y + 1; y < r.y + r.h - 1; y++) for (let x = r.x + 1; x < r.x + r.w - 1; x++) {
      if (cellRoom[at(x, y)] !== r.id || tiles[at(x, y)] !== T.FLOOR || reserved.has(keyOf(x, y))) continue;
      const wallDirs = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => tileAt(x + dx, y + dy) === T.WALL);
      if (wallDirs.length !== 1) continue; // straight wall edges only (corners keep the braziers)
      cands.push([x, y, wallDirs[0]]);
    }
    const want = Math.round(cands.length * (r.type === 'boss' ? 0.22 : 0.3));
    for (let k = 0, placed = 0; k < cands.length && placed < want; k++) {
      const [x, y, [wx, wy]] = cands[(k * 7919 + r.id * 31) % cands.length];
      if (taken.some(([tx, ty]) => Math.abs(tx - x) < 3 && Math.abs(ty - y) < 3)) continue;
      taken.push([x, y]); placed++;
      const kind = SCATTER[(x * 13 + y * 7 + r.id) % SCATTER.length];
      const px = x * CELL + 1 + wx * 0.45, pz = y * CELL + 1 + wy * 0.45, face = Math.atan2(-wx, -wy);
      let obj = null, rad = 0;
      if (kind === 'conduit' && kit?.emberConduit) { obj = kit.emberConduit(theme, rng, { length: 2.4, y: 0.45 }); obj.rotation.y = wx ? PI / 2 : 0; rad = 0.45; }
      else if (kind === 'machinery' && kit?.machinery) { obj = kit.machinery(theme, rng, { scale: 0.55 }); obj.rotation.y = face; rad = 0.7; }
      else if (kind === 'crystal' && kit?.crystalCluster) { obj = kit.crystalCluster(theme, rng, { radius: 0.55, height: 1.3 + rng.range(0, 0.8), light: false }); rad = 0.5; }
      else if (kind === 'console' && kit?.consoleProp) { obj = kit.consoleProp(theme, rng, {}); obj.rotation.y = face; rad = 0.55; }
      else if (kind === 'statue' && kit?.statue) { obj = kit.statue(theme, rng, { height: 2.4 }); obj.rotation.y = face; rad = 0.6; }
      else if (kit?.rubble) { obj = kit.rubble(theme, rng, { radius: 0.8, count: 7, size: 0.32 }); rad = 0; }
      if (!obj) continue;
      obj.position.set(px, 0, pz); staticGroups[r.id].add(obj); if (rad) addCollider(px, pz, Math.min(rad, 0.7));
    }
  }

  // boss arena set-piece: ring of fire bowls around the duel circle + broken colossi at the flanks
  { const br = layout.rooms[layout.bossRoom]; const bc = [(br.x + br.w / 2) * CELL, (br.y + br.h / 2) * CELL];
    for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * PI * 2; const px = bc[0] + Math.cos(a) * 9.5, pz = bc[1] + Math.sin(a) * 9.5; const cx2 = Math.floor(px / CELL), cy2 = Math.floor(pz / CELL);
      if (tileAt(cx2, cy2) !== T.FLOOR || reserved.has(keyOf(cx2, cy2))) continue;
      const obj = kit?.brazier ? kit.brazier(theme, rng, { light: false, height: 1.3 }) : fbBrazier(M); obj.position.set(px, 0, pz); staticGroups[br.id].add(obj); addCollider(px, pz, 0.45);
      lightAnchors.push({ room: br.id, cell: [cx2, cy2], pos: [px, pz], y: 2.1, color: layout.planet === 'ilyth' ? 0x4fe6ff : 0xff8a3a, intensity: 6, distance: 9, kind: 'brazier', priority: 0 }); }
    if (kit?.pillar) for (const s2 of [-1, 1]) { const px = bc[0] + s2 * 15, pz = bc[1] + 4; const cx2 = Math.floor(px / CELL), cy2 = Math.floor(pz / CELL); if (tileAt(cx2, cy2) !== T.FLOOR || reserved.has(keyOf(cx2, cy2))) continue;
      const obj = kit.pillar(theme, rng, { height: 6, width: 1.8, broken: true }); obj.position.set(px, 0, pz); staticGroups[br.id].add(obj); addCollider(px, pz, 1.0); }
  }

  // floor motifs: rune circles at room centres; dashed guide channels along the critical path
  // engraved floor motifs (low-value, non-emissive — never telegraph-like rings) in calm rooms; mid-floor features in combat rooms
  const engraveMat = engravedMaterial(M);
  const areaClear = (x0, y0, x1, y1, allow = [T.FLOOR]) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (!allow.includes(tileAt(x, y))) return false; return true; };
  const areaFree = (x0, y0, x1, y1) => { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (reserved.has(keyOf(x, y))) return false; return true; };
  for (const r of layout.rooms) {
    const c0 = [Math.floor(r.x + r.w / 2), Math.floor(r.y + r.h / 2)];
    if (['start', 'shrine', 'vault', 'exit', 'boss'].includes(r.type)) {
      const rad = r.type === 'boss' ? 5 : Math.min(r.w, r.h) * CELL * 0.2; const rc = Math.ceil(rad / CELL);
      if (!areaClear(c0[0] - rc, c0[1] - rc, c0[0] + rc - 1, c0[1] + rc - 1)) continue; // never over hazards/pits
      const m = new THREE.Mesh(own(engravedMotifGeometry(rad)), engraveMat); m.position.set((r.x + r.w / 2) * CELL, 0.006, (r.y + r.h / 2) * CELL); m.receiveShadow = true; rooms[r.id].group.add(m);
      continue;
    }
    if (r.type !== 'combat' && r.type !== 'elite') continue;
    // mid-floor feature with height variation; needs its block + a 1-cell ring of open floor so lanes stay clear
    const kinds = ['dais', 'columns', 'plinth']; const kind = kinds[(r.id * 7 + (layout.attemptSeed >>> 3)) % kinds.length];
    let placed = false;
    for (let rad2 = 0; rad2 <= 3 && !placed; rad2++) for (const [ox, oy] of [[0, 0], [rad2, 0], [-rad2, 0], [0, rad2], [0, -rad2]]) {
      const bx = c0[0] - 1 + ox, by = c0[1] - 1 + oy;
      if (!areaClear(bx - 1, by - 1, bx + 2, by + 2, [T.FLOOR, T.HAZARD]) || !areaClear(bx, by, bx + 1, by + 1) || !areaFree(bx, by, bx + 1, by + 1)) continue;
      const fx = (bx + 1) * CELL, fz = (by + 1) * CELL; const sg = staticGroups[r.id];
      if (kind === 'dais') {
        sg.add(meshAt(cham(3.4, 0.3, 3.4, 0.06), M.coping, fx, 0.15, fz)); sg.add(meshAt(cham(2.6, 0.3, 2.6, 0.05), M.carved || M.wall, fx, 0.45, fz));
        const top = kit?.brazier ? kit.brazier(theme, rng, { light: false }) : fbBrazier(M); top.position.set(fx, 0.6, fz); sg.add(top);
        addCollider(fx, fz, 1.5); lightAnchors.push({ room: r.id, cell: [bx, by], pos: [fx, fz], y: 2.4, color: layout.planet === 'ilyth' ? 0x4fe6ff : 0xff8a3a, intensity: 6, distance: 9, kind: 'brazier', priority: 0 });
      } else if (kind === 'columns') {
        for (const s2 of [-1, 1]) { const px = fx + s2 * 1.0, pz = fz - s2 * 1.0; const o = kit?.pillar ? kit.pillar(theme, rng, { height: 3.2, width: 1.2, broken: true }) : fbObelisk(M); o.position.set(px, 0, pz); sg.add(o); addCollider(px, pz, 0.65); }
      } else {
        sg.add(meshAt(cham(2.2, 0.9, 2.2, 0.08), M.carved || M.wall, fx, 0.45, fz)); sg.add(meshAt(cham(2.5, 0.18, 2.5, 0.05), M.coping, fx, 0.99, fz));
        const o = kit?.statue ? kit.statue(theme, rng, { height: 2.2 }) : fbStatue(M); o.position.set(fx, 1.08, fz); sg.add(o); addCollider(fx, fz, 1.3);
      }
      for (let y = by; y <= by + 1; y++) for (let x = bx; x <= bx + 1; x++) reserved.add(keyOf(x, y));
      placed = true; break;
    }
  }
  for (const R of rooms) flushBuckets(R);

  // depth beyond the walls: haze sheet over the abyss, sunken ruin silhouettes, planet landmarks in the void
  const depthGroup = new THREE.Group(); depthGroup.name = 'abyss'; group.add(depthGroup);
  const ruinGeo = cham(2.6, 30, 2.6, 0.1); const ruins = [];
  const voidAround = (x, y, r) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const t = tileAt(x + dx, y + dy); if (t !== T.VOID) return false; } return true; };
  for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) {
    const h = ((x * 73856093) ^ (y * 19349663)) >>> 0; if (h % 7 > 1 || !voidAround(x, y, 2)) continue;
    ruins.push(mat4(x * CELL + 1 + (h % 5) * 0.3, -17 - (h % 9) * 0.9 - 2.5, y * CELL + 1, (h % 4) * 0.4).clone());
  }
  if (ruins.length) { const im = new THREE.InstancedMesh(ruinGeo, M.wallDeep || M.wall, ruins.length); ruins.forEach((m2, i) => im.setMatrixAt(i, m2)); im.computeBoundingSphere(); im.name = 'ruins'; im.castShadow = false; depthGroup.add(im); }
  let atmo = null;
  if (art.atmosphere?.createAtmosphere && theme) {
    atmo = art.atmosphere.createAtmosphere(theme, rng.fork('atmo'), { bounds: { minX: -10, maxX: W * CELL + 10, minZ: -10, maxZ: H * CELL + 10 }, particles: false, tick: false }); depthGroup.add(atmo.group);
  } else if (art.atmosphere?.hazeCard && theme && M.haze) {
    const hz = art.atmosphere.hazeCard(theme, M, W, -5, H, W * CELL + 80, H * CELL + 80, (theme.hazeIntensity ?? 0.3) * 1.2); hz.position.set(W, -5, H); depthGroup.add(hz);
  }
  const landmarkFn = art.landmarks && theme ? (art.landmarks[theme.landmark] || Object.values(art.landmarks)[0]) : null;
  if (landmarkFn) {
    for (const rid of [layout.bossRoom, layout.startRoom]) {
      const r = layout.rooms[rid]; const cxr = r.x + r.w / 2, cyr = r.y + r.h / 2;
      for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) {
        const lx = Math.round(cxr + dx * (r.w / 2 + 9)), ly = Math.round(cyr + dy * (r.h / 2 + 9));
        if (!voidAround(lx, ly, 5)) continue;
        const lm = landmarkFn(theme, rng); lm.position.set(lx * CELL, -2, ly * CELL); lm.rotation.y = Math.atan2(-dx, -dy) + PI; rooms[rid].group.add(lm); break;
      }
    }
  }
  // ambient particles per dressed room (culled with the room)
  if (art.atmosphere?.createParticles && theme?.particles) for (const r of layout.rooms) {
    if (r.type === 'corridor' || r.type === 'secret') continue;
    const area = r.w * r.h * 4; const pts = art.atmosphere.createParticles(theme, rng.fork('p' + r.id), { bounds: { minX: r.bounds.minX, maxX: r.bounds.maxX, minZ: r.bounds.minZ, maxZ: r.bounds.maxZ }, count: Math.min(260, Math.round(area * 0.35)), floorY: 0 });
    rooms[r.id].group.add(pts);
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
  let time = 0; const cullDist = art.cullDistance ?? 26;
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
    for (const m of fxMats) m.dispose(); fxMats.clear(); atmo?.dispose?.();
    group.removeFromParent();
  }
  return { group, collision, rooms, roomBounds: layout.rooms.map((r) => r.bounds), doors, breakables, interactables, lights: pool, lightAnchors, occluders: [], update, setRoomLocked, unlockBossDoors, breakWall, activateReward, dispose };

  function meshAt(g, m, x, y, z) { const mesh = new THREE.Mesh(g, m); mesh.position.set(x, y, z); mesh.castShadow = true; mesh.receiveShadow = true; return mesh; }
}

// ─────────────────────────────────────────────────────────────────────────────── piece builders (fallback-friendly)
const fxMats = new Set();
const RUNE = { kharon: 0xff6a14, ilyth: 0x46e8ff, varn: 0xffc060 }, GUIDE = { kharon: 0xff7a1a, ilyth: 0x3fe3ff, varn: 0xff3a6a };
function getRuneMat(planet, theme) { const m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(theme?.palette?.rune || RUNE[planet] || 0xff6a14), emissiveIntensity: 0.6, roughness: 0.6 }); m.name = 'dungeonRune'; fxMats.add(m); return m; }
function getGuideMat(planet, theme) { const m = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(theme?.palette?.rim || GUIDE[planet] || 0xff7a1a), emissiveIntensity: 1.3, roughness: 0.6 }); m.name = 'dungeonGuide'; fxMats.add(m); return m; }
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
function engravedMaterial(M) { const m = new THREE.MeshStandardMaterial({ color: (M.grout?.color?.clone?.() || new THREE.Color(0x0a0a0c)).lerp(new THREE.Color(0x2a2620), 0.35), roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2 }); m.name = 'engraved'; fxMats.add(m); return m; }
/** Filled, low-contrast octagonal bands + a central lozenge: reads as carved stone, never as a ground telegraph. */
function engravedMotifGeometry(r) {
  const parts = [new THREE.RingGeometry(r * 0.86, r, 8, 1, PI / 8), new THREE.RingGeometry(r * 0.5, r * 0.58, 8, 1, PI / 8), new THREE.CircleGeometry(r * 0.22, 4)];
  const pos = []; for (const p of parts) { const q = p.index ? p.toNonIndexed() : p; pos.push(...q.attributes.position.array); p.dispose(); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.rotateX(-PI / 2); g.computeVertexNormals(); return g;
}
function runeCircleGeometry(r, ticks) {
  const parts = [new THREE.RingGeometry(r - 0.06, r, 64), new THREE.RingGeometry(r * 0.72 - 0.04, r * 0.72, 48), new THREE.RingGeometry(r * 0.2 - 0.04, r * 0.2, 24)];
  for (let i = 0; i < ticks; i++) { const a = (i / ticks) * PI * 2; const g = new THREE.PlaneGeometry(0.05, r * 0.26); g.translate(0, r * 0.86, 0); g.rotateZ(a); parts.push(g); }
  for (let i = 0; i < 3; i++) { const a = (i / 3) * PI * 2 + PI / 2; const g = new THREE.PlaneGeometry(0.04, r * 0.5); g.translate(0, r * 0.46, 0); g.rotateZ(a); parts.push(g); }
  const pos = []; for (const p of parts) { const q = p.index ? p.toNonIndexed() : p; pos.push(...q.attributes.position.array); p.dispose(); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.rotateX(-PI / 2); g.computeVertexNormals(); return g;
}
function fbStatue(M) { const g = new THREE.Group(); const b = new THREE.Mesh(box(1.2, 0.4, 1.2), M.wall); b.position.y = 0.2; g.add(b); const s = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.45, 1.8, 8), M.coping); s.position.y = 1.3; g.add(s); const h = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.6, 8), M.coping); h.position.y = 2.5; g.add(h); return g; }
function fbBlock(M, w, h) { const m = new THREE.Mesh(box(w, h, w * 0.8), M.metalDark || M.wall); m.position.y = h / 2; m.castShadow = true; const g = new THREE.Group(); g.add(m); return g; }
function fbCrystal(M) { const g = new THREE.Group(); for (let i = 0; i < 4; i++) { const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.25 + i * 0.05, 0), M.crystal || M.energy); c.scale.y = 2.4; c.position.set(Math.cos(i * 1.7) * 0.3, 0.5, Math.sin(i * 1.7) * 0.3); g.add(c); } return g; }
function fbObelisk(M) { const g = new THREE.Group(); const b = new THREE.Mesh(box(1.6, 0.3, 1.6), M.wall); b.position.y = 0.15; g.add(b); const o = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.6, 3.4, 4), M.carved || M.wall); o.position.y = 2; o.rotation.y = PI / 4; o.castShadow = true; g.add(o); const r = new THREE.Mesh(box(0.1, 2.2, 0.1), M.glow); r.position.set(0, 2, 0.42); g.add(r); return g; }
function fbBrazier(M) { const g = new THREE.Group(); const s = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 0.9, 8), M.metalDark || M.metal); s.position.y = 0.45; g.add(s); const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.25, 0.3, 8), M.metal); bowl.position.y = 1.0; g.add(bowl); const f = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.7, 6), M.fire || M.glow); f.position.y = 1.45; g.add(f); return g; }
