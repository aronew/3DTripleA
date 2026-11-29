// Pure item-comparison formatting. Never conveys better/worse by colour alone: every delta has
// a sign, an arrow glyph and a text label in addition to a CSS class.

/** Default stat metadata. `higher` = higher is better. `fmt`: 'int' | 'pct' | 'dec1' | 'sec'. */
export const STAT_META = {
  damage: { label: 'Damage', higher: true, fmt: 'int' },
  attackSpeed: { label: 'Attack Speed', higher: true, fmt: 'pct' },
  critChance: { label: 'Crit Chance', higher: true, fmt: 'pct' },
  critDamage: { label: 'Crit Damage', higher: true, fmt: 'pct' },
  poiseDamage: { label: 'Poise Damage', higher: true, fmt: 'int' },
  armor: { label: 'Armor', higher: true, fmt: 'int' },
  maxHp: { label: 'Max Health', higher: true, fmt: 'int' },
  health: { label: 'Max Health', higher: true, fmt: 'int' },
  moveSpeed: { label: 'Move Speed', higher: true, fmt: 'pct' },
  dashCharges: { label: 'Dash Charges', higher: true, fmt: 'int' },
  cooldown: { label: 'Cooldown', higher: false, fmt: 'sec' },
  ammo: { label: 'Ammo', higher: true, fmt: 'int' },
  reload: { label: 'Reload Time', higher: false, fmt: 'sec' },
  burn: { label: 'Burn Power', higher: true, fmt: 'pct' },
  shock: { label: 'Shock Power', higher: true, fmt: 'pct' },
  corrode: { label: 'Corrode Power', higher: true, fmt: 'pct' },
  emberGain: { label: 'Ember Gain', higher: true, fmt: 'pct' },
};

export function humanizeKey(k) {
  return String(k).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

export function statMeta(key, overrides) {
  return { label: humanizeKey(key), higher: true, fmt: 'dec1', ...(STAT_META[key] || {}), ...(overrides?.[key] || {}) };
}

/** Format a stat value for display. */
export function formatStat(v, fmt = 'dec1') {
  if (v == null || Number.isNaN(v)) return '—';
  switch (fmt) {
    case 'int': return String(Math.round(v));
    case 'pct': return `${trimNum(v * 100)}%`;
    case 'sec': return `${trimNum(v)}s`;
    default: return trimNum(v);
  }
}
function trimNum(v) { const r = Math.round(v * 10) / 10; return Number.isInteger(r) ? String(r) : r.toFixed(1); }

/**
 * Compare a candidate stat value with the currently equipped value.
 * @returns {{delta:number, sign:'+'|'-'|'', arrow:'▲'|'▼'|'=', verdict:'better'|'worse'|'same', text:string, label:string}}
 */
export function formatDelta(key, candidate, equipped, overrides) {
  const m = statMeta(key, overrides);
  const a = candidate ?? 0, b = equipped ?? 0;
  const raw = a - b;
  const eps = m.fmt === 'pct' ? 0.0005 : m.fmt === 'int' ? 0.5 : 0.05;
  if (Math.abs(raw) < eps) return { delta: 0, sign: '', arrow: '=', verdict: 'same', text: '±0', label: 'no change' };
  const better = m.higher ? raw > 0 : raw < 0;
  const sign = raw > 0 ? '+' : '-';
  const mag = formatStat(Math.abs(raw), m.fmt);
  return { delta: raw, sign, arrow: better ? '▲' : '▼', verdict: better ? 'better' : 'worse', text: `${sign}${mag}`, label: better ? 'better' : 'worse' };
}

/**
 * Build comparison rows for a tooltip. stats are plain {key:number} maps.
 * Rows include stats present on either item; ordering follows candidate then equipped-only keys.
 */
export function compareStats(candStats = {}, eqStats = null, overrides) {
  const keys = [...Object.keys(candStats)];
  if (eqStats) for (const k of Object.keys(eqStats)) if (!keys.includes(k)) keys.push(k);
  return keys.map((key) => {
    const m = statMeta(key, overrides);
    const value = candStats[key];
    const row = { key, label: m.label, value: formatStat(value ?? 0, m.fmt), missing: value == null };
    if (eqStats) Object.assign(row, { equipped: formatStat(eqStats[key] ?? 0, m.fmt), ...formatDelta(key, value, eqStats[key], overrides) });
    return row;
  });
}

/** Summarise a row list into an overall verdict (counts). */
export function summarize(rows) {
  let better = 0, worse = 0;
  for (const r of rows) { if (r.verdict === 'better') better++; else if (r.verdict === 'worse') worse++; }
  return { better, worse, verdict: better && !worse ? 'upgrade' : worse && !better ? 'downgrade' : better || worse ? 'mixed' : 'same' };
}

/** Rarity metadata: colour token + a shape and pip count so rarity is never colour-only. */
export const RARITY = {
  common: { label: 'Common', pips: 1, shape: 'circle', color: '#b9b3a8' },
  uncommon: { label: 'Uncommon', pips: 2, shape: 'square', color: '#59d3c2' },
  refined: { label: 'Refined', pips: 2, shape: 'square', color: '#59d3c2' },
  rare: { label: 'Rare', pips: 3, shape: 'diamond', color: '#4f8dff' },
  epic: { label: 'Epic', pips: 4, shape: 'hex', color: '#c46bff' },
  mythic: { label: 'Mythic', pips: 4, shape: 'hex', color: '#c46bff' },
  legendary: { label: 'Legendary', pips: 5, shape: 'star', color: '#ff9a3c' },
  relic: { label: 'Relic', pips: 5, shape: 'star', color: '#ff9a3c' },
};
const RANKED = ['common', 'refined', 'rare', 'mythic', 'relic'];
export function rarityInfo(r) {
  if (typeof r === 'number') r = RANKED[Math.max(0, Math.min(4, r))];
  return RARITY[String(r || 'common').toLowerCase()] || RARITY.common;
}
