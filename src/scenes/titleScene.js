// TITLE (owner H). 3D backdrop: the Warden on a broken ledge above the void, a dying ember-planet on the horizon,
// drifting embers, slow orbiting camera. Uses B's hunter + D's theme materials/particles when present, with a
// stylish procedural fallback. Menu UI is the `titleMenu` screen (src/ui/screens/titleMenu.js).
import * as THREE from 'three';

const ART = import.meta.glob(['../art/env/themes.js', '../art/env/atmosphere.js', '../art/env/kit.js', '../art/env/geo.js', '../art/materials/index.js', '../art/characters/hunter.js']);
const load = async (p) => { const f = ART[p]; if (!f) return null; try { return await f(); } catch (e) { console.warn('[title] optional module failed', p, e); return null; } };
const RNGM = import.meta.glob('../core/rng.js', { eager: true });

export class TitleScene {
  constructor(ctx) {
    this.ctx = ctx; this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.1, 600);
    this.t = 0; this.disposables = []; this.rig = null; this._look = new THREE.Vector3();
  }
  async enter(params = {}) {
    const s = this.scene; const ctx = this.ctx;
    const [themes, atmo, kit, mats, hunter] = await Promise.all([load('../art/env/themes.js'), load('../art/env/atmosphere.js'), load('../art/env/kit.js'), load('../art/materials/index.js'), load('../art/characters/hunter.js')]);
    const RNG = RNGM['../core/rng.js'].RNG; const rng = new RNG('title');
    const theme = themes?.THEMES?.kharon || null;
    let M = null; try { M = theme && mats?.getThemeMaterials ? mats.getThemeMaterials(theme) : null; } catch { M = null; }
    this.mats = mats;
    s.background = new THREE.Color(0x040406); s.fog = new THREE.FogExp2(0x0a0706, 0.012);
    s.userData.grade = { uVignette: 0.55, uSaturation: 1.08 }; s.userData.bloom = { strength: 0.75, radius: 0.55, threshold: 0.85 };
    this._sky(); this._planet(); this._stars(rng);
    // ---- lighting: cold key from above-left, hot rim from the planet behind
    s.add(new THREE.HemisphereLight(0x2a3446, 0x0c0604, 0.55));
    const key = new THREE.DirectionalLight(0xbcd0ff, 1.1); key.position.set(-6, 10, 8); key.castShadow = true; key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 40 }); key.shadow.bias = -0.0006; s.add(key);
    const rim = new THREE.DirectionalLight(0xff7a2a, 3.2); rim.position.set(2, 5, -12); s.add(rim);
    const glow = new THREE.PointLight(0xff6a1a, 30, 14, 1.6); glow.position.set(1.5, 0.3, -2.5); s.add(glow); this.glow = glow;
    // ---- ledge
    const stone = M?.wall || this._m(new THREE.MeshStandardMaterial({ color: 0x1c1d22, roughness: 0.9 }));
    const top = M?.floor || this._m(new THREE.MeshStandardMaterial({ color: 0x34353b, roughness: 0.82 }));
    const metal = M?.metal || this._m(new THREE.MeshStandardMaterial({ color: 0x6b5541, metalness: 0.85, roughness: 0.45 }));
    const glowM = M?.glow || this._m(new THREE.MeshStandardMaterial({ color: 0x220800, emissive: 0xff6a14, emissiveIntensity: 3 }));
    const add = (geo, mat, x, y, z, ry = 0, rx = 0, rz = 0) => { this.disposables.push(geo); const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = m.receiveShadow = true; s.add(m); return m; };
    add(new THREE.CylinderGeometry(3.4, 1.6, 9, 7, 1), stone, 0, -4.6, 0, 0.3); // cliff pillar
    add(new THREE.CylinderGeometry(3.55, 3.45, 0.32, 7), top, 0, -0.16, 0, 0.3);
    for (let i = 0; i < 7; i++) { const a = i * 0.9 + 0.4, r = 2.4 + rng.range(0, 1.2); add(new THREE.DodecahedronGeometry(rng.range(0.25, 0.6), 0), stone, Math.cos(a) * r, rng.range(-0.1, 0.15), Math.sin(a) * r + 0.6, rng.range(0, 3), rng.range(0, 3)); }
    // fallen pillar segment + bronze band, ember seams
    add(new THREE.CylinderGeometry(0.5, 0.55, 2.4, 8), stone, 2.6, 0.3, -1.6, -0.4, 0, Math.PI / 2 - 0.1);
    add(new THREE.TorusGeometry(0.55, 0.06, 6, 16), metal, 2.0, 0.36, -1.35, -0.4 + Math.PI / 2, 0, 0);
    add(new THREE.BoxGeometry(0.06, 0.02, 2.4), glowM, 0.8, 0.005, -1.2, 0.7).castShadow = false;
    add(new THREE.BoxGeometry(0.05, 0.02, 1.4), glowM, -0.6, 0.005, -2.0, -0.4).castShadow = false;
    // distant ruin silhouettes
    const ruin = this._m(new THREE.MeshStandardMaterial({ color: 0x0b0b0e, roughness: 1 }));
    for (let i = 0; i < 11; i++) { const x = -70 + i * 13 + rng.range(-4, 4), h = rng.range(14, 40), w = rng.range(1.2, 3); const sp = add(new THREE.CylinderGeometry(w * rng.range(0.25, 0.6), w, h, rng.int(4, 6), 1), ruin, x, h / 2 - 24, -80 - rng.range(0, 40), rng.range(0, 1), 0, rng.range(-0.06, 0.06)); sp.castShadow = false; }
    for (let i = 0; i < 4; i++) { const x = -40 + i * 24 + rng.range(-5, 5); const arch = add(new THREE.TorusGeometry(rng.range(5, 9), 0.9, 4, 12, Math.PI * rng.range(0.55, 1)), ruin, x, -14, -120 - rng.range(0, 20), 0, 0, rng.range(-0.2, 0.2)); arch.castShadow = false; }
    // ---- the Warden
    if (hunter?.createHunter) { try { this.rig = hunter.createHunter({}); } catch (e) { console.warn('[title] hunter failed', e); } }
    if (!this.rig) this.rig = fallbackWarden(this.disposables);
    this.rig.root.position.set(0.4, 0, -0.6); this.rig.root.rotation.y = Math.PI * 1.1; s.add(this.rig.root);
    this.rigState = { speed: 0, maxSpeed: 7, moveLocal: { x: 0, z: 0 }, turnRate: 0, grounded: true, action: null, hitReact: null, stagger: false, dead: false, deathT: 0, dash: null, aimLocal: { x: 0, z: 1 } };
    this.rig.root.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
    // ---- embers
    // NOTE: D's createParticles whites out the frame from this low camera (huge point sizes near the lens) → own embers.
    void atmo;
    if (!this.particles) this._embers(rng);
    this.camera.position.set(4, 2, 7);
    ctx.ui?.setMode?.('title');
    if (!params.noMenu) ctx.ui?.open?.('titleMenu');
  }
  _m(m) { this.disposables.push(m); return m; }
  _sky() {
    const g = new THREE.SphereGeometry(400, 32, 16); this.disposables.push(g);
    const m = this._m(new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 vP; void main(){ float h = vP.y; vec3 top = vec3(0.01,0.012,0.02); vec3 hor = vec3(0.10,0.035,0.02);
        float glow = pow(max(0., dot(normalize(vP), normalize(vec3(0.17,0.22,-1.)))), 5.);
        vec3 c = mix(hor, top, smoothstep(-0.05, 0.45, h)) + vec3(0.5,0.16,0.04)*glow*0.6; c *= smoothstep(-0.6, 0.0, h)*0.8+0.2; gl_FragColor = vec4(c,1.); }` }));
    this.scene.add(new THREE.Mesh(g, m));
  }
  _planet() {
    const g = new THREE.SphereGeometry(60, 64, 32); this.disposables.push(g);
    const m = this._m(new THREE.ShaderMaterial({ fog: false, uniforms: { uT: { value: 0 } },
      vertexShader: 'varying vec3 vN; varying vec3 vW; varying vec3 vL; void main(){ vN = normalize(normalMatrix*normal); vL = position; vec4 w = modelViewMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*w; }',
      fragmentShader: `uniform float uT; varying vec3 vN; varying vec3 vW; varying vec3 vL;
        float hs(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
        float n3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); float a=mix(mix(hs(i),hs(i+vec3(1,0,0)),f.x),mix(hs(i+vec3(0,1,0)),hs(i+vec3(1,1,0)),f.x),f.y); float b=mix(mix(hs(i+vec3(0,0,1)),hs(i+vec3(1,0,1)),f.x),mix(hs(i+vec3(0,1,1)),hs(i+vec3(1,1,1)),f.x),f.y); return mix(a,b,f.z); }
        void main(){ vec3 n = normalize(vN); vec3 v = normalize(-vW); vec3 L = normalize(vec3(0.9,0.5,0.35));
          float d = max(0., dot(n, L)); float fr = pow(1. - max(0., dot(n, v)), 3.);
          vec3 p = normalize(vL)*4.; float k = n3(p*2.+uT*0.01)*0.6 + n3(p*6.)*0.4; float cracks = smoothstep(0.035, 0.0, abs(k - 0.55)) * smoothstep(0.3, 0.9, n3(p*1.3));
          vec3 base = mix(vec3(0.03,0.02,0.02), vec3(0.22,0.08,0.03), k) * d;
          vec3 lava = vec3(1.4,0.38,0.06) * cracks * (0.3 + 0.7*(1.-d));
          vec3 atm = vec3(1.0,0.35,0.08) * fr * (0.4 + d*1.4);
          gl_FragColor = vec4(base + lava*0.6 + atm, 1.); }` }));
    const p = new THREE.Mesh(g, m); p.position.set(66, 56, -275); p.scale.setScalar(0.72); this.scene.add(p); this.planetMat = m;
  }
  _stars(rng) {
    const n = 900, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const u = rng.next() * 2 - 1, a = rng.next() * Math.PI * 2, r = 380, y = Math.abs(u) * 0.95 + 0.05; const q = Math.sqrt(1 - y * y); pos[i * 3] = Math.cos(a) * q * r; pos[i * 3 + 1] = y * r; pos[i * 3 + 2] = Math.sin(a) * q * r; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); this.disposables.push(g);
    const m = this._m(new THREE.PointsMaterial({ color: 0xbfd6ff, size: 1.3, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.7, depthWrite: false }));
    this.scene.add(new THREE.Points(g, m));
  }
  _embers(rng) {
    const n = 220, pos = new Float32Array(n * 3); this.emberSeed = new Float32Array(n);
    for (let i = 0; i < n; i++) { pos[i * 3] = rng.range(-10, 8); pos[i * 3 + 1] = rng.range(-4, 6); pos[i * 3 + 2] = rng.range(-12, 5); this.emberSeed[i] = rng.next(); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); this.disposables.push(g);
    const m = this._m(new THREE.PointsMaterial({ color: 0xff9a40, size: 0.07, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.emberPts = new THREE.Points(g, m); this.scene.add(this.emberPts);
  }
  fixedUpdate() {}
  update(dt) {
    dt = Math.max(0, dt); const fl = this.ctx.gfx?.flash; if (fl && fl.a > 1) fl.a = 0; // guard: engine can pass a negative first dt (inflates flash) — reported to lead
    const rm = this.ctx.settings.get('reducedMotion');
    this.t += dt * (rm ? 0.25 : 1);
    this.mats?.tickMaterials?.(dt);
    // slow orbiting camera: sweeping arc behind-right of the Warden, looking out toward the planet
    const a = 0.55 + Math.sin(this.t * 0.06) * 0.2, R = 6.6;
    this.camera.position.set(-Math.sin(a) * R + 0.4, 1.35 + Math.sin(this.t * 0.11) * 0.15, Math.cos(a) * R - 0.6);
    this._look.set(1.9 + Math.sin(this.t * 0.05) * 0.3, 2.7, -10);
    this.camera.lookAt(this._look);
    // sub-step the rig: cloth springs are unstable at the engine's clamped 0.1 s frames (first frames / slow devices)
    if (this.rig) { let left = Math.min(dt, 0.25); while (left > 1e-4) { const h = Math.min(left, 1 / 60); this.rig.update(h, this.rigState); left -= h; } }
    if (this.planetMat) { this.planetMat.uniforms.uT.value = this.t; }
    if (this.glow) this.glow.intensity = 26 + Math.sin(this.t * 3.1) * 3 + Math.sin(this.t * 7.3) * 2;
    if (this.emberPts) {
      const p = this.emberPts.geometry.attributes.position; const arr = p.array;
      for (let i = 0; i < this.emberSeed.length; i++) { const sd = this.emberSeed[i]; arr[i * 3 + 1] += dt * (0.3 + sd * 0.6); arr[i * 3] += Math.sin(this.t + sd * 40) * dt * 0.3; if (arr[i * 3 + 1] > 7) arr[i * 3 + 1] = -4; }
      p.needsUpdate = true;
    }
  }
  exit() {
    this.ctx.ui?.closeAll?.();
    this.rig?.dispose?.();
    for (const d of this.disposables) d.dispose?.();
    this.particles?.geometry?.dispose(); this.particles?.material?.dispose?.();
  }
}

/** Stylised hooded silhouette (fallback when B's hunter is unavailable). Implements update/dispose. */
export function fallbackWarden(disposables = []) {
  const root = new THREE.Group();
  const cloth = new THREE.MeshStandardMaterial({ color: 0x1b1c22, roughness: 0.85 }), sash = new THREE.MeshStandardMaterial({ color: 0x8a1424, roughness: 0.7 });
  const bronze = new THREE.MeshStandardMaterial({ color: 0x7a5f43, metalness: 0.85, roughness: 0.45 }), eye = new THREE.MeshStandardMaterial({ color: 0x001018, emissive: 0x3fe3ff, emissiveIntensity: 4 });
  disposables.push(cloth, sash, bronze, eye);
  const add = (g, m, x, y, z, rx = 0, ry = 0, rz = 0, p = root) => { disposables.push(g); const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.castShadow = true; p.add(o); return o; };
  add(new THREE.ConeGeometry(0.62, 1.45, 9, 1, true), cloth, 0, 0.78, 0);
  add(new THREE.CylinderGeometry(0.2, 0.28, 0.6, 8), cloth, 0, 1.3, 0);
  add(new THREE.CylinderGeometry(0.34, 0.2, 0.1, 10), sash, 0, 1.0, 0);
  add(new THREE.SphereGeometry(0.2, 12, 10), cloth, 0, 1.62, 0.01);
  add(new THREE.ConeGeometry(0.25, 0.42, 10), cloth, 0, 1.78, -0.05, -0.35);
  add(new THREE.BoxGeometry(0.14, 0.025, 0.02), eye, 0, 1.62, 0.18);
  add(new THREE.SphereGeometry(0.17, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), bronze, -0.25, 1.46, 0, 0, 0, 0.5);
  const blade = add(new THREE.BoxGeometry(0.05, 1.6, 0.12), bronze, 0.42, 0.9, 0.12, 0.1, 0, -0.15);
  return { root, sockets: {}, height: 1.8, radius: 0.4, clips: [], update(dt) { this._t = (this._t || 0) + dt; root.children[0].scale.set(1 + Math.sin(this._t * 1.3) * 0.015, 1, 1); blade.rotation.z = -0.15 + Math.sin(this._t * 0.8) * 0.01; }, setTint() {}, attach() {}, detach() {}, dispose() {} };
}
