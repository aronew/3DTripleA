# ASH CIRCUIT — Technical Architecture & Contracts

Stack: **Three.js 0.187 + Vite 8, plain ES modules (JSDoc), Vitest** for logic tests, **Playwright + SwiftShader** for runtime capture.
All models, animation, textures and audio are **procedurally authored in code** (no external assets) → clean provenance.

Target platform: desktop browser with a discrete/integrated GPU at 1080p/60. The dev container has no GPU — runtime
checks run on SwiftShader (CPU WebGL2), which is ~10–30× slower; perf numbers from it are a pessimistic proxy and must be
labelled as such. Budgets (GPU target): ≤ 350 draw calls, ≤ 1.2M tris visible, ≤ 1 shadowed directional + ≤ 6 shadowless
point lights affecting a pixel region, ≤ 2 ms post, JS sim ≤ 3 ms/frame with 30 enemies.

## Run
```
npm i
npm run dev            # http://localhost:5173/?scene=title|hub|lab|dungeon&seed=…&planet=…
npm test               # vitest logic tests
node tools/capture.mjs --url "http://localhost:5173/?scene=lab" --out captures/tmp/x.png --w 960 --h 540 [--script tools/scripts/foo.mjs]
npm run build          # dist/ static build
```
A single shared dev server runs on :5173 (HMR off — reload per capture). Don't start another on that port.

## Directory ownership (one owner per path; others request changes via their report)
| Path | Owner |
|---|---|
| `src/core/`, `src/main.js`, `src/render/renderer.js` (API), `src/scenes/sceneManager.js`, `src/debug/`, `tools/capture.mjs` | Lead / integration |
| `src/game/player/`, `src/game/combat/`, `src/game/weapons/`, `src/render/camera.js`, `src/game/world.js`, `src/scenes/labScene.js` | A — Player, combat, camera |
| `src/art/characters/` (hunter + enemy + boss models, rigs, procedural animation) | B — Characters & animation |
| `src/game/enemies/` (AI, enemy defs, bosses, encounter director) | C — Enemies & encounters |
| `src/art/env/`, `src/art/materials/`, renderer post/grade tuning | D — Environment art, materials, lighting |
| `src/fx/`, `src/audio/` | E — VFX, technical art, audio |
| `src/meta/` (items, loot, inventory, progression, quests, economy, save) | F — RPG systems |
| `src/world/` (procedural generation, planets data, dungeon assembly), `src/scenes/dungeonScene.js` | G — Procedural dungeons |
| `src/ui/`, `src/scenes/titleScene.js`, `src/scenes/hubScene.js` | H — UI / hub (wave 2) |
| `tests/` | each owner adds `tests/<area>.*.test.js` |

## Coordinate & scale conventions
- Y up. Gameplay lives on the XZ plane at y=0. **1 unit = 1 metre.** Hunter is 1.8 m tall, collision radius 0.4.
- Facing angle `facing` (radians): direction vector = `(sin(facing), cos(facing))` in (x, z). `mesh.rotation.y = facing`.
- Camera: elevated 3/4 perspective, FOV ~35–40°, pitch ~55°, distance ~18–22 m, looking down −Z-ish ("up" on screen = −Z world).
  Screen-space input (x right, y up) maps to world as `x → +X`, `y → −Z` (rotate by camera yaw if yaw ≠ 0).

## Shared runtime context `ctx`
`ctx.events` (EventBus) · `ctx.input` (Input) · `ctx.settings` · `ctx.gfx` (Graphics: `.renderer`, `.screenFlash(color,a)`) ·
`ctx.scenes` · `ctx.engine` (`addHitstop(s)`, `timeScale`) · `ctx.audio` · `ctx.fx` · `ctx.meta` · `ctx.ui`.
Subsystem installers `src/{audio,fx,meta,ui}/index.js` default-export `install(ctx)` and set `ctx.<name>`.
Fixed simulation step = 1/60 s. Gameplay must be deterministic given seed + inputs (use `RNG` from `src/core/rng.js`, never `Math.random` in sim).

## GameWorld (src/game/world.js — owner A)
Shared runtime for any combat space (lab, dungeon). Holds:
`scene: THREE.Scene, collision: CollisionWorld, player, enemies: Entity[], projectiles, hitboxes, pickups, cameraRig, time, rng`.
API: `addEntity(e)`, `removeEntity(e)`, `spawnProjectile(def)`, `queryCircle(x,z,r,team)`, `fixedUpdate(dt)`, `update(realDt)`.
Scenes (lab/dungeon/hub) own a GameWorld and forward updates.

## Entity contract (player and enemies)
```
{ id, kind:'player'|'enemy'|'boss'|'prop', team:'player'|'enemy'|'neutral',
  pos: THREE.Vector3 (y=0), vel: THREE.Vector3, radius, facing, mass,
  hp, maxHp, poise, maxPoise, armor, resist:{physical,ember,arc,void}, statuses: Map,
  alive, invulnerable (bool, e.g. i-frames), superArmor (bool), rig (CharacterRig), root (Object3D),
  takeHit(hit) -> {damage, killed, staggered, blocked} }
```
**Hit** (`src/game/combat/damage.js`, pure & unit-tested):
`{ attacker, damage, element:'physical'|'ember'|'arc'|'void', poiseDamage, knockback (m/s impulse), dir:{x,z}, hitstop (s),
   status?:{id, stacks, duration}, crit?:bool, tags:Set|string[] }`
Elements → statuses: ember = **Burn** (DoT, stacks), arc = **Shock** (chains, slows), void = **Corrode** (armor shred, amplifies damage).
Hitboxes: sector (arc), circle, capsule (line w/ radius). Each hitbox instance hits a target at most once. Gameplay
hitboxes are **independent of VFX meshes**; a debug overlay (`?debug=hitboxes`) draws them.

## CharacterRig contract (src/art/characters — owner B)
```
createHunter(opts) / createEnemyModel(type, opts) / createBossModel(type) -> CharacterRig
CharacterRig = {
  root: THREE.Object3D,            // place at entity pos, rotation.y = facing
  sockets: { hand_r, hand_l, back, head, chest, muzzle? } (Object3D),
  height, radius,
  update(dt, state)                // gameplay-driven, called every rendered frame
  attach(object3d, socketName), detach(object3d),
  setTint(color, amount)           // hit flash etc.
  clips: string[]                  // supported action names
}
state = { speed (m/s), maxSpeed, moveLocal:{x,z} (dir in character space, for strafing),
          turnRate, grounded:true,
          action: { name, t /*0..1 normalized*/, phase:'windup'|'active'|'recover' } | null,
          hitReact: { dirLocal:{x,z}, strength, t } | null,   // additive flinch
          stagger: bool, dead: bool, deathT, dash:{t}|null, aimLocal?:{x,z} }
```
Animation is **sampled from gameplay-normalized time** (`action.t`) so swings are always in sync with hitboxes.
Required hunter clips: idle, run (blend by speed, stride-matched to avoid foot sliding), start/stop lean, turn, dash,
light1-3, heavy (charge + release), special, ranged, hit (additive), stagger, death, interact, heal.

## Event names (emitted by gameplay; FX/audio/UI subscribe — never the reverse dependency)
`hit {target, attacker, hit, result, point}` · `death {entity}` · `attack:start {entity, attackId, weapon}` ·
`attack:active {entity, attackId, hitbox}` · `swing {entity, weapon, attackId, arc:{radius, angle, from, to}, t}` ·
`dash {entity, from, to}` · `telegraph {entity, shape:{type, x,z, r, angle, facing, len, width}, duration, color}` ·
`projectile:spawn/impact {proj}` · `status:apply {target, id}` · `footstep {entity, pos}` · `player:damaged {hit}` ·
`player:death` · `pickup {item}` · `loot:drop {item, pos}` · `boss:phase {boss, phase}` · `room:clear {room}` ·
`camera:shake {strength, duration}` · `ui:toast {text}`.

## Scenes
`title` → `hub` (The Last Ember) → `dungeon?planet=…&seed=…` → back to `hub`. `lab` = combat laboratory with spawning/tuning panel.
URL params pass straight to `scene.enter(params)`.

## Automation surface (`window.__game`)
`go(scene, params)`, `step(n)`, `setManual(bool)`, `control({move:[x,y], aimPoint:[x,z], held:[…]})`, `press(action)`,
`stats()`, `frameTimes()`, `errors`, `scene()`. Owners extend via `window.__game.<area> = {...}` (e.g. `__game.lab.spawn('husk', 3)`).

## Persistence
Settings: `localStorage['ashcircuit.settings.v1']`. Save slots: `localStorage['ashcircuit.save.<slot>']`, JSON with
`version` field and migration chain (`src/meta/save.js`). What persists after death: Ember Shards (meta currency), unlocked
weapons/blueprints, hub upgrades, quests, codex. Lost on death: run-only Scrip, uncommitted run loot (except one item chosen
at the Reliquary), run boons.
