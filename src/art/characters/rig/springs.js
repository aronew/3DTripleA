// Spring-driven chain bones for cloth secondary motion (owner: B).
// Each chain = list of hanging bones (rest rotation identity). Every segment holds a 2-axis angle (pitch about X,
// roll about Z, in the parent frame) driven by a damped spring toward a target derived from the character's
// local velocity (drag), acceleration (inertia), yaw rate (centrifugal flare) and an idle wind sway.
// Mapping: desired tip displacement D=(dx,dz) for a downward-hanging bone -> rot (x = -dz, z = dx).

export class SpringChain {
  /**
   * @param {THREE.Bone[]} bones
   * @param {object} cfg {out:[x,z] outward dir, k, c, drag, inertia, flare, flareTurn, wind, min:[x,z], max:[x,z], curl}
   */
  constructor(bones, cfg = {}) {
    this.bones = bones; this.n = bones.length;
    this.cfg = Object.assign({ out: [0, -1], k: 90, c: 11, drag: 0.09, inertia: 0.05, flare: 0.04, flareTurn: 0.08, wind: 0.03, min: [-0.6, -0.9], max: [1.35, 0.9], curl: 0.35, phase: 0 }, cfg);
    this.ax = new Float32Array(this.n); this.az = new Float32Array(this.n); this.vx = new Float32Array(this.n); this.vz = new Float32Array(this.n);
    this.biasX = 0; this.biasZ = 0; // parent tilt compensation (rad), set per frame so cloth keeps hanging down
    this.minX = new Float32Array(this.n).fill(-10); this.maxX = new Float32Array(this.n).fill(10); // external per-frame constraints
  }
  reset() { this.ax.fill(0); this.az.fill(0); this.vx.fill(0); this.vz.fill(0); }
  /** inp: {vx, vz, axl, azl, yawRate, time, extraX, extraZ} in root-local frame (m/s, m/s^2, rad/s). */
  update(dt, inp) {
    const c = this.cfg, n = this.n; const [ox, oz] = c.out;
    const spd = Math.hypot(inp.vx, inp.vz);
    const fl = c.flare + c.flareTurn * Math.min(Math.abs(inp.yawRate), 8) + 0.012 * spd;
    let dx = -inp.vx * c.drag + ox * fl, dz = -inp.vz * c.drag + oz * fl;
    dx += Math.sin(inp.time * 1.7 + c.phase) * c.wind; dz += Math.sin(inp.time * 1.3 + c.phase * 1.7) * c.wind * 0.6;
    dx += inp.extraX || 0; dz += inp.extraZ || 0;
    const tX = -dz + this.biasX, tZ = dx + this.biasZ;
    const fX = inp.azl * c.inertia, fZ = -inp.axl * c.inertia; // accelerate forward => cloak swings back (+x)
    const steps = dt > 1 / 50 ? 2 : 1; const h = dt / steps;
    for (let s = 0; s < steps; s++) for (let i = 0; i < n; i++) {
      const share = (1 + c.curl * i) / (n * (1 + c.curl * (n - 1) / 2));
      const k = c.k * (1 - 0.18 * i), damp = c.c * (1 - 0.1 * i);
      const ttx = Math.min(c.max[0] + Math.max(0, this.biasX), Math.max(c.min[0] + Math.min(0, this.biasX), tX)) * share, ttz = Math.min(c.max[1], Math.max(c.min[1], tZ)) * share;
      this.vx[i] += (k * (ttx - this.ax[i]) - damp * this.vx[i] + fX * (1 + i * 0.5)) * h;
      this.vz[i] += (k * (ttz - this.az[i]) - damp * this.vz[i] + fZ * (1 + i * 0.5)) * h;
      this.ax[i] += this.vx[i] * h; this.az[i] += this.vz[i] * h;
    }
    for (let i = 0; i < n; i++) {
      if (this.ax[i] < this.minX[i]) { this.ax[i] = this.minX[i]; if (this.vx[i] < 0) this.vx[i] = 0; }
      if (this.ax[i] > this.maxX[i]) { this.ax[i] = this.maxX[i]; if (this.vx[i] > 0) this.vx[i] = 0; }
      this.bones[i].rotation.set(this.ax[i], 0, this.az[i]);
    }
    this.minX.fill(-10); this.maxX.fill(10);
  }
}
