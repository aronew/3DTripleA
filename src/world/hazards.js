// Planet hazards at runtime: tile hazards (lava vents / shock pools / corrosion fog: DoT while standing in them) and
// point hazards (forge hammers / arc pylons / gravity wells: periodic telegraphed pulses). Deterministic, fixed-step.
// Damage goes through world.dealHit (GameWorld) when present, else target.takeHit. Telegraphs use the shared
// `telegraph` event (crimson→orange ground decal) so FX can draw them; we also draw our own minimal ring.
import * as THREE from 'three';
import { CELL, T } from './tiles.js';

const TELE = 0.9; // s of warning before a point hazard fires

export class HazardSystem {
  constructor(layout, planet, { scene = null, events = null, materials = null } = {}) {
    this.layout = layout; this.planet = planet; this.events = events; this.time = 0;
    this.tile = planet.tileHazard; this.tickAcc = new Map();
    this.points = layout.hazards.filter((h) => h.kind === 'point').map((h, i) => ({ ...h, t: (i * 0.73) % h.period, fired: false, teleSent: false, vis: null }));
    this.group = new THREE.Group(); this.group.name = 'hazards'; this._mats = [];
    if (scene) { this._buildVisuals(materials); scene.add(this.group); }
  }
  _buildVisuals(M) {
    const color = new THREE.Color(this.tile.color);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xd2243a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4 });
    const coreMat = M?.glow || new THREE.MeshStandardMaterial({ color: 0, emissive: color, emissiveIntensity: 3 });
    const bodyMat = M?.metalDark || new THREE.MeshStandardMaterial({ color: 0x3c3f44, metalness: 0.8, roughness: 0.5 });
    this._mats.push(ringMat); if (!M) this._mats.push(coreMat, bodyMat);
    for (const h of this.points) {
      const g = new THREE.Group(); g.position.set(h.pos[0], 0, h.pos[1]);
      const ring = new THREE.Mesh(new THREE.RingGeometry(h.radius - 0.12, h.radius, 40).rotateX(-Math.PI / 2), ringMat.clone()); ring.position.y = 0.03; this._mats.push(ring.material); g.add(ring);
      let moving = null;
      if (h.id === 'forge_hammer') {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, 4.2, 0.5), bodyMat); post.position.set(-1.3, 2.1, 0); g.add(post);
        moving = new THREE.Group(); const head = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.9, 1.2), bodyMat); moving.add(head);
        const glow = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.12, 1.22), coreMat); glow.position.y = -0.4; moving.add(glow); moving.position.y = 3.4; g.add(moving);
      } else if (h.id === 'arc_pylon') {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.4, 2.6, 6), bodyMat); p.position.y = 1.3; g.add(p);
        moving = new THREE.Mesh(new THREE.OctahedronGeometry(0.35, 0), coreMat); moving.position.y = 2.9; g.add(moving);
      } else {
        moving = new THREE.Mesh(new THREE.SphereGeometry(0.55, 16, 12), new THREE.MeshBasicMaterial({ color: 0x050008 })); this._mats.push(moving.material); moving.position.y = 1.2; g.add(moving);
        const halo = new THREE.Mesh(new THREE.TorusGeometry(0.8, 0.05, 6, 24), coreMat); halo.position.y = 1.2; g.add(halo);
      }
      h.vis = { g, ring, moving }; this.group.add(g);
    }
  }
  /** Fixed-step update. targets: entities with pos/radius/alive. world: GameWorld (optional). */
  fixedUpdate(dt, targets, world = null) {
    this.time += dt; const L = this.layout, W = L.width;
    // tile hazards: 2 ticks/s while standing in them
    for (const e of targets) {
      if (!e?.alive || e.ghost) continue;
      const cx = Math.floor(e.pos.x / CELL), cz = Math.floor(e.pos.z / CELL); const t = L.tiles[cz * W + cx];
      const key = e.id ?? e; let acc = this.tickAcc.get(key) || 0;
      if (t === T.HAZARD) { acc += dt; if (acc >= 0.5) { acc -= 0.5; this._hit(e, { damage: this.tile.dps * 0.5, element: this.tile.element, poiseDamage: 0, knockback: 0, hitstop: 0, status: this.tile.status, tags: ['dot', 'hazard', this.tile.id] }, world, null); } }
      else acc = Math.min(acc, 0.35);
      this.tickAcc.set(key, acc);
    }
    for (const h of this.points) {
      h.t += dt; const phase = h.t % h.period; const fireAt = h.period - 0.05;
      if (!h.teleSent && phase >= fireAt - TELE) { h.teleSent = true; this.events?.emit('telegraph', { entity: null, shape: { type: 'circle', x: h.pos[0], z: h.pos[1], r: h.radius }, duration: TELE, color: 0xd2243a, hazard: h.id }); }
      if (!h.fired && phase >= fireAt) {
        h.fired = true; this.events?.emit('hazard:pulse', { id: h.id, pos: h.pos, radius: h.radius });
        if (h.id === 'forge_hammer') this.events?.emit('camera:shake', { strength: 0.25, duration: 0.2 });
        for (const e of targets) {
          if (!e?.alive) continue; const dx = e.pos.x - h.pos[0], dz = e.pos.z - h.pos[1], d = Math.hypot(dx, dz);
          if (d > h.radius + (e.radius || 0.4)) continue; const l = d || 1;
          this._hit(e, { damage: h.damage, element: h.element, poiseDamage: h.id === 'forge_hammer' ? 30 : 10, knockback: h.id === 'gravity_well' ? -h.pull : 7, dir: { x: dx / l, z: dz / l }, hitstop: 0.05, status: h.element === 'arc' ? { id: 'shock', stacks: 1, duration: 1.5 } : h.element === 'void' ? { id: 'corrode', stacks: 1, duration: 3 } : undefined, tags: ['hazard', h.id] }, world, h);
        }
      }
      if (phase < 0.1) { h.fired = false; h.teleSent = false; }
      // gravity wells pull continuously (light)
      if (h.id === 'gravity_well') for (const e of targets) { if (!e?.alive || !e.vel) continue; const dx = h.pos[0] - e.pos.x, dz = h.pos[1] - e.pos.z, d = Math.hypot(dx, dz); if (d < h.radius * 1.6 && d > 0.3) { const k = (h.pull * (1 - d / (h.radius * 1.6))) * dt; if (e.knock) { e.knock.x += dx / d * k * 6; e.knock.z += dz / d * k * 6; } } }
    }
  }
  _hit(e, hit, world, src) {
    hit.attacker = null; hit.dir ??= { x: 0, z: 0 };
    if (hit.knockback < 0) { hit.dir = { x: -hit.dir.x, z: -hit.dir.z }; hit.knockback = -hit.knockback; }
    if (world?.dealHit) world.dealHit(e, hit); else e.takeHit?.(hit);
  }
  /** Render-rate visuals. */
  update() {
    for (const h of this.points) {
      if (!h.vis) continue; const phase = (h.t % h.period) / h.period; const tele = Math.max(0, (phase * h.period - (h.period - 0.05 - TELE)) / TELE);
      h.vis.ring.material.opacity = phase * h.period > h.period - 0.05 - TELE ? 0.25 + 0.6 * tele : 0.08;
      if (h.id === 'forge_hammer') h.vis.moving.position.y = tele > 0 && tele < 1 ? 3.4 + tele * 0.5 : phase < 0.08 ? 0.45 + phase / 0.08 * 3 : 3.4;
      else if (h.id === 'arc_pylon') h.vis.moving.rotation.y += 0.05 + tele * 0.3;
      else h.vis.moving.scale.setScalar(1 + 0.3 * Math.sin(phase * Math.PI * 2));
    }
  }
  dispose() { this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); for (const m of this._mats) m.dispose(); this.group.removeFromParent(); }
}
