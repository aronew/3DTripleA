// Title menu: Continue / New Game (3 slots) / Settings / Credits / Quit (placeholder).
import { h } from '../dom.js';
import { Screen, btn } from '../screen.js';
export default class TitleMenu extends Screen {
  constructor(ui, opts) { super(ui, opts); this.pauses = false; this.hideHud = true; }
  build() {
    const any = this.meta.hasAnySave();
    const cont = btn('Continue', () => this.cont(), { 'data-key': 'continue', class: 'btn interactive' + (any ? '' : ' is-disabled'), 'aria-disabled': any ? null : 'true' });
    const items = [any ? cont : null, btn('New Game', () => this.ui.open('slots', { mode: 'new', onPick: (s) => this.start(s, true) }), { 'data-key': 'new' }),
      any ? btn('Load', () => this.ui.open('slots', { mode: 'load', onPick: (s) => this.start(s, false) }), { 'data-key': 'load' }) : null,
      btn('Settings', () => this.ui.open('settings', { pauses: false }), { 'data-key': 'settings' }), btn('Credits', () => this.ui.open('credits'), { 'data-key': 'credits' }),
      btn('Quit', () => this.ui.confirm('Leave the circuit?', 'Close this tab to quit. Your progress is saved automatically at The Last Ember.', { yes: 'Understood', no: 'Stay' }), { 'data-key': 'quit' })].filter(Boolean);
    const last = this.meta.slots().find((s) => s.slot === (this.meta.lastSlot() ?? '0') && s.exists && s.summary);
    return h('div', { class: 'screen', style: { background: 'linear-gradient(90deg,rgba(3,4,6,.78),rgba(3,4,6,.25) 45%,transparent 70%)' } },
      h('div', { class: 'title-logo' }, h('div', { class: 'ey' }, 'A Warden’s Descent'), h('div', { class: 'lg' }, 'ASH', h('span', null, 'CIRCUIT')), h('div', { class: 'tl' }, 'The galaxy is cooling. Carry the last of its fire home.')),
      h('div', { class: 'title-menu' }, h('div', { class: 'rule' }), items, last ? h('div', { class: 't-faint', style: { fontSize: '.75em', marginTop: '.6em', paddingLeft: '1.6em', letterSpacing: '.08em' } }, `Last Warden · Lv ${last.summary.level} · ${last.summary.runs} expeditions · stage ${last.summary.stage}`) : null),
      h('div', { class: 'title-foot' }, h('span', null, 'v0.1 · procedural build'), this.hints([{ intent: 'confirm', label: 'Select' }])));
  }
  focusDefault() { const c = this.el.querySelector('[data-key=continue]:not(.is-disabled)') || this.el.querySelector('[data-key=new]'); if (c) this.setFocus(c, false); }
  back() {}
  cont() { const slot = this.meta.lastSlot() ?? this.meta.slots().find((s) => s.exists)?.slot ?? '0'; this.start({ slot }, false); }
  async start(s, isNew) {
    if (isNew) this.meta.newGame(s.slot); else this.meta.loadSlot(s.slot);
    this.ui.closeAll(); await this.ui.fade(true, 500);
    await this.ctx.scenes.go('hub', { from: isNew ? 'new' : 'load' }); this.ui.fade(false, 700);
  }
}
