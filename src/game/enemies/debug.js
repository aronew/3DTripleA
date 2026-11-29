// window.__game.enemies = { spawn, killAll, toggleAI, boss, director, list, tokens, debugHitboxes }
export function installEnemyDebug(sys) {
  if (typeof window === 'undefined' || !window.__game) return;
  const api = {
    sys,
    /** spawn(type, n=1, x?, z?) — default: ring 7 m around the player, through spawn telegraphs unless {instant:true}. */
    spawn(type = 'husk', n = 1, x, z, opts = {}) {
      const t = sys.target(); const out = [];
      for (let i = 0; i < n; i++) {
        let px = x, pz = z;
        if (px == null) { const a = (i / Math.max(1, n)) * Math.PI * 2 + 0.3; px = (t?.pos.x ?? 0) + Math.sin(a) * 7; pz = (t?.pos.z ?? 0) + Math.cos(a) * 7 - 0; }
        if (opts.instant) out.push(sys.spawn(type, px, pz, { aggro: true })); else out.push(sys.queueSpawn(type, px, pz, 0.8, { aggro: true }));
      }
      return out.length;
    },
    spawnBoss(type = 'anvil_sovereign', x, z) { const t = sys.target(); return !!sys.spawnBoss(type, x ?? (t?.pos.x ?? 0), z ?? ((t?.pos.z ?? 0) - 8)); },
    killAll: () => sys.killAll(),
    toggleAI: (on) => { sys.setAI(on ?? !sys.aiEnabled); return sys.aiEnabled; },
    boss: () => sys.boss?.ui?.() ?? null,
    list: () => sys.list.map((e) => e.info()),
    tokens: () => ({ melee: sys.tokens.count('melee'), ranged: sys.tokens.count('ranged'), heavy: sys.tokens.count('heavy'), explode: sys.tokens.count('explode'), peak: { ...sys.tokens.peak } }),
    stats: () => ({ ...sys.stats, alive: sys.aliveCount() }),
    debugHitboxes: (on = true) => { if (sys.views) sys.views.debugHitboxes = on; return on; },
  };
  window.__game.enemies = api;
}
