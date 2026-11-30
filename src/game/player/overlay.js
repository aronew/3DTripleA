// Player ground overlays (gameplay UI in world space, not VFX):
//  • gun aim reticle (cyan) on the ground at the aim point, clamped to weapon range; dims past the falloff start
//  • aim line from the hunter to the reticle (guns only)
//  • occlusion marker: cyan ring + chevron drawn on top when a large enemy/boss hides the hunter (V1-07)
import * as THREE from 'three';

const CYAN = 0x3fe3ff;
export class PlayerOverlay {
  constructor(scene) {
    this.group = new THREE.Group(); this.group.name = 'playerOverlay'; scene.add(this.group);
    const mk = (opacity) => new THREE.MeshBasicMaterial({ color: CYAN, transparent: true, opacity, depthWrite: false, depthTest: false, toneMapped: false, side: THREE.DoubleSide });
    this.mats = [mk(0.85), mk(0.9), mk(0.25), mk(0.9), mk(0.95), mk(0.32)];
    this.geos = [new THREE.RingGeometry(0.42, 0.5, 40).rotateX(-Math.PI / 2), new THREE.CircleGeometry(0.07, 12).rotateX(-Math.PI / 2),
      new THREE.PlaneGeometry(0.05, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5), new THREE.RingGeometry(0.7, 0.86, 40).rotateX(-Math.PI / 2),
      new THREE.ConeGeometry(0.2, 0.36, 3).rotateX(Math.PI), new THREE.CapsuleGeometry(0.34, 1.1, 4, 12).translate(0, 0.9, 0)];
    this.ring = new THREE.Mesh(this.geos[0], this.mats[0]); this.dot = new THREE.Mesh(this.geos[1], this.mats[1]); this.line = new THREE.Mesh(this.geos[2], this.mats[2]);
    this.occRing = new THREE.Mesh(this.geos[3], this.mats[3]); this.chevron = new THREE.Mesh(this.geos[4], this.mats[4]); this.ghost = new THREE.Mesh(this.geos[5], this.mats[5]);
    for (const m of [this.ring, this.dot, this.line, this.occRing, this.chevron, this.ghost]) { m.renderOrder = 998; m.frustumCulled = false; m.visible = false; this.group.add(m); }
    this._t = 0;
  }
  update(dt, player, cameraRig) {
    this._t += dt;
    const gun = player?.alive && player.isGun;
    for (const m of [this.ring, this.dot, this.line]) m.visible = !!gun;
    if (gun) {
      const w = player.weapon, range = w.aimRange ?? 12, d = Math.max(1.2, Math.min(range, player.aimDist ?? range * 0.6));
      const x = player.pos.x + player.aimDir.x * d, z = player.pos.z + player.aimDir.z * d;
      this.ring.position.set(x, 0.04, z); this.dot.position.set(x, 0.045, z);
      // falloff readout: reticle dims and widens beyond the weapon's falloff start
      const fo = w.attacks && Object.values(w.attacks)[0]?.shots?.[0]?.falloff;
      const far = fo ? Math.max(0, Math.min(1, (d - fo.start) / (fo.end - fo.start))) : 0;
      const pulse = player.state === 'attack' ? 1.12 : 1;
      this.ring.scale.setScalar((1 + far * 0.5) * pulse); this.mats[0].opacity = 0.85 - far * 0.45;
      const g = player.gunStates?.[w.id]; this.mats[0].color.setHex(g?.empowered ? 0xbff6ff : CYAN);
      this.line.position.set(player.pos.x + player.aimDir.x * 0.6, 0.03, player.pos.z + player.aimDir.z * 0.6);
      this.line.rotation.y = Math.atan2(player.aimDir.x, player.aimDir.z); this.line.scale.set(1, 1, Math.max(0.1, d - 1.1));
    }
    const occ = !!(player?.alive && cameraRig?.playerOccluded);
    this.occRing.visible = occ; this.chevron.visible = occ; this.ghost.visible = occ; // x-ray silhouette of the hunter through the occluder
    if (occ) {
      this.occRing.position.set(player.pos.x, 0.05, player.pos.z); this.ghost.position.set(player.pos.x, 0, player.pos.z); this.mats[5].opacity = 0.5 + Math.sin(this._t * 5) * 0.08;
      this.chevron.position.set(player.pos.x, 2.3 + Math.sin(this._t * 6) * 0.06, player.pos.z); this.chevron.rotation.y = this._t * 2;
    }
  }
  dispose() { this.group.parent?.remove(this.group); this.geos.forEach((g) => g.dispose()); this.mats.forEach((m) => m.dispose()); }
}
