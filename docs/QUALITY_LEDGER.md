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
| D-002 | S2 | Readability | Hunter (dark cloak) separates only weakly from mid-dark floor at gameplay distance; needs rim/fresnel + brighter accents | ?scene=lab, default camera | B | open | captures/tmp/d_lab_integration.png |
| D-003 | S3 | Lighting | Pillar-top brazier fires blow out capitals (clipped white) | ?scene=lab | D | open | captures/tmp/d_kharon_game.png |
| D-004 | S3 | Composition | Kharon landmark (forge colossus) not visible from gameplay framing — arena lacks depth/landmark in normal play | ?scene=lab, player at center | D | open | captures/tmp/d_kharon_hero.png vs d_kharon_game.png |
| D-005 | S4 | Env | Gate leaf texture slides while opening (world-mapped UVs) | d_env viewer, gate | D | open | report D |
| D-006 | S4 | Env | Pit-edge demo gap in kit showcase | d_env.html?view=kit | D | open | captures/tmp/d_kharon_kit.png |
| D-001 | S4 | Render | PCFSoftShadowMap removed in three r187 | boot | Lead | fixed | console clean after fix |

## Review rounds
(appended by lead after each critic round)
