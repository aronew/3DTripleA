# src/meta — RPG systems (owner: F)

Pure, deterministic logic (no rendering). Randomness only via `RNG` (`src/core/rng.js`). Tests: `npx vitest run tests/meta`.

| File | Contents |
|---|---|
| `items.js` | item model, rarities, base item table (weapons/sidearm/armor/relic/charm), `createItem`, `starterItems` |
| `affixes.js` | stat + proc affix table, tiered rolling, constraints (`rollAffixSet`), `formatAffix` |
| `loot.js` | planets, rarity weights, bad-luck protection, `generateItem`, drop tables, `rollDrops`, `tierForEntity` |
| `inventory.js` | inventory state & equip rules, **`computePlayerStats`**, `compareItems`, `describeItem`, salvage |
| `progression.js` | hunter XP curve, Forge (level/reroll/rarity), hub rekindling stages, weapon unlock tree, run boons |
| `economy.js` | Quartermaster shop (seeded per visit), prices/sell values, pacing targets |
| `quests.js` | NPCs (Mox, Ysolde, Pell), main chain + side quests, event-driven progress |
| `save.js` | versioned save, migrations, repair, `SaveManager` (slots 0/1/2 + auto, backups), `onRunEnd` death rules |
| `codex.js` | lore entries unlocked by events / quest rewards |
| `index.js` | `install(ctx)` → `ctx.meta` (class `Meta`) facade + event wiring + `window.__game.meta` |

## Item model
```
{ id, baseId, slot:'weapon'|'sidearm'|'armor'|'relic'|'charm', rarity:'common'|'refined'|'rare'|'mythic'|'relic',
  level (1..30), name, element:'physical'|'ember'|'arc'|'void', stats:{…intrinsic, scaled}, affixes:[{id, tier, value}],
  rerolls, upgrades, power }
```
Weapon bases: `ember_glaive` (start), `riftbreaker_hammer` (unlock), `arc_pistol` (sidearm, start), placeholders
`void_scythe`, `tide_chakram` (`implemented:false` → never drop, can't be equipped). Rare+ weapons/sidearms have a 25%
chance to be **attuned** to another element (name suffix "of Arc" etc.) — `stats.weapon.element` reflects it.

| Rarity | Affixes | Max procs | Stat mult | Colour |
|---|---|---|---|---|
| common | 0 | 0 | 1.00 | #b9b3a8 |
| refined | 1 | 0 | 1.08 | #59d3c2 |
| rare | 2 | 1 | 1.16 | #4f8dff |
| mythic | 3 | 1 | 1.26 | #c46bff |
| relic | 4 (incl. 1 signature) | 2 | 1.38 | #ff9a3c |

Refined items roll stat affixes only (`maxProcs` 0); proc affixes first appear at rare.

Item level scaling: intrinsic `damage/maxHp/armor` × `(1 + 0.07·(level−1)) × statMult`. Level requirement to equip = `level − 4`.

## Affixes
`kind:'stat'` → adds `value × (scale ?? 1)` to a canonical stat key. `kind:'proc'` → a behaviour object (below).
Tier index grows with item level (`floor((level−1)/8)`, +1 for mythic/relic), rolls skew to the highest allowed tier.
Constraints: allowed slots, `minRarity`, one affix per `group`, proc count ≤ rarity `maxProcs`, relic rarity always has a
`signature` proc. Synergy tags: `ember arc void heavy dash ranged light` (aggregated into `stats.tags`).

## `computePlayerStats(baseStats, equipped, boons)` — mapping for the player controller (A)
`ctx.meta.playerStats(baseStats?)` calls it with equipped items + hunter-level bonus + hub perks + run boons.
Re-pull on `meta:changed`.

| Output | Meaning / how to use |
|---|---|
| `maxHp` | final max HP (base 100) |
| `moveSpeed` | m/s (base 6.0; % bonuses clamped to ×0.7..×1.5) |
| `dashCharges` | 1..4 (base 2) |
| `armor` | flat armor (feed into damage.js mitigation) |
| `damageMult` | multiply all outgoing damage |
| `attackSpeed` | multiplier on attack animation/timeline speed (0.5..2) |
| `critChance` | 0..0.75, for **primary weapon** hits (includes weapon intrinsic crit) |
| `critDamage` | crit multiplier (base 1.5) |
| `poiseDamageMult` | multiply poise damage |
| `heavyChargeSpeed` | multiplier on heavy charge rate |
| `rangedDamageMult` | extra multiplier for sidearm hits |
| `statusDurationMult` | multiply status durations you apply |
| `elementBonuses.{physical,ember,arc,void}` | multiply damage of that element |
| `vsStatus.{burn,shock,corrode}` | multiply damage vs a target having that status (multiply each that applies) |
| `flaskCharges`, `flaskHeal` | flask charges; heal fraction of maxHp per flask (base 0.35) |
| `lifeOnKill` | HP healed per kill |
| `luck`, `scripFindPct` | consumed by meta itself |
| `weapon` / `sidearm` | `{itemId, baseId, archetype, element, level, rarity, damage, attackSpeed, critChance, poiseDamage, range}` (sidearm.critChance is its final crit) |
| `procs[]` | `{id, trigger, effect, param, [param]:value, status?, element?, radius?, duration?, cooldown?, condition?, text, source}` |
| `tags` | count of synergy tags across gear + boons |

Suggested hit damage: `weapon.damage × damageMult × elementBonuses[el] × Π vsStatus[s] × (crit ? critDamage : 1)` (× `rangedDamageMult` for sidearm).

**Proc triggers** A should emit/handle: `light_hit`, `light_finisher`, `heavy_hit`, `heavy_release_full`, `dash`, `dash_end`,
`perfect_dash`, `kill`, `crit`, `status_apply`, `burn_tick`, `ranged_shot`, `ranged_hit`, `flask`, `low_hp`.
**Effects:** `apply_status{status, stacks|chancePct}`, `spawn_mine`, `spread_status{targets, radius}`, `chain_extra{extraTargets}`,
`buff{attackSpeedPct|damagePct, duration}`, `shockwave`, `explode`, `nova`, `implode`, `pull{radius}`, `trail`, `ward{reductionPct}`,
`shield{shield}`, `refund_dash{chancePct}`, `empower_next{damagePct}`, `extra_stacks{stacks}`.
**Conditions:** `target_burning`, `target_corroded`, `status_shock`, `status_shock_on_corroded`. Same proc id from two sources merges (values add).

## `ctx.meta` API (class `Meta`)
- Profile: `profile`, `run`, `wallet`, `inv`, `perks`, `newGame(slot)`, `loadOrNew(slot)`, `saveNow()`, `autosave()`, `listSaves()`
- Runs: `startRun({planet, seed})`, `endRun({died, reliquaryItemIds})` → summary, `setReliquary(ids)`, `lastRunSummary`
- Combat: `playerStats(base)`, `onEnemyKilled(entity)`, `openChest(pos)`, `pickupItem(item)`
- Gear: `equip(id)`, `unequip(slot)`, `compare(id)`, `describe(id)`, `salvage(id)`
- Forge: `forgeLevelUp(id)`, `forgeReroll(id, affixIndex)`, `forgeUpgradeRarity(id)` (needs hub stage ≥1)
- Hub: `canRekindle()`, `rekindle()`, `unlockWeapon(id)`; Shop: `openShop()`, `buy(i)`, `buyService(id)`, `sell(id)`
- Boons: `offerBoons({covenant})`, `chooseBoon(id)`, `pendingBoonOffer`
- Quests: `questLog()`, `talk(npc)` → `{name, line, offers[]}`, `acceptQuest(id)`
- All results are `{ok, reason?, cost?}` objects; nothing throws on bad input.
- URL: `?newgame=1` starts fresh, `?slot=1` picks a slot. Debug: `__game.meta.{profile(), stats(), give('shards',100), grantItem('mythic'), kill('elite'), newGame(), save()}`.

### Events consumed (gameplay → meta)
`death {entity}` (enemy/boss; reads `entity.kind`, `tier|def.tier|elite|swarm`, `type|enemyType|def.id`, `statuses` Map, `pos`) ·
`player:death` · `run:extract` · `pickup {item}` (meta item with `baseId`, or `{tag:'lore_page'|'archive_fragment', count}`) ·
`chest:open {pos}` · `room:enter {room:{depth}}` / `dungeon:depth {depth}` · `room:clear {room}` · `status:apply {target, id}` ·
`npc:talk {npc}` · `shrine:use {covenant}`.

### Events emitted
`meta:changed {reason}` · `loot:drop {item, pos, rarityColor}` (only if someone listens; otherwise items go straight to the pack) ·
`meta:currency {scrip, shards, xp, pos}` · `meta:levelup {level}` · `quest:progress` · `quest:complete {quest, rewards, line}` ·
`codex:unlock {entry}` · `boon:offer {covenant, choices}` · `npc:dialogue` · `hub:stage` · `run:end summary` · `ui:toast {text}`.

## Persistence (save.js)
Keys `ashcircuit.save.<0|1|2|auto>` (+ `.bak` = previous good copy, rotated on every save). `version` int (current **2**);
`MIGRATIONS[n]` upgrades n→n+1 (v1 prototype → v2 included). Load = parse → migrate → `repairProfile` (clamps numbers, drops
unknown items/affixes/quests/codex, de-duplicates affix groups, fixes equipped refs, guarantees a weapon). Unparseable/newer
data → backup → otherwise `ok:false` and the facade starts a new game. Never throws.

| After **death** — persists | After **death** — lost |
|---|---|
| Ember Shards (credited on pickup), hunter XP/level, pre-run gear, weapon/planet unlocks, hub stage, quests, codex, stats | run Scrip, run materials, run boons, all run-found items except `reliquaryKeep` (1, or 2 at hub stage 3) chosen via `setReliquary` |

Successful return banks Scrip + materials and commits all loot. A save containing an unfinished run (quit mid-dive) is
resolved as a death on load (`lastRunSummary.abandoned`).

## Balance tables
**Rarity weights** base `common 60 · refined 28 · rare 9.5 · mythic 2.2 · relic 0.3`; rank r is multiplied by
`f^r`, `f = 1 + 0.25(planet−1) + 0.025·depth + 0.01·luck`. Rare+ share: P1 d0 ≈ 12%, P3 d15 ≈ 31%.
Bad luck: after 10 drops without rare+, rare+ weights ×(1+0.5·(n−9)); at 25 the next drop is guaranteed rare+.

**Drop tables** (scrip ×1/1.5/2.1 and shards ×1/1.35/1.75 per planet; XP ×(1+0.6·(planet−1)))

| Tier | Items | Min rarity | Scrip | Shards | XP | Materials |
|---|---|---|---|---|---|---|
| fodder | 4% | – | 1–3 | 2%: 1 | 4 | – |
| standard | 10% | – | 3–7 | 6%: 1–2 | 10 | – |
| elite | 60% | refined | 10–20 | 50%: 2–4 | 35 | ash 2–5 |
| miniboss | 1 | rare | 30–50 | 5–8 | 120 | ash 5–10, alloy 1–3 |
| boss | 2 (12% first is relic) | rare | 80–120 | 20–30 | 500 | alloy 4–8, prism 1–3 |
| chest | 1 | refined | 8–16 | 2–4 | 0 | ash 3–6 |
Room clear: +1 shard (× planet mult). Item level: P1 1–10, P2 11–20, P3 21–30 (+0.6/depth).

**Forge**: level-up `scrip 25·1.18^(L−1)·rm`, `ash ⌈8·1.12^(L−1)·rm⌉`, + alloy from L10, prism from L20 (rm = 1/1.25/1.6/2.1/2.8 by rarity).
Reroll `scrip 40·(1+0.5·n)·rm, alloy 1+n`. Rarity: →refined 15 shards+10 ash, →rare 40 shards+6 alloy, →mythic 90 shards+12 alloy+4 prism.
**Salvage**: common 3 ash · refined 5 ash+1 alloy · rare 6 ash+3 alloy · mythic 5 alloy+2 prism · relic 4 prism+1 ember core (+level/5 ash).
**Shop prices**: common 35 · refined 80 · rare 180 · mythic 420 · relic 950, ×(1+0.12(L−1))×(1+0.1·affixes); sell = 25%.
**Hunter XP**: to next = `60·L^1.5 + 40` (100, 210, 352, …), cap 40. Each level: +3 max HP, +1% damage.

**Hub — The Last Ember**: 0 Cold Hull (Astrolabe, Quartermaster/Mox, Reliquary keep 1) → 1 First Spark 25 shards, 1 run (Forge/Ysolde)
→ 2 Warm Corridors 60, 3 runs (Archive/Pell, +1 shop slot) → 3 Reliquary Choir 120, Anvil Sovereign (keep 2, +1 flask)
→ 4 Hearthline 200, Choir Leviathan (starting boon, +2 shop slots) → 5 Heart Rekindled 350, Eclipsed Archivist (+10% shards).
**Weapon unlocks**: Riftbreaker Hammer 60 shards (hub ≥1); Tide Chakram 120 (boss 1), Void Scythe 150 (boss 2) — "coming soon" until A implements.

**Pacing targets** (`economy.PACING`, verified by `tests/meta.economy.test.js` over 10 seeds): run 1 (12 rooms, 25 fodder,
30 standard, 3 elites, 2 chests) → 20–60 shards, 180–400 Scrip, hunter level 2–4; stage-1 rekindle + first weapon level-up
are affordable right after run 1. Riftbreaker ≈ runs 2–4. Planet 2 unlocks by defeating the Anvil Sovereign (quest
`m2_anvil`), planet 3 by defeating the Choir Leviathan (`m4_choir`).

## Quests
Main: `m1_cold_start` → `m2_anvil` (unlocks Ilyth) → `m3_glasswater` → `m4_choir` (unlocks Varn) → `m5_hollow_sun` → `m6_archivist`
(auto-accepted). Side: Mox `mox_bulk_order`, `mox_market_research`; Ysolde `ysolde_temper`, `ysolde_quench`; Pell `pell_lost_pages`,
`pell_field_notes`. Objective types: kill (planet/enemyType/status filters), boss, depth, collect(tag), talk, forge, status, extract.
Voices: **Mox** wry & mercenary; **Ysolde** terse, metal & heat; **Pell** fussy, archaic, fears entropy.
