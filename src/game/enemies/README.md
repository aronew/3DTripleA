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
- **Punish standing still:** spitter `mortar` (lobbed circle on your position, 0.9 s) — preferred when the target is still or far; never thrown while the spitter is off-screen.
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
HP 2700 · armor 30 · resist phys 10% / ember 60% · stagger bar 320 (break → 3.2 s) · radius 1.6 · speed 2.3 (×1.25 enraged).
Phase thresholds 66% / 33%, 1.8 s invulnerable transition (`boss:phase`). Gaps between patterns 0.35 / 0.25 / 0.15 s.
`track` slams land on the target's position at lock. **Layered strikes** (kind `multi`): several decals shown together at lock,
resolving at tele + delay (each ≥ 0.7 s), anchored to the target, the boss, or the target's movement — reading all decals gives a safe
line, greedily fleeing the nearest one does not. **Heal punish:** starting a flask within 9 m triggers a fast tracked slam (0.1 + 0.7 s).
- P1 `cascade, judgment, sweep2, wave, slam_delay, judgment, sweep→lunge, cascade, vents`
- P2 `slam_c→slam_track, judgment, hammer_cross, sweep2, summon, slam_vents, cascade, judgment, wave, slam_delay` + arena ring every 12 s
- P3 `combo_slam1→…→lunge, judgment, hammer_cross, wave5, sweep2, summon3, judgment, cascade, combo_slam1, slam_vents` + ring every 9 s

| Attack | Aim+Tele s | Dmg | Shape |
|---|---|---|---|
| judgment | 0.45+0.85 | 22 +Burn | tracked circle r7.4 — needs ≈7.6 m: run at once and dash (≈8.3 m at 0.25 s reaction) |
| cascade | 0.3+0.75 (+0.25, +0.45) | 15 each | circle r3 on you · circle r4.4 around the boss · lane 9×2.6 along your movement |
| sweep2 | 0.3+0.9 (+0.35) | 13 each | sector r5.6 200° · sector r9 110° |
| hammer_cross | 0.3+0.75 (+0.2, +0.4) | 14 +Burn | circle r2.6 on you · circle r4.2 around boss · 4 lanes 7×1.8 radiating from you |
| slam / slam_delay / slam_vents | 0.35+0.8 / 0.75+1.25 / 0.35+0.85 | 16 / 17 / 15 (+9 vents) | tracked circles (vents ring the slam on the escape routes) |
| sweep → lunge | 0.3+0.9 → 0.2+0.7 | 12 → 12 | sector r5.6 200° → lane w2.4 through your landing point |
| wave / wave5 | 0.3+0.8 / 0.25+0.75 | 15 each | 3 / 5 lanes, waves 11 m/s pierce |
| vents · summon(3) · arena ring | 0.3+1.0 · 0.25+1.0 · 1.2 | 9 · – · 10 | as before; summons ≤ 4 minions |
| punish (flask) | 0.1+0.7 | 16 | tracked circle r3 |

Measured (critic `critic_g_dun_fight.mjs` dodge bot, REACT 18/24 frames, 4 dungeon seeds): boss's own attacks dealt 0–41% (mean ≈ 19%)
of max HP; the rest of the damage came from room lava (G). Headless replica (`criticbot.js`, tests/enemies.bossbot): greedy fleeing at
0.3 s takes 120–135 boss damage / 120 s; a decal-reading planner at 0.25 s takes 15–37 → every pattern is avoidable by reading.

### Hit reactions & feel hooks
- Gun micro-freeze (`freezeT`/`hitFreezeT` set by GameWorld): AI + rig held ≤ 0.08 s, at most once per 0.15 s per enemy, never during
  telegraph/active (keeps decal timers in sync).
- Perfect-dodge probe data: every hitbox has `lockedShape`, `start`/`activeAt`, `end`; `sys.recentHitboxes` keeps the last 32 after expiry;
  telegraph events carry `activeAt`; `evade` fires once per hitbox/projectile when the target is invulnerable inside it.

### Planets 2–3 (`planets.js`, ids from `src/world/planets.js`)
Ilyth (arc/Shock): drowned_husk, **tide_caster** (brain `blinker`: kites with arc orbs + `riptide` lanes and *blinks* 6–8 m away through
a 0.45 s destination decal when crowded), shell_brute (140° frontal shell), glass_mite. Boss `choir_leviathan` — signature **Tide Surge**:
4 of 5 parallel 18 m lanes sweep across one after another (0.18 s apart) leaving one random gap.
Varn (void/Corrode): ink_husk, void_scribe (`glyph_ring` around you — safe in its eye), **tome_brute** (`grasp`: 60° cone that *pulls*
you toward it into pound range), glyph_mite. Boss `eclipsed_archivist` — signature **Eclipse Collapse**: a pulling ring (r5.2/2.4) around you,
then its eye collapses 0.55 s later. Both bosses otherwise share the Sovereign framework with re-elemented hits and planet minions.

### Encounter director
Depth is **0-based** (first floor = 0; `dungeonScene` passes `depth0 = layout.depth − 1` — keep it). Budget = 5 + 1.6·depth + 5·intensity + 1.5·waveIndex.
Waves = min(3, 1 + ⌊depth/3⌋ + (intensity>0.6)), then capped: elite rooms ≤ 2 waves / ≤ 14 enemies, normal rooms ≤ 2 waves /
8 + ⌊depth/2⌋ (≤ 12) enemies, spread across the waves. Elite rooms (`room.type === 'elite'` or `opts.elite`) always lead with an elite-capable enemy.
Next wave after a ≥ 2 s rest beat once alive ≤ 30% of the wave (≥ 1), or after 28 s. Spawns: 0.9 s ground telegraph (+0.18 s per spawn),
6.5–15 m from the player (relaxed to 4.9 / 3.3 m in small rooms), walkable, flow-field reachable, 1.8 m apart. Ranged ≤ 50%; ≤ 4 swarmlings.
RNG = hash(seed, room id, depth) — compositions are stable regardless of prior play. `planet` accepts 1/2/3 or 'kharon'/'ilyth'/'varn'.
