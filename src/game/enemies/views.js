// Fallback visuals for when ctx.fx (owner E) is absent: simple ground decals for telegraphs and orbs for projectiles,
// plus an optional active-hitbox overlay (?debug=hitboxes or __game.enemies.debugHitboxes(true)).
// When ctx.fx provides telegraph()/projectileSpawn(), only the debug overlay is used.
import * as THREE from 'three';

const CRIMSON = new THREE.Color(0xd2243a), ORANGE = new THREE.Color(0xff7a1a);
function shapeGeometry(s) {
  let g;
  if (s.type === 'circle') g = new THREE.CircleGeometry(s.r, 40);
  else if (s.type === 'ring') g = new THREE.RingGeometry(Math.max(0.01, s.inner), s.r, 56);
  else if (s.type === 'sector') g = new THREE.CircleGeometry(s.r, 32, -Math.PI / 2 - s.angle / 2, s.angle);
  else { // capsule line
    const w = s.width / 2; const shp = new THREE.Shape(); shp.moveTo(-w, 0); shp.lineTo(-w, s.len); shp.absarc(0, s.len, w, Math.PI, 0, true); shp.lineTo(w, 0); shp.absarc(0, 0, w, 0, -Math.PI, true);
    g = new THREE.ShapeGeometry(shp, 8); // local +Y → after rotateX(+π/2) maps to +Z
  }
  if (s.type === 'line') g.rotateX(Math.PI / 2); else g.rotateX(-Math.PI / 2);
  return g;
}

export class EnemyViews {
  constructor(sys) {
    this.sys = sys; this.scene = sys.world.scene; this.group = new THREE.Group(); this.group.name = 'enemies.views'; this.scene.add(this.group);
    const fx = sys.ctx?.fx; this.ownTele = !(fx && typeof fx.telegraph === 'function'); this.ownProj = !(fx && typeof fx.projectileSpawn === 'function');
    this.tele = new Map(); this.proj = new Map(); this.dbg = new Map();
    this.debugHitboxes = (sys.ctx?.params?.get?.('debug') || '').includes('hitboxes');
    this.orbGeo = new THREE.SphereGeometry(1, 12, 10); this.orbMat = new THREE.MeshBasicMaterial({ color: 0xff7a1a, toneMapped: false });
    this.dbgMat = new THREE.MeshBasicMaterial({ color: 0xff0040, wireframe: true, side: THREE.DoubleSide, transparent: true, opacity: 0.8, depthWrite: false });
    this.offs = [sys.events.on('telegraph:cancel', (p) => { for (const [id, v] of this.tele) if (v.owner === p.entity && (p.id == null || p.id === id)) this._dropTele(id); })];
  }
  _dropTele(id) { const v = this.tele.get(id); if (!v) return; this.group.remove(v.mesh); v.mesh.geometry.dispose(); v.mesh.material.dispose(); this.tele.delete(id); }
  update() {
    const sys = this.sys;
    if (this.ownTele) {
      const live = new Set();
      for (const tg of sys.telegraphs) {
        live.add(tg.id); let v = this.tele.get(tg.id);
        if (!v) {
          const mat = new THREE.MeshBasicMaterial({ color: tg.color ?? 0xd2243a, transparent: true, opacity: 0.3, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
          const mesh = new THREE.Mesh(shapeGeometry(tg.shape), mat); mesh.position.set(tg.shape.x, 0.03, tg.shape.z); mesh.rotation.y = tg.shape.type === 'sector' || tg.shape.type === 'line' ? tg.shape.facing : 0; mesh.renderOrder = 5;
          this.group.add(mesh); v = { mesh, owner: tg.owner }; this.tele.set(tg.id, v);
        }
        const k = Math.min(1, tg.t / tg.duration); v.mesh.material.color.copy(CRIMSON).lerp(ORANGE, k); v.mesh.material.opacity = 0.18 + 0.5 * k * k;
      }
      for (const id of [...this.tele.keys()]) if (!live.has(id)) this._dropTele(id);
    }
    if (this.ownProj) {
      const live = new Set();
      for (const p of sys.projectiles) {
        live.add(p); let m = this.proj.get(p);
        if (!m) { m = new THREE.Mesh(this.orbGeo, this.orbMat); m.scale.setScalar(p.radius); this.group.add(m); this.proj.set(p, m); }
        m.position.set(p.x, 1, p.z);
      }
      for (const [p, m] of this.proj) if (!live.has(p)) { this.group.remove(m); this.proj.delete(p); }
    }
    if (this.debugHitboxes || this.dbg.size) {
      const live = new Set();
      if (this.debugHitboxes) for (const hb of sys.hitboxes) {
        live.add(hb); let m = this.dbg.get(hb);
        if (!m || hb.wave) { if (m) { this.group.remove(m); m.geometry.dispose(); } m = new THREE.Mesh(shapeGeometry(hb.shape), this.dbgMat); this.group.add(m); this.dbg.set(hb, m); }
        m.position.set(hb.shape.x, 0.06, hb.shape.z); m.rotation.y = hb.shape.type === 'sector' || hb.shape.type === 'line' ? hb.shape.facing : 0;
      }
      for (const [hb, m] of this.dbg) if (!live.has(hb)) { this.group.remove(m); m.geometry.dispose(); this.dbg.delete(hb); }
    }
  }
  dispose() {
    for (const off of this.offs) off(); for (const id of [...this.tele.keys()]) this._dropTele(id);
    for (const m of this.dbg.values()) m.geometry.dispose(); this.dbg.clear(); this.proj.clear();
    this.orbGeo.dispose(); this.orbMat.dispose(); this.dbgMat.dispose(); this.group.parent?.remove(this.group);
  }
}
