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
| V1-01 | S1 | FX | Telegraph fill near-opaque orange (brute slam ~35% screen) buries player/enemies | lab, enemies=brute:1, fight | E | open | captures/tmp/critic_v_lab_08.png |
| V1-02 | S1 | Character | Warden unreadable at gameplay distance: grey cone, hairline cyan, vanishes under boss | dungeon kharon seed3 r0; boss | B (+D occlusion silhouette) | open | critic_v_dun_kharon_r0.png, critic_v_boss_27.png |
| V1-03 | S2 | World | Generated dungeon rooms near-empty/flat; wall faces unseen; props barely used; Varn walls = floor texture; bare boss arenas | dungeon varn seed3 teleportToRoom(1/4/8) | G + D | open | critic_v_dun_sheet.jpg |
| V1-04 | S2 | Palette | One orange for enemy eyes/projectiles, player hits, braziers, lava; player FX white/gold not cyan | crowd capture | E (player FX), B/C (enemy emissive) | open | critic_v_crowd2_03.png |
| V1-05 | S2 | Character | Boss/enemy hit flash floods mesh flat orange (albedo override) | kharon seed3 boss, attack | B (setTint) | open | critic_v_boss_27.png |
| V1-06 | S2 | Animation | Run reads as gliding; no stride visible under cloak; glaive carried horizontal | lab run | B (+A carry state) | open | critic_v_motion_run_zoom.jpg |
| V1-07 | S2 | Camera | Boss framing too tight; arena context lost; player occluded by boss | boss fight | A | open | critic_v_boss_sheet.jpg |
| V1-08 | S3 | Lighting | Lava & Ilyth tide pools clip to white; water reads as smoke | boss room; ilyth r1 | D | open | critic_v_boss_39.png, critic_v_dun_ilyth_r1.png |
| V1-09 | S3 | FX | Damage numbers stack/overlap ("1010") | boss/lab | E | open | critic_v_boss_39.png |
| V1-10 | S3 | FX | White impact flash cards hide target for ≥1 frame | crowd | E | open | critic_v_crowd_05.png |
| V1-11 | S3 | Content | Ilyth/Varn fall back to Anvil Sovereign boss & lack own enemies | dungeon ilyth/varn | C + B + G | open | dungeonScene._startBoss |
| V1-12 | S4 | FX | Spawn sparkle column lingers ~48 frames | lab start | E | open | critic_v_motion_sheet1.jpg |
| V1-13 | S4 | UI | Hub stage title low contrast over reactor glow | hub | H | open | critic_v_hub.png |
| V1-14 | S4 | UI | Inventory lacks item art/rarity colour; wrong header in lab | lab, I | H | open | critic_v_inventory.png |
| D-002 | S2 | Readability | Hunter (dark cloak) separates only weakly from mid-dark floor at gameplay distance; needs rim/fresnel + brighter accents | ?scene=lab, default camera | B | open | captures/tmp/d_lab_integration.png |
| D-003 | S3 | Lighting | Pillar-top brazier fires blow out capitals (clipped white) | ?scene=lab | D | open | captures/tmp/d_kharon_game.png |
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
