// EncounterDirector: budgeted wave composition, safe telegraphed spawns, escalation by depth / intensity.
//   const dir = new EncounterDirector(world, { planet:1, depth:2, intensity:0.4, waves:3, area:{minX,minZ,maxX,maxZ} })
// Depth convention: `depth` is 0-based (first floor = 0); dungeonScene passes depth0 = layout.depth − 1. Elite rooms
// (room.type === 'elite' or opts.elite) always contain ≥ 1 elite-capable enemy (brute/sentinel/mirror_acolyte).
//   dir.start(); ... dir.update(dt) is ticked by the EnemySystem; dir.done / 'encounter:clear' / 'room:clear' when finished.
import { getEnemySystem } from './system.js';
import { RNG, hashString } from '../../core/rng.js';
import './planets.js'; // planets 2–3 roster must be registered wherever the director is used
const PLANET_INDEX = { kharon: 1, ilyth: 2, varn: 3 };
import { ENEMY_DEFS, defsFor, COLORS } from './defs.js';

export const DIRECTOR_DEFAULTS = {
  baseBudget: 5, budgetPerDepth: 1.6, budgetPerIntensity: 5,
  minSpawnDist: 6.5, maxSpawnDist: 15, spawnSpacing: 1.8, spawnTelegraph: 0.9, spawnStagger: 0.18,
  nextWaveAlive: 0.3, // next wave when alive ≤ 30% of the current wave (rounded down, ≥1) for ≥ restBeat s…
  restBeat: 2.0,
  waveTimeout: 28,    // …or after this long
  maxAlive: 14, maxRangedFrac: 0.5,
  // room size caps (G2-E): elite ≤ 2 waves / ≤ 14 enemies built around the elite; normal ≤ 2 waves / 8 + ⌊depth/2⌋ (max 12)
  eliteMaxWaves: 2, eliteMaxEnemies: 14, normalMaxWaves: 2, normalMaxEnemies: 8, normalMaxEnemiesCap: 12,
};

export class EncounterDirector {
  constructor(world, o = {}) {
    this.world = world; this.sys = getEnemySystem(world); this.o = { ...DIRECTOR_DEFAULTS, ...o };
    this.planet = typeof o.planet === 'string' ? (PLANET_INDEX[o.planet] ?? (+o.planet || 1)) : (o.planet ?? 1); this.depth = o.depth ?? 0; this.intensity = o.intensity ?? 0;
    // seed-stable compositions: independent of prior play (G1-11)
    this.rng = o.rng || new RNG(hashString(`director:${o.seed ?? 'x'}:${o.room?.id ?? ''}:${this.depth}`));
    this.elite = !!(o.elite || o.tier === 'elite' || o.room?.type === 'elite');
    const O = this.o; this.maxEnemies = o.maxEnemies ?? (this.elite ? O.eliteMaxEnemies : Math.min(O.normalMaxEnemiesCap, O.normalMaxEnemies + Math.floor(this.depth / 2)));
    this.spawnedTotal = 0;
    this.waveCount = o.waves ?? Math.min(3, 1 + Math.floor(this.depth / 3) + (this.intensity > 0.6 ? 1 : 0));
    if (!o.compositions) this.waveCount = Math.min(this.waveCount, this.elite ? this.o.eliteMaxWaves : this.o.normalMaxWaves);
    this.area = o.area || null; this.room = o.room || null; this.fixedWaves = o.compositions || null;
    this.wave = 0; this.waveT = 0; this.members = new Set(); this.pendingSet = new Set(); this.waveSize = 1; this.lowT = 0; this.started = false; this.done = false; this.log = [];
  }
  /** Budget for a wave (escalates by depth, intensity and wave index). */
  budget(waveIdx = this.wave) { const o = this.o; return o.baseBudget + this.depth * o.budgetPerDepth + this.intensity * o.budgetPerIntensity + waveIdx * 1.5; }
  /** Pick a composition [{type}] whose cost fits the budget. Deterministic for a given rng state. */
  compose(budget, waveIdx = 0) {
    const pool = defsFor(this.planet, this.depth); if (!pool.length) return [];
    const out = []; const counts = {}; let left = budget; let ranged = 0; let guard = 0;
    // anchor: first wave always leads with melee fodder so the player reads the room
    const anchor = pool.find((d) => d.type === 'husk') || pool[0];
    if (this.elite && waveIdx === 0) { // guaranteed elite (brute allowed in elite rooms even below its minDepth)
      const elites = defsFor(this.planet, 99).filter((d) => d.elite && d.cost <= budget); const e = elites.length ? this.rng.weighted(elites, (d) => weightFor(d, this.depth, this.intensity)) : null;
      if (e) { out.push({ type: e.type }); counts[e.type] = 1; left -= e.cost; }
    }
    while (left >= 0.5 && guard++ < 64 && out.length < this.o.maxAlive) {
      const cands = pool.filter((d) => d.cost <= left + 1e-6 && (counts[d.type] || 0) < (d.maxPerWave ?? 99)
        && !(d.role === 'ranged' && (ranged + 1) / (out.length + 1) > this.o.maxRangedFrac && out.length >= 2));
      if (!cands.length) break;
      const pick = out.length === 0 && waveIdx === 0 && !this.elite ? anchor : this.rng.weighted(cands, (d) => weightFor(d, this.depth, this.intensity));
      if (pick.cost > left + 1e-6) break;
      out.push({ type: pick.type }); counts[pick.type] = (counts[pick.type] || 0) + 1; left -= pick.cost; if (pick.role === 'ranged') ranged++;
      if (pick.type === 'swarmling' && left >= 0.5 && counts.swarmling < (pick.maxPerWave ?? 4)) { out.push({ type: 'swarmling' }); counts.swarmling++; left -= 0.5; } // swarmlings come in pairs
    }
    return out;
  }
  start() {
    if (this.started) return this; this.started = true; if (!this.sys.directors.includes(this)) this.sys.directors.push(this);
    this.sys.setIntensity(this.intensity, this.depth); this.spawnWave(); return this;
  }
  spawnWave() {
    let comp = this.fixedWaves?.[this.wave] ?? this.compose(this.budget(), this.wave);
    if (!this.fixedWaves) { // spread the room's enemy cap over its waves (elite stays first)
      const left = this.maxEnemies - this.spawnedTotal; const per = Math.max(1, Math.ceil(left / Math.max(1, this.waveCount - this.wave)));
      comp = comp.slice(0, Math.max(1, Math.min(per, left)));
    }
    this.spawnedTotal += comp.length;
    const pts = this.spawnPoints(comp.length); let n = 0;
    comp.forEach((c, i) => {
      const pt = pts[i]; if (!pt) return; n++;
      const p = this.sys.queueSpawn(c.type, pt.x, pt.z, this.o.spawnTelegraph + i * this.o.spawnStagger, { aggro: true, depth: this.depth, intensity: this.intensity, onSpawn: (e) => { this.pendingSet.delete(p); this.members.add(e); } });
      this.pendingSet.add(p);
    });
    this.log.push({ wave: this.wave, comp: comp.map((c) => c.type), placed: n, budget: this.budget() });
    this.waveSize = Math.max(1, n);
    this.sys.emit('encounter:wave', { director: this, wave: this.wave, total: this.waveCount, types: comp.map((c) => c.type) });
    this.wave++; this.waveT = 0;
  }
  /** Safe spawn points: walkable, away from the player (min..max dist), spaced, inside the area. */
  spawnPoints(n) {
    const col = this.sys.col; const t = this.sys.target(); const o = this.o; const pts = [];
    const area = this.area || (col ? { minX: col.originX, minZ: col.originZ, maxX: col.originX + col.width * col.cellSize, maxZ: col.originZ + col.height * col.cellSize } : { minX: -15, minZ: -15, maxX: 15, maxZ: 15 });
    if (t && this.sys.flow) this.sys.flow.update(t.pos.x, t.pos.z, 0);
    const px = t ? t.pos.x : (area.minX + area.maxX) / 2, pz = t ? t.pos.z : (area.minZ + area.maxZ) / 2;
    const ok = (x, z, minD) => {
      if (x < area.minX + 1 || z < area.minZ + 1 || x > area.maxX - 1 || z > area.maxZ - 1) return false;
      if (col && col.overlaps(x, z, 1.0)) return false;
      const d = Math.hypot(x - px, z - pz); if (d < minD || d > o.maxSpawnDist) return false;
      for (const p of pts) if (Math.hypot(p.x - x, p.z - z) < o.spawnSpacing) return false;
      for (const e of this.sys.list) if (e.alive && Math.hypot(e.pos.x - x, e.pos.z - z) < e.radius + 1) return false;
      if (col && this.sys.flow && !isFinite(this.sys.flow.distAt(x, z)) && t) return false; // reachable from the player
      return true;
    };
    for (let relax = 0; relax < 3 && pts.length < n; relax++) {
      const minD = o.minSpawnDist * (1 - relax * 0.25);
      for (let k = 0; k < 160 && pts.length < n; k++) {
        const x = area.minX + this.rng.next() * (area.maxX - area.minX), z = area.minZ + this.rng.next() * (area.maxZ - area.minZ);
        if (ok(x, z, minD)) pts.push({ x, z });
      }
    }
    return pts;
  }
  aliveCount() { let n = 0; for (const e of this.members) { if (e.alive) n++; else this.members.delete(e); } for (const p of this.pendingSet) if (!this.sys.pending.includes(p)) this.pendingSet.delete(p); return n + this.pendingSet.size; }
  update(dt) {
    if (!this.started || this.done) return;
    this.waveT += dt; const alive = this.aliveCount();
    if (this.wave < this.waveCount) {
      const threshold = Math.max(1, Math.floor(this.waveSize * this.o.nextWaveAlive));
      if (alive <= threshold) this.lowT += dt; else this.lowT = 0;
      if (this.lowT >= this.o.restBeat || this.waveT > this.o.waveTimeout) { this.lowT = 0; this.spawnWave(); }
    } else if (alive === 0) {
      this.done = true; this.sys.emit('encounter:clear', { director: this, room: this.room });
      if (this.room) this.sys.emit('room:clear', { room: this.room });
      const i = this.sys.directors.indexOf(this); if (i >= 0) this.sys.directors.splice(i, 1);
    }
  }
  stop() { this.done = true; const i = this.sys.directors.indexOf(this); if (i >= 0) this.sys.directors.splice(i, 1); }
}

function weightFor(d, depth, intensity) {
  const base = { husk: 5, warden_spitter: 3, swarmling: 2.5, sentinel: 2, brute: 1.2, mirror_acolyte: 1.5 }[d.type] ?? d.weightHint ?? 2;
  return (base ?? 2) * (d.role === 'heavy' ? 1 + depth * 0.2 + intensity : 1) * (d.role === 'swarm' ? 1 + intensity * 0.5 : 1);
}
export { COLORS };
