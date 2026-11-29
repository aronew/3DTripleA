# 3D Art & Animation Specification

**Style:** premium stylized realism — strong, readable silhouettes at 18–22 m camera distance; chunky forms, bevelled
edges, restrained surface noise. Value structure first: dark grounds, mid-value characters, bright = energy/danger.

**Palette tokens**
- Obsidian stone `#14161b`–`#2a2d34` (rough 0.75–0.9, metal 0)
- Weathered bronze/iron `#5b4a3a` / `#3c3f44` (rough 0.45–0.6, metal 0.85)
- Cyan energy (player, tech, interactables) `#3fe3ff` emissive 2–4
- Molten orange (machinery, ember, fire hazards) `#ff7a1a` emissive 2–5
- Crimson accent (enemy danger, boss, hunter sash) `#d2243a`
- **Telegraph rule:** enemy attack telegraphs = crimson→orange ground decals with a filling edge; player effects = cyan/white. Never reuse enemy red for player FX.

**Characters**
- Hunter (Warden): hooded cloak with layered tabard, crimson sash, bronze pauldron (right), cyan rune-lines, glowing eye slit under hood. 1.8 m. Silhouette: triangular cloak flare + oversized weapon.
- Built from bevelled primitives / lathe / extruded profiles merged per material into a SkinnedMesh with a humanoid skeleton (hips, spine, chest, neck, head, clavicles, upper/lower arms, hands, thighs, shins, feet, + cloak chain bones).
- Materials: MeshStandardMaterial / MeshPhysicalMaterial with procedural canvas textures (roughness/normal noise at consistent texel density ~256 px/m for characters, ~128 px/m for environment).
- Rim/fresnel term (onBeforeCompile) for silhouette separation from dark floors.

**Animation**
- Procedural keyframe poses sampled by gameplay-normalized time; anticipation ≥ 3 frames, smear-like arm overshoot on active frames, settle in recovery.
- Locomotion: stride-length matched to speed (no sliding), hip bob, lean into acceleration, cloak secondary motion (spring chain).
- Hit reactions: additive directional flinch; stagger: full-body; death: authored collapse + dissolve.

**Environment**
- Modular kit on a 2 m grid: floor tiles (with bevel gaps & trim), wall segments (3 heights), pillars, arches, stairs, ledge/pit edges, doors/gates, props (braziers, conduits, statues, rubble, consoles, crystal clusters).
- Walkable floor = mid-low value with subtle pattern; walls/obstacles darker with lit top edges; pits = black with emissive rim; hazards = saturated emissive.
- Lighting: one key directional (shadowed), hemisphere fill, practical point lights from braziers/conduits (no unmotivated lights), fog for depth, per-planet grade.

**Effects** — tight, shaped, short-lived: slash arcs (ribbon meshes), impact sparks/flash cards, ground decals, shock rings, projectiles with cores + trails. No effect may cover enemy telegraphs for > 100 ms.
