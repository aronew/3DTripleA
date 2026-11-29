// Quartermaster (Mox): buy stock & services, sell pack items.
import { h } from '../dom.js';
import { Screen } from '../screen.js';
import { frame, itemTile, tooltip, priceEl, walletBar, npcLine, rarityTag } from './common.js';
import { MAT_LABEL } from '../metaAdapter.js';
export default class ShopScreen extends Screen {
  constructor(ui, opts) { super(ui, opts); this.tabIdx = 0; this.line = opts.line || null; }
  build() {
    const shop = this.meta.shop(); this.line ||= shop.line; const w = this.meta.wallet();
    const tabs = h('div', { class: 'tabs' }, ['Buy', 'Sell'].map((t, i) => { const b = h('button', { class: 'tab interactive' + (i === this.tabIdx ? ' active' : ''), type: 'button' }, t); b.addEventListener('click', () => { this.tabIdx = i; this.rerender(); }); return b; }));
    const list = h('div', { class: 'list' });
    if (this.tabIdx === 0) {
      list.append(h('div', { class: 't-eyebrow' }, 'Wares'));
      for (const e of shop.items) {
        const li = h('button', { class: 'li interactive' + (e.sold ? ' locked' : ''), type: 'button', 'data-focus': '', 'data-key': e.key }, itemTile(e.item, { key: 'x' + e.key }), h('div', null, h('div', { class: 'lt', style: { color: 'var(--rc)' }, vars: { '--rc': '' } }, e.item.name), h('div', { class: 'ld' }, rarityTag(e.item), ` · Lv ${e.item.level}`)), e.sold ? h('span', { class: 't-faint t-caps', style: { fontSize: '.75em' } }, 'Sold') : priceEl({ scrip: e.price }, w));
        li.querySelector('.itile').removeAttribute('data-focus'); li._item = e.item; li._entry = e;
        li.addEventListener('click', () => this.buy(e)); list.append(li);
      }
      list.append(h('div', { class: 't-eyebrow', style: { marginTop: '.8em' } }, 'Services'));
      for (const s of shop.services) {
        const li = h('button', { class: 'li interactive', type: 'button', 'data-focus': '', 'data-key': s.key }, h('span', { class: 't-molten', style: { width: '3.4em', textAlign: 'center' } }, '◆'), h('div', null, h('div', { class: 'lt' }, s.name), h('div', { class: 'ld' }, 'Receive ' + Object.entries(s.give).map(([k, v]) => `${v} ${MAT_LABEL[k] || k}`).join(', '))), priceEl(s.cost, w));
        li._entry = s; li.addEventListener('click', () => this.buy(s)); list.append(li);
      }
    } else {
      const pack = this.meta.inventory().pack;
      list.append(h('div', { class: 't-eyebrow' }, `Your pack (${pack.length})`));
      if (!pack.length) list.append(h('div', { class: 't-dim' }, 'Nothing to sell.'));
      for (const it of pack) {
        const li = h('button', { class: 'li interactive', type: 'button', 'data-focus': '', 'data-key': 'sell:' + it.id }, itemTile(it, { key: 'y' + it.id }), h('div', null, h('div', { class: 'lt' }, it.name), h('div', { class: 'ld' }, rarityTag(it), ` · Lv ${it.level}`)), h('span', { class: 'price scrip' }, '+' + this.meta.sellValue(it)));
        li.querySelector('.itile').removeAttribute('data-focus'); li._item = it; li.addEventListener('click', () => this.sell(it)); list.append(li);
      }
    }
    this.tip = h('div');
    return h('div', { class: 'screen dim' }, frame({ eyebrow: 'Quartermaster', title: 'Mox’s Exchange', tabs: h('div', { style: { display: 'flex', gap: '1em', alignItems: 'center' } }, tabs, walletBar(this.meta)),
      body: h('div', null, npcLine(this.line), h('div', { class: 'cols' }, list, this.tip)),
      foot: this.hints([{ intent: 'tabPrev', label: 'Buy' }, { intent: 'tabNext', label: 'Sell' }, { intent: 'confirm', label: this.tabIdx ? 'Sell' : 'Buy' }, { intent: 'back', label: 'Leave' }]) }));
  }
  onMount() { this.onFocus(this.focusEl); }
  onFocus(el) { if (!this.tip) return; const it = el?._item; this.tip.replaceChildren(it ? tooltip(this.meta, it) : el?._entry ? h('div', { class: 'detail panel plain' }, h('div', { class: 't-display', style: { fontSize: '1.15em' } }, el._entry.name), h('div', { class: 't-dim' }, 'Raw materials for the Forge.')) : tooltip(this.meta, null)); }
  buy(e) {
    if (e.sold) return;
    const r = this.meta.buy(e);
    if (r?.ok) { this.ui.toast(`Purchased ${e.item?.name || e.name}`, { kind: 'good' }); this.ui.sound('buy'); }
    else this.ui.toast(r?.reason === 'cost' ? 'Not enough Scrip' : r?.reason === 'full' ? 'Pack full' : 'Unavailable', { kind: 'danger' });
    this.rerender();
  }
  async sell(it) {
    const r = this.meta.sell(it.id);
    if (r?.ok) this.ui.toast(`Sold ${it.name} for ${r.scrip} Scrip`); else this.ui.toast('Cannot sell an equipped item', { kind: 'danger' });
    this.rerender();
  }
  tab(d) { this.tabIdx = d < 0 ? 0 : 1; this.focusEl = null; this.rerender(); this.focusDefault(); }
}
