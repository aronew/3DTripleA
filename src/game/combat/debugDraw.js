// Debug overlay for gameplay hitboxes (?debug=hitboxes). Pooled line objects, no per-frame allocation.
import * as THREE from 'three';
import { resolveShape } from './hitboxes.js';

const SEG = 40; // vertices per outline
const COLORS = { playerActive: 0x3fe3ff, enemyActive: 0xff3048, pending: 0x666a70, body: 0xffffff, proj: 0xffd040 };

export class HitboxDebugDraw {
  constructor(scene) {
    this.scene = scene; this.group = new THREE.Group(); this.group.name = 'hitboxDebug'; this.group.renderOrder = 999; scene.add(this.group);
    this.pool = []; this.used = 0; this.mats = new Map(); this._ws = {};
  }
  _mat(color) {
    let m = this.mats.get(color);
    if (!m) { m = new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.9, toneMapped: false }); this.mats.set(color, m); }
    return m;
  }
  _line(color) {
    let l = this.pool[this.used];
    if (!l) {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 1) * 3), 3));
      l = new THREE.Line(g, this._mat(color)); l.frustumCulled = false; l.renderOrder = 999; this.group.add(l); this.pool.push(l);
    }
    l.material = this._mat(color); l.visible = true; this.used++;
    return l;
  }
  _circle(x, z, r, color, y = 0.06) {
    const l = this._line(color), a = l.geometry.attributes.position.array;
    for (let i = 0; i <= SEG; i++) { const t = (i / SEG) * Math.PI * 2; a[i * 3] = x + Math.sin(t) * r; a[i * 3 + 1] = y; a[i * 3 + 2] = z + Math.cos(t) * r; }
    l.geometry.attributes.position.needsUpdate = true; l.geometry.setDrawRange(0, SEG + 1);
  }
  _shape(ws, color) {
    const l = this._line(color), a = l.geometry.attributes.position.array, y = 0.08; let n = 0;
    const put = (x, z) => { if (n > SEG) return; a[n * 3] = x; a[n * 3 + 1] = y; a[n * 3 + 2] = z; n++; };
    if (ws.type === 'circle') { l.visible = false; this.used--; this._circle(ws.x, ws.z, ws.r, color, y); return; }
    if (ws.type === 'sector') {
      const k = SEG - 2; put(ws.x, ws.z);
      for (let i = 0; i <= k; i++) { const ang = ws.facing + ws.a0 + (ws.a1 - ws.a0) * (i / k); put(ws.x + Math.sin(ang) * ws.r, ws.z + Math.cos(ang) * ws.r); }
      put(ws.x, ws.z);
    } else if (ws.type === 'capsule') {
      const dx = ws.x2 - ws.x, dz = ws.z2 - ws.z, base = Math.atan2(dx, dz), h = (SEG - 1) / 2 | 0;
      for (let i = 0; i <= h; i++) { const ang = base + Math.PI / 2 - (Math.PI * i) / h; put(ws.x2 + Math.sin(ang) * ws.radius, ws.z2 + Math.cos(ang) * ws.radius); }
      for (let i = 0; i <= h; i++) { const ang = base - Math.PI / 2 - (Math.PI * i) / h; put(ws.x + Math.sin(ang) * ws.radius, ws.z + Math.cos(ang) * ws.radius); }
      put(a[0], a[2]);
    }
    l.geometry.attributes.position.needsUpdate = true; l.geometry.setDrawRange(0, n);
  }
  draw(world) {
    this.used = 0;
    for (const e of world.entities) if (e.alive) this._circle(e.pos.x, e.pos.z, e.radius, COLORS.body);
    for (const hb of world.hitboxes) {
      const active = hb.isActive(world.time + world.dt * 0.5);
      const ws = active ? hb.ws.type ? hb.ws : hb.resolve(world.time) : resolveShape(hb.shape, hb.follow && hb.owner ? hb.owner.pos.x : hb.x, hb.follow && hb.owner ? hb.owner.pos.z : hb.z, hb.follow && hb.owner ? hb.owner.facing : hb.facing, 1, this._ws);
      this._shape(ws, active ? (hb.team === 'player' ? COLORS.playerActive : COLORS.enemyActive) : COLORS.pending);
    }
    for (const p of world.projectiles) if (p.alive) this._circle(p.x, p.z, p.radius, COLORS.proj, 0.1);
    for (let i = this.used; i < this.pool.length; i++) this.pool[i].visible = false;
  }
  dispose() { this.group.parent?.remove(this.group); for (const l of this.pool) l.geometry.dispose(); for (const m of this.mats.values()) m.dispose(); this.pool.length = 0; }
}
