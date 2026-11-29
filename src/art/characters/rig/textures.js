// Procedural, tileable canvas textures for characters (owner: B).
// Texel density convention: every texture tile covers 1 m x 1 m of surface (geometry UVs are in metres, see
// geometry.js boxProjectUVs), so a 256 px tile = 256 px/m, matching ART_SPEC for characters.
// Each kind returns { map, roughnessMap, normalMap } (map is a near-white modulation multiplied by material colour).
// Textures are generated once and cached for the page lifetime (shared by every rig).
import * as THREE from 'three';
import { RNG } from '../../../core/rng.js';

const SIZE = 256;
const cache = new Map();
const hasDOM = typeof document !== 'undefined';

// ---- tileable value noise / fbm -------------------------------------------------------------
function makeLattice(rng, n) { const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = rng.next(); return a; }
function smooth(t) { return t * t * (3 - 2 * t); }
function valueNoise(lat, n, x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const x0 = ((xi % n) + n) % n, y0 = ((yi % n) + n) % n, x1 = (x0 + 1) % n, y1 = (y0 + 1) % n;
  const a = lat[y0 * n + x0], b = lat[y0 * n + x1], c = lat[y1 * n + x0], d = lat[y1 * n + x1];
  const u = smooth(xf), v = smooth(yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** fbm over [0,1)^2 tileable; base frequency f (integer). */
function fbm(lat, n, u, v, f, oct = 4, gain = 0.5) {
  let amp = 1, sum = 0, norm = 0, freq = f;
  for (let o = 0; o < oct; o++) { sum += amp * valueNoise(lat, n, u * freq, v * freq); norm += amp; amp *= gain; freq *= 2; }
  return sum / norm;
}

// ---- height-field generators (return Float32Array SIZE*SIZE in 0..1) -------------------------
function genHeight(kind, rng) {
  const N = 64, lat = makeLattice(rng, N), lat2 = makeLattice(rng.fork('b'), N);
  const h = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const u = x / SIZE, v = y / SIZE; let val = 0;
    if (kind === 'cloth') {
      // twill weave: 32 threads/tile (~3 mm threads at 1 m tile would be too fine; use 48 threads)
      const T = 110, tu = u * T, tv = v * T; const iu = Math.floor(tu), iv = Math.floor(tv);
      const over = ((iu + iv) % 4) < 2; // twill diagonal
      const fu = tu - iu, fv = tv - iv;
      const thread = over ? Math.sin(Math.PI * fv) * 0.6 + 0.4 * Math.sin(Math.PI * fu) : Math.sin(Math.PI * fu) * 0.6 + 0.4 * Math.sin(Math.PI * fv);
      val = 0.55 * thread + 0.45 * fbm(lat, N, u, v, 4, 4);
    } else if (kind === 'leather') {
      const n1 = fbm(lat, N, u, v, 8, 5, 0.55), cell = valueNoise(lat2, N, u * 40, v * 40);
      val = 0.6 * n1 + 0.4 * (1 - Math.abs(cell - 0.5) * 2) ** 2;
    } else if (kind === 'metal') {
      // brushed + dents + scratches (scratches added below)
      val = 0.5 + 0.35 * (fbm(lat, N, u, v, 3, 4) - 0.5) + 0.15 * (valueNoise(lat2, N, u * 2, v * 64) - 0.5);
    } else if (kind === 'stone') {
      const n1 = fbm(lat, N, u, v, 4, 5, 0.55); const cr = Math.abs(fbm(lat2, N, u, v, 3, 3) - 0.5);
      val = n1 * 0.8 + (cr < 0.03 ? -0.25 : 0);
    } else if (kind === 'chitin') {
      const n1 = fbm(lat, N, u, v, 6, 4); const cells = valueNoise(lat2, N, u * 18, v * 18);
      val = 0.5 * n1 + 0.5 * Math.pow(cells, 2.2);
    } else val = fbm(lat, N, u, v, 4, 4);
    h[y * SIZE + x] = val;
  }
  if (kind === 'metal') { // scratches: short bright lines in height
    for (let i = 0; i < 120; i++) {
      let x = rng.next() * SIZE, y = rng.next() * SIZE; const a = rng.next() * Math.PI * 2, len = 6 + rng.next() * 30;
      for (let s = 0; s < len; s++) { const xi = ((Math.round(x) % SIZE) + SIZE) % SIZE, yi = ((Math.round(y) % SIZE) + SIZE) % SIZE; h[yi * SIZE + xi] -= 0.12; x += Math.cos(a); y += Math.sin(a); }
    }
  }
  return h;
}

function toCanvas(fn) {
  const c = document.createElement('canvas'); c.width = c.height = SIZE; const g = c.getContext('2d');
  const img = g.createImageData(SIZE, SIZE); const d = img.data;
  for (let i = 0; i < SIZE * SIZE; i++) { const [r, gg, b] = fn(i); d[i * 4] = r; d[i * 4 + 1] = gg; d[i * 4 + 2] = b; d[i * 4 + 3] = 255; }
  g.putImageData(img, 0, 0); return c;
}
function tex(canvas, srgb) {
  const t = new THREE.CanvasTexture(canvas); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true; return t;
}

const PARAMS = {
  // albedo variation amplitude, roughness base/var, normal strength
  cloth: { alb: 0.16, rough: 0.9, rv: 0.08, ns: 0.9 },
  leather: { alb: 0.3, rough: 0.62, rv: 0.25, ns: 2.6 },
  metal: { alb: 0.32, rough: 0.42, rv: 0.3, ns: 1.6 },
  stone: { alb: 0.45, rough: 0.8, rv: 0.15, ns: 3.0 },
  chitin: { alb: 0.35, rough: 0.5, rv: 0.3, ns: 2.4 },
};

/** @returns {{map:THREE.Texture, roughnessMap:THREE.Texture, normalMap:THREE.Texture}|null} */
export function getSurfaceTextures(kind) {
  if (!hasDOM || !PARAMS[kind]) return null;
  if (cache.has(kind)) return cache.get(kind);
  const p = PARAMS[kind]; const h = genHeight(kind, new RNG('chartex_' + kind));
  let mn = Infinity, mx = -Infinity; for (const v of h) { if (v < mn) mn = v; if (v > mx) mx = v; }
  const rng = mx - mn || 1; for (let i = 0; i < h.length; i++) h[i] = (h[i] - mn) / rng;
  const map = toCanvas((i) => { const v = Math.round(255 * (1 - p.alb + p.alb * h[i])); return [v, v, v]; });
  const rough = toCanvas((i) => { const v = Math.round(255 * Math.min(1, Math.max(0, p.rough + p.rv * (0.5 - h[i])))); return [v, v, v]; });
  const nrm = toCanvas((i) => {
    const x = i % SIZE, y = (i / SIZE) | 0;
    const hl = h[y * SIZE + ((x - 1 + SIZE) % SIZE)], hr = h[y * SIZE + ((x + 1) % SIZE)];
    const hu = h[((y - 1 + SIZE) % SIZE) * SIZE + x], hd = h[((y + 1) % SIZE) * SIZE + x];
    let nx = (hl - hr) * p.ns, ny = (hd - hu) * p.ns, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    return [Math.round((nx * 0.5 + 0.5) * 255), Math.round((ny * 0.5 + 0.5) * 255), Math.round((nz * 0.5 + 0.5) * 255)];
  });
  const out = { map: tex(map, true), roughnessMap: tex(rough, false), normalMap: tex(nrm, false) };
  cache.set(kind, out); return out;
}

/** Rune-line emissive mask: thin angular glyph strokes on black (used on emissive strips). */
export function getRuneTexture() {
  if (!hasDOM) return null;
  if (cache.has('rune')) return cache.get('rune');
  const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 256, 64); const r = new RNG('runes');
  g.strokeStyle = '#fff'; g.lineWidth = 3; g.lineCap = 'square';
  // continuous baseline + glyphs
  g.beginPath(); g.moveTo(0, 54); g.lineTo(256, 54); g.stroke();
  for (let x = 6; x < 250; x += 22) {
    g.beginPath(); const w = 14; const k = r.int(0, 4);
    if (k === 0) { g.moveTo(x, 50); g.lineTo(x + w / 2, 12); g.lineTo(x + w, 50); }
    else if (k === 1) { g.moveTo(x, 12); g.lineTo(x, 50); g.moveTo(x, 30); g.lineTo(x + w, 14); g.moveTo(x, 30); g.lineTo(x + w, 48); }
    else if (k === 2) { g.moveTo(x, 14); g.lineTo(x + w, 14); g.lineTo(x + w / 2, 50); g.lineTo(x, 14); }
    else if (k === 3) { g.moveTo(x + w / 2, 10); g.lineTo(x + w / 2, 50); g.moveTo(x, 22); g.lineTo(x + w, 38); }
    else { g.moveTo(x, 50); g.lineTo(x, 14); g.lineTo(x + w, 24); g.lineTo(x, 34); }
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.colorSpace = THREE.SRGBColorSpace;
  cache.set('rune', t); return t;
}

export function disposeCharacterTextures() {
  for (const v of cache.values()) { if (v.isTexture) v.dispose(); else Object.values(v).forEach((t) => t.dispose()); }
  cache.clear();
}
