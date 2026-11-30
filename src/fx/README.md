# src/fx — Combat VFX (owner: E)

`install(ctx)` sets `ctx.fx` (class `FX`) and subscribes to `ctx.events`. Gameplay never calls FX directly, except:
- `ctx.fx.attachToScene(scene)` (optional; FX also attaches itself on `scene:entered` from `ctx.scenes.current.scene`)
- `ctx.fx.createProjectileVisual(proj)` — GameWorld hook: returns an empty holder so the world skips its stand-in mesh
  (returns `null` for `kind:'wave'`/beam projectiles, which keep the world's mesh).

Ticking: an invisible driver mesh in the FX root runs `fx.update(dt, camera)` from `onBeforeRender`, once per scene render.
dt = real time (keeps animating through hit-stop), or `fixedTick count × 1/60` when `engine.manualStep` (deterministic captures).

## Events consumed
| Event | Payload fields used | Visual |
|---|---|---|
| `swing` | `entity.pos/facing`, `facing`, `weapon` (id or `{element}`), `attackId`, `kind`, `arc {radius, from, to, angle, duration?, absolute?}`, `t` (active-window seconds → sweep time) | annular ribbon trail swept from→to (angles relative to facing unless `arc.absolute`); player = cyan-white, ember weapon = molten orange, void = violet, enemies = dim orange-crimson |
| `hit` | `target`, `attacker`, `hit {element, crit, dir, hitstop, poiseDamage, tags}`, `result {damage, killed, blocked}`, `point` | velocity-stretched spark burst, star flash card, directional slash (melee only), ground shock ring; heavy = ×1.45; crit = gold 6-ray pop + shards + gold ring; kill = ember burst + 0.3 s point light; `rig.setTint` hit flash; damage number. `tags: dot/status/tick` → tiny tick only |
| `telegraph` | `entity`, `shape {type: circle/ring/sector(cone)/line(capsule)/rect, x, z, r, inner, angle (full), facing, len, width}`, `duration`, `color?`, `follow?` | SDF ground decal; crimson→orange fill sweeps centre→edge (line: origin→end), bright leading edge, crisp outline, release flash. `settings.highContrastTelegraphs` → white outline + dark keyline + animated hatching |
| `telegraph:cancel` | `id` or `entity` | fades that telegraph (by id) or the entity's decals |
| `dash` | `entity`, `from`, `to` | ground streak + 3 hooded afterimage silhouettes + dust puff + motes |
| `footstep` | `entity`, `pos` | subtle dust puff (bigger for bosses) |
| `projectile:spawn` / `:impact` / `:expire` | `proj` (`pos` Vector3 or `x/y/z`), `visual` (`ember_orb`/`arc_bolt`/`void_orb`/`ember_bolt` or `{color, core, size, trail, intensity, particle}`), else derived from `element`/`team`; `aoe`/`explode` | shader orb core+glow, camera-facing ribbon trail, trailing embers; impact flash/sparks (+ring/light if AoE) |
| `status:apply` | `target`, `id` (burn/shock/corrode), `duration?` | Burn: rising embers · Shock: jagged arc crackle cards + sparks · Corrode: violet drips + motes. Lasts while `target.statuses.has(id)` (≤30 s) |
| `death` | `entity` (kind `boss` → bigger + screen flash) | ember dissolve burst, cooling scorch decal, light |
| `boss:phase` | `boss` | crimson shock ring, ember column, screen flash |
| `gun:fire` | `entity`, `weapon`, `muzzle {x,y,z}`, `dir {x,y?,z}`, `kind` rifle/pistol/scatter/beam/cannon, `element?`, `range?`, `to?`, `pellets?`, `spread?`, `hit?` | muzzle star + forward cone, travelling hitscan tracer (rifle/pistol), pellet fan + smoke (scatter), continuous wobbling beam refreshed per fire tick (beam), brass shell ejection, impact sparks at `to`. Player = cyan/white, ember variant = cyan halo + molten core, enemy guns = orange-red |
| `gun:beam:stop` / `gun:overheat` / `gun:reload` | `entity` | end beam / steam vent + hot sparks / small vent |
| `scene:leaving` / `scene:entered` | | clear all effects / re-attach |

Settings honoured live: `damageNumbers`, `highContrastTelegraphs`, `flashes` (screen flashes only via `ctx.gfx.screenFlash`), `reducedMotion` (×0.6 particles), `quality:'low'` (×0.5 particles). FX never emits `camera:shake`.

## Budgets / tech
Everything pooled and created once: 2 GPU particle systems (InstancedBufferGeometry, analytic ballistic motion in the vertex
shader — CPU only writes a ring-buffer slot per emit), 8 shader card pools, 10 trails, 24 telegraphs, 24 projectile trails,
2 persistent point lights (intensity 0 when idle, so no shader recompiles), 32 pooled DOM damage numbers. Only visible items
draw (≈1 draw call each). No textures. Telegraph-competing ground rings dim to 45 % while any telegraph is live.

Viewer: `http://localhost:5173/tools/viewers/e_fx.html?fx=all|swing|impact|telegraph|dash|projectile|status|death|numbers[&hc=1]`
(`&manual=1&t=1.2` = deterministic snapshot; `tools/viewers/e_sheet.sh <mode> <t0> <steps> <prefix>` makes contact sheets).
Tests: `tests/fx.system.test.js`.

## Readability rules (critic round 1)
- Telegraph interior alpha ≤ 0.2 (hatched texture), progress = bright sweeping front + short trailing band, crisp outline;
  release pulse lasts 1 frame and the decal is gone ~3 frames after the hit lands (V1-01, G1-17).
- Player-dealt FX are cyan/white (trails, sparks, flash, slash, ring, kill spark, projectiles); the weapon element adds only a
  secondary layer (outer trail tint, a few element sparks). Orange = ember/hazards, crimson/red = enemy threat (V1-04).
- Impact flash: on the attacker-facing surface, radius ≤ 0.95 × target radius, ≈2 frames at full (V1-10).
- Damage numbers: same-target hits within 0.38 s merge into a rolling total; otherwise stack upward; random spread (V1-09).
- Normal-enemy kill/death ember bursts ≤ 0.45 s (V1-12).
