// PLACEHOLDER (to be replaced by Combat/Encounter owner): verifies render pipeline.
import * as THREE from 'three';
export class LabScene {
  constructor(ctx) { this.ctx = ctx; this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.1, 200); }
  async enter() {
    const s = this.scene; s.background = new THREE.Color(0x06080b); s.fog = new THREE.FogExp2(0x06080b, 0.02);
    s.add(new THREE.HemisphereLight(0x5a7a90, 0x1a1008, 0.6));
    const sun = new THREE.DirectionalLight(0xffd6a8, 2.2); sun.position.set(10, 20, 6); sun.castShadow = true; s.add(sun);
    const g = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: 0x222428, roughness: 0.8 })); g.rotation.x = -Math.PI / 2; g.receiveShadow = true; s.add(g);
    this.box = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 1, 8, 16), new THREE.MeshStandardMaterial({ color: 0x8899aa, metalness: 0.4, roughness: 0.4 })); this.box.position.y = 0.9; this.box.castShadow = true; s.add(this.box);
    this.camera.position.set(0, 14, 10); this.camera.lookAt(0, 0, 0);
  }
  fixedUpdate(dt) { this.box.rotation.y += dt; }
}
