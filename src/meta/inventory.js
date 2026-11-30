// Inventory (plain serializable state + pure functions), equipment rules, stat aggregation, comparisons, salvage.
//
// inv = { capacity, items: Item[], equipped: { weapon, sidearm, armor, relic, charm } (item ids or null) }
// Equipped items live in `items` too; `capacity` limits UNEQUIPPED (pack) items only.
import { SLOTS, getBase, rarityRank, RARITY_INFO, itemPower } from './items.js';
import { getAffix, formatAffix } from './affixes.js';
import { resolveBoon } from './progression.js';

export const DEFAULT_CAPACITY = 24;

export function createInventory(items = [], capacity = DEFAULT_CAPACITY) {
  const inv = { capacity, items: [], equipped: Object.fromEntries(SLOTS.map((s) => [s, null])) };
  for (const it of items) inv.items.push(it);
  autoEquipEmpty(inv);
  return inv;
}

export const getItem = (inv, id) => inv.items.find((i) => i.id === id) || null;
export const isEquipped = (inv, id) => SLOTS.some((s) => inv.equipped[s] === id);
export const packItems = (inv) => inv.items.filter((i) => !isEquipped(inv, i.id));
export const isFull = (inv) => packItems(inv).length >= inv.capacity;
export const equippedItems = (inv) => Object.fromEntries(SLOTS.map((s) => [s, getItem(inv, inv.equipped[s])]));

/** Hunter level needed to equip an item. */
export const levelRequirement = (item) => Math.max(1, (item.level | 0) - 4);

export function addItem(inv, item) {
  if (!item || getItem(inv, item.id)) return { ok: false, reason: 'duplicate' };
  if (isFull(inv)) return { ok: false, reason: 'full' };
  inv.items.push(item);
  return { ok: true };
}

export function removeItem(inv, id) {
  const it = getItem(inv, id); if (!it) return null;
  if (inv.equipped[it.slot] === id) {
    if (it.slot === 'weapon') return null; // never strip the last weapon this way; equip another first
    inv.equipped[it.slot] = null;
  }
  inv.items.splice(inv.items.indexOf(it), 1);
  return it;
}

/** Equip by id. Rules: slot matches base; base implemented; hunter level ≥ requirement. Swaps out the previous item. */
export function equip(inv, id, { hunterLevel = Infinity } = {}) {
  const it = getItem(inv, id);
  if (!it) return { ok: false, reason: 'missing' };
  const base = getBase(it.baseId);
  if (!base || base.slot !== it.slot || !SLOTS.includes(it.slot)) return { ok: false, reason: 'bad_slot' };
  if (!base.implemented) return { ok: false, reason: 'not_implemented' };
  if (hunterLevel < levelRequirement(it)) return { ok: false, reason: 'level', required: levelRequirement(it) };
  const prev = inv.equipped[it.slot];
  inv.equipped[it.slot] = id;
  return { ok: true, slot: it.slot, swapped: prev && prev !== id ? prev : null };
}

/** Unequip a slot. The primary weapon slot can never be empty; pack must have room. */
export function unequip(inv, slot) {
  if (!SLOTS.includes(slot)) return { ok: false, reason: 'bad_slot' };
  if (!inv.equipped[slot]) return { ok: false, reason: 'empty' };
  if (slot === 'weapon') return { ok: false, reason: 'weapon_required' };
  if (isFull(inv)) return { ok: false, reason: 'full' };
  inv.equipped[slot] = null;
  return { ok: true };
}

/** Fill empty slots with the highest-power fitting item (used after loading / after death losses). */
export function autoEquipEmpty(inv) {
  for (const s of SLOTS) {
    if (inv.equipped[s] && getItem(inv, inv.equipped[s])) continue;
    inv.equipped[s] = null;
    const cands = inv.items.filter((i) => i.slot === s && getBase(i.baseId)?.implemented).sort((a, b) => b.power - a.power);
    if (cands[0]) inv.equipped[s] = cands[0].id;
  }
  return inv;
}

// ---------------------------------------------------------------- stat aggregation
/** Canonical additive stat keys. *Pct keys are in percent units; critChance/critDamage are fractions. */
export const STAT_KEYS = [
  'damagePct', 'attackSpeedPct', 'critChance', 'critDamage', 'maxHp', 'maxHpPct', 'armor', 'moveSpeedPct', 'poiseDamagePct',
  'heavyChargeSpeedPct', 'physicalDamagePct', 'emberDamagePct', 'arcDamagePct', 'voidDamagePct', 'rangedDamagePct',
  'vsBurnPct', 'vsShockPct', 'vsCorrodePct', 'statusDurationPct', 'lifeOnKill', 'scripFindPct', 'luck', 'dashCharges',
  'flaskCharges', 'flaskHealPct',
  // gun keys (hybrid combat) → output `gun` block
  'magSizePct', 'reloadSpeedPct', 'perfectReloadPct', 'pierce', 'pellets', 'beamRampPct', 'heatCapacityPct',
];
export const STAT_LABELS = {
  damagePct: 'Damage', attackSpeedPct: 'Attack speed', critChance: 'Crit chance', critDamage: 'Crit damage', maxHp: 'Max HP',
  maxHpPct: 'Max HP %', armor: 'Armor', moveSpeedPct: 'Move speed', poiseDamagePct: 'Poise damage', heavyChargeSpeedPct: 'Heavy charge speed',
  physicalDamagePct: 'Physical damage', emberDamagePct: 'Ember damage', arcDamagePct: 'Arc damage', voidDamagePct: 'Void damage',
  rangedDamagePct: 'Sidearm damage', vsBurnPct: 'Damage vs Burning', vsShockPct: 'Damage vs Shocked', vsCorrodePct: 'Damage vs Corroded',
  statusDurationPct: 'Status duration', lifeOnKill: 'Heal on kill', scripFindPct: 'Scrip found', luck: 'Luck', dashCharges: 'Dash charges',
  flaskCharges: 'Flask charges', flaskHealPct: 'Flask healing',
  magSizePct: 'Magazine size', reloadSpeedPct: 'Reload speed', perfectReloadPct: 'Perfect reload bonus', pierce: 'Pierce', pellets: 'Pellets',
  beamRampPct: 'Beam ramp', heatCapacityPct: 'Heat capacity',
  'weapon.damage': 'Weapon damage', 'weapon.attackSpeed': 'Weapon speed', 'weapon.critChance': 'Weapon crit', 'weapon.poiseDamage': 'Weapon poise', 'weapon.dps': 'Est. DPS',
};
const PERCENT_FRACTION_KEYS = new Set(['critChance', 'critDamage', 'weapon.critChance']);
const WEAPON_INTRINSIC = new Set(['damage', 'attackSpeed', 'critChance', 'poiseDamage', 'range']);

export const DEFAULT_BASE_STATS = {
  maxHp: 100, moveSpeed: 6.0, dashCharges: 2, critChance: 0.05, critDamage: 1.5, armor: 0, flaskCharges: 3, flaskHeal: 0.35,
};

/** Additive stat contribution of one item (non-weapon-intrinsic base stats + stat affixes) and its procs. */
export function itemContribution(item) {
  const stats = {}; const procs = [];
  const isWeaponLike = item.slot === 'weapon' || item.slot === 'sidearm';
  for (const [k, v] of Object.entries(item.stats || {})) {
    if (isWeaponLike && WEAPON_INTRINSIC.has(k)) continue;
    stats[k] = (stats[k] || 0) + v;
  }
  for (const a of item.affixes || []) {
    const def = getAffix(a.id); if (!def) continue;
    if (def.kind === 'stat') stats[def.stat] = (stats[def.stat] || 0) + a.value * (def.scale ?? 1);
    else procs.push({ id: def.id, ...def.proc, param: def.param, [def.param]: a.value, tags: def.tags, text: formatAffix(a), source: item.id, slot: item.slot });
  }
  return { stats, procs };
}

function weaponBlock(item) {
  if (!item) return null;
  const b = getBase(item.baseId) || {};
  const s = item.stats || {};
  return { itemId: item.id, baseId: item.baseId, archetype: b.archetype || null, element: item.element, level: item.level, rarity: item.rarity,
    damage: s.damage ?? 0, attackSpeed: s.attackSpeed ?? 1, critChance: s.critChance ?? 0, poiseDamage: s.poiseDamage ?? 1, range: s.range ?? 0 };
}

/**
 * Aggregate everything into final numbers the player controller consumes.
 * @param baseStats  partial override of DEFAULT_BASE_STATS
 * @param equipped   { slot: Item|null } (see equippedItems) — or an inventory (detected by .equipped/.items)
 * @param boons      array of boon instances {id, level} and/or raw sources {stats:{}, procs:[]}
 */
export function computePlayerStats(baseStats = {}, equipped = {}, boons = []) {
  if (equipped && equipped.items && equipped.equipped) equipped = equippedItems(equipped);
  const base = { ...DEFAULT_BASE_STATS, ...baseStats };
  const sum = Object.fromEntries(STAT_KEYS.map((k) => [k, 0]));
  const procs = []; const tags = { ember: 0, arc: 0, void: 0, heavy: 0, dash: 0, ranged: 0, light: 0 };
  const addSource = (src) => {
    for (const [k, v] of Object.entries(src.stats || {})) if (k in sum && Number.isFinite(v)) sum[k] += v;
    for (const p of src.procs || []) {
      const existing = procs.find((q) => q.id === p.id);
      if (existing && existing.param && Number.isFinite(p[p.param])) existing[p.param] += p[p.param]; // same proc twice → values add
      else procs.push({ ...p });
    }
    for (const t of src.tags || []) if (t in tags) tags[t]++;
  };
  for (const s of SLOTS) {
    const it = equipped[s]; if (!it) continue;
    const c = itemContribution(it);
    addSource({ ...c, tags: [...(getBase(it.baseId)?.tags || []), ...(it.affixes || []).flatMap((a) => getAffix(a.id)?.tags || [])] });
  }
  for (const b of boons || []) {
    const src = b && (b.stats || b.procs) ? b : resolveBoon(b);
    if (src) addSource(src);
  }
  const weapon = weaponBlock(equipped.weapon); const sidearm = weaponBlock(equipped.sidearm);
  const pct = (k) => sum[k] / 100;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const globalCrit = base.critChance + sum.critChance;
  const out = {
    maxHp: Math.round((base.maxHp + sum.maxHp) * (1 + pct('maxHpPct'))),
    moveSpeed: +(base.moveSpeed * clamp(1 + pct('moveSpeedPct'), 0.7, 1.5)).toFixed(3),
    dashCharges: clamp(Math.round(base.dashCharges + sum.dashCharges), 1, 4),
    armor: Math.round(base.armor + sum.armor),
    damageMult: +(1 + pct('damagePct')).toFixed(4),
    attackSpeed: +clamp(1 + pct('attackSpeedPct'), 0.5, 2).toFixed(4),
    critChance: +clamp(globalCrit + (weapon?.critChance || 0), 0, 0.75).toFixed(4),
    critDamage: +(base.critDamage + sum.critDamage).toFixed(4),
    poiseDamageMult: +(1 + pct('poiseDamagePct')).toFixed(4),
    heavyChargeSpeed: +(1 + pct('heavyChargeSpeedPct')).toFixed(4),
    rangedDamageMult: +(1 + pct('rangedDamagePct')).toFixed(4),
    statusDurationMult: +(1 + pct('statusDurationPct')).toFixed(4),
    elementBonuses: { physical: 1 + pct('physicalDamagePct'), ember: 1 + pct('emberDamagePct'), arc: 1 + pct('arcDamagePct'), void: 1 + pct('voidDamagePct') },
    vsStatus: { burn: 1 + pct('vsBurnPct'), shock: 1 + pct('vsShockPct'), corrode: 1 + pct('vsCorrodePct') },
    flaskCharges: Math.max(0, Math.round(base.flaskCharges + sum.flaskCharges)),
    flaskHeal: +(base.flaskHeal * (1 + pct('flaskHealPct'))).toFixed(4),
    lifeOnKill: sum.lifeOnKill, scripFindPct: sum.scripFindPct, luck: sum.luck,
    // Gun modifiers — apply to the equipped gun primary (A: src/game/player/stats.js / gunKit.js).
    gun: {
      magSizeMult: +(1 + pct('magSizePct')).toFixed(4),            // ammo.size × (round, min 1)
      reloadSpeed: +(1 + pct('reloadSpeedPct')).toFixed(4),         // reloadFrames / reloadSpeed (scale perfect window with it)
      perfectReloadDamagePct: sum.perfectReloadPct,                 // added to ammo/heat perfectBonus.damagePct
      extraPierce: Math.round(sum.pierce),                          // + shot.pierce (non-rail shots)
      extraPellets: Math.round(sum.pellets),                        // + shot.pellets on 'pellets' shots
      beamRampMult: +(1 + pct('beamRampPct')).toFixed(4),           // ramp.mult' = 1 + (ramp.mult − 1) × beamRampMult
      heatCapacityMult: +(1 + pct('heatCapacityPct')).toFixed(4),   // heat.max × heatCapacityMult
    },
    weapon, sidearm: sidearm ? { ...sidearm, critChance: +clamp(globalCrit + sidearm.critChance, 0, 0.75).toFixed(4) } : null,
    procs, tags, raw: sum,
  };
  return out;
}

// ---------------------------------------------------------------- comparison (tooltips)
const weaponDps = (it) => (it?.stats?.damage || 0) * (it?.stats?.attackSpeed || 1);

/** Flat map of comparable numbers for an item (display units). */
export function itemComparable(item) {
  const m = {};
  if (!item) return m;
  const { stats } = itemContribution(item);
  for (const [k, v] of Object.entries(stats)) m[k] = v;
  if (item.slot === 'weapon' || item.slot === 'sidearm') {
    m['weapon.damage'] = item.stats.damage || 0; m['weapon.attackSpeed'] = item.stats.attackSpeed || 0;
    m['weapon.critChance'] = item.stats.critChance || 0; m['weapon.poiseDamage'] = item.stats.poiseDamage || 0;
    m['weapon.dps'] = +weaponDps(item).toFixed(1);
  }
  return m;
}

function fmt(key, v) {
  if (PERCENT_FRACTION_KEYS.has(key)) return `${+(v * 100).toFixed(1)}%`;
  if (key.endsWith('Pct')) return `${+v.toFixed(1)}%`;
  return `${+(+v).toFixed(1)}`;
}

/** Score used for the overall better/worse verdict. */
export function itemScore(item) { return item ? itemPower(item) + (item.slot === 'weapon' || item.slot === 'sidearm' ? weaponDps(item) * 1.5 : 0) : 0; }

/**
 * Compare `candidate` with `current` (same slot, or null). →
 * { slot, verdict:'better'|'worse'|'sidegrade'|'new', scoreDelta, lines:[{key,label,from,to,delta,better,text}],
 *   gainedEffects:[text], lostEffects:[text], elementChange: {from,to}|null }
 */
export function compareItems(candidate, current) {
  const a = itemComparable(current); const b = itemComparable(candidate);
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  const lines = [];
  for (const k of keys) {
    const from = a[k] || 0; const to = b[k] || 0; const delta = +(to - from).toFixed(4);
    if (Math.abs(delta) < 1e-9) continue;
    const better = delta > 0;
    const sign = delta > 0 ? '+' : '−';
    lines.push({ key: k, label: STAT_LABELS[k] || k, from, to, delta, better, text: `${sign}${fmt(k, Math.abs(delta))} ${STAT_LABELS[k] || k}` });
  }
  lines.sort((x, y) => Number(y.better) - Number(x.better) || x.label.localeCompare(y.label));
  const procText = (it) => (it?.affixes || []).filter((x) => getAffix(x.id)?.kind === 'proc').map(formatAffix);
  const pa = procText(current); const pb = procText(candidate);
  const scoreDelta = +(itemScore(candidate) - itemScore(current)).toFixed(2);
  const ref = Math.max(1, itemScore(current));
  const verdict = !current ? 'new' : scoreDelta / ref > 0.05 ? 'better' : scoreDelta / ref < -0.05 ? 'worse' : 'sidegrade';
  return {
    slot: candidate?.slot || current?.slot, verdict, scoreDelta, lines,
    gainedEffects: pb.filter((t) => !pa.includes(t)), lostEffects: pa.filter((t) => !pb.includes(t)),
    elementChange: current && candidate && current.element !== candidate.element ? { from: current.element, to: candidate.element } : null,
  };
}

/** Tooltip lines for a single item. */
export function describeItem(item) {
  const info = RARITY_INFO[item.rarity];
  const lines = [`${item.name}`, `${info?.label || item.rarity} ${getBase(item.baseId)?.name || item.baseId} · Lv ${item.level}`];
  for (const [k, v] of Object.entries(itemComparable(item))) lines.push(`${STAT_LABELS[k] || k}: ${fmt(k, v)}`);
  for (const a of item.affixes) lines.push(`• ${formatAffix(a)}`);
  return { title: item.name, color: info?.color, element: item.element, lines };
}

// ---------------------------------------------------------------- salvage
export const MATERIALS = ['ash', 'alloy', 'prism', 'emberCore'];
export const SALVAGE_TABLE = {
  common: { ash: 3 }, refined: { ash: 5, alloy: 1 }, rare: { ash: 6, alloy: 3 }, mythic: { alloy: 5, prism: 2 }, relic: { prism: 4, emberCore: 1 },
};
export function salvageValue(item) {
  const m = { ...(SALVAGE_TABLE[item.rarity] || SALVAGE_TABLE.common) };
  m.ash = (m.ash || 0) + Math.floor(item.level / 5) + (item.upgrades || 0);
  return m;
}
/** Salvage an unequipped item: removes it, returns materials (caller adds to wallet). */
export function salvageItem(inv, id) {
  if (isEquipped(inv, id)) return { ok: false, reason: 'equipped' };
  const it = removeItem(inv, id); if (!it) return { ok: false, reason: 'missing' };
  return { ok: true, item: it, materials: salvageValue(it) };
}
export function addMaterials(wallet, mats) { for (const [k, v] of Object.entries(mats || {})) wallet[k] = (wallet[k] || 0) + v; return wallet; }

export { rarityRank };
