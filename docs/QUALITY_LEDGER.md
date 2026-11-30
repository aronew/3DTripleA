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
| L-01 | S3 | World | Dashed critical-path guide line reads as yellow road markings, breaks the ancient-ruin tone | dungeon varn seed7 r1 | G | open | open (critic r2) |
| G1-01 | S2 | Input | Hammer discards dash/attack pressed during windup (buffer 150 ms < earliest cancel f20) | lab, hammer, attack then dash k=1..10 | A | fixed-pending-review (A) | fixed (critic r2) |; after: captures/tmp/a_*
| G1-02 | S2 | Enemies | Fodder stunlocked by any hit (flinch on dmg>0); masher bot clears 13-pack losing 40 HP; husks/swarmlings deal 0 dmg | critic_g_crowd.mjs CROWD_MODE=fight | C | fixed-pending-review (C) | fixed (critic r2) |; after: captures/tmp/c_r2/
| G1-03 | S2 | Boss | Anvil Sovereign trivial: dodge bot takes 0 boss dmg in P1–P2; static shapes, long gaps, no tracking/feints | critic_g_dun_fight.mjs ROOMS=8 BOT=dodge | C | fixed-pending-review (C) | partial (boss attacks still 0 dmg to a reader; dmg from lava) (critic r2) |; after: captures/tmp/c_r2/
| G1-04 | S3 | Combat | `evade` never fires vs enemy hitboxes (invulnerable targets skipped) → perfect_dash proc dead | dodge.json | C (+A) | fixed-pending-review (C) | fixed (critic r2) |; after: captures/tmp/c_r2/
| G1-05 | S3 | Enemies | Brute pound wave unavoidable by dashing through | dodge.json brutePound | C | fixed-pending-review (C) | partial (through-dash inconsistent) (critic r2) |; after: captures/tmp/c_r2/
| G1-06 | S3 | Readability | Brute charge lane disappears when charge starts | sheet_brutecharge.png | C/E | fixed-pending-review (C) | fixed (critic r2) |; after: captures/tmp/c_r2/
| G1-07 | S3 | Encounters | Depth-1 elite room = swarmling spam (depth0 vs minDepth off-by-one; no elites) | dungeon kharon seed3 room 6 | C/G | fixed-pending-review (C) | partial (elites present; rooms 30–40 enemies) (critic r2) |; after: captures/tmp/c_r2/
| G1-08 | S3 | Animation | Weapon meshes don't sweep through hitboxes (glaive L1, hammer) | sheet_glaive_l1_zoom.png | B/A | open | open (critic r2) |
| G1-09 | S3 | Combat | Hammer L1 hits at 5.0 m vs ~3.7 m visual reach | attacks.json reach | A | fixed-pending-review (A) | fixed (critic r2) |; after: captures/tmp/a_*
| G1-10 | S3 | FX | Hit flash white-out 5+ frames hides next telegraph (dup of V1-10) | seq_glaive_0009.png | E | fixed-pending-review (E) | fixed melee / regressed scatter bloom (critic r2) |; after: e_v104_zoom.png
| G1-11 | S4 | Determinism | Encounter compositions depend on prior play (director RNG forks shared rng) | seed 3 room 2 | C/G | fixed-pending-review (C) | fixed (critic r2) |; after: captures/tmp/c_r2/
| G1-12 | S4 | Feel | Light attacks give 0 camera trauma | cam.json | A | fixed-pending-review (A) | fixed (critic r2) |; after: captures/tmp/a_*
| G1-13 | S4 | Input | Dash into wall consumes charge, 0 m | resp.json dashWall | A | fixed-pending-review (A) | fixed (critic r2) |; after: captures/tmp/a_*
| G1-14 | S4 | Camera | Dungeon camera unbounded (void below south walls); manual-mode cam advances once per step | sheet_occl.png | G | fixed-pending-review (G) | fixed (critic r2) |; g_after/
| G1-15 | S4 | Events | boss:defeated emitted twice | boss.js:163 / dungeonScene.js:198 | C/G | fixed-pending-review (G) | fixed (critic r2) |; dungeonScene listens to C
| G1-16 | S4 | Tooling | __game.stats().drawCalls reported only last (post) pass | stats() | Lead | fixed | fixed (critic r2) |
| G1-17 | S4 | FX | Telegraph decals linger ~4 frames after hit lands | sheet_husk.png | E | fixed-pending-review (E) | critic_g/sheet_husk.png |; after: e_g117_after_sheet.png
| N1 | S2 | Camera | Boss occlusion ghost doesn't trigger with hunter 1.6–2.4 m behind boss | dungeon kharon seed3 + critic_v_ghost.mjs | A | open | critic_v_r2/ghost_1.6.png |
| N2 | S2 | World | Emissive floor circle decal in every room uses telegraph line language; tangles with boss cone | any room; boss arena | G/D | open | critic_v_r2/boss_07.png |
| N3 | S2 | Camera | Lab/boss camera frames saturated lava band behind HUD | lab | A/D | open | critic_v_r2/lab_17.png |
| N4 | S3 | Guns | ?loadout=rifle,glaive starts with glaive active | lab | A | open | console |
| N5 | S3 | UI | Scatter/Lance HUD slots use placeholder star icon | lab loadout=scatter | H | open | critic_v_r2/gun_scatter_sheet.jpg |
| N6 | S3 | FX | Rifle tracer hairline, no readable muzzle flash; gun model unreadable at distance | lab rifle | E/B | open | critic_v_r2/gun_rifle_04.png |
| N7 | S3 | FX | Spitter projectile impact/AoE red bloom washes over hunter | lab crowd | E | open | critic_v_r2/gun_rifle_sheet.jpg |
| N8 | S3 | FX | Status labels stack ("blocked / blocked") | lab | E | open | critic_v_r2/lab_17.png |
| N9 | S3 | Lighting | Varn crushed to near-black | dungeon varn | D | open | critic_v_r2/dun_varn_r8.png |
| N10 | S4 | World | Floor circle draws over Ilyth hazard pool | dungeon ilyth | G | open | critic_v_r2/ba_V1-08_ilyth.jpg |
| G2-A | S2 | Guns | Active reload jams on empty-mag + R/fire press (buffered press read as early timing press); 0 perfects in 15 s | lab loadout=rifle,glaive, empty mag, press R | A | open | critic_g_r2/guns2.json |
| G2-B | S2 | Boss | Sovereign attacks deal 0 dmg to a telegraph reader; deaths come from 4 lava pads ringing boss spawn in dodge lanes | dungeon kharon seed3 room 8, BOT=dodge REACT=12 | C + G | open | critic_g_r2/dun_fight_boss2_react*.json |
| G2-C | S3 | Feel | Gun micro-freeze inert on EnemySystem enemies; hit:freeze has no subscriber | rifle on husk | A + C (+E render) | open | critic_g_r2/guns.json |
| G2-D | S3 | Dodge | Perfect-dodge window 1–4 frames; no base reward | dodge.log | A/C | open | critic_g_r2/dodge.log |
| G2-E | S3 | Encounters | Elite rooms 30–40 enemies, 3 waves, 46–64 s | ilyth/varn dun_fight | C/G | open | critic_g_r2/ilyth/ |
| G2-F | S3 | Readability | Orange ring/spoke floor runes look like telegraphs | combat rooms, boss arena | G/D | open | critic_g_r2/sheet_boss.png |
| G2-G | S3 | Guns | Scatter useless beyond ~4 m (DPS 61→11 by 7 m; aim range 8 m) | guns2.json | A | open | critic_g_r2/guns2.json |
| G2-H | S3 | FX | Void Lance FX beam longer than 9 m hitbox (unverified) | lance | E/A | open | critic_g_r2/sheet_gun_lance.png |
| G2-I | S3 | Camera | Boss framing pulls camera to 30–34 m (1.5–1.7×); warden tiny | boss fight | A | open | critic_g_r2/cam.json |
| G2-J | S3 | Content | Ilyth/Varn enemies+bosses are reskins with same brains | dungeon ilyth/varn | C | open | report |
| G2-K | S3 | FX | Scatter muzzle/pellet bloom whites out targets | sheet_gun_scatter.png | E | open | critic_g_r2/sheet_gun_scatter.png |
| G2-L | S4 | Fairness | Spitter mortar landed after attacker went off-screen | crowd_fight_nogod_a.json | C | open | |
| G2-M | S4 | Camera | Melee look-ahead ~1 m: enemies telegraph from top screen edge | lab glaive | A | open | |
| V1-01 | S1 | FX | Telegraph fill near-opaque orange (brute slam ~35% screen) buries player/enemies | lab, enemies=brute:1, fight | E | fixed-pending-review (E) | fixed (critic r2) |; after: e_v101_before_after.png
| V1-02 | S1 | Character | Warden unreadable at gameplay distance: grey cone, hairline cyan, vanishes under boss | dungeon kharon seed3 r0; boss | B (+D occlusion silhouette) | fixed-pending-review (B) | partial (readable; hidden behind boss, no ghost) (critic r2) |; after: captures/tmp/b_before_after_crowd.png
| V1-03 | S2 | World | Generated dungeon rooms near-empty/flat; wall faces unseen; props barely used; Varn walls = floor texture; bare boss arenas | dungeon varn seed3 teleportToRoom(1/4/8) | G + D | partial (G+D: walls/props/atmosphere landed; rooms still floor-dominated at gameplay camera) | partial (critic r2) |; after: captures/tmp/g_after/
| V1-04 | S2 | Palette | One orange for enemy eyes/projectiles, player hits, braziers, lava; player FX white/gold not cyan | crowd capture | E (player FX), B/C (enemy emissive) | fixed-pending-review (E) | fixed (critic r2) |; after: e_v104_before_after.png
| V1-05 | S2 | Character | Boss/enemy hit flash floods mesh flat orange (albedo override) | kharon seed3 boss, attack | B (setTint) | fixed-pending-review (B) | fixed (critic r2) |; after: captures/tmp/b_before_after_flash.png
| V1-06 | S2 | Animation | Run reads as gliding; no stride visible under cloak; glaive carried horizontal | lab run | B (+A carry state) | fixed-pending-review (B) | partial (run still glides) (critic r2) |; after: captures/tmp/b_strip_run.png
| V1-07 | S2 | Camera | Boss framing too tight; arena context lost; player occluded by boss | boss fight | A | fixed-pending-review (A) | partial (framing ok; ghost not firing) (critic r2) |; after: captures/tmp/a_*
| V1-08 | S3 | Lighting | Lava & Ilyth tide pools clip to white; water reads as smoke | boss room; ilyth r1 | D | fixed-pending-review (D) | fixed (critic r2) |; after: captures/tmp/d_dun_ilyth_r1_after.png
| V1-09 | S3 | FX | Damage numbers stack/overlap ("1010") | boss/lab | E | fixed-pending-review (E) | fixed (critic r2) |; after: e_v109_before_after.png
| V1-10 | S3 | FX | White impact flash cards hide target for ≥1 frame | crowd | E | fixed-pending-review (E) | fixed (critic r2) |; after: e_v104_zoom.png
| V1-11 | S3 | Content | Ilyth/Varn fall back to Anvil Sovereign boss & lack own enemies | dungeon ilyth/varn | C + B + G | partial (C: Ilyth/Varn rosters + boss stubs on Sovereign framework; models placeholder) | dungeonScene._startBoss |
| V1-12 | S4 | FX | Spawn sparkle column lingers ~48 frames | lab start | E | fixed-pending-review (E) | fixed (critic r2) |; after: fx test
| V1-13 | S4 | UI | Hub stage title low contrast over reactor glow | hub | H | open | open (critic r2) |
| V1-14 | S4 | UI | Inventory lacks item art/rarity colour; wrong header in lab | lab, I | H | open | open (critic r2) |
| D-002 | S2 | Readability | Hunter (dark cloak) separates only weakly from mid-dark floor at gameplay distance; needs rim/fresnel + brighter accents | ?scene=lab, default camera | B | open | fixed (critic r2) |
| D-003 | S3 | Lighting | Pillar-top brazier fires blow out capitals (clipped white) | ?scene=lab | D | fixed-pending-review (D) | fixed (critic r2) |; after: captures/tmp/d_lab_kharon_after.png
| D-004 | S3 | Composition | Kharon landmark (forge colossus) not visible from gameplay framing — arena lacks depth/landmark in normal play | ?scene=lab, player at center | D | open | open (critic r2) |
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

### Round 2 — gameplay critic (2026-11-30)
Scores (R1→R2): responsiveness 8→9, rhythm/impact 5→6, dodge 7→7, camera 7→7, fairness 6→7, pacing 4→5, guns (new) 6, reward/bugs 5→5; overall vs Hades bar 5→6.
Weapon DPS (pinned target, 15 s): glaive 84.8, hammer 73.5, scatter@3m 61.5, rifle@8m 51.9, lance@5m 43.5.

### Round 2 — visual critic (2026-11-30)
Scores (R1→R2): composition 5→6, modeling 4→5, materials 5→5, lighting 5→6, animation 4→4, grounding 6→6, env cohesion 4→5, combat readability 4→6, VFX 5→6, UI 6→6, temporal stability 6→7.
Unlabeled (not blind) A/B: reference still stronger in 5/5 pairs; gaps narrower in combat, crowd and boss; ours ahead on telegraph/threat readability. Keys verified by lead.
