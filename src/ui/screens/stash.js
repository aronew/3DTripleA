// Stash: move items between pack and station stash (persisted on profile.stash).
import { h } from '../dom.js';
import { Screen } from '../screen.js';
import { frame, itemTile, tooltip } from './common.js';
export default class StashScreen extends Screen {
  build() {
    const inv = this.meta.inventory(); const st = this.meta.stash();
    const grid = (items, cap, side) => { const g = h('div', { class: 'igrid' }); for (let i = 0; i < cap; i++) { const it = items[i]; g.append(it ? itemTile(it, { key: side + it.id, onClick: () => this.move(it, side) }) : h('div', { class: 'itile empty' })); } return g; };
    this.tip = h('div');
    const body = h('div', { class: 'inv', style: { gridTemplateColumns: 'auto auto auto' } },
      h('div', null, h('div', { class: 't-eyebrow' }, `Pack ${inv.pack.length}/${inv.capacity}`), grid(inv.pack, inv.capacity, 'p')),
      h('div', null, h('div', { class: 't-eyebrow' }, `Stash ${st.items.length}/${st.capacity}`), grid(st.items, st.capacity, 's')), this.tip);
    return h('div', { class: 'screen dim' }, frame({ eyebrow: 'The Last Ember', title: 'Stash', sub: 'Stashed items are safe from the vaults — and do nothing for you there.', body, foot: this.hints([{ intent: 'confirm', label: 'Move' }, { intent: 'back', label: 'Close' }]) }));
  }
  onMount() { this.onFocus(this.focusEl); }
  onFocus(el) { if (this.tip) this.tip.replaceChildren(tooltip(this.meta, el?._item || null)); }
  move(it, side) { const r = side === 'p' ? this.meta.toStash(it.id) : this.meta.fromStash(it.id); if (!r.ok) this.ui.toast(r.reason || 'Cannot move', { kind: 'danger' }); this.rerender(); }
}
