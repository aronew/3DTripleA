# Enemies, bosses & encounters (owner C)

`index.js` exports: `ENEMY_DEFS`, `BOSS_DEFS`, `PROJECTILE_DEFS`, `TELEGRAPH_MIN`, `spawnEnemy(world,type,x,z,opts)`,
`spawnBoss(world,type,x,z,opts)`, `EncounterDirector`, `getEnemySystem(world)`, `getBossInfo(world)`, `registerEnemyDef(def)`, `preloadEnemyModels()`.

## Integration
- One `EnemySystem` per GameWorld (`getEnemySystem(world, {ctx})`, also set as `world.enemySystem`). With `ctx.engine` present it
  auto-steps on `ctx.events 'fixedTick'`; otherwise call `sys.fixedUpdate(dt)` after `world.fixedUpdate(dt)` (see `harness.js`).
- Enemies are **unmanaged** GameWorld entities (`worldManaged:false`): they integrate movement/knockback through `CollisionWorld`,
  separate among themselves, tick statuses with `combat/damage.js` `tickCombatant`, and take damage via `computeDamage`.
  Their hits on the player go through `world.dealHit` (hit / player:damaged / hitstop events from A).
- Enemy projectiles are simulated here (travel exactly the telegraphed lane) and rendered by FX via `proj.visual` + `projectile:spawn`.
- Models: B's `createEnemyModel(type)` / `createBossModel(type)` from `src/art/characters/*.js` when exported; otherwise a placeholder rig.
  Rig `state.action.name` = attack id below; `phase` ∈ windup (aim+telegraph) / active / recover; `stagger` also true while wall-stunned.
- Events emitted: `telegraph {id, entity, shape, duration, color, attackId, weight}`, `telegraph:cancel {id, entity}`, `attack:start`,
  `attack:active`, `death {entity, hit, cause}`, `status:apply`, `status:tick`, `footstep`, `camera:shake`, `projectile:spawn/impact`,
  `boss:spawn`, `boss:phase {boss, phase}`, `boss:summon`, `boss:ring`, `boss:defeated`, `enemy:spawning`, `enemy:stagger`,
  `enemy:wallImpact`, `hazard:erupt`, `encounter:wave`, `encounter:clear`, `room:clear {room}` (when the director was given a room), `ui:toast`.
- Debug: `window.__game.enemies = { spawn(type,n,x,z,{instant}), spawnBoss(), killAll(), toggleAI(on), boss(), list(), tokens(), stats(), debugHitboxes(on) }`.

## State machine
`spawn` (0.55 s, invulnerable) → `idle`/`patrol` → `alert` (0.35 s) → `approach` ⇄ `reposition` → `attack` [aim (tracks) → telegraph
(shape locked = hitbox) → active → recover/punish] ; interrupts: `flinch` (small), `stagger` (poise break), wall-stun (brute) ; `dead`.
Navigation: straight line when a clearance capsule is free, else a shared Dijkstra flow field toward the player (string-pulled),
stuck detection → sidestep nudge. Shock slows movement/turning (`moveMult`) and lengthens recovery; telegraphs never shrink.

## Fairness rules
- Every telegraph ≥ 0.45 s (small), 0.6 s (medium), 0.7 s (heavy/boss); ground shape == hitbox (`shapes.js`, line = capsule like the FX decal).
  Hit test pads the target radius by 0.6× (standing just outside the decal is safe). Static (world-locked) hitboxes live ≤ 0.1 s after
  the decal ends (`STATIC_HIT_WINDOW`) — no invisible lingering danger. Charges keep a `<id>_lane` telegraph up while travelling.
- Being inside a hitbox/projectile while invulnerable emits `evade` once per source (via `world.dealHit`), and consumes it.
- Attack tokens (`tokens.js`): melee ≤ 2 (3 from depth ≥ 1 or intensity ≥ 0.7; grant gap 0.3 s / 0.2 s), heavy ≤ 1, ranged ≤ 2 (0.45 s gap),
  explode ≤ 2. Punish: while the player is in attack recovery / heal / hurt / charge the grant gap is waived and the (decal-less) aim is halved —
  telegraphs never shrink. Off-screen enemies are denied tokens (they wait).
- Hit reactions: small enemies flinch on **poise break** (not on every hit), then get 1.4–1.6 s flinch immunity so rapid-fire guns can't
  stunlock; the last 0.25 s of a telegraph + the active window are a commit window (no flinch, ×0.3 knockback). Big enemies stagger on poise break;
  super-armor windows (brute charge/pound, sentinel rush) can't be broken.
- `tests/enemies.fairness.test.js` asserts every hit on the player was preceded by a same-attacker telegraph of ≥ the class minimum.

## Pressure tools (round 2)
- **Gap-closers:** husk `leap` (lands on your position at lock, 0.6 s circle, flight happens inside the telegraph); sentinel `rush` (shield lane charge).
- **Punish standing still:** spitter `mortar` (lobbed circle on your position, 0.9 s) — preferred when the target is still or far.
- **Projectile blocker:** `mirror_acolyte` — 110° frontal mirror absorbs player projectiles (tag `projectile`, 0 dmg, emits `enemy:reflect`),
  stores charge (max 6) and answers with a telegraphed `mirror_burst` fan (3 + charge/2 lanes, max 5). Flank or melee it.

## Balance (base values, depth 0; HP ×(1+0.12·depth+0.15·intensity), damage ×(1+0.07·depth+0.1·intensity))
| Enemy | Tier | Cost | minDepth | HP | Armor | Poise | Speed | Attacks (aim+tele s · dmg · shape) |
|---|---|---|---|---|---|---|---|---|
| husk | fodder | 1 | 0 | 85 | 0 | 18 | 4.5 | swipe 0.2+0.5·10 sector r2.2 110° → swipe2 0.12+0.45·11 r2.3 120° (recover 0.85) · leap 4.2–7.5 m 0.2+0.55·9 circle r1.5 (CD 4.5) |
| warden_spitter | standard | 2 | 0 | 60 | 0 | 14 | 3.6 | orb 0.25+0.5·12 lane w0.8 (6.5 m/s) · fan 0.25+0.6·7×3 ±18° · mortar 0.3+0.9·11 circle r1.6 on target (CD 4) |
| brute | elite | 5 | 1 | 320 | 25 | 90 | 2.8 | charge 0.3+0.95·26 lane w2.1 13 m/s, wall-stun 2.2 s · pound 0.2+0.85·18 circle r2.9 + wave 2.9→5.2 m in 0.22 s, band 0.6, 10 dmg |
| swarmling | fodder | 0.5 | 0 | 22 | 0 | 4 | 6.2 | explode 0.05+0.8·16 circle r2.2 (rooted, self-destruct); ≤ 4 per wave |
| sentinel | standard | 3 | 0 | 170 | 20 | 60 | 2.7 | lance 0.3+0.6·18 lane 3.9×1.0 · rush 0.3+0.7·14 lane w1.4 10 m/s; front 120° shield 25% dmg |
| mirror_acolyte | standard | 3 | 0 | 90 | 10 | 40 | 3.0 | mirror_burst 0.3+0.65·7×(3–5) (needs 2 charge) · palm 0.2+0.6·9 circle r2.0, knockback 11 |

Punish: staggered or wall-stunned targets take ×1.25 (boss ×1.4). Elite-capable (for elite rooms): brute, sentinel, mirror_acolyte.

### The Anvil Sovereign (boss, tier boss)
HP 2100 · armor 30 · resist phys 10% / ember 60% · stagger bar 320 (break → 3.2 s) · radius 1.6 · speed 2.3 (×1.25 enraged).
Phase thresholds 66% / 33%, 1.8 s invulnerable transition (`boss:phase`). Gaps between patterns 0.35 / 0.25 / 0.15 s.
Melee entries walk up to 1.6 s then swap to a wave. `track` slams land on the target's position at lock (clamped 2.2–7.5 m);
`lunge` snaps to where the player ended up after the sweep (dash landing point) and rushes through it.
- P1 `slam, sweep→lunge, wave, slam_delay, sweep→lunge, vents, wave`
- P2 `slam_c→slam_track, vents, sweep→lunge, summon, slam_vents, wave, slam_delay, sweep→lunge, slam_vents` + arena ring every 12 s
- P3 `combo_slam1→combo_slam2→combo_sweep→lunge, wave5, slam_vents, summon3, sweep→lunge, slam_delay, combo…, slam_vents, wave5` + ring every 9 s

| Attack | Aim+Tele s | Dmg | Shape |
|---|---|---|---|
| slam / slam_c / slam_track | 0.35+0.8 / 0.3+0.8 / 0.2+0.75 | 16 / 15 / 14 | tracked circle r3.0 (2.8) |
| slam_delay (feint) | 0.75+1.25 | 17 | tracked circle r3.4 |
| slam_vents | 0.35+0.85 | 15 (+9 per vent) | tracked circle r2.8 + 4 vents r1.5 around it, erupting 0.25 s later |
| sweep → lunge | 0.3+0.9 → 0.2+0.7 | 12 → 12 | sector r5.6 200° → lane w2.4 to target +1.5 m, 14 m/s |
| wave / wave5 | 0.3+0.8 / 0.25+0.75 | 15 each | 3 / 5 lanes w1.6, waves 11 m/s pierce |
| vents | 0.3+1.0 | 9 +Burn | 4 (6 in P3) circles r1.7, one under the player; persist through stagger |
| summon / summon3 | 0.25+1.0 | – | 2 husk + swarmling + spitter / husk + mirror_acolyte + 2 swarmling via spawn telegraphs, ≤ 4 minions |
| combo (P3) | 0.25+0.75 → 0.2+0.7 → 0.2+0.75 → lunge | 14/14/12/12 | tracked slams, 220° sweep, lunge |
| arena ring (P2+) | 1.2 | 10 +Burn | ring from arena r−3.2 to r+2 (arena = median wall clearance, ≤ 13 m) |

Tuning proxy (`tests/enemies.bossbot.test.js`: 0.28 s reaction, 7 m/s, real dash, no flasks, ~45 DPS): ≈ 78–94% of 120 HP per clear, ~95 s.
The critic's omniscient dodge bot (exact shapes, zero latency) takes ~0 — expected for any fairly telegraphed boss.

### Planets 2–3 (`planets.js`, ids from `src/world/planets.js`)
Ilyth (arc/Shock): drowned_husk, tide_caster (arc orbs + `riptide` piercing tide lanes), shell_brute (140° frontal shell), glass_mite;
boss stub `choir_leviathan`. Varn (void/Corrode): ink_husk, void_scribe (void orbs + `glyph_ring` — a ring around your position, safe in
its eye), tome_brute, glyph_mite; boss stub `eclipsed_archivist`. Bosses reuse the Sovereign framework with re-elemented hits and
planet minions; bespoke patterns are M3 work.

### Encounter director
Depth is **0-based** (first floor = 0; `dungeonScene` passes `depth0 = layout.depth − 1` — keep it). Budget = 5 + 1.6·depth + 5·intensity + 1.5·waveIndex.
Waves = min(3, 1 + ⌊depth/3⌋ + (intensity>0.6)). Elite rooms (`room.type === 'elite'` or `opts.elite`) always lead with an elite-capable enemy.
Next wave after a ≥ 2 s rest beat once alive ≤ 30% of the wave (≥ 1), or after 28 s. Spawns: 0.9 s ground telegraph (+0.18 s per spawn),
6.5–15 m from the player (relaxed to 4.9 / 3.3 m in small rooms), walkable, flow-field reachable, 1.8 m apart. Ranged ≤ 50%; ≤ 4 swarmlings.
RNG = hash(seed, room id, depth) — compositions are stable regardless of prior play. `planet` accepts 1/2/3 or 'kharon'/'ilyth'/'varn'.
