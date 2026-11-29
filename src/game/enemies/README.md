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
  Hit test pads the target radius by 0.6× (standing just outside the decal is safe).
- Attack tokens (`tokens.js`): melee ≤ 2 (3 at intensity ≥ 0.7, min 0.3 s between grants), heavy ≤ 1, ranged ≤ 2 (0.45 s gap), explode ≤ 2.
  Enemies off-screen are denied tokens (they wait). Waiting melee circle on spread flank angles.
- Test `tests/enemies.fairness.test.js` asserts every hit on the player was preceded by a same-attacker telegraph of ≥ the class minimum.

## Balance (base values, depth 0; HP ×(1+0.12·depth+0.15·intensity), damage ×(1+0.07·depth+0.1·intensity))
| Enemy | Tier | Cost | HP | Armor | Poise | Speed m/s | Radius | Attack | Range m | Aim+Tele s | Active s | Recover s | CD s | Dmg | Shape |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| husk | fodder | 1 | 60 | 0 | 18 | 4.3 | 0.45 | swipe → swipe2 | 0–2.1 | 0.2+0.5 / 0.12+0.45 | 0.12 | 0.25 / 0.85 | 1.6 | 8 / 9 | sector r2.2 110° / r2.3 120° |
| warden_spitter | standard | 2 | 45 | 0 | 14 | 3.6 | 0.42 | orb | 3.5–13 | 0.25+0.5 | 0.1 | 0.5 | 2.0 | 10 +Burn | lane w0.8, orb 6.5 m/s r0.38 |
| | | | | | | | | fan (3) | 3–9.5 | 0.25+0.6 | 0.1 | 0.7 | 3.2 | 7 ×3 +Burn | 3 lanes ±18°, 7 m/s |
| brute | elite | 5 | 260 | 25 | 90 | 2.8 | 0.95 | charge (super armor) | 4.5–13 | 0.3+0.95 | ≤1.3 | 0.9 (wall: 2.2 stun) | 4.5 | 22 | lane w2.1, 13 m/s, clipped at walls |
| | | | | | | | | pound (super armor) | 0–3 | 0.2+0.85 | 0.1 | 1.0 | 3.0 | 18 + ring 10 | circle r2.9 + ring wave 2.9→6.2 in 0.45 s |
| swarmling | fodder | 0.5 | 14 | 0 | 4 | 6.2 | 0.32 | explode (rooted) | 0–1.8 | 0.05+0.8 | 0.08 | – | – | 16 +Burn | circle r2.2, self-destructs |
| sentinel | standard | 3 | 140 | 20 | 60 | 2.7 (turn 2.4 rad/s) | 0.6 | lance | 0–3.4 | 0.3+0.6 | 0.15 | 0.8 | 1.8 | 15 | lane len3.9 w1.0; front 120° shield: 25% dmg, 30% poise |

Spawn minDepth: husk/spitter/swarmling 0, sentinel/brute 1. Punish: staggered or wall-stunned targets take ×1.25 (boss ×1.4).

### The Anvil Sovereign (boss, tier boss)
HP 2400 · armor 30 · resist phys 10% / ember 60% · stagger bar 320 (break → 3.2 s stagger) · radius 1.6 · speed 2.3 (×1.25 enraged).
Phase thresholds 66% / 33%, 1.8 s invulnerable transition, `boss:phase` emitted. Patterns (cycle, melee entries walk up to 2.5 s then swap to a wave):
- P1 `slam, sweep, wave, slam, wave` · P2 `slam, vents, sweep, summon, wave, vents` · P3 `combo, wave5, vents, combo, sweep, wave5` + arena ring every 9 s.

| Attack | Aim+Tele s | Recover s | Dmg | Shape |
|---|---|---|---|---|
| slam | 0.35+1.0 | 1.1 | 25 | circle r3.4, 3.4 m ahead |
| sweep | 0.3+1.0 | 1.0 | 20 | sector r6.4, 200° |
| wave / wave5 | 0.3+0.9 / 0.25+0.85 | 0.9 / 0.8 | 15 +Burn each | 3 / 5 lanes w1.6, waves 11 m/s pierce |
| vents (P2+) | 0.3+1.1 | 0.6 | 14 +Burn | 4 (6 in P3) circles r1.7, one under the player; persist through stagger |
| summon (P2+) | 0.25+1.0 | 0.8 | – | 2 husk + 2 swarmling via spawn telegraphs, ≤5 minions |
| combo (P3) | 0.25+0.8 → 0.25+0.75 → 0.2+0.8 | 0.25/0.25/1.4 | 22/22/20 | slam, slam, 220° sweep |
| arena ring (P3) | 1.2 | – | 12 +Burn | ring from arena r−3.2 to r+2 (arena = median wall clearance, ≤13 m) |

### Encounter director
Budget = 5 + 1.6·depth + 5·intensity + 1.5·waveIndex. Waves = min(3, 1 + ⌊depth/3⌋ + (intensity>0.6)). Next wave when alive ≤ 30% of
the wave (≥1) after 2.5 s, or after 28 s. Spawns: 0.9 s ground telegraph (+0.18 s stagger per spawn), 6.5–15 m from the player
(relaxed to 4.9 / 3.3 m if the room is small), walkable, flow-field reachable, 1.8 m apart. Ranged ≤ 50% of a wave; first wave leads with a husk.
