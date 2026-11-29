# src/art/characters — hunter, enemies, boss, weapons, procedural animation (owner: B)

Everything is procedural (geometry, canvas textures, animation). Import from `src/art/characters/index.js`.

```js
import { createHunter, createEnemyModel, createBossModel, createWeaponModel } from '../art/characters/index.js';
const rig = createHunter({ weapon: 'ember_glaive' /* | 'riftbreaker_hammer' | null */, sidearm: true });
scene.add(rig.root);                // place at entity pos, rig.root.rotation.y = facing (model faces +Z)
rig.update(dt, state);              // every rendered frame (dt may be 0 during hit-stop)
```

## CharacterRig (ARCHITECTURE.md contract)
| member | notes |
|---|---|
| `root` | Object3D for gameplay to position/rotate. |
| `sockets` | `hand_r, hand_l, back, head, chest, muzzle` (+ hunter `holster`; sentinel `lance_tip`; boss `furnace`). Hunter `muzzle` = arc pistol muzzle (moves with the pistol between holster and left hand). |
| `height, radius, clips, tris` | `clips` lists accepted action names (incl. aliases). |
| `update(dt, state)` | state per contract; extras honoured: `action.bounds=[windupEnd, activeEnd]`, `action.charge`, `deathT` (normalized 0..1; if absent an internal timer is used). |
| `attach(obj, socket)`, `detach(obj)` | object keeps its own local transform relative to the socket. |
| `setWeapon(model, id)` | (hunter) attaches a melee weapon to `hand_r`, selects glaive/hammer clip set by `id` (`glaive`/`hammer`/full ids). |
| `setTint(color, amount)` | hit flash: **additive, fresnel-weighted, white-hot** emissive (never replaces albedo). A call with a higher amount than the previous request triggers a flash that decays to 0 in **80 ms** (real time); repeated calls at the same/lower amount don't extend it; `amount 0` clears. Call once per hit. `setDissolve(a)` 0..1 dissolve with hot edge (call after death). |
| `dispose()` | frees skinned geometry + per-rig materials (textures and weapon geometry are shared/cached). |

**Phase mapping.** Clips are authored with windows `[windupEnd, activeEnd]`. If `action.bounds` is given, gameplay
t is mapped piecewise onto the clip windows (swing contact always matches the active window). Otherwise boundaries are
learned per action name from observed `phase` transitions. Clips without windows (hunter `heavy`) sample `t` directly.
When the same clip is re-entered (t jumps back, e.g. combo_slam1→combo_slam2) a short cross-fade is triggered.

## Hunter (Warden) clips
| action name | notes / timing |
|---|---|
| idle, run (speed blend), start/stop/turn/strafe | procedural: stride-matched gait (planted feet world-locked, ≤1 cm drift measured), lean into accel/turns, feet step when turning in place. `moveLocal` drives strafing/backpedal. |
| `dash` (via `state.dash.t`) | low lunge, glaive trailing, cloak streams back (springs). |
| `light1` | right→left sweep. windows [0.3, 0.5]. |
| `light2` | back sweep left→right. [0.28, 0.5]. |
| `light3` | two-handed thrust (0.25–0.44) into a 360° spin sweep (to 0.7). [0.25, 0.7]. |
| `heavy` | t 0–0.38 charge coil (trembles while `phase==='windup'`), release cleave active ≈0.5–0.64. Aliases `heavy_charge`, `heavy_release`, `charge`. |
| `special` | spinning cast (1.5 turns, runes flare) + ground slam ≈0.72. [0.25, 0.75]. |
| `ranged` | upper-body layer (legs keep running): left hand draws arc pistol from holster, aims, fires ≈0.47, re-holsters. [0.4, 0.55]. |
| hammer set | auto-selected when the melee weapon is a hammer: `light1` (overhead smash), `light2` (horizontal backhand), `light3` (uppercut), `heavy` (charged leaping slam), `special` (shared). Explicit names `hammer_light1..3`, `hammer_heavy` also work. |
| `hit` (via `state.hitReact`) | additive directional flinch (dirLocal = push direction). |
| `stagger` (bool) | looping full-body stagger. |
| death (`dead`, `deathT`) | knees buckle → prone collapse; eye slit fades. |
| `interact`, `heal` | upper-body; heal flares the cyan runes. |

## Enemy action names (for Agent C)
Gameplay attack ids from `src/game/enemies/defs.js` are aliased, so C can pass attack ids directly.

| type | silhouette | canonical clips | accepted aliases | other |
|---|---|---|---|---|
| `husk` (1.65 m) | hunched drone, back-hump vents, long claws | `attack` (right claw, [0.6,0.72]), `attack2` (left claw, [0.4,0.52]), `spawn` | `swipe`→attack, `swipe2`→attack2, `melee` | idle/run, hit, stagger, death |
| `warden_spitter` (floats, 1.85 m) | hooded caster, halo, crimson crystal core, robe tail | `cast` ([0.68,0.75], crystal flares), `attack` (= cast), `attack2` (fan, arms spread, [0.7,0.78]), `spawn` | `orb`→cast, `fan`→attack2, `bolt` | hover/move lean, hit, stagger, death (falls) — `muzzle` socket at the crystal |
| `brute` (2.6 m) | massive slab armour, molten seams, huge fists | `attack` (two-fist pound, [0.62,0.68]), `attack2` (backhand, [0.5,0.62]), `charge` (upper-body shoulder charge, legs keep running, [0.3,0.8]) | `pound`, `slam`→attack, `sweep`→attack2 | hit, stagger, death |
| `swarmling` (0.6 m) | spider-legged ember sac | `explode` (swells + glows, [0.92,0.99]), `attack` (leap bite), `spawn` | `burn`→explode, `bite`, `leap` | scuttle gait, hit, stagger, death (flips) |
| `sentinel` (2.1 m) | tower shield + 2.2 m lance, crest helm, crimson cape | `attack` (lance thrust, [0.55,0.64]), `attack2` (shield bash, [0.45,0.56]), `charge` (couched lance, upper-body) | `lance`, `thrust`→attack, `bash`, `shield`→attack2, `lance_charge` | `lance_tip` socket; hit, stagger, death |

### Boss: `createBossModel('anvil_sovereign')` (~6.2 m forge-priest automaton)
Clips: `idle`, `walk` (locomotion by speed), `slam` ([0.6,0.68]), `sweep` ([0.55,0.7]), `summon` (furnace flares), `phase_transition`
(hunch → rear-up roar, vents blaze, [0.35,0.8]), `stagger`, `death` (knees → topples, furnace dies), `hit`.
Aliases: `attack`, `wave`, `wave5`, `combo_slam1`, `combo_slam2` → slam; `combo_sweep` → sweep; `vents`, `spawn`, `roar` → phase_transition.
Sockets add `furnace` (chest grille) and `hand_r` at the anvil maul face (for impact FX).

## Primary guns (hunter)
`setWeapon(createWeaponModel('ember_rifle'|'scatter_cannon'|'void_lance_beam'), id)` switches the rig to the gun set:
two-handed low-ready locomotion (left hand on the vertical foregrip, `userData.grip2v`), `sockets.muzzle` = the gun muzzle.
Actions (upper-body layers, legs keep running): `gun_aim` (shouldered), `gun_fire` (recoil kick ≈0.16, windows [0.1,0.25];
aliases `fire`, `shoot`), `gun_reload` (left hand off → mag → slam ≈0.62; alias `reload`). `state.aimLocal` twists
chest/spine/weapon toward the aim direction (±70°) whenever a gun is held.

## Palette roles
Player = cyan runes + slate-blue cloak + crimson sash/scarf (emissive). Enemies = `glowThreat`/`glowThreatHot`/`glowCrimson`
(hot red / crimson-magenta) for eyes, vents, cores, seams — deliberately not the hazard orange used by lava/braziers.
Ember weapons (glaive edge, rifle core) keep molten orange; void beam = violet.

## Weapons: `createWeaponModel(id)`
`ember_glaive` (alias `glaive`), `riftbreaker_hammer` (`hammer`), `arc_pistol` (`pistol`), `ember_rifle` (`rifle`), `scatter_cannon` (`scatter`, `cannon`, `shotgun`), `void_lance_beam` (`beam`). Convention (same as A's):
origin = main grip, haft along +Y, edge/striking face toward +Z; pistol barrel +Z. `userData`: `weaponKind`,
`grip2` (left-hand grip y), `sockets.tip/base` (slash trail points), `sockets.muzzle` (pistol). Geometry + materials are
shared between instances — **don't dispose them per instance** (disposing is harmless but forces re-upload).
The rig drives the weapon pose (weapon-space keyframes → right-arm IK with free wrist roll around the haft, left hand IK
onto `grip2`), and the socket is re-solved every frame at the exact grip, so the weapon never detaches.

## Rig toolkit (rig/)
- `skeleton.js` humanoid/chain bone builders; `geometry.js` bevelled boxes, tapered limbs/segments, lathes, extrusions,
  rune strips, `SkinBuilder` (per-material merge into one SkinnedMesh, rigid or joint-blended weights, metre-scale UVs =
  constant 256 px/m texel density); `textures.js` cached tileable canvas textures (cloth weave, leather, metal wear +
  scratches, stone, chitin; albedo/roughness/normal) + rune glyph strip; `materials.js` palette specs + one shared
  `onBeforeCompile` (fresnel rim, tint, dissolve) — `applyCharacterShading(mat)` is exported for reuse.
- `clips.js` pose layout + keyframes sampled by normalized t (eases incl. overshoot `back`, `snap`);
  `humanoid.js` HumanoidRig (gait with world-locked feet, 2-bone leg IK + ground clamp, weapon-driven arms, cross-fades,
  additive flinch); `springs.js` cloth chains (drag, inertia, turn flare, wind, gravity compensation, leg-collision limits);
  `simple.js` SimpleRig for non-bipeds.

## Budgets (tris, measured in tests)
hunter ≈5.9k (+ glaive ≈0.6k) · husk 2.0k · spitter 1.6k · brute 2.7k · swarmling 1.1k · sentinel 1.7k · boss 5.8k.
Draw calls: one SkinnedMesh per material per rig (hunter ≈10 + glaive 6 + pistol 5 meshes; enemies 6–9).

## Inspect
`http://localhost:5173/tools/viewers/b_turntable.html?model=hunter&clip=light1&t=0.4` — params documented at the top of
`viewer/viewer.js` (`model`, `clip`, `t`, `speed`, `dir`, `path=circle`, `view=both|game|zoom|close|side`, `strip=N`,
`weapon`, `dead`, `stagger`, `hit`, `bloom`, `tint`, `dissolve`, `yaw`). Capture helper: `sh src/art/characters/viewer/shots.sh <name> "<query>" [w h]`.
Tests: `npx vitest run tests/characters.rig.test.js` (budgets, all clips NaN-free, feet above floor, foot slide < 5 cm).
