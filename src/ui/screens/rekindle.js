// Reactor heart: rekindle The Last Ember to the next stage.
import { h } from '../dom.js';
import { Screen, btn } from '../screen.js';
import { frame, priceEl, walletBar } from './common.js';
export default class RekindleScreen extends Screen {
  build() {
    const si = this.meta.stageInfo(); const c = this.meta.canRekindle(); const next = si.next;
    const pips = h('div', { class: 'pips', style: { gap: '.6em', margin: '.6em 0' } }); for (let i = 0; i <= si.max; i++) pips.append(h('i', { class: 'pip' + (i <= si.stage ? ' flask on' : ''), title: `Stage ${i}` }));
    const body = h('div', { style: { width: 'min(34em,80vw)', display: 'flex', flexDirection: 'column', gap: '.6em' } },
      h('div', { class: 't-eyebrow' }, `Stage ${si.stage} of ${si.max}`), h('div', { class: 't-display', style: { fontSize: '1.5em' } }, si.name), pips, h('p', { class: 'npc-line' }, si.text));
    if (next) {
      body.append(h('div', { class: 'rule' }), h('div', { class: 't-eyebrow' }, 'Next: ' + next.name), h('div', { class: 't-dim' }, next.text),
        h('div', { class: 'kv' }, h('span', null, 'Brings online'), h('span', null, [...next.stations, ...next.npcs].join(', ') || '—')),
        h('div', { class: 'kv' }, h('span', null, 'Cost'), priceEl(next.cost, this.meta.wallet())));
      if (!c.ok && c.reason !== 'cost') body.append(h('div', { class: 't-bad' }, '✕ ' + c.reason));
      const b = btn(c.ok ? 'Rekindle' : c.reason === 'cost' ? 'Not enough Ember Shards' : 'Requirements not met', () => this.go(), { class: 'btn solid interactive' + (c.ok ? '' : ' is-disabled'), 'data-autofocus': '' });
      body.append(b);
    } else body.append(h('div', { class: 't-molten' }, 'The heart burns at full strength.'));
    return h('div', { class: 'screen dim' }, frame({ eyebrow: 'Reactor Heart', title: 'Rekindle', tabs: walletBar(this.meta), body, foot: this.hints([{ intent: 'confirm', label: 'Rekindle' }, { intent: 'back', label: 'Close' }]) }));
  }
  go() { const r = this.meta.rekindle(); if (r?.ok) { this.ui.sound('rekindle'); this.ui.close(this); this.opts.onRekindle?.(r); } }
}
