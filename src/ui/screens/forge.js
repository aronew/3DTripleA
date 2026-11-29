// Forge (Ysolde): temper/ascend/re-forge items, unlock weapon blueprints.
import { h } from '../dom.js';
import { Screen, btn } from '../screen.js';
import { frame, itemTile, tooltip, priceEl, walletBar, npcLine, rarityTag } from './common.js';
import { SLOT_ORDER } from '../metaAdapter.js';
export default class ForgeScreen extends Screen {
  constructor(ui, opts) { super(ui, opts); this.tabIdx = 0; this.selId = null; this.line = opts.line || null; }
  build() {
    const tabs = h('div', { class: 'tabs' }, ['Items', 'Blueprints'].map((t, i) => { const b = h('button', { class: 'tab interactive' + (i === this.tabIdx ? ' active' : ''), type: 'button' }, t); b.addEventListener('click', () => { this.tabIdx = i; this.rerender(); }); return b; }));
    const w = this.meta.wallet(); const list = h('div', { class: 'list' }); const right = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '.6em' } });
    if (!this.meta.forgeReady()) list.append(h('div', { class: 'detail panel plain' }, h('div', { class: 't-display' }, 'The forge is cold.'), h('div', { class: 't-dim' }, 'Rekindle The Last Ember to stage 1 (First Spark) at the reactor heart.')));
    else if (this.tabIdx === 0) {
      const inv = this.meta.inventory();
      const items = [...SLOT_ORDER.map((s) => inv.equipped[s]).filter(Boolean), ...inv.pack];
      if (!this.selId || !items.some((i) => i.id === this.selId)) this.selId = items[0]?.id;
      const grid = h('div', { class: 'igrid', style: { gridTemplateColumns: 'repeat(6,3.4em)' } });
      for (const it of items) { const t = itemTile(it, { equipped: inv.isEquipped(it.id), onClick: () => { this.selId = it.id; this.rerender(); } }); if (it.id === this.selId) t.style.outline = '2px solid var(--brass)'; grid.append(t); }
      list.append(h('div', { class: 't-eyebrow' }, 'Select an item'), grid);
      const sel = items.find((i) => i.id === this.selId);
      if (sel) {
        right.append(tooltip(this.meta, sel, { compare: false }));
        for (const o of this.meta.forgeOptions(sel)) {
          const li = h('button', { class: 'li interactive' + (o.disabled || !o.affordable ? ' locked' : ''), type: 'button', 'data-focus': '', 'data-key': 'op:' + o.id }, h('span', { class: 't-molten', style: { fontSize: '1.2em' } }, '⚒'), h('div', null, h('div', { class: 'lt' }, o.name), h('div', { class: 'ld' }, o.desc)), o.cost ? priceEl(o.cost, w) : h('span', { class: 't-faint' }, '—'));
          li.addEventListener('click', () => this.op(sel, o)); right.append(li);
        }
      }
    } else {
      for (const u of this.meta.unlockables()) {
        const li = h('button', { class: 'li interactive' + (u.ok ? '' : ' locked'), type: 'button', 'data-focus': '', 'data-key': 'bp:' + u.id }, h('span', { class: 't-cyan' }, u.owned ? '✓' : u.comingSoon ? '…' : '◆'), h('div', null, h('div', { class: 'lt' }, u.name), h('div', { class: 'ld' }, u.owned ? 'Blueprint owned' : u.comingSoon ? 'Coming soon' : u.ok ? (u.flavor || 'Ready to forge') : reasonText(u.reason))), u.owned ? h('span', { class: 't-good t-caps', style: { fontSize: '.75em' } }, 'Owned') : priceEl(u.cost, w));
        li.addEventListener('click', () => { const r = this.meta.unlockWeapon(u.id); if (!r.ok) this.ui.toast(reasonText(r.reason), { kind: 'danger' }); this.rerender(); });
        list.append(li);
      }
    }
    return h('div', { class: 'screen dim' }, frame({ eyebrow: 'The Forge', title: 'Ysolde’s Anvil', tabs: h('div', { style: { display: 'flex', gap: '1em', alignItems: 'center' } }, tabs, walletBar(this.meta)),
      body: h('div', null, npcLine(this.line), h('div', { class: 'cols' }, list, right)), foot: this.hints([{ intent: 'tabPrev', label: 'Items' }, { intent: 'tabNext', label: 'Blueprints' }, { intent: 'confirm', label: 'Select / forge' }, { intent: 'back', label: 'Leave' }]) }));
  }
  op(item, o) {
    if (o.disabled) return;
    const r = this.meta.forge(item, o.id);
    if (r?.ok) { this.ui.toast(`${o.name}: ${item.name}`, { kind: 'good', title: 'Forged' }); this.ui.sound('forge'); this.ctx.events.emit('forge:use', { item, op: o.id }); }
    else this.ui.toast(reasonText(r?.reason), { kind: 'danger' });
    this.rerender();
  }
  tab(d) { this.tabIdx = d < 0 ? 0 : 1; this.focusEl = null; this.rerender(); this.focusDefault(); }
}
function reasonText(r) { return { cost: 'Not enough materials', forge_cold: 'The forge is cold', max: 'Already at maximum', coming_soon: 'Not yet available', owned: 'Already owned', missing: 'Item missing' }[r] || (typeof r === 'string' && r.length > 3 ? r : 'Unavailable'); }
