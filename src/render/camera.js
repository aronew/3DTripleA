// CameraRig — elevated 3/4 combat camera. Owner: A.
// • critically-damped follow (per-axis spring, ω configurable) with look-ahead toward aim/move direction
// • restrained trauma shake (trauma², smooth noise) scaled by settings.screenShake; directional kicks
// • boss framing: keeps player + a target in frame by shifting focus and pulling back
// • occluder fading: meshes flagged userData.occluder=true between camera and player/enemies fade out
// Uses REAL time (keeps moving during hit-stop) so impacts read as a freeze of the world, not of the camera.
import * as THREE from 'three';

const DEG = Math.PI / 180;

/** Critically damped spring step (value, velocity) toward target. Returns new value; writes velocity to state. */
function springStep(x, v, target, omega, dt, st, key) {
  const f = 1 + 2 * dt * omega, oo = omega * omega, hoo = dt * oo, hhoo = dt * hoo;
  const detInv = 1 / (f + hhoo);
  const nx = (f * x + dt * v + hhoo * target) * detInv;
  st[key] = (v + hoo * (target - x)) * detInv;
  return nx;
}
// cheap smooth 1D noise
function noise1(t) { return Math.sin(t * 1.0) * 0.5 + Math.sin(t * 2.31 + 1.7) * 0.3 + Math.sin(t * 4.13 + 4.2) * 0.2; }

export class CameraRig {
  /** @param {{settings?:any, events?:any, fov?:number, pitch?:number, distance?:number, yaw?:number}} o */
  constructor(o = {}) {
    this.settings = o.settings || null;
    this.fov = o.fov ?? 36; this.pitch = (o.pitch ?? 55) * DEG; this.distance = o.distance ?? 20; this.yaw = o.yaw ?? 0;
    this.camera = new THREE.PerspectiveCamera(this.fov, 16 / 9, 0.5, 160);
    this.focus = new THREE.Vector3(); this.goal = new THREE.Vector3(); this._vel = { x: 0, y: 0, z: 0, d: 0 };
    this.curDistance = this.distance; this.omega = o.omega ?? 7.5; // ~0.25 s settle
    this.lookAhead = o.lookAhead ?? 1.6; this.target = null; this.frameTarget = null; this.bounds = null;
    this.trauma = 0; this.traumaDecay = 1.6; this.maxShakeOffset = 0.35; this.maxShakeRoll = 1.2 * DEG; this._t = 0;
    this.kick = new THREE.Vector3(); this.kickVel = new THREE.Vector3();
    this.occluders = []; this._ray = new THREE.Ray(); this._box = new THREE.Box3(); this._tmp = new THREE.Vector3(); this._tmp2 = new THREE.Vector3();
    this._raycaster = new THREE.Raycaster(); this._ndc = new THREE.Vector2(); this._plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this._lookAt = new THREE.Vector3(); this._hitTmp = new THREE.Vector3(); this.playerOccluded = false; this.playerOccluder = null; this.focusTargets = [];
    this.events = o.events || null; this._unsub = [];
    if (this.events) {
      this._unsub.push(this.events.on('camera:shake', (p) => this.addTrauma(p?.strength ?? 0.3)));
      this._unsub.push(this.events.on('camera:kick', (p) => p?.dir && this.addKick(p.dir.x, p.dir.z, p.strength ?? 0.2)));
    }
  }
  /** Follow target: any object with pos:{x,z} and optional aimDir / vel. */
  follow(target, snap = true) { this.target = target; if (snap && target) { this._goal(target); this.focus.copy(this.goal); this._vel.x = this._vel.y = this._vel.z = 0; this._apply(0); } }
  /** Boss framing: keep `target` in frame together with the player (null to disable). */
  setFraming(target) { this.frameTarget = target || null; }
  /** Clamp focus to an XZ rectangle {minX,maxX,minZ,maxZ} (optional). */
  setBounds(b) { this.bounds = b; }
  addTrauma(a) { const s = this.settings?.get?.('screenShake') ?? 1; const rm = this.settings?.get?.('reducedMotion') ? 0.4 : 1; this.trauma = Math.min(1, this.trauma + a * s * rm); }
  /** Directional positional kick (m) in world XZ, springs back. */
  addKick(dx, dz, strength) {
    const s = (this.settings?.get?.('screenShake') ?? 1) * (this.settings?.get?.('reducedMotion') ? 0.4 : 1);
    this.kickVel.x += dx * strength * 9 * s; this.kickVel.z += dz * strength * 9 * s;
  }
  /** Meshes/objects with userData.occluder=true (or any objects) that may fade when blocking characters. */
  setOccluders(list) {
    this.restoreOccluders();
    this.occluders = [];
    for (const o of list || []) {
      o.updateWorldMatrix?.(true, true);
      const box = new THREE.Box3().setFromObject(o).expandByScalar(0.25);
      const mats = [];
      o.traverse((m) => { if (m.isMesh && m.material) for (const mat of (Array.isArray(m.material) ? m.material : [m.material])) mats.push({ mesh: m, mat }); });
      this.occluders.push({ obj: o, box, mats, alpha: 1, want: 1, cloned: false });
    }
  }
  restoreOccluders() {
    for (const oc of this.occluders) if (oc.cloned) {
      this._restore(oc); oc.alpha = 1;
    }
  }
  /** Mouse NDC → point on ground plane y=0 (returns `out` or null). */
  screenToGround(ndcX, ndcY, out = new THREE.Vector3()) {
    this._ndc.set(ndcX, ndcY); this._raycaster.setFromCamera(this._ndc, this.camera);
    return this._raycaster.ray.intersectPlane(this._plane, out);
  }
  _goal(t) {
    const g = this.goal; g.set(t.pos.x, 0, t.pos.z);
    // look-ahead toward aim (if explicitly aiming) blended with movement
    const ad = t.aimDir, v = t.moveVel || t.vel;
    let lx = 0, lz = 0;
    const explicitAim = ad && (t.aimSource === 'mouse' || t.aimSource === 'stick' || t.aimSource === 'virtual');
    // G2-M: ~2 m toward aim for melee (so telegraphs ahead of the hunter are on screen); guns add their own lead below
    if (explicitAim) { lx += ad.x * 1.25; lz += ad.z * 1.25; }
    else if (t.facing !== undefined) { lx += Math.sin(t.facing) * 0.5; lz += Math.cos(t.facing) * 0.5; }
    if (v) { const sp = Math.hypot(v.x, v.z); if (sp > 0.1) { const k = Math.min(1, sp / 7) * 0.7; lx += (v.x / sp) * k; lz += (v.z / sp) * k; } }
    g.x += lx * this.lookAhead; g.z += lz * this.lookAhead;
    // guns: lead the frame 3–4 m toward the aim so targets at range stay on screen (z weighted less: screen is wider than tall)
    const lead = explicitAim ? (t.cameraAimLead || 0) : 0;
    if (lead > 0) { const ad2 = Math.min(1, (t.aimDist ?? lead) / 6); g.x += ad.x * lead * ad2; g.z += ad.z * lead * 0.7 * ad2; }
    let dist = this.distance;
    const ft = this.frameTarget;
    if (ft && ft.alive !== false) {
      // V1-07: frame wide. Tall bosses project "up" the screen (−Z) by ~height/tan(pitch), so frame their upper body too;
      // shift part-way toward the boss and pull back generously so the arena around both stays readable.
      const hz = (ft.height || 2) * 0.25 / Math.tan(this.pitch);
      const dx = ft.pos.x - t.pos.x, dz = ft.pos.z - hz - t.pos.z, sep = Math.hypot(dx, dz);
      // the warden has priority: shift at most ~3.2 m toward the boss (keeps the player inside NDC ±0.75)
      const w = Math.min(0.3, sep / 40 + 0.1), sh = Math.min(4.0, sep * w) / Math.max(sep, 1e-3);
      g.x = t.pos.x + (g.x - t.pos.x) * 0.3 + dx * sh; g.z = t.pos.z + (g.z - t.pos.z) * 0.3 + dz * sh;
      // G2-I: pull back at most 1.25× base so the warden stays readable; height-aware focus shift keeps the boss framed
      dist = this.distance * 1.05 + Math.max(0, sep - 4) * 0.35; dist = Math.min(dist, this.distance * 1.25);
    }
    if (this.bounds) { const b = this.bounds; g.x = Math.max(b.minX, Math.min(b.maxX, g.x)); g.z = Math.max(b.minZ, Math.min(b.maxZ, g.z)); }
    this._goalDist = dist;
    return g;
  }
  /** Per rendered frame (real dt). `chars` = list of entities to keep un-occluded (player first). */
  update(realDt, chars = null) {
    const dt = Math.min(0.05, realDt); this._t += dt;
    if (this.target) {
      this._goal(this.target);
      const st = this._vel;
      this.focus.x = springStep(this.focus.x, st.x, this.goal.x, this.omega, dt, st, 'x');
      this.focus.z = springStep(this.focus.z, st.z, this.goal.z, this.omega, dt, st, 'z');
      this.curDistance = springStep(this.curDistance, st.d, this._goalDist ?? this.distance, this.omega * 0.5, dt, st, 'd');
    }
    // kick spring (critically damped, ω=22)
    const kw = 22;
    // implicit integration → unconditionally stable even at large frame times
    this.kick.x = springStep(this.kick.x, this.kickVel.x, 0, kw, dt, this.kickVel, 'x');
    this.kick.z = springStep(this.kick.z, this.kickVel.z, 0, kw, dt, this.kickVel, 'z');
    const km = Math.hypot(this.kick.x, this.kick.z); if (km > 0.6) { this.kick.x *= 0.6 / km; this.kick.z *= 0.6 / km; }
    if (!Number.isFinite(this.focus.x + this.focus.z + this.kick.x + this.kick.z + this.curDistance)) { this.kick.set(0, 0, 0); this.kickVel.set(0, 0, 0); if (this.target) { this._goal(this.target); this.focus.copy(this.goal); } this.curDistance = this.distance; this._vel.x = this._vel.z = this._vel.d = 0; }
    this.trauma = Math.max(0, this.trauma - this.traumaDecay * dt);
    this._apply(dt);
    if (chars && this.occluders.length) this._updateOccluders(dt, chars);
    if (chars) this._checkCharOcclusion(chars);
  }
  /** Is the player (chars[0]) hidden behind another character (boss, brute)? Sets this.playerOccluded. */
  _checkCharOcclusion(chars) {
    // N1: screen-space test — project each large character's bounding cylinder to NDC and check whether the
    // hunter's feet/chest/head land inside it while that character is nearer the camera.
    const p = this.target || chars[0]; this.playerOccluder = null;
    if (p && p.alive !== false && p.pos) {
      const cam = this.camera, cp = cam.position, v = this._occV || (this._occV = new THREE.Vector3());
      const pts = this._occP || (this._occP = [0.3, 1.0, 1.7].map(() => new THREE.Vector2()));
      [0.3, 1.0, 1.7].forEach((y, k) => { v.set(p.pos.x, y, p.pos.z).project(cam); pts[k].set(v.x, v.y); });
      const pd = Math.hypot(p.pos.x - cp.x, p.pos.z - cp.z);
      for (const e of chars) {
        if (!e || e === p || e.alive === false || !e.pos) continue;
        const h = e.height || 2, r = (e.radius || 0.5) * (e.kind === 'boss' ? 1.6 : 1.15);
        if (h < 2.2 && e.kind !== 'boss') continue; // only large silhouettes can hide the hunter
        if (Math.hypot(e.pos.x - cp.x, e.pos.z - cp.z) >= pd) continue; // must be in front of the hunter
        let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
        for (let c = 0; c < 8; c++) {
          v.set(e.pos.x + (c & 1 ? r : -r), c & 4 ? h : 0, e.pos.z + (c & 2 ? r : -r)).project(cam);
          x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
        }
        const sx = (x1 - x0) * 0.12, sy = (y1 - y0) * 0.08; // shrink: cylinder corners overestimate the silhouette
        let hidden = 0; for (const q of pts) if (q.x > x0 + sx && q.x < x1 - sx && q.y > y0 + sy && q.y < y1 - sy) hidden++;
        if (hidden >= 2) { this.playerOccluder = e; break; }
      }
    }
    const occ = !!this.playerOccluder;
    if (occ !== this.playerOccluded) { this.playerOccluded = occ; this.events?.emit('player:occluded', { occluded: occ, by: this.playerOccluder }); }
  }
  _apply() {
    const c = this.camera, d = this.curDistance, p = this.pitch, y = this.yaw;
    const h = Math.sin(p) * d, back = Math.cos(p) * d;
    const fx = this.focus.x + this.kick.x, fz = this.focus.z + this.kick.z;
    c.position.set(fx + Math.sin(y) * back, h, fz + Math.cos(y) * back);
    this._lookAt.set(fx, 0.9, fz);
    const sh = this.trauma * this.trauma;
    if (sh > 1e-4) {
      const t = this._t * 28, m = this.maxShakeOffset * sh;
      c.position.x += noise1(t) * m; c.position.y += noise1(t + 31.7) * m * 0.6; c.position.z += noise1(t + 77.1) * m * 0.5;
    }
    c.lookAt(this._lookAt);
    if (sh > 1e-4) c.rotateZ(noise1(this._t * 24 + 13.3) * this.maxShakeRoll * sh);
    if (Math.abs(c.fov - this.fov) > 1e-3) { c.fov = this.fov; c.updateProjectionMatrix(); }
  }
  _updateOccluders(dt, chars) {
    const cam = this.camera.position;
    for (const oc of this.occluders) oc.want = 1;
    for (let i = 0; i < chars.length && i < 12; i++) {
      const e = chars[i]; if (!e || e.alive === false) continue;
      // sample feet / chest / head (+ a little width) so partially covered characters also clear the view
      for (let k = 0; k < 4; k++) {
        const side = k === 3 ? 0.45 : 0, y = k === 0 ? 0.3 : k === 1 ? 1.0 : 1.8;
        const tgt = this._tmp.set(e.pos.x + side, y, e.pos.z);
        const dir = this._tmp2.subVectors(tgt, cam); const len = dir.length(); dir.divideScalar(len);
        this._ray.set(cam, dir);
        for (const oc of this.occluders) {
          if (oc.want < 1 && i > 0) continue;
          const hitP = this._ray.intersectBox(oc.box, this._hitTmp);
          if (hitP && hitP.distanceTo(cam) < len - 0.5) oc.want = i === 0 ? 0.22 : Math.min(oc.want, 0.4);
        }
      }
    }
    const k = Math.min(1, dt * 10);
    for (const oc of this.occluders) {
      const prev = oc.alpha; oc.alpha += (oc.want - oc.alpha) * k; if (Math.abs(oc.alpha - oc.want) < 0.01) oc.alpha = oc.want;
      if (oc.alpha < 0.999 && !oc.cloned) this._cloneMats(oc);
      if (oc.cloned) {
        for (const e of oc.mats) { if (e.hide) { e.mesh.visible = oc.alpha > 0.6; continue; } e.mat.opacity = oc.alpha * (e.baseOpacity ?? 1); e.mat.depthWrite = oc.alpha > 0.95; }
        if (oc.alpha >= 0.999 && prev < 0.999) this._restore(oc);
      }
    }
  }
  _cloneMats(oc) {
    // clone per occluder so shared environment materials are never mutated
    for (const e of oc.mats) {
      // additive / custom-shader parts (flames, glows) can't be faded by opacity → hidden while strongly faded
      if (e.mat.blending === THREE.AdditiveBlending || e.mat.isShaderMaterial) { e.hide = true; continue; }
      // Material.copy JSON-clones userData (env materials keep textures there) → share it by reference instead
      const ud = e.mat.userData; e.mat.userData = {}; const m = e.mat.clone(); e.mat.userData = ud; m.userData = ud;
      if (e.mat.onBeforeCompile) { m.onBeforeCompile = e.mat.onBeforeCompile; m.customProgramCacheKey = e.mat.customProgramCacheKey; }
      m.transparent = true; e.baseOpacity = e.mat.opacity ?? 1;
      e.orig = e.mat; if (e.mesh.userData._occOrig === undefined) e.mesh.userData._occOrig = e.mesh.material;
      if (Array.isArray(e.mesh.material)) { const arr = e.mesh.material.slice(); arr[arr.indexOf(e.mat)] = m; e.mesh.material = arr; } else e.mesh.material = m;
      e.mat = m;
    }
    oc.cloned = true;
  }
  _restore(oc) {
    for (const e of oc.mats) if (e.hide) e.mesh.visible = true;
    for (const e of oc.mats) if (e.orig) {
      if (e.mesh.userData._occOrig !== undefined) { e.mesh.material = e.mesh.userData._occOrig; delete e.mesh.userData._occOrig; }
      e.mat.dispose(); e.mat = e.orig; e.orig = null;
    }
    oc.cloned = false;
  }
  dispose() { this.restoreOccluders(); this._unsub.forEach((f) => f()); this._unsub.length = 0; }
}
