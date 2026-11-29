// Save slot picker (New Game / Continue / Load).
import { h } from '../dom.js';
import { Screen } from '../screen.js';
import { frame } from './common.js';
export default class SlotScreen extends Screen {
  constructor(ui, opts) { super(ui, opts); this.pauses = false; }
  build() {
    const mode = this.opts.mode || 'new';
    const list = h('div', { class: 'slotlist' });
    for (const s of this.meta.slots()) {
      const sm = s.summary;
      const desc = s.corrupt ? 'Damaged save — will attempt backup' : sm ? `Hunter Lv ${sm.level} · ${sm.runs} expeditions · ${sm.shards} Ember Shards · Station stage ${sm.stage}` : 'Empty';
      const when = sm?.updatedAt ? new Date(sm.updatedAt).toLocaleString() : '';
      const el = h('button', { class: 'slot interactive', type: 'button', 'data-focus': '', 'data-key': 's' + s.slot, disabled: mode === 'load' && !s.exists ? true : null },
        h('div', { class: 'sn' }, ['I', 'II', 'III'][+s.slot]), h('div', null, h('div', { class: 'st' }, s.exists ? `Warden ${['I', 'II', 'III'][+s.slot]}` : 'Empty slot'), h('div', { class: 'sd' }, desc)), h('div', { class: 'sd' }, when));
      if (mode === 'load' && !s.exists) el.classList.add('is-disabled');
      el.addEventListener('click', () => this.pick(s));
      list.append(el);
    }
    return h('div', { class: 'screen dim' }, frame({ eyebrow: mode === 'new' ? 'New Game' : 'Continue', title: mode === 'new' ? 'Choose a Slot' : 'Load', body: list, foot: this.hints([{ intent: 'confirm', label: 'Select' }, { intent: 'back', label: 'Back' }]) }));
  }
  async pick(s) {
    const mode = this.opts.mode || 'new';
    if (mode === 'load' && !s.exists) return;
    if (mode === 'new' && s.exists) { const ok = await this.ui.confirm('Overwrite this Warden?', 'The existing save in this slot will be erased.', { yes: 'Overwrite', danger: true }); if (!ok) return; }
    this.ui.close(this);
    this.opts.onPick?.(s, mode);
  }
}
