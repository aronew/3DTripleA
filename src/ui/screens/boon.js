// Boon choice modal (choose 1 of 3). Driven by `ui:boonChoice {options, onPick}` or F's `boon:offer`.
import { h, svgEl } from '../dom.js';
import { Screen } from '../screen.js';
import { icon } from '../icons.js';
const COV_ICON = { ember: 'burn', arc: 'shock', void: 'corrode', warden: 'shield', duo: 'boon' };
export default class BoonScreen extends Screen {
  constructor(ui, opts) { super(ui, opts); this.picked = false; }
  build() {
    const opts = this.opts.options || this.opts.choices || [];
    const cards = opts.map((o, i) => {
      const info = this.meta.boonInfo(o); const cov = info.covenant; const color = cov?.color || '#d4b07a';
      const el = h('button', { class: 'boon interactive', type: 'button', 'data-focus': '', 'data-key': 'b' + i, vars: { '--bc': color }, 'aria-label': `${o.name}. ${o.text}` },
        h('div', { class: 'bi' }, svgEl(icon(COV_ICON[info.boon?.covenant || o.covenant] || o.icon || 'boon'))),
        h('div', { class: 'be' }, cov ? cov.name : (o.covenant === 'duo' ? 'Duo Boon' : o.covenant || 'Boon')),
        h('div', { class: 'bn' }, o.name),
        o.upgrade ? h('div', { class: 't-cyan', style: { fontSize: '.72em', letterSpacing: '.2em', textTransform: 'uppercase', fontWeight: 700 } }, `▲ Upgrade · Level ${o.level}`) : h('div', { class: 't-faint', style: { fontSize: '.72em', letterSpacing: '.2em', textTransform: 'uppercase' } }, 'New'),
        h('div', { class: 'bd' }, o.text || o.desc || ''));
      el.addEventListener('click', () => this.pick(o));
      return el;
    });
    return h('div', { class: 'screen dim' }, h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '1.4em' } },
      h('div', { style: { textAlign: 'center' } }, h('div', { class: 't-eyebrow' }, this.opts.subtitle || 'A shrine answers'), h('div', { class: 't-display', style: { fontSize: '2.2em', letterSpacing: '.18em', textTransform: 'uppercase' } }, this.opts.title || 'Choose a Boon')),
      h('div', { class: 'boons' }, cards), this.hints([{ intent: 'confirm', label: 'Choose' }])));
  }
  pick(o) {
    if (this.picked) return; this.picked = true; this.ui.sound('boon');
    this.ui.close(this);
    if (this.opts.onPick) this.opts.onPick(o); else this.meta.chooseBoon(o.id);
  }
  back() { /* a choice is required */ }
}
