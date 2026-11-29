// Hub NPC figures (owner H) — stylised procedural crew of The Last Ember, used until B ships NPC rigs.
// Each returns { root, head, update(dt, lookAt|null), dispose() }. Idle motion: breathing, sway, head tracking.
import * as THREE from 'three';

function kitOf() {
  const geos = [], mats = [];
  const mat = (o) => { const m = new THREE.MeshStandardMaterial(o); mats.push(m); return m; };
  const add = (parent, g, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = null) => { geos.push(g); const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); if (s) o.scale.set(...s); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o; };
  return { geos, mats, mat, add, dispose() { geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); } };
}
const _v = new THREE.Vector3();
function makeUpdate(o, { breathe = 0.015, sway = 0.02, bob = 0, headY = 0, seed = 0 } = {}) {
  let t = seed, yaw = 0;
  return (dt, look) => {
    t += dt;
    o.body.scale.y = 1 + Math.sin(t * 1.6) * breathe;
    o.body.rotation.z = Math.sin(t * 0.7) * sway;
    if (bob) o.root.children[0].position.y = Math.sin(t * 1.9) * bob;
    let want = Math.sin(t * 0.35) * 0.35;
    if (look) { o.root.getWorldPosition(_v); const a = Math.atan2(look.x - _v.x, look.z - _v.z) - o.root.rotation.y; want = Math.atan2(Math.sin(a), Math.cos(a)); want = Math.max(-1.1, Math.min(1.1, want)); }
    yaw += (want - yaw) * Math.min(1, dt * 3); o.head.rotation.y = yaw; if (headY) o.head.position.y = headY + Math.sin(t * 1.6) * 0.01;
  };
}

/** Ysolde — forge-mistress: broad, leather apron, hood, glowing forge goggles, hammer at hip. */
export function createYsolde() {
  const K = kitOf(); const root = new THREE.Group(); const pivot = new THREE.Group(); root.add(pivot); const body = new THREE.Group(); pivot.add(body);
  const cloth = K.mat({ color: 0x3a2a22, roughness: 0.85 }), apron = K.mat({ color: 0x5a3a24, roughness: 0.7 }), iron = K.mat({ color: 0x3c3f44, metalness: 0.85, roughness: 0.45 });
  const bronze = K.mat({ color: 0x8a6a46, metalness: 0.9, roughness: 0.38 }), goggle = K.mat({ color: 0x201000, emissive: 0xff7a1a, emissiveIntensity: 3.5 }), skin = K.mat({ color: 0x6e4a38, roughness: 0.7 });
  K.add(body, new THREE.CylinderGeometry(0.34, 0.5, 1.05, 10), cloth, 0, 0.55, 0);
  K.add(body, new THREE.BoxGeometry(0.62, 0.95, 0.08), apron, 0, 0.62, 0.3, 0.06);
  K.add(body, new THREE.CylinderGeometry(0.46, 0.36, 0.5, 10), cloth, 0, 1.28, 0);
  K.add(body, new THREE.SphereGeometry(0.2, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), bronze, -0.42, 1.44, 0, 0, 0, 0.5, [1.3, 1, 1.2]);
  K.add(body, new THREE.SphereGeometry(0.2, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), bronze, 0.42, 1.44, 0, 0, 0, -0.5, [1.3, 1, 1.2]);
  for (const s of [-1, 1]) { K.add(body, new THREE.CapsuleGeometry(0.11, 0.5, 4, 8), skin, s * 0.5, 1.05, 0.05, 0.1, 0, s * 0.15); K.add(body, new THREE.CylinderGeometry(0.13, 0.13, 0.18, 8), iron, s * 0.54, 0.85, 0.07); }
  K.add(body, new THREE.CylinderGeometry(0.035, 0.035, 0.7, 6), iron, 0.4, 0.55, -0.05, 0, 0, 0.2); K.add(body, new THREE.BoxGeometry(0.26, 0.14, 0.14), iron, 0.47, 0.9, -0.05, 0, 0, 0.2);
  const head = new THREE.Group(); head.position.y = 1.62; body.add(head);
  K.add(head, new THREE.SphereGeometry(0.17, 12, 10), skin, 0, 0, 0.02);
  K.add(head, new THREE.SphereGeometry(0.22, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62), cloth, 0, 0.02, -0.02, -0.3);
  K.add(head, new THREE.BoxGeometry(0.3, 0.07, 0.06), iron, 0, 0.04, 0.15); for (const s of [-1, 1]) K.add(head, new THREE.CylinderGeometry(0.05, 0.05, 0.04, 10), goggle, s * 0.07, 0.04, 0.18, Math.PI / 2);
  const o = { root, body, head, dispose: K.dispose }; o.update = makeUpdate(o, { breathe: 0.012, sway: 0.015, headY: 1.62, seed: 1 }); return o;
}

/** Mox — quartermaster automaton: hover chassis, stacked crates on back, single cyan optic, antenna. */
export function createMox() {
  const K = kitOf(); const root = new THREE.Group(); const pivot = new THREE.Group(); root.add(pivot); const body = new THREE.Group(); pivot.add(body);
  const shell = K.mat({ color: 0x5b4a3a, metalness: 0.8, roughness: 0.45 }), dark = K.mat({ color: 0x24272c, metalness: 0.6, roughness: 0.55 }), eye = K.mat({ color: 0x001018, emissive: 0x3fe3ff, emissiveIntensity: 4 });
  const ember = K.mat({ color: 0x200800, emissive: 0xff7a1a, emissiveIntensity: 2.6 }), crate = K.mat({ color: 0x4a3c2c, roughness: 0.8 });
  K.add(body, new THREE.CylinderGeometry(0.28, 0.12, 0.3, 8), dark, 0, 0.55, 0);
  K.add(body, new THREE.TorusGeometry(0.22, 0.04, 6, 16), ember, 0, 0.42, 0, Math.PI / 2);
  K.add(body, new THREE.BoxGeometry(0.72, 0.62, 0.5), shell, 0, 0.98, 0);
  K.add(body, new THREE.BoxGeometry(0.5, 0.3, 0.04), dark, 0, 1.0, 0.26);
  for (let i = 0; i < 4; i++) K.add(body, new THREE.BoxGeometry(0.06, 0.04, 0.02), i % 2 ? ember : eye, -0.15 + i * 0.1, 0.95, 0.285);
  K.add(body, new THREE.BoxGeometry(0.5, 0.36, 0.4), crate, 0, 1.15, -0.45, 0, 0.1); K.add(body, new THREE.BoxGeometry(0.4, 0.28, 0.34), crate, 0.05, 1.47, -0.45, 0, -0.15);
  for (const s of [-1, 1]) { const arm = K.add(body, new THREE.CylinderGeometry(0.05, 0.05, 0.55, 6), dark, s * 0.45, 0.85, 0.12, 0.5, 0, s * 0.3); void arm; K.add(body, new THREE.BoxGeometry(0.14, 0.1, 0.14), shell, s * 0.52, 0.62, 0.3); }
  const head = new THREE.Group(); head.position.y = 1.42; body.add(head);
  K.add(head, new THREE.BoxGeometry(0.42, 0.26, 0.34), shell, 0, 0, 0); K.add(head, new THREE.CylinderGeometry(0.08, 0.08, 0.06, 14), eye, 0.06, 0, 0.18, Math.PI / 2);
  K.add(head, new THREE.CylinderGeometry(0.012, 0.012, 0.4, 4), dark, -0.14, 0.32, -0.05); K.add(head, new THREE.SphereGeometry(0.035, 8, 6), ember, -0.14, 0.53, -0.05);
  const o = { root, body, head, dispose: K.dispose }; o.update = makeUpdate(o, { breathe: 0.004, sway: 0.03, bob: 0.06, headY: 1.42, seed: 2 }); return o;
}

/** Pell — archivist: tall narrow hooded robe, scroll satchel, hanging lantern on a staff. */
export function createPell() {
  const K = kitOf(); const root = new THREE.Group(); const pivot = new THREE.Group(); root.add(pivot); const body = new THREE.Group(); pivot.add(body);
  const robe = K.mat({ color: 0x23283a, roughness: 0.9 }), trim = K.mat({ color: 0xb08a50, metalness: 0.85, roughness: 0.4 }), paper = K.mat({ color: 0xcfc2a0, roughness: 0.9 });
  const lamp = K.mat({ color: 0x302010, emissive: 0xffb050, emissiveIntensity: 4 }), wood = K.mat({ color: 0x3a2a1c, roughness: 0.8 }), face = K.mat({ color: 0x000000, emissive: 0x9fe8ff, emissiveIntensity: 1.6 });
  K.add(body, new THREE.ConeGeometry(0.46, 1.55, 10, 1, true), robe, 0, 0.78, 0);
  K.add(body, new THREE.CylinderGeometry(0.47, 0.47, 0.05, 10, 1, true), trim, 0, 0.06, 0);
  K.add(body, new THREE.CylinderGeometry(0.2, 0.3, 0.5, 10), robe, 0, 1.5, 0);
  K.add(body, new THREE.BoxGeometry(0.06, 1.2, 0.03), trim, 0, 0.9, 0.3, 0.17);
  K.add(body, new THREE.BoxGeometry(0.28, 0.32, 0.12), wood, -0.3, 0.95, 0.1, 0, 0.4); K.add(body, new THREE.CylinderGeometry(0.04, 0.04, 0.34, 8), paper, -0.3, 1.18, 0.12, 0, 0, 1.2);
  K.add(body, new THREE.CylinderGeometry(0.025, 0.03, 2.1, 6), wood, 0.42, 1.0, 0.12, 0, 0, -0.05);
  K.add(body, new THREE.BoxGeometry(0.14, 0.2, 0.14), lamp, 0.47, 1.98, 0.12); K.add(body, new THREE.ConeGeometry(0.11, 0.1, 4), trim, 0.47, 2.13, 0.12, 0, Math.PI / 4);
  const head = new THREE.Group(); head.position.y = 1.86; body.add(head);
  K.add(head, new THREE.ConeGeometry(0.24, 0.62, 10), robe, 0, 0.06, -0.04, -0.2);
  K.add(head, new THREE.SphereGeometry(0.14, 10, 8), robe, 0, -0.08, 0.02); K.add(head, new THREE.CircleGeometry(0.09, 12), face, 0, -0.06, 0.14);
  const light = new THREE.PointLight(0xffb050, 3, 5, 1.8); light.position.set(0.47, 1.98, 0.12); body.add(light);
  const o = { root, body, head, light, dispose: K.dispose }; o.update = makeUpdate(o, { breathe: 0.01, sway: 0.02, headY: 1.86, seed: 3 }); return o;
}

/** Training dummy (hub dressing). */
export function createDummy() {
  const K = kitOf(); const root = new THREE.Group(); const body = new THREE.Group(); root.add(body);
  const wood = K.mat({ color: 0x5b4a3a, roughness: 0.8 }), plate = K.mat({ color: 0x3c3f44, metalness: 0.8, roughness: 0.5 }), mark = K.mat({ color: 0xd2243a, emissive: 0x5a0a12, roughness: 0.6 });
  K.add(root, new THREE.CylinderGeometry(0.5, 0.6, 0.2, 10), plate, 0, 0.1, 0); K.add(body, new THREE.CylinderGeometry(0.08, 0.08, 1.0, 6), wood, 0, 0.6, 0);
  K.add(body, new THREE.CapsuleGeometry(0.34, 0.5, 4, 10), plate, 0, 1.15, 0); K.add(body, new THREE.SphereGeometry(0.2, 10, 8), wood, 0, 1.72, 0);
  K.add(body, new THREE.CylinderGeometry(0.16, 0.16, 0.04, 12), mark, 0, 1.2, 0.33, Math.PI / 2); K.add(body, new THREE.BoxGeometry(1.1, 0.08, 0.08), wood, 0, 1.35, 0);
  let t = 0; return { root, body, head: body, dispose: K.dispose, update(dt) { t += dt; body.rotation.z = Math.sin(t * 0.9) * 0.02; } };
}
