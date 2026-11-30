// Inventory / Equipment: equipped slots, pack grid, tooltip with comparison, equip / unequip / salvage.
import { h, svgEl } from '../dom.js';
import { Screen, btn } from '../screen.js';
import { frame, itemTile, tooltip, walletBar } from './common.js';
import { SLOT_ORDER, SLOT_LABEL, MAT_LABEL } from '../metaAdapter.js';
import { icon } from '../icons.js';
import { rarityInfo } from '../logic/compare.js';

const RANK = { common: 0, refined: 1, rare: 2, mythic: 3, relic: 4 };
export default class InventoryScreen extends Screen {
  constructor(ui, opts) { super(ui, opts); this.sel = null; this.sort = 'rarity'; this.off = this.meta.m ? this.ctx.events.on('meta:changed', () => this.el && !this._busy && this.rerender()) : null; }
  onDestroy() { this.off?.(); }
  build() {
    const inv = this.meta.inventory();
    const eq = h('div', { class: 'equip' }, h('div', { class: 't-eyebrow' }, 'Equipped'));
    for (const s of SLOT_ORDER) {
      const it = inv.equipped[s];
      const tile = it ? itemTile(it, { key: 'eq:' + s, equipped: true, onClick: () => this.act(it) }) : h('div', { class: 'itile empty', 'data-focus': '', 'data-key': 'eq:' + s, 'aria-label': `${SLOT_LABEL[s]} slot, empty` }, svgEl(icon(s === 'weapon' ? 'glaive' : s === 'sidearm' ? 'pistol' : s)));
      if (!it) { tile.classList.add('interactive'); tile.style.opacity = '.55'; }
      eq.append(h('div', { class: 'eslot' }, tile, h('div', null, h('div', { class: 'el' }, SLOT_LABEL[s]), h('div', { class: 'en' + (it ? '' : ' empty'), style: it ? { color: rarityInfo(it.rarity).color } : null }, it ? it.name : 'Empty'))));
    }
    // Derived stats
    let ps = null; try { ps = this.meta.m?.playerStats?.(); } catch { /* ignore */ }
    if (ps) {
      const kv = (k, v) => h('div', { class: 'kv' }, h('span', null, k), h('span', { class: 't-num' }, v));
      eq.append(h('div', { class: 'rule' }), h('div', { class: 't-eyebrow' }, 'Warden'), kv('Hunter level', this.meta.hunter().level), kv('Max health', ps.maxHp), kv('Armor', ps.armor), kv('Dash charges', ps.dashCharges), kv('Flask charges', ps.flaskCharges), kv('Crit chance', `${Math.round(ps.critChance * 100)}%`), ps.weapon ? kv('Weapon damage', Math.round(ps.weapon.damage * ps.damageMult)) : null);
    }
    const pack = [...inv.pack];
    if (this.sort === 'rarity') pack.sort((a, b) => (RANK[b.rarity] ?? 0) - (RANK[a.rarity] ?? 0) || b.level - a.level);
    else if (this.sort === 'slot') pack.sort((a, b) => SLOT_ORDER.indexOf(a.slot) - SLOT_ORDER.indexOf(b.slot) || (RANK[b.rarity] ?? 0) - (RANK[a.rarity] ?? 0));
    const grid = h('div', { class: 'igrid', role: 'grid', 'aria-label': 'Pack' });
    const relq = new Set(this.meta.run()?.reliquary || []); const runLoot = new Set(this.meta.run()?.loot || []);
    for (let i = 0; i < inv.capacity; i++) {
      const it = pack[i]; if (!it) { grid.append(h('div', { class: 'itile empty' })); continue; }
      const t = itemTile(it, { onClick: () => this.act(it), label: relq.has(it.id) ? 'protected by Reliquary' : runLoot.has(it.id) ? 'found this run, at risk' : '' });
      if (relq.has(it.id)) t.append(h('span', { class: 'eq', style: { left: 'auto', right: '.15em', top: 'auto', bottom: '.1em', color: 'var(--brass)' }, title: 'Reliquary: kept on death' }, '◆R'));
      else if (runLoot.has(it.id)) t.append(h('span', { class: 'eq', style: { color: 'var(--bad)', top: 'auto', bottom: '.9em' }, title: 'Found this run: lost on death' }, '!'));
      grid.append(t);
    }
    const mid = h('div', null, h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '.4em' } }, h('div', { class: 't-eyebrow' }, `Pack ${pack.length} / ${inv.capacity}`), h('span', { class: 't-dim', style: { fontSize: '.75em' } }, `Sorted by ${this.sort}`)), grid);
    this.tipWrap = h('div', { style: { minHeight: '20em' } });
    const body = h('div', { class: 'inv', style: { gridTemplateColumns: 'auto auto auto' } }, eq, mid, this.tipWrap);
    const run = this.meta.run(); const keep = this.meta.hubPerks()?.reliquaryKeep || 1;
    const hint = [{ intent: 'confirm', label: 'Equip / unequip' }, { intent: 'alt', label: 'Salvage' }, run ? { intent: 'alt2', label: `Reliquary (${(run.reliquary || []).length}/${keep})` } : null, { intent: 'tabNext', label: 'Sort' }, { intent: 'back', label: 'Close' }].filter(Boolean);
    return h('div', { class: 'screen dim' }, frame({ eyebrow: this.meta.run() ? 'Expedition pack' : ({ hub: 'The Last Ember', lab: 'Combat Laboratory', dungeon: 'Expedition pack' }[this.ctx.scenes.currentName] || 'Warden'), title: 'Inventory', tabs: walletBar(this.meta), body, foot: this.hints(hint) }));
  }
  onMount() { this.onFocus(this.focusEl); }
  onFocus(el) {
    if (!this.tipWrap) return;
    const it = el?._item || null; this.sel = it;
    this.tipWrap.replaceChildren(tooltip(this.meta, it, { extra: it && !this.meta.inventory().isEquipped(it.id) ? h('div', { class: 'cmpnote' }, 'Salvage yields: ' + Object.entries(this.meta.salvageValue(it)).map(([k, v]) => `${v} ${MAT_LABEL[k] || k}`).join(', ')) : null }));
  }
  act(it) {
    const inv = this.meta.inventory();
    const r = inv.isEquipped(it.id) ? this.meta.unequip(it.slot) : this.meta.equip(it.id);
    if (r && r.ok === false) this.ui.toast(r.reason === 'level' ? `Requires hunter level ${r.required}` : r.reason === 'full' ? 'Pack full' : r.reason === 'last_weapon' || it.slot === 'weapon' ? 'A Warden never walks unarmed' : `Cannot: ${r.reason}`, { kind: 'danger' });
    else this.ui.sound('equip');
    this.rerender();
  }
  async alt() {
    const it = this.sel; if (!it) return;
    if (this.meta.inventory().isEquipped(it.id)) { this.ui.toast('Unequip before salvaging', { kind: 'danger' }); return; }
    const ri = rarityInfo(it.rarity);
    this._busy = true;
    const ok = RANK[it.rarity] >= 2 ? await this.ui.confirm(`Salvage ${it.name}?`, `${ri.label} item. This cannot be undone.`, { yes: 'Salvage', danger: true }) : true;
    this._busy = false;
    if (!ok) return;
    const r = this.meta.salvage(it.id);
    if (r?.ok) this.ui.toast(`Salvaged: ${Object.entries(r.materials || {}).map(([k, v]) => `+${v} ${MAT_LABEL[k] || k}`).join(', ')}`, { kind: 'good' });
    this.rerender();
  }
  tab() { this.sort = this.sort === 'rarity' ? 'slot' : this.sort === 'slot' ? 'none' : 'rarity'; this.rerender(); }
  /** Toggle Reliquary protection (kept on death) for run-found loot → ctx.meta.setReliquary. */
  alt2() {
    const run = this.meta.run(); const it = this.sel; if (!run || !it) return;
    if (!(run.loot || []).includes(it.id)) { this.ui.toast('Only items found this expedition need the Reliquary', { kind: 'danger' }); return; }
    const keep = this.meta.hubPerks()?.reliquaryKeep || 1; let ids = [...(run.reliquary || [])];
    if (ids.includes(it.id)) ids = ids.filter((x) => x !== it.id); else { if (ids.length >= keep) ids.shift(); ids.push(it.id); }
    const r = this.meta.m?.setReliquary?.(ids);
    if (r?.ok) this.ui.toast(ids.includes(it.id) ? `${it.name} will be kept if you fall` : `${it.name} removed from the Reliquary`);
    this.rerender();
  }
}
