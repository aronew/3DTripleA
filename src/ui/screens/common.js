// Shared building blocks for screens: framed panel, item tiles, tooltips with comparison, prices.
import { h, svgEl } from '../dom.js';
import { icon, itemIcon } from '../icons.js';
import { rarityInfo } from '../logic/compare.js';
import { MAT_LABEL } from '../metaAdapter.js';

export function frame({ title, sub, eyebrow, tabs, body, foot, width, cls = '' }) {
  return h('div', { class: 'frame panel ' + cls, style: width ? { width } : null },
    h('div', { class: 'screen-head' }, h('div', null, eyebrow ? h('div', { class: 't-eyebrow' }, eyebrow) : null, h('h1', null, title), sub ? h('div', { class: 'sub' }, sub) : null), tabs || null),
    h('div', { class: 'rule', style: { margin: '0 1.5em .9em' } }),
    h('div', { class: 'screen-body' }, body), foot || null);
}

export function rarityTag(item) {
  const ri = rarityInfo(item.rarity); const pips = h('span', { class: 'rpips' }); for (let i = 0; i < ri.pips; i++) pips.append(h('i'));
  return h('span', { class: 'tr', vars: { '--rc': ri.color } }, h('i', { class: 'rshape ' + ri.shape }), h('span', { style: { color: ri.color } }, ri.label), pips);
}

/** Focusable item tile. */
export function itemTile(item, { key, equipped = false, onClick, label } = {}) {
  if (!item) return h('div', { class: 'itile empty', 'aria-hidden': 'true' });
  const ri = rarityInfo(item.rarity); const pips = h('span', { class: 'rpips' }); for (let i = 0; i < ri.pips; i++) pips.append(h('i'));
  const el = h('button', { class: 'itile interactive', type: 'button', 'data-focus': '', 'data-key': key || item.id, vars: { '--rc': ri.color }, 'aria-label': `${item.name}, ${ri.label}, level ${item.level}${equipped ? ', equipped' : ''}${label ? ', ' + label : ''}` },
    svgEl(itemIcon(item)), pips, h('span', { class: 'lv' }, item.level), equipped ? h('span', { class: 'eq' }, 'EQ') : null);
  el._item = item;
  if (onClick) el.addEventListener('click', (e) => { e.stopPropagation(); onClick(item); });
  return el;
}

const ELEM = { physical: ['Physical', '#dfe8f0'], ember: ['Ember', '#ff8a2a'], arc: ['Arc', '#7fe9ff'], void: ['Void', '#b48cff'] };
/** Tooltip with readable comparison (sign + arrow + word + colour). */
export function tooltip(meta, item, { compare = true, extra = null } = {}) {
  if (!item) return h('div', { class: 'tooltip panel plain' }, h('div', { class: 't-dim' }, 'Select an item to inspect it.'));
  const d = meta.describe(item); const ri = d.rarity;
  const el = h('div', { class: 'tooltip panel plain', vars: { '--rc': ri.color } });
  const elem = ELEM[d.element];
  el.append(h('div', { class: 'tn' }, d.name), h('div', { class: 'tr' }, rarityTag(item), h('span', null, `· ${d.typeLabel} · Lv ${d.level}`)));
  if (elem) el.append(h('div', { class: 'tr' }, h('span', { style: { color: elem[1] } }, '◆ ' + elem[0]), h('span', null, d.slotLabel)));
  const cmp = compare ? meta.compare(item) : null;
  const ts = h('div', { class: 'ts' });
  for (const s of d.stats) ts.append(h('span', { class: 'k' }, s.label), h('span', { class: 'v t-num' }, s.value), h('span'));
  el.append(h('div', { class: 'rule' }), ts);
  if (d.mods.length) el.append(h('div', { class: 'mods' }, d.mods.map((m) => h('div', null, m))));
  if (cmp && cmp.equipped && cmp.verdict !== 'equipped') {
    const vmap = { better: ['▲ Upgrade', 'var(--good)'], worse: ['▼ Downgrade', 'var(--bad)'], sidegrade: ['◆ Sidegrade', 'var(--neutral)'] };
    const [vt, vc] = vmap[cmp.verdict] || vmap.sidegrade;
    el.append(h('div', { class: 'rule' }), h('div', { class: 'cmpnote' }, `Compared with equipped: ${cmp.equipped.name}`));
    el.append(h('div', { class: 'verdict', style: { color: vc } }, vt));
    const cs = h('div', { class: 'ts' });
    for (const r of cmp.rows.slice(0, 8)) cs.append(h('span', { class: 'k' }, r.label), h('span'), h('span', { class: 'd ' + r.verdict, 'aria-label': `${r.text} ${r.label}, ${r.verdict}` }, `${r.arrow} ${r.text}`));
    if (cmp.rows.length) el.append(cs);
    for (const g of cmp.gained) el.append(h('div', { class: 'mods t-good' }, h('div', null, `Gain: ${g}`)));
    for (const l of cmp.lost) el.append(h('div', { class: 'mods t-bad' }, h('div', null, `Lose: ${l}`)));
    if (cmp.elementChange) el.append(h('div', { class: 'cmpnote' }, `Element: ${ELEM[cmp.elementChange.from]?.[0]} → ${ELEM[cmp.elementChange.to]?.[0]}`));
  } else if (cmp?.verdict === 'equipped') el.append(h('div', { class: 'verdict', style: { color: 'var(--cyan)' } }, '◆ Equipped'));
  else if (cmp?.verdict === 'new') el.append(h('div', { class: 'verdict', style: { color: 'var(--good)' } }, '+ Empty slot'));
  if (extra) el.append(extra);
  if (d.flavor) el.append(h('div', { class: 'fl' }, d.flavor));
  return el;
}

const CUR_ICON = { scrip: 'scrip', shards: 'shard' };
export function priceEl(cost, wallet) {
  const wrap = h('span', { style: { display: 'flex', gap: '.7em', justifyContent: 'flex-end' } });
  for (const [k, v] of Object.entries(cost || {})) {
    const cant = wallet && (wallet[k] || 0) < v;
    wrap.append(h('span', { class: `price ${k === 'shards' ? 'shards' : k === 'scrip' ? 'scrip' : ''} ${cant ? 'cant' : ''}`, title: MAT_LABEL[k] || k, 'aria-label': `${v} ${MAT_LABEL[k] || k}${cant ? ', cannot afford' : ''}` }, CUR_ICON[k] ? svgEl(icon(CUR_ICON[k])) : h('span', { class: 't-dim', style: { fontWeight: 400, fontSize: '.85em' } }, MAT_LABEL[k] || k), v));
  }
  return wrap;
}
export function walletBar(meta) {
  const c = meta.currencies(); const m = c.materials;
  return h('div', { class: 'currency plate', style: { fontSize: '.9em' } },
    h('div', { class: 'cur scrip', title: 'Scrip' }, svgEl(icon('scrip')), h('span', { class: 'v t-num' }, c.inRun ? c.scrip : c.bankedScrip ?? c.scrip)),
    h('div', { class: 'cur shards', title: 'Ember Shards' }, svgEl(icon('shard')), h('span', { class: 'v t-num' }, c.shards)),
    h('span', { class: 't-dim', style: { fontSize: '.8em', letterSpacing: '.05em' } }, `Ash ${m.ash} · Alloy ${m.alloy} · Prism ${m.prism} · Core ${m.emberCore}`));
}
export function npcLine(text) { return text ? h('p', { class: 'npc-line' }, text) : null; }
