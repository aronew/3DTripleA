# Quality & Defect Ledger

Severity: **S1 blocker** (crash, progression loss, unplayable) · **S2 critical** (core feel/readability broken) ·
**S3 major** (clearly visible quality defect) · **S4 minor** (polish).
Status: open / fixing / fixed (verified with evidence ref) / wontfix (reason).

## Rubric (score 1–10 each, evidence = capture path)
Combat feel · Responsiveness · Dodge reliability · Camera · Enemy readability/fairness · Character model · Animation ·
Environment cohesion · Materials · Lighting · VFX · UI hierarchy · Audio · Performance/stability.

## Defects
| ID | Sev | Area | Description | Repro | Owner | Status | Evidence |
|---|---|---|---|---|---|---|---|
| L-01 | S3 | World | Dashed critical-path guide line reads as yellow road markings, breaks the ancient-ruin tone | dungeon varn seed7 r1 | G | open | captures/tmp/g_after/g_dun_varn_r1.png |
| G1-01 | S2 | Input | Hammer discards dash/attack pressed during windup (buffer 150 ms < earliest cancel f20) | lab, hammer, attack then dash k=1..10 | A | fixed-pending-review (A) | captures/tmp/critic_g/resp.json |; after: captures/tmp/a_*
| G1-02 | S2 | Enemies | Fodder stunlocked by any hit (flinch on dmg>0); masher bot clears 13-pack losing 40 HP; husks/swarmlings deal 0 dmg | critic_g_crowd.mjs CROWD_MODE=fight | C | fixed-pending-review (C) | critic_g/dun_fight_mash.json |; after: captures/tmp/c_r2/
| G1-03 | S2 | Boss | Anvil Sovereign trivial: dodge bot takes 0 boss dmg in P1–P2; static shapes, long gaps, no tracking/feints | critic_g_dun_fight.mjs ROOMS=8 BOT=dodge | C | fixed-pending-review (C) | critic_g/dun_fight_boss.json |; after: captures/tmp/c_r2/
| G1-04 | S3 | Combat | `evade` never fires vs enemy hitboxes (invulnerable targets skipped) → perfect_dash proc dead | dodge.json | C (+A) | fixed-pending-review (C) | critic_g/dodge.json |; after: captures/tmp/c_r2/
| G1-05 | S3 | Enemies | Brute pound wave unavoidable by dashing through | dodge.json brutePound | C | fixed-pending-review (C) | critic_g/dodge.json |; after: captures/tmp/c_r2/
| G1-06 | S3 | Readability | Brute charge lane disappears when charge starts | sheet_brutecharge.png | C/E | fixed-pending-review (C) | critic_g/sheet_brutecharge.png |; after: captures/tmp/c_r2/
| G1-07 | S3 | Encounters | Depth-1 elite room = swarmling spam (depth0 vs minDepth off-by-one; no elites) | dungeon kharon seed3 room 6 | C/G | fixed-pending-review (C) | critic_g/dun_layout.json |; after: captures/tmp/c_r2/
| G1-08 | S3 | Animation | Weapon meshes don't sweep through hitboxes (glaive L1, hammer) | sheet_glaive_l1_zoom.png | B/A | open | critic_g/sheet_glaive_l1_zoom.png |
| G1-09 | S3 | Combat | Hammer L1 hits at 5.0 m vs ~3.7 m visual reach | attacks.json reach | A | fixed-pending-review (A) | critic_g/attacks.json |; after: captures/tmp/a_*
| G1-10 | S3 | FX | Hit flash white-out 5+ frames hides next telegraph (dup of V1-10) | seq_glaive_0009.png | E | fixed-pending-review (E) | critic_g/seq_glaive_0009.png |; after: e_v104_zoom.png
| G1-11 | S4 | Determinism | Encounter compositions depend on prior play (director RNG forks shared rng) | seed 3 room 2 | C/G | fixed-pending-review (C) | report |; after: captures/tmp/c_r2/
| G1-12 | S4 | Feel | Light attacks give 0 camera trauma | cam.json | A | fixed-pending-review (A) | critic_g/cam.json |; after: captures/tmp/a_*
| G1-13 | S4 | Input | Dash into wall consumes charge, 0 m | resp.json dashWall | A | fixed-pending-review (A) | critic_g/resp.json |; after: captures/tmp/a_*
| G1-14 | S4 | Camera | Dungeon camera unbounded (void below south walls); manual-mode cam advances once per step | sheet_occl.png | G | fixed-pending-review (G) | critic_g/sheet_occl.png |; g_after/
| G1-15 | S4 | Events | boss:defeated emitted twice | boss.js:163 / dungeonScene.js:198 | C/G | fixed-pending-review (G) | report |; dungeonScene listens to C
| G1-16 | S4 | Tooling | __game.stats().drawCalls reported only last (post) pass | stats() | Lead | fixed | renderer.info.autoReset=false + per-frame reset |
| G1-17 | S4 | FX | Telegraph decals linger ~4 frames after hit lands | sheet_husk.png | E | fixed-pending-review (E) | critic_g/sheet_husk.png |; after: e_g117_after_sheet.png
| V1-01 | S1 | FX | Telegraph fill near-opaque orange (brute slam ~35% screen) buries player/enemies | lab, enemies=brute:1, fight | E | fixed-pending-review (E) | captures/tmp/critic_v_lab_08.png |; after: e_v101_before_after.png
| V1-02 | S1 | Character | Warden unreadable at gameplay distance: grey cone, hairline cyan, vanishes under boss | dungeon kharon seed3 r0; boss | B (+D occlusion silhouette) | fixed-pending-review (B) | critic_v_dun_kharon_r0.png, critic_v_boss_27.png |; after: captures/tmp/b_before_after_crowd.png
| V1-03 | S2 | World | Generated dungeon rooms near-empty/flat; wall faces unseen; props barely used; Varn walls = floor texture; bare boss arenas | dungeon varn seed3 teleportToRoom(1/4/8) | G + D | partial (G+D: walls/props/atmosphere landed; rooms still floor-dominated at gameplay camera) | critic_v_dun_sheet.jpg |; after: captures/tmp/g_after/
| V1-04 | S2 | Palette | One orange for enemy eyes/projectiles, player hits, braziers, lava; player FX white/gold not cyan | crowd capture | E (player FX), B/C (enemy emissive) | fixed-pending-review (E) | critic_v_crowd2_03.png |; after: e_v104_before_after.png
| V1-05 | S2 | Character | Boss/enemy hit flash floods mesh flat orange (albedo override) | kharon seed3 boss, attack | B (setTint) | fixed-pending-review (B) | critic_v_boss_27.png |; after: captures/tmp/b_before_after_flash.png
| V1-06 | S2 | Animation | Run reads as gliding; no stride visible under cloak; glaive carried horizontal | lab run | B (+A carry state) | fixed-pending-review (B) | critic_v_motion_run_zoom.jpg |; after: captures/tmp/b_strip_run.png
| V1-07 | S2 | Camera | Boss framing too tight; arena context lost; player occluded by boss | boss fight | A | fixed-pending-review (A) | critic_v_boss_sheet.jpg |; after: captures/tmp/a_*
| V1-08 | S3 | Lighting | Lava & Ilyth tide pools clip to white; water reads as smoke | boss room; ilyth r1 | D | fixed-pending-review (D) | critic_v_boss_39.png, critic_v_dun_ilyth_r1.png |; after: captures/tmp/d_dun_ilyth_r1_after.png
| V1-09 | S3 | FX | Damage numbers stack/overlap ("1010") | boss/lab | E | fixed-pending-review (E) | critic_v_boss_39.png |; after: e_v109_before_after.png
| V1-10 | S3 | FX | White impact flash cards hide target for ≥1 frame | crowd | E | fixed-pending-review (E) | critic_v_crowd_05.png |; after: e_v104_zoom.png
| V1-11 | S3 | Content | Ilyth/Varn fall back to Anvil Sovereign boss & lack own enemies | dungeon ilyth/varn | C + B + G | partial (C: Ilyth/Varn rosters + boss stubs on Sovereign framework; models placeholder) | dungeonScene._startBoss |
| V1-12 | S4 | FX | Spawn sparkle column lingers ~48 frames | lab start | E | fixed-pending-review (E) | critic_v_motion_sheet1.jpg |; after: fx test
| V1-13 | S4 | UI | Hub stage title low contrast over reactor glow | hub | H | open | critic_v_hub.png |
| V1-14 | S4 | UI | Inventory lacks item art/rarity colour; wrong header in lab | lab, I | H | open | critic_v_inventory.png |
| D-002 | S2 | Readability | Hunter (dark cloak) separates only weakly from mid-dark floor at gameplay distance; needs rim/fresnel + brighter accents | ?scene=lab, default camera | B | open | captures/tmp/d_lab_integration.png |
| D-003 | S3 | Lighting | Pillar-top brazier fires blow out capitals (clipped white) | ?scene=lab | D | fixed-pending-review (D) | captures/tmp/d_kharon_game.png |; after: captures/tmp/d_lab_kharon_after.png
| D-004 | S3 | Composition | Kharon landmark (forge colossus) not visible from gameplay framing — arena lacks depth/landmark in normal play | ?scene=lab, player at center | D | open | captures/tmp/d_kharon_hero.png vs d_kharon_game.png |
| D-005 | S4 | Env | Gate leaf texture slides while opening (world-mapped UVs) | d_env viewer, gate | D | open | report D |
| D-006 | S4 | Env | Pit-edge demo gap in kit showcase | d_env.html?view=kit | D | open | captures/tmp/d_kharon_kit.png |
| D-001 | S4 | Render | PCFSoftShadowMap removed in three r187 | boot | Lead | fixed | console clean after fix |

## Review rounds
(appended by lead after each critic round)

### Round 1 — visual critic (2026-11-29)
Unlabeled (not blind) A/B vs Dreadhunter store screenshots; critic recognised all sides; keys verified by lead afterwards — all matched.
Scores: composition 5, modeling 4, materials 5, lighting 5, animation 4, grounding 6, env cohesion 4 (lab ~6, dungeon ~3), combat readability 4, VFX 5, UI 6, temporal stability 6.
Pairs: reference stronger in ~4.5/5 (combat, crowd, explore decisively, boss, UI); ours stronger only on single-telegraph legibility and HUD restraint.
Design decision (user, 2026-11-29): combat becomes **hybrid, equal weight** — primary slot may be a gun or a melee weapon with equal depth.

### Round 1 — gameplay critic (2026-11-29)
Scores: responsiveness 8, attack rhythm/impact 5, dodge 7, camera 7, enemy fairness/readability 6, encounter pacing 4, reward/death/bugs/perf 5; overall feel vs Hades bar 5 ("trustworthy controls, no teeth").
Measured: 0-frame input latency; 5 f to top speed, 4 f stop; dash 8 i-frames; sim 0.144 ms/step @30 enemies (node/Chromium sim, not render).
