// Map rendering (minimap + full map) from G's map state. Expected (tolerant) shape:
// { rooms:[{id, x, z, w, h (world metres, min corner + size) | cx, cz, ..., kind, visited|seen, cleared, current}],
//   links?:[{a,b}|[a,b]], player?:{x,z,facing}, label?, tiles?:{width,height,cell,originX,originZ,data,revealed?} }
const KIND_COLOR = { portal: '#62e09a', vault_chest: '#ffb347', chest: '#ffb347', secret_cache: '#c46bff', combat: null, boss: '#e0304a', shrine: '#7fe9ff', vault: '#ffb347', shop: '#ff8a2a', start: '#d4b07a', exit: '#62e09a', secret: '#c46bff', rest: '#7fe9ff', elite: '#ff8a98' };
export const KIND_LABEL = { boss: 'Guardian', shrine: 'Shrine', vault: 'Vault', start: 'Arrival', exit: 'Exit portal', secret: 'Cache', elite: 'Elite', rest: 'Rest' };

const MS = Object.values(import.meta.glob('../world/mapState.js', { eager: true }))[0] || null;
const CELL_COL = [null, 'rgba(58,62,72,.95)', 'rgba(120,98,70,.9)', 'rgba(0,0,0,.9)', 'rgba(255,110,40,.55)', 'rgba(63,227,255,.8)'];
/** Offscreen raster of seen tiles, cached by map version. */
function tileLayer(ms) {
  if (!ms.tiles || !ms.seen || !MS?.mapCellClass) return null;
  const cache = tileLayer.c || (tileLayer.c = { key: '', canvas: null });
  const key = ms.version + ':' + ms.width + 'x' + ms.height;
  if (cache.key === key) return cache.canvas;
  const cv = cache.canvas || document.createElement('canvas'); cv.width = ms.width; cv.height = ms.height; const g = cv.getContext('2d');
  const img = g.createImageData(ms.width, ms.height); const d = img.data;
  const RGBA = [null, [58, 62, 72, 245], [150, 120, 84, 235], [0, 0, 0, 230], [255, 110, 40, 150], [63, 227, 255, 210]];
  for (let i = 0; i < ms.width * ms.height; i++) { const c = MS.mapCellClass(ms, i); const col = RGBA[c]; if (!col) continue; d[i * 4] = col[0]; d[i * 4 + 1] = col[1]; d[i * 4 + 2] = col[2]; d[i * 4 + 3] = col[3]; }
  g.putImageData(img, 0, 0); cache.key = key; cache.canvas = cv; return cv;
}
void CELL_COL;

export function getMapState(scene) {
  try { return scene?.getMapState?.() || scene?.dungeon?.getMapState?.() || scene?.world?.getMapState?.() || null; } catch { return null; }
}

function roomRect(r) {
  if (r.x != null && r.w != null) return [r.x, r.z, r.w, r.h];
  if (r.minX != null) return [r.minX, r.minZ, r.maxX - r.minX, r.maxZ - r.minZ];
  if (r.cx != null) return [r.cx - (r.w || 8) / 2, r.cz - (r.h || 8) / 2, r.w || 8, r.h || 8];
  return null;
}

/** Draw map state into a canvas. opts.mini → centred on player with fixed zoom. */
export function drawMap(canvas, ms, opts = {}) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = canvas.clientWidth || canvas.width, ch = canvas.clientHeight || canvas.height;
  if (canvas.width !== Math.round(cw * dpr) || canvas.height !== Math.round(ch * dpr)) { canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr); }
  const g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, cw, ch);
  const rooms = (ms.rooms || []).filter((r) => opts.showAll || r.visited || r.seen || r.explored || r.revealed || ms.revealed || r.current);
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const r of rooms) { const q = roomRect(r); if (!q) continue; minX = Math.min(minX, q[0]); minZ = Math.min(minZ, q[1]); maxX = Math.max(maxX, q[0] + q[2]); maxZ = Math.max(maxZ, q[1] + q[3]); }
  const pl = ms.player;
  if (!isFinite(minX)) { if (!pl) return; minX = pl.x - 10; maxX = pl.x + 10; minZ = pl.z - 10; maxZ = pl.z + 10; }
  let scale, ox, oz;
  if (opts.mini && pl) { scale = cw / 70; ox = cw / 2 - pl.x * scale; oz = ch / 2 - pl.z * scale; }
  else { const pad = 24; scale = Math.min((cw - pad * 2) / Math.max(1, maxX - minX), (ch - pad * 2) / Math.max(1, maxZ - minZ)); ox = (cw - (maxX - minX) * scale) / 2 - minX * scale; oz = (ch - (maxZ - minZ) * scale) / 2 - minZ * scale; }
  const X = (x) => ox + x * scale, Z = (z) => oz + z * scale;
  const tl = tileLayer(ms);
  if (tl) { g.imageSmoothingEnabled = false; const cs = ms.cellSize || 2; g.globalAlpha = 0.95; g.drawImage(tl, X(0), Z(0), ms.width * cs * scale, ms.height * cs * scale); g.globalAlpha = 1; }
  // links
  const byId = new Map(rooms.map((r) => [r.id, r]));
  g.strokeStyle = 'rgba(212,176,122,.45)'; g.lineWidth = Math.max(1.5, scale * 1.2);
  for (const l of ms.links || []) {
    const a = byId.get(l.a ?? l[0]), b = byId.get(l.b ?? l[1]); if (!a || !b) continue;
    const qa = roomRect(a), qb = roomRect(b); if (!qa || !qb) continue;
    g.beginPath(); g.moveTo(X(qa[0] + qa[2] / 2), Z(qa[1] + qa[3] / 2)); g.lineTo(X(qb[0] + qb[2] / 2), Z(qb[1] + qb[3] / 2)); g.stroke();
  }
  for (const r of rooms) {
    const q = roomRect(r); if (!q) continue;
    const x = X(q[0]), z = Z(q[1]), w = q[2] * scale, hh = q[3] * scale;
    g.fillStyle = r.current ? 'rgba(63,227,255,.18)' : tl ? 'rgba(0,0,0,0)' : r.cleared ? 'rgba(70,72,82,.85)' : 'rgba(40,42,50,.85)';
    g.fillRect(x, z, w, hh);
    g.strokeStyle = r.current ? '#3fe3ff' : r.cleared ? 'rgba(156,125,85,.55)' : 'rgba(224,48,74,.7)'; g.lineWidth = r.current ? 2 : 1; g.strokeRect(x + 0.5, z + 0.5, w - 1, hh - 1);
    const kc = KIND_COLOR[r.kind || r.type];
    if (kc) { // kind marker: coloured diamond + letter (not colour-only)
      const cx = x + w / 2, cz = z + hh / 2, s = Math.max(4, Math.min(9, scale * 2.2));
      g.fillStyle = kc; g.beginPath(); g.moveTo(cx, cz - s); g.lineTo(cx + s, cz); g.lineTo(cx, cz + s); g.lineTo(cx - s, cz); g.closePath(); g.fill();
      if (!opts.mini) { g.fillStyle = '#000'; g.font = `700 ${Math.round(s * 1.1)}px system-ui`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText((KIND_LABEL[r.kind || r.type] || '?')[0], cx, cz + 0.5); }
    }
  }
  for (const m of ms.markers || []) {
    const p = Array.isArray(m.pos) ? m.pos : [m.pos?.x, m.pos?.z]; if (p[0] == null) continue; const kc = KIND_COLOR[m.kind] || (m.kind === 'portal' ? '#62e09a' : '#ffb347');
    const cx = X(p[0]), cz = Z(p[1]), s = opts.mini ? 3.5 : 5; g.fillStyle = kc; g.strokeStyle = '#000'; g.lineWidth = 1; g.beginPath(); g.arc(cx, cz, s, 0, Math.PI * 2); g.fill(); g.stroke();
  }
  if (pl) { // player arrow
    const px = X(pl.x), pz = Z(pl.z), f = pl.facing || 0, s = opts.mini ? 6 : 8;
    g.save(); g.translate(px, pz); g.rotate(-f + Math.PI);
    g.fillStyle = '#3fe3ff'; g.strokeStyle = '#001'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, -s * 1.3); g.lineTo(s, s); g.lineTo(0, s * 0.45); g.lineTo(-s, s); g.closePath(); g.fill(); g.stroke(); g.restore();
  }
}
