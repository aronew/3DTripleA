// Fallback CharacterRig (used only when src/art/characters is unavailable). Implements the CharacterRig contract
// with simple primitives so combat can be developed/tested independently of the final hunter model.
// Swings are driven by gameplay-normalized action time + the attack's swing arc (state.action.swing).
import * as THREE from 'three';

const ease = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

export function createFallbackRig(o = {}) {
  const color = o.color ?? 0x4a5260, accent = o.accent ?? 0xd2243a, eye = o.eye ?? 0x3fe3ff;
  const root = new THREE.Group(); root.name = o.name || 'fallbackRig';
  const body = new THREE.Group(); root.add(body);
  const mats = [];
  const M = (c, extra = {}) => { const m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, metalness: 0.1, ...extra }); mats.push(m); return m; };
  const cloakM = M(color), sashM = M(accent), skinM = M(0x1b1d22), bronzeM = M(0x7a5f43, { metalness: 0.8, roughness: 0.45 });
  const eyeM = new THREE.MeshStandardMaterial({ color: eye, emissive: eye, emissiveIntensity: 3 });
  const geos = [];
  const mesh = (g, m) => { geos.push(g); const x = new THREE.Mesh(g, m); x.castShadow = true; x.receiveShadow = true; return x; };
  const cloak = mesh(new THREE.CylinderGeometry(0.22, 0.48, 1.15, 10, 1, true), cloakM); cloak.position.y = 0.62; body.add(cloak);
  const torso = mesh(new THREE.CapsuleGeometry(0.24, 0.45, 4, 10), cloakM); torso.position.y = 1.15; body.add(torso);
  const sash = mesh(new THREE.TorusGeometry(0.26, 0.045, 6, 16), sashM); sash.rotation.x = Math.PI / 2; sash.position.y = 0.98; body.add(sash);
  const pauldron = mesh(new THREE.SphereGeometry(0.17, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), bronzeM); pauldron.position.set(0.3, 1.42, 0); body.add(pauldron);
  const head = new THREE.Group(); head.position.y = 1.58; body.add(head);
  const hood = mesh(new THREE.ConeGeometry(0.22, 0.42, 10), cloakM); hood.position.y = 0.06; head.add(hood);
  const face = mesh(new THREE.SphereGeometry(0.15, 10, 8), skinM); face.position.set(0, -0.02, 0.05); head.add(face);
  const eyes = mesh(new THREE.BoxGeometry(0.16, 0.025, 0.02), eyeM); eyes.position.set(0, 0, 0.19); head.add(eyes); mats.push(eyeM);
  // arms: right arm pivot is the weapon swing pivot at the shoulder
  const swing = new THREE.Group(); swing.position.set(0.18, 1.3, 0); body.add(swing);
  const armR = mesh(new THREE.CapsuleGeometry(0.07, 0.4, 3, 6), cloakM); armR.rotation.z = Math.PI / 2; armR.position.set(0.25, 0, 0.05); swing.add(armR);
  const hand_r = new THREE.Object3D(); hand_r.position.set(0.48, -0.05, 0.12); hand_r.rotation.set(0, 0, -Math.PI / 2); swing.add(hand_r);
  const hand_l = new THREE.Object3D(); hand_l.position.set(-0.32, 1.15, 0.2); body.add(hand_l);
  const back = new THREE.Object3D(); back.position.set(0, 1.25, -0.28); back.rotation.set(0.3, 0, 0.6); body.add(back);
  const chest = new THREE.Object3D(); chest.position.set(0, 1.25, 0.2); body.add(chest);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0.3, 1.25, 0.6); body.add(muzzle);
  const sockets = { hand_r, hand_l, back, head, chest, muzzle };
  let tintA = 0; const tint = new THREE.Color(); let deathT = 0; let bob = 0; let lean = 0, leanSide = 0;
  const rig = {
    root, sockets, height: 1.8, radius: 0.4, isFallback: true,
    clips: ['idle', 'run', 'dash', 'light1', 'light2', 'light3', 'heavy', 'special', 'ranged', 'hit', 'stagger', 'death', 'heal'],
    attach(obj, s = 'hand_r') { (sockets[s] || root).add(obj); },
    detach(obj) { obj.parent?.remove(obj); },
    setTint(color, amount) {
      tint.set(color); tintA = amount;
      for (const m of mats) if (m !== eyeM) { m.emissive.copy(tint); m.emissiveIntensity = amount * 1.6; }
    },
    update(dt, st = {}) {
      const sp = st.speed || 0, maxS = st.maxSpeed || 7;
      bob += dt * (6 + sp * 1.4);
      const run = Math.min(1, sp / maxS);
      body.position.y = Math.abs(Math.sin(bob)) * 0.06 * run;
      const ml = st.moveLocal || { x: 0, z: 0 };
      lean = lerp(lean, ml.z * 0.18 * run, Math.min(1, dt * 10)); leanSide = lerp(leanSide, -ml.x * 0.12 * run, Math.min(1, dt * 10));
      body.rotation.set(lean, 0, leanSide);
      // weapon arm: `yaw` = arm direction relative to facing (same convention as hitbox sector angles)
      const REST = 1.0; let yaw = REST, pitch = 0.25;
      const a = st.action;
      if (a) {
        const sw = a.swing || { from: -1.2, to: 1.2 };
        const pb = a.bounds || [0.25, 0.5];
        if (a.name === 'ranged') { yaw = 0.15; pitch = 0; }
        else if (a.name === 'heal') { yaw = 0.4; pitch = 0.9; }
        else if (sw.overhead || sw.slam) {
          let raise;
          if (a.t < pb[0]) raise = ease(a.t / pb[0]); else if (a.t < pb[1]) raise = 1 - 1.5 * ease((a.t - pb[0]) / (pb[1] - pb[0])); else raise = -0.5 + 0.5 * ease((a.t - pb[1]) / (1 - pb[1]));
          yaw = 0.05; pitch = raise * 1.3 - 0.1; body.rotation.x += Math.max(0, -raise) * 0.4;
        } else {
          const from = sw.from, to = sw.to, back = from + Math.sign(from - to || 1) * 0.4;
          if (a.t < pb[0]) yaw = lerp(REST, back, ease(a.t / pb[0]));
          else if (a.t < pb[1]) yaw = lerp(back, to, ease((a.t - pb[0]) / (pb[1] - pb[0])));
          else yaw = lerp(to, REST, ease((a.t - pb[1]) / (1 - pb[1])));
          pitch = 0.05; body.rotation.y = (yaw - REST) * 0.12;
        }
      }
      if (st.dash) { body.rotation.x = 0.45; body.scale.set(1.05, 0.92, 1.05); } else body.scale.set(1, 1, 1);
      swing.rotation.set(0, yaw - Math.PI / 2, pitch, 'YXZ');
      if (st.hitReact) { const h = st.hitReact, k = Math.sin(Math.min(1, h.t) * Math.PI) * h.strength * 0.35; body.rotation.x -= h.dirLocal.z * k; body.rotation.z += h.dirLocal.x * k; }
      if (st.stagger) body.rotation.z += Math.sin(bob * 3) * 0.08;
      if (st.dead) { deathT = Math.min(1, deathT + dt * 1.6); body.rotation.x = -ease(deathT) * 1.45; body.position.y = 0.1 * deathT; } else deathT = 0;
    },
    dispose() { for (const g of geos) g.dispose(); for (const m of mats) m.dispose(); },
  };
  return rig;
}
