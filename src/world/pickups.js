// World pickups for loot dropped by ctx.meta (`loot:drop {item,pos,rarityColor}`) and lore fragments.
// Spawned as small glowing shards that pop out, bob, and are magnetised to the player; collecting emits `pickup {item}`.
import * as THREE from 'three';

const COLLECT_R = 1.1, MAGNET_R = 3.2;
export class Pickups {
  constructor(scene, events, collision = null) {
    this.scene = scene; this.events = events; this.col = collision; this.list = []; this.time = 0; this.n = 0;
    this.geo = new THREE.OctahedronGeometry(0.22, 0); this.beamGeo = new THREE.CylinderGeometry(0.05, 0.05, 2.4, 6, 1, true); this.mats = new Map();
  }
  _mat(color, beam) {
    const k = color + (beam ? 'b' : ''); let m = this.mats.get(k);
    if (!m) { m = beam ? new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }) : new THREE.MeshStandardMaterial({ color: 0x000000, emissive: new THREE.Color(color), emissiveIntensity: 2.6, roughness: 0.3 }); this.mats.set(k, m); }
    return m;
  }
  spawn(item, pos, color = 0xffd27a) {
    const i = this.n++; const a = i * 2.39996; // golden-angle scatter, deterministic
    let x = (pos?.x ?? 0) + Math.cos(a) * (0.8 + (i % 3) * 0.4), z = (pos?.z ?? 0) + Math.sin(a) * (0.8 + (i % 3) * 0.4);
    if (this.col) { const r = this.col.resolve(x, z, 0.3); x = r.x; z = r.z; }
    const g = new THREE.Group(); g.position.set(x, 0, z);
    const gem = new THREE.Mesh(this.geo, this._mat(typeof color === 'string' ? new THREE.Color(color).getHex() : color, false)); gem.scale.y = 1.6; gem.position.y = 0.7; g.add(gem);
    const beam = new THREE.Mesh(this.beamGeo, this._mat(typeof color === 'string' ? new THREE.Color(color).getHex() : color, true)); beam.position.y = 1.2; g.add(beam);
    this.scene.add(g); this.list.push({ item, g, gem, x, z, t: 0, done: false });
  }
  update(dt, player) {
    this.time += dt;
    for (const p of this.list) {
      if (p.done) continue; p.t += dt;
      p.gem.rotation.y += dt * 2; p.gem.position.y = 0.7 + Math.sin(this.time * 3 + p.x) * 0.1;
      if (!player?.alive || p.t < 0.5) continue;
      const dx = player.pos.x - p.x, dz = player.pos.z - p.z, d = Math.hypot(dx, dz);
      if (d < MAGNET_R) { const k = Math.min(1, dt * (6 + (MAGNET_R - d) * 4)); p.x += dx * k; p.z += dz * k; p.g.position.set(p.x, 0, p.z); }
      if (d < COLLECT_R) { p.done = true; p.g.removeFromParent(); this.events?.emit('pickup', { item: p.item, pos: { x: p.x, z: p.z } }); }
    }
    if (this.list.length > 32 && this.list.every((p) => p.done)) this.list.length = 0;
  }
  dispose() { for (const p of this.list) p.g.removeFromParent(); this.list.length = 0; this.geo.dispose(); this.beamGeo.dispose(); for (const m of this.mats.values()) m.dispose(); }
}
