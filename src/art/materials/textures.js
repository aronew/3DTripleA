// Procedural, tileable PBR texture generation (pure JS -> THREE.DataTexture). Owner: D (environment art).
// Every texture covers TILE_M metres at TEX_SIZE px (=128 px/m) and tiles seamlessly; macro variation is added in-shader
// (see surface.js) so the repeat is not visible. Results are cached per recipe key.
import * as THREE from 'three';

export const TEX_SIZE = 512;
export const TILE_M = 4; // metres covered by one texture repeat -> 128 px/m

const cache = new Map();

// ---------- periodic noise primitives ----------
function hash2(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 982451653);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const wrap = (a, p) => ((a % p) + p) % p;
/** Periodic value noise in [0,1]. x,y in lattice units, period in lattice cells. */
export function vnoise(x, y, period, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = wrap(xi, period), y0 = wrap(yi, period), x1 = wrap(xi + 1, period), y1 = wrap(yi + 1, period);
  const a = hash2(x0, y0, seed), b = hash2(x1, y0, seed), c = hash2(x0, y1, seed), d = hash2(x1, y1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
/** Periodic fbm on the unit square: u,v in [0,1), base = cells per tile at octave 0. */
export function fbm(u, v, base, oct = 4, seed = 0, gain = 0.5) {
  let s = 0, a = 1, n = 0, f = base;
  for (let i = 0; i < oct; i++) { s += a * vnoise(u * f, v * f, f, seed + i * 17); n += a; a *= gain; f *= 2; }
  return s / n;
}
/** Periodic Worley: returns [f1, f2, cellHash]. */
const _w = [0, 0, 0];
export function worley(u, v, cells, seed = 0) {
  const x = u * cells, y = v * cells, xi = Math.floor(x), yi = Math.floor(y);
  let f1 = 9, f2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j, wx = wrap(cx, cells), wy = wrap(cy, cells);
    const px = cx + hash2(wx, wy, seed), py = cy + hash2(wx, wy, seed + 7);
    const d = Math.hypot(px - x, py - y);
    if (d < f1) { f2 = f1; f1 = d; id = hash2(wx, wy, seed + 13); } else if (d < f2) f2 = d;
  }
  _w[0] = f1; _w[1] = f2; _w[2] = id; return _w;
}
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// ---------- rune glyph rasteriser (pure JS, tileable) ----------
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay; const t = clamp01(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}
const glyphCache = new Map();
function glyphFor(cellId) {
  if (glyphCache.has(cellId)) return glyphCache.get(cellId);
  const segs = []; let s = cellId * 9301 + 49297;
  const r = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const pts = [[0.5, 0.15], [0.5, 0.85], [0.2, 0.3], [0.8, 0.3], [0.2, 0.7], [0.8, 0.7], [0.5, 0.5]];
  segs.push([0.5, 0.12, 0.5, 0.88]); // spine: every glyph shares a vertical stem (consistent "script")
  const n = 2 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) { const a = pts[Math.floor(r() * pts.length)], b = pts[Math.floor(r() * pts.length)]; if (a !== b) segs.push([a[0], a[1], b[0], b[1]]); }
  glyphCache.set(cellId, segs); return segs;
}
/** Rune groove mask in [0,1] for a band layout: glyph rows every `rows` per tile, cols per tile. */
function runeMask(u, v, cols, rows, width = 0.06) {
  const x = u * cols, y = v * rows, cx = Math.floor(x), cy = Math.floor(y);
  const lx = x - cx, ly = y - cy;
  // glyph occupies inner 70% of cell
  const gx = (lx - 0.15) / 0.7, gy = (ly - 0.15) / 0.7;
  let d = 9;
  if (gx > -0.1 && gx < 1.1 && gy > -0.1 && gy < 1.1) {
    for (const sg of glyphFor((cx * 31 + cy * 7) % 97)) d = Math.min(d, segDist(gx, gy, sg[0], sg[1], sg[2], sg[3]));
  }
  // horizontal border lines framing each glyph row
  const band = Math.min(Math.abs(ly - 0.04), Math.abs(ly - 0.96)) / 0.7;
  d = Math.min(d, band * 1.4);
  return 1 - smooth(width * 0.5, width, d);
}

// ---------- generic surface builder ----------
function dataTex(data, size, srgb) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.needsUpdate = true;
  return t;
}
/**
 * Builds {map, normalMap, ormMap, emissiveMap?} from a per-texel sampler.
 * sample(u,v,out) must fill out = {h, r,g,b (0..1 sRGB albedo), rough, metal, em}
 */
function buildSurface(size, normalStrength, sample, withEmissive = false) {
  const N = size * size; const H = new Float32Array(N);
  const alb = new Uint8Array(N * 4), orm = new Uint8Array(N * 4), nrm = new Uint8Array(N * 4), em = withEmissive ? new Uint8Array(N * 4) : null;
  const o = { h: 0, r: 0, g: 0, b: 0, rough: 0.8, metal: 0, em: 0 };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x; o.em = 0; o.metal = 0;
    sample((x + 0.5) / size, (y + 0.5) / size, o);
    H[i] = o.h;
    alb[i * 4] = clamp01(o.r) * 255; alb[i * 4 + 1] = clamp01(o.g) * 255; alb[i * 4 + 2] = clamp01(o.b) * 255; alb[i * 4 + 3] = 255;
    orm[i * 4] = 255; orm[i * 4 + 1] = clamp01(o.rough) * 255; orm[i * 4 + 2] = clamp01(o.metal) * 255; orm[i * 4 + 3] = 255;
    if (em) { const e = clamp01(o.em) * 255; em[i * 4] = e; em[i * 4 + 1] = e; em[i * 4 + 2] = e; em[i * 4 + 3] = 255; }
  }
  const s = normalStrength * size / 512;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const xl = (x - 1 + size) % size, xr = (x + 1) % size, yu = (y - 1 + size) % size, yd = (y + 1) % size;
    const dx = (H[y * size + xr] - H[y * size + xl]) * s, dy = (H[yd * size + x] - H[yu * size + x]) * s;
    const inv = 1 / Math.hypot(dx, dy, 1); const i = (y * size + x) * 4;
    nrm[i] = (-dx * inv * 0.5 + 0.5) * 255; nrm[i + 1] = (dy * inv * 0.5 + 0.5) * 255; nrm[i + 2] = (inv * 0.5 + 0.5) * 255; nrm[i + 3] = 255;
  }
  return { map: dataTex(alb, size, true), normalMap: dataTex(nrm, size, false), ormMap: dataTex(orm, size, false), emissiveMap: em ? dataTex(em, size, true) : null };
}

// ---------- recipes ----------
// Albedo textures are near-neutral (luminance ~0.75–0.95 sRGB) and get tinted by material.color, except 'gold' and 'plate'
// which carry their own masks. Height is in "texels"-ish units fed to the normal builder.
const RECIPES = {
  // Obsidian / basalt: broad soft mottling, faint glassy veins (glossier), sparse chips. Restrained, not noisy.
  stone: (size) => buildSurface(size, 5, (u, v, o) => {
    const m = fbm(u, v, 3, 4, 11), d = fbm(u, v, 24, 3, 5);
    const vein = 1 - smooth(0.0, 0.035, Math.abs(fbm(u + 0.13, v, 4, 4, 3) - 0.5));
    const w = worley(u, v, 10, 21); const chip = smooth(0.12, 0.0, w[0]) * (w[2] > 0.82 ? 1 : 0);
    o.h = m * 1.2 + d * 0.35 - chip * 0.8 - vein * 0.15;
    const l = 0.8 + (m - 0.5) * 0.22 + (d - 0.5) * 0.08 - chip * 0.15 + vein * 0.08;
    o.r = l; o.g = l; o.b = l * 1.02;
    o.rough = 0.84 + (d - 0.5) * 0.1 - vein * 0.4 + chip * 0.1;
  }),
  // Same stone with branching cracks (darker, deeper, rougher).
  stoneCracked: (size) => buildSurface(size, 6, (u, v, o) => {
    const m = fbm(u, v, 3, 4, 11), d = fbm(u, v, 24, 3, 5);
    const wu = u + (fbm(u, v, 4, 3, 41) - 0.5) * 0.08, wv = v + (fbm(u, v, 4, 3, 42) - 0.5) * 0.08;
    const w = worley(wrap(wu, 1), wrap(wv, 1), 5, 77); const crack = 1 - smooth(0.0, 0.05, w[1] - w[0]);
    const w2 = worley(wrap(wu * 1, 1), wrap(wv, 1), 13, 78); const crack2 = (1 - smooth(0.0, 0.03, w2[1] - w2[0])) * smooth(0.55, 0.7, fbm(u, v, 4, 2, 9));
    const c = Math.max(crack, crack2 * 0.8);
    o.h = m * 1.2 + d * 0.35 - c * 2.2;
    const l = 0.8 + (m - 0.5) * 0.22 + (d - 0.5) * 0.08 - c * 0.45;
    o.r = l; o.g = l; o.b = l * 1.02; o.rough = 0.85 + (d - 0.5) * 0.1 + c * 0.1; o.em = c;
  }, true),
  // Carved runic panels: glyph grooves (emissive mask doubles as glow map for the "rune glow" variant).
  runes: (size) => buildSurface(size, 6, (u, v, o) => {
    const m = fbm(u, v, 3, 4, 13), d = fbm(u, v, 24, 3, 6);
    const g = runeMask(u, v, 8, 4);
    o.h = m * 1.0 + d * 0.3 - g * 2.0;
    const l = 0.8 + (m - 0.5) * 0.2 + (d - 0.5) * 0.08 - g * 0.3;
    o.r = l; o.g = l; o.b = l * 1.02; o.rough = 0.8 + (d - 0.5) * 0.1 + g * 0.1; o.em = g;
  }, true),
  // Cast/hammered metal: soft dents, pitting, grime in cavities, roughness breakup. Metalness mostly 1.
  metal: (size) => buildSurface(size, 3, (u, v, o) => {
    const w = worley(u, v, 14, 31); const dent = w[0] * w[0];
    const m = fbm(u, v, 4, 4, 17), p = fbm(u, v, 48, 2, 19);
    const pit = smooth(0.72, 0.85, p);
    const grime = smooth(0.45, 0.75, fbm(u, v, 6, 3, 23));
    o.h = -dent * 0.8 + m * 0.4 - pit * 0.6;
    const l = 0.88 + (m - 0.5) * 0.2 - grime * 0.25 - pit * 0.2;
    o.r = l; o.g = l; o.b = l; o.rough = 0.5 + (m - 0.5) * 0.25 + grime * 0.2 + pit * 0.15; o.metal = 1 - grime * 0.25;
  }),
  // Station hull plating: 1 m panels with seams and rivets.
  plate: (size) => buildSurface(size, 4, (u, v, o) => {
    const px = (u * 4) % 1, py = (v * 4) % 1; const cell = Math.floor(u * 4) + Math.floor(v * 4) * 4;
    const seam = Math.min(px, 1 - px, py, 1 - py); const s = smooth(0.0, 0.012, seam);
    const rx = Math.min(px, 1 - px), ry = Math.min(py, 1 - py); const rivet = smooth(0.025, 0.015, Math.hypot(rx - 0.05, ry - 0.05));
    const m = fbm(u, v, 8, 3, 51), grime = smooth(0.5, 0.8, fbm(u, v, 5, 3, 52)) * (1 - s * 0.5);
    const tone = 0.85 + (hash2(cell, 3, 9) - 0.5) * 0.12;
    o.h = s * 1.0 + rivet * 0.6 + m * 0.15;
    const l = tone * (0.6 + 0.4 * s) - grime * 0.2 + rivet * 0.05;
    o.r = l; o.g = l; o.b = l * 1.03; o.rough = 0.45 + m * 0.2 + grime * 0.25; o.metal = 0.9;
  }),
  // Ashlar masonry for wall faces: 0.5 m courses of 1 m blocks (running bond), chamfered joints, per-block tone shift.
  // Mapped with world UVs: on vertical faces u=horizontal, v=height; on tops it reads as laid blocks (distinct from floor slabs).
  masonry: (size) => buildSurface(size, 6, (u, v, o) => {
    const rows = 8, cols = 4; const ry = v * rows, row = Math.floor(ry); const rx = u * cols + (row % 2) * 0.5; const col = Math.floor(rx);
    const fx = rx - col, fy = ry - row; const id = hash2(((col % cols) + cols) % cols, row, 91);
    const e = Math.min(fx * 2.0, (1 - fx) * 2.0, fy, 1 - fy); const joint = smooth(0.0, 0.06, e); const bev = smooth(0.0, 0.16, e);
    const m = fbm(u, v, 3, 4, 93), d = fbm(u, v, 24, 3, 94); const chip = smooth(0.62, 0.75, fbm(u, v, 12, 3, 95)) * (1 - bev);
    o.h = bev * 1.4 + m * 0.6 + d * 0.25 - chip * 0.6 + (id - 0.5) * 0.3;
    const l = (0.72 + (id - 0.5) * 0.2 + (m - 0.5) * 0.16 + (d - 0.5) * 0.06) * (0.45 + 0.55 * joint) - chip * 0.08;
    o.r = l; o.g = l; o.b = l * 1.02; o.rough = 0.86 + (d - 0.5) * 0.1 + (1 - joint) * 0.1;
  }),
  // Wall capstones: one 2x2 m cap per grid cell — raised bevelled rim, recessed carved panel with a lozenge motif.
  // Aligned to the 2 m world grid (texture = 4 m = 2x2 cells); reads clearly different from walkable floor from above.
  capstone: (size) => buildSurface(size, 7, (u, v, o) => {
    const cx = (u * 2) % 1, cy = (v * 2) % 1; const e = Math.min(cx, 1 - cx, cy, 1 - cy);
    const rim = smooth(0.0, 0.02, e) * (1 - smooth(0.075, 0.095, e)); const inner = smooth(0.09, 0.11, e);
    const dx = Math.abs(cx - 0.5), dy = Math.abs(cy - 0.5); const lz = dx + dy; const loz = smooth(0.3, 0.31, lz) * (1 - smooth(0.33, 0.34, lz)) + smooth(0.14, 0.15, lz) * (1 - smooth(0.17, 0.18, lz));
    const m = fbm(u, v, 3, 4, 101), d = fbm(u, v, 24, 3, 102); const cell = hash2(Math.floor(u * 2), Math.floor(v * 2), 103);
    o.h = rim * 1.3 + inner * 0.5 - loz * 0.8 + m * 0.5 + d * 0.2;
    const l = (0.55 + rim * 0.32 + inner * 0.1 - loz * 0.12 + (m - 0.5) * 0.14 + (cell - 0.5) * 0.08) * smooth(0.0, 0.015, e);
    o.r = l; o.g = l; o.b = l * 1.02; o.rough = 0.8 - rim * 0.15 + (d - 0.5) * 0.1; o.em = loz;
  }, true),
  // Gold leaf over void stone: flaked coverage with chipped edges (albedo is final colour).
  gold: (size) => buildSurface(size, 4, (u, v, o) => {
    const w = worley(u, v, 9, 61); const cov = smooth(0.42, 0.48, fbm(u, v, 5, 4, 62) + (w[2] - 0.5) * 0.25);
    const edge = 1 - smooth(0.0, 0.04, w[1] - w[0]);
    const g = cov * (1 - edge * 0.85); const m = fbm(u, v, 16, 3, 63);
    o.h = g * 0.8 + m * 0.3;
    const gr = 0.95 + (m - 0.5) * 0.2, sr = 0.11 + (m - 0.5) * 0.04;
    o.r = sr * (1 - g) + gr * g; o.g = sr * 0.92 * (1 - g) + gr * 0.74 * g; o.b = sr * 1.25 * (1 - g) + gr * 0.36 * g;
    o.rough = 0.8 * (1 - g) + (0.32 + m * 0.15) * g; o.metal = g;
  }),
  // Porous bone-stone for the necropolis.
  bone: (size) => buildSurface(size, 5, (u, v, o) => {
    const m = fbm(u, v, 3, 4, 71), d = fbm(u, v, 32, 3, 72); const w = worley(u, v, 22, 73); const pore = smooth(0.18, 0.05, w[0]);
    const strata = Math.sin((v + fbm(u, v, 3, 3, 74) * 0.15) * Math.PI * 16) * 0.5 + 0.5;
    o.h = m + d * 0.3 - pore * 0.6 + strata * 0.15;
    const l = 0.82 + (m - 0.5) * 0.18 - pore * 0.2 + strata * 0.04;
    o.r = l; o.g = l; o.b = l; o.rough = 0.78 + (d - 0.5) * 0.12 + pore * 0.1;
  }),
};

/** Returns cached {map, normalMap, ormMap, emissiveMap} for a recipe name. */
export function getSurfaceTextures(name, size = TEX_SIZE) {
  const key = name + ':' + size; if (cache.has(key)) return cache.get(key);
  const fn = RECIPES[name]; if (!fn) throw new Error('unknown texture recipe ' + name);
  const t = fn(size); cache.set(key, t); return t;
}
export const TEXTURE_RECIPES = Object.keys(RECIPES);

/** Soft radial gradient (contact shadow / glow card), single channel in alpha. */
export function getRadialTexture(size = 128) {
  const key = 'radial:' + size; if (cache.has(key)) return cache.get(key);
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const r = Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5) * 2; const a = Math.pow(clamp01(1 - r), 1.8);
    const i = (y * size + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255; d[i + 3] = a * 255;
  }
  const t = new THREE.DataTexture(d, size, size); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  cache.set(key, t); return t;
}

export function disposeTextures() { for (const t of cache.values()) { if (t.isTexture) t.dispose(); else Object.values(t).forEach((x) => x?.dispose?.()); } cache.clear(); }
