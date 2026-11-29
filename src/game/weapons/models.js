// Procedural weapon props (not VFX). Convention: grip at origin, weapon extends along local +Y,
// blade/edge faces local +Z. Character owners may re-orient via the socket they attach to.
import * as THREE from 'three';

function std(color, o = {}) { return new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.85, ...o }); }

function glaive() {
  const g = new THREE.Group(); g.name = 'weapon_glaive';
  const shaftM = std(0x3c3f44, { roughness: 0.55 }), bronze = std(0x7a5f43, { roughness: 0.45 }), blade = std(0x2a2d34, { roughness: 0.35, metalness: 0.9 });
  const edge = new THREE.MeshStandardMaterial({ color: 0xff7a1a, emissive: 0xff7a1a, emissiveIntensity: 3.0, roughness: 0.4 });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 2.0, 8), shaftM); shaft.position.y = 0.45; g.add(shaft);
  for (const y of [-0.5, 0.0, 1.38]) { const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 8), bronze); ring.position.y = y; g.add(ring); }
  const pommel = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.16, 6), bronze); pommel.position.y = -0.62; pommel.rotation.x = Math.PI; g.add(pommel);
  // curved blade profile
  const s = new THREE.Shape(); s.moveTo(-0.05, 0); s.quadraticCurveTo(0.22, 0.25, 0.14, 0.78); s.lineTo(0.02, 0.55); s.quadraticCurveTo(0.0, 0.25, -0.07, 0.05); s.lineTo(-0.05, 0);
  const bg = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 1, curveSegments: 10 }); bg.translate(0, 0, -0.015);
  const b = new THREE.Mesh(bg, blade); b.position.y = 1.42; b.rotation.y = -Math.PI / 2; g.add(b);
  const es = new THREE.Shape(); es.moveTo(0.16, 0.2); es.quadraticCurveTo(0.235, 0.38, 0.16, 0.8); es.lineTo(0.14, 0.76); es.quadraticCurveTo(0.2, 0.4, 0.13, 0.22); es.lineTo(0.16, 0.2);
  const eg = new THREE.ExtrudeGeometry(es, { depth: 0.05, bevelEnabled: false, curveSegments: 8 }); eg.translate(0, 0, -0.025);
  const e = new THREE.Mesh(eg, edge); e.position.y = 1.42; e.rotation.y = -Math.PI / 2; g.add(e);
  g.userData.length = 2.2; return g;
}
function hammer() {
  const g = new THREE.Group(); g.name = 'weapon_hammer';
  const iron = std(0x3c3f44, { roughness: 0.6 }), bronze = std(0x5b4a3a, { roughness: 0.5 });
  const rune = new THREE.MeshStandardMaterial({ color: 0xa46bff, emissive: 0x9b5cff, emissiveIntensity: 2.6, roughness: 0.4 });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 1.6, 8), bronze); shaft.position.y = 0.5; g.add(shaft);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.8, 1, 1, 1), iron); head.position.y = 1.35; g.add(head);
  for (const z of [-0.42, 0.42]) { const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.08, 8), bronze); cap.rotation.x = Math.PI / 2; cap.position.set(0, 1.35, z); g.add(cap); }
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.07, 0.6), rune); band.position.y = 1.35; g.add(band);
  const spike = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.3, 6), iron); spike.position.y = 1.68; g.add(spike);
  g.userData.length = 1.8; return g;
}
function pistol() {
  const g = new THREE.Group(); g.name = 'weapon_pistol';
  const iron = std(0x3c3f44), glow = new THREE.MeshStandardMaterial({ color: 0x3fe3ff, emissive: 0x3fe3ff, emissiveIntensity: 3, roughness: 0.4 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.11, 0.3), iron); body.position.set(0, 0.06, 0.1); g.add(body);
  const coil = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.18, 6), glow); coil.rotation.x = Math.PI / 2; coil.position.set(0, 0.1, 0.2); g.add(coil);
  return g;
}
const BUILDERS = { glaive, hammer, pistol };
export function createWeaponModel(id) {
  const g = (BUILDERS[id] || glaive)();
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
  return g;
}
export function disposeObject(o) {
  o.traverse((m) => { if (m.isMesh) { m.geometry?.dispose(); (Array.isArray(m.material) ? m.material : [m.material]).forEach((x) => x?.dispose()); } });
}
