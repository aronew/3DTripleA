// Fallback gameplay camera (used until/unless A's src/render/camera.js is available): elevated 3/4 view, pitch ~55°,
// distance ~20 m, FOV 38, critically-damped follow, screen-shake, screenToGround() for mouse aim.
import * as THREE from 'three';

export class FollowCamera {
  constructor(camera, { pitch = 55, distance = 20, fov = 38, events = null } = {}) {
    this.camera = camera; this.yaw = 0; this.pitch = THREE.MathUtils.degToRad(pitch); this.distance = distance;
    camera.fov = fov; camera.near = 0.5; camera.far = 140; camera.updateProjectionMatrix();
    this.focus = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.shake = 0; this.shakeT = 0; this._t = 0;
    this._ray = new THREE.Raycaster(); this._plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0); this._v2 = new THREE.Vector2();
    this._off = events ? events.on('camera:shake', (p) => { this.shake = Math.max(this.shake, p?.strength ?? 0.3); this.shakeT = Math.max(this.shakeT, p?.duration ?? 0.2); }) : null;
  }
  snap(x, z) { this.focus.set(x, 0, z); this.vel.set(0, 0, 0); this._apply(); }
  update(dt, x, z) {
    this._t += dt; const k = 9; // spring stiffness
    const dx = x - this.focus.x, dz = z - this.focus.z;
    this.vel.x += (dx * k * k - 2 * k * this.vel.x) * dt; this.vel.z += (dz * k * k - 2 * k * this.vel.z) * dt;
    this.focus.x += this.vel.x * dt; this.focus.z += this.vel.z * dt;
    if (this.shakeT > 0) { this.shakeT -= dt; if (this.shakeT <= 0) this.shake = 0; }
    this._apply();
  }
  _apply() {
    const c = this.camera, h = Math.sin(this.pitch) * this.distance, b = Math.cos(this.pitch) * this.distance;
    const s = this.shake * (this.shakeT > 0 ? 1 : 0);
    const jx = s ? Math.sin(this._t * 71) * s * 0.3 : 0, jz = s ? Math.cos(this._t * 63) * s * 0.3 : 0;
    c.position.set(this.focus.x + Math.sin(this.yaw) * b + jx, h, this.focus.z + Math.cos(this.yaw) * b + jz);
    c.lookAt(this.focus.x + jx, 0.8, this.focus.z + jz);
  }
  screenToGround(ndcX, ndcY, out = new THREE.Vector3()) {
    this._v2.set(ndcX, ndcY); this.camera.updateMatrixWorld(); this._ray.setFromCamera(this._v2, this.camera);
    return this._ray.ray.intersectPlane(this._plane, out);
  }
  dispose() { this._off?.(); }
}
