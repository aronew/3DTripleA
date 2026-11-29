# src/art/env — environment art, lighting, atmosphere (owner D)

All procedural (geometry + DataTexture + shaders). Materials live in `src/art/materials/`.

## Quick start
```js
import { THEMES, getTheme } from './themes.js';
import { buildArena } from './arena.js';
import { applyLighting } from './lighting.js';
const theme = getTheme('kharon');                       // kharon | ilyth | varn | ember (prefix match, falls back to kharon)
const A = buildArena(theme, rng);                        // rng = RNG from src/core/rng.js
scene.add(A.group);
const L = applyLighting(scene, theme, { bounds: A.bounds, renderer: gfx.renderer, shadowSize: gfx.quality.shadowSize });
// per frame:
A.update(dt); L.updateShadowFollow(player.pos); L.update(dt);
// exit:
L.dispose(); A.dispose();
```

## arena.js
`buildArena(theme, rng, opts) => { group, colliders, spawnPoints, bounds, occluders, gate, particles, update(dt), dispose() }`
- `colliders`: `{minX,minZ,maxX,maxZ}` boxes (perimeter walls) and `{x,z,r}` circles (pillars, braziers, props).
- `bounds`: walkable platform `x∈[-11,11], z∈[-12,12]`. `spawnPoints`: `{player, center, boss, enemies[8]}`.
- `occluders`: objects with `userData.occluder = true` (4 fire-pillars, west gate). Fade with `fadeOccluder(obj, alpha)` from kit.js.
- `update(dt)` advances shared animated materials (`tickMaterials`). Call once per rendered frame.
- Layout: low perimeter walls, ritual circle, 4 fire-pillars at (±6,-5),(±6,4.5), braziers by the E/W walls, molten channels
  outside E/W/S walls, closed west gate + bridge, E/W hall colonnade, north overlook onto a pit with the theme landmark.
- Budget (measured, kharon, gameplay cam, main pass): ~80 draw calls, ~50k tris; with shadow + post ≈ 135 calls.

## themes.js
`THEMES.{kharon,ilyth,varn,ember}`: `palette`, `surfaces` (texture recipe per role), `hazard` (channel fluid),
`fog`, `background`, `lights{key,rim,hemi,env,practical}`, `exposure`, `grade` (GradeShader uniforms → `scene.userData.grade`),
`bloom` (`scene.userData.bloom`), `particles`, `landmark`.

## lighting.js
`applyLighting(scene, theme, {bounds, renderer, shadowSize=2048, shadowHalf=15, maxPracticals=8})` → handle
`{ key, rim, hemi, lights, markers, updateShadowFollow(target), update(dt), dispose() }`
- one shadowed key directional with a texel-snapped ±`shadowHalf` m frustum that follows `target`;
- cool unshadowed rim directional + hemisphere fill; PMREM env map of a procedural room (cached per theme);
- ≤ 8 shadowless practical point lights picked from `userData.lightSpec` markers (priority, then spacing ≥ 2.5 m), flickering;
- sets `scene.background`, `scene.fog`, `scene.userData.{grade,bloom,exposure,lighting}`.
- cool `fill` directional opposite the warm key (theme.lights.fill) and a stronger cool back-rim for character separation.
- For scenes that build their own key/hemi (dungeon): `applyEnvironment(scene, theme, renderer)` (PMREM reflections, sets
  `scene.environment`) and `addRimAndFill(scene, theme)`; `getEnvironmentMap(theme, renderer)` returns the cached texture.

## kit.js — `(theme, rng, opts) => Object3D`, 2 m grid, origin at floor centre, front = +Z
`floorTile{variant}`, `floorField{cells:[{x,z,variant}]}` (InstancedMesh), `wall{length,height,thickness,panel,runes}`,
`corner{height}`, `pillar{height,width,fire,broken,runes}`, `arch{width,height,depth}`, `stairs{width,steps,rise,run}`,
`pitEdge{length,depth,rim}` (drop on −Z), `gate{width,height,open}` (+`userData.setOpen(t)`), `brazier{height,light}`,
`emberConduit{length,y,radius}`, `machinery{scale}`, `statue{height}`, `monolith{height}`, `rubble{radius,count,size}`,
`consoleProp`, `crystalCluster{radius,height,count,light}`, `chain{length,top,link}`, `banner{height,width,top}`.
Pieces are merged per material (`mergeStatic`), carry contact blobs + shader contact darkening, tag `userData.occluder`
when tall, `userData.collider` / `userData.colliders` (local space) and light markers (`userData.lightSpec`).
Helpers: `lightMarker`, `blob`, `beam`, `fadeOccluder`, `KIT` registry. Geometry helpers in `geo.js`
(`chamferBox`, `taperBox`, `lathe`, `hull`, `boxUV`, `put`, `mergeStatic`).

### Wall-face detail builders (for generated rooms; origin = wall face at floor level, detail projects toward +Z)
Stable names: `wallPanel{width,height,y,runes,guide}`, `pilaster{height,width,depth}`, `alcove{width,height,offering:'urn'|'bowl',light}`,
`archFrame{width,height,depth}`, `trimStrip{length,y,glow}` (wall-base trim + emissive guide line),
`floorInlay{radius,spokes,glow}` (flush sigil), `border{length,width}` (flush floor edge band),
`wallFace{length,height,trim}`: one call dresses a straight wall run (pilasters every 4 m, panel/alcove/arch per bay, base trim).
Rotate each piece so +Z faces the walkable side.

## landmarks.js
`forgeStatue` (kharon), `crystalSpire` (ilyth), `eclipseRing` (varn), `reactor` (ember) — colossal set pieces rising out of a pit,
origin at platform level; mostly below y=0 so the steep gameplay camera sees them from above near the north edge.

## atmosphere.js
`createParticles(theme, rng, {bounds, count, floorY})` → one GPU-animated `Points` (embers/spores/dust).
`createHeightFog(theme, {bounds, layers, margin})` → stacked additive haze layers below y=-0.6 (denser with depth; pits/abyss).
`createBackdrop(theme, rng, {bounds, count, near, far})` → one merged unlit mesh of distant per-planet silhouettes beyond the walls.
`createAtmosphere(theme, rng, {bounds, particles, heightFog, backdrop, tick})` → `{group, update(dt), dispose()}` bundle for
level scenes (`update` also calls `tickMaterials`).
`hazeCard(theme, M, x, y, z, w, d, intensity?)` → additive animated haze plane for channels/pits.

## Materials (`src/art/materials/`)
`getThemeMaterials(theme)` → cached role set: floor, floorAlt, floorCracked, floorTrim, wall, wallDeep, coping, carved,
runeGlow, metal, metalDark, accent, cloth, energy, glow, rim, energyFlow, glowFlow, hazard (animated molten/tide/void),
crystal, gold, voidStone, bone, fire, screen, haze, shaft, grout, abyss, blob, plus wall-detail roles wallPanel, pilaster,
trim (gold on Varn), inlay, guide (emissive guide line), embers (dim coals).
Hazard: `theme.hazard.mode` = 'lava' (crust + saturated hot cracks; never clips to white) or 'water' (Ilyth: dark glossy
teal with caustic glow lines and view-dependent sheen).
Textures: 512² tileable DataTextures covering 4 m (128 px/m): stone, stoneCracked, runes, metal, plate, gold, bone,
masonry (0.5 m ashlar courses — wall faces), capstone (2 m grid-aligned bevelled caps — wall tops, distinct from floor).
`patchSurface` gives world-space box-projected UVs (works for InstancedMesh + merged geometry), world macro variation,
height contact darkening and top-light. Animated shaders share `MAT_TIME`; advance with `tickMaterials(dt)`.

## Renderer post (src/render/renderer.js)
Bloom threshold 1.0 on linear HDR (only emissives bloom), per-scene `scene.userData.bloom`; GradeShader gained
`uContrast`, `uShadowTint`, `uHighTint`; `scene.userData.exposure` sets tone-mapping exposure. Low quality = no post.

## Viewer
`/tools/viewers/d_env.html?theme=kharon&view=arena|kit&cam=game|hero|orbit|top&tx=0&tz=0&q=high&dummy=1`
