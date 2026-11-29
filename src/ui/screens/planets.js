// Astrolabe planet select → ctx.scenes.go('dungeon', {planet, seed}).
import { h } from '../dom.js';
import { Screen } from '../screen.js';
import { svgEl } from '../dom.js';
import { icon } from '../icons.js';
import { frame } from './common.js';
export default class PlanetScreen extends Screen {
  build() {
    const cards = this.meta.planets().map((p) => {
      const el = h('button', { class: 'planet interactive' + (p.unlocked ? '' : ' locked'), type: 'button', 'data-focus': '', 'data-key': p.id, vars: { '--p1': p.p1, '--p2': p.p2, '--pg': p.pg }, 'aria-label': `${p.name}${p.unlocked ? '' : ', locked: ' + p.lockReason}${p.cleared ? ', guardian defeated' : ''}` },
        h('div', { class: 'ps' }, `Planet ${['I', 'II', 'III'][p.index - 1]}`), h('div', { class: 'orb' }), h('div', { class: 'pn' }, p.name), h('div', { class: 'pd' }, p.blurb),
        h('div', { class: 't-dim', style: { fontSize: '.75em' } }, `Hazards: ${p.hazards}`), h('div', { class: 't-dim', style: { fontSize: '.75em' } }, `Guardian: ${p.bossName}`),
        p.unlocked ? (p.cleared ? h('div', { class: 'cleared' }, '✓ Guardian defeated') : h('div', { class: 't-cyan', style: { fontSize: '.72em', letterSpacing: '.2em', textTransform: 'uppercase', fontWeight: 700 } }, p.deepest ? `◆ Deepest: ${p.deepest}` : '◆ Uncharted')) : h('div', { class: 'lock' }, svgEl(icon('lock')), p.lockReason));
      el.addEventListener('click', () => this.depart(p));
      return el;
    });
    return h('div', { class: 'screen dim' }, frame({ eyebrow: 'The Astrolabe', title: 'Choose a Destination', sub: 'Each descent is charted anew. The vault remembers nothing; you remember everything.', body: h('div', { class: 'planets' }, cards),
      foot: this.hints([{ intent: 'confirm', label: 'Set course' }, { intent: 'back', label: 'Step away' }]) }));
  }
  async depart(p) {
    if (!p.unlocked) { this.ui.toast(`Locked — ${p.lockReason}`, { kind: 'danger' }); return; }
    if (this.opts.onPick) { this.ui.close(this); this.opts.onPick(p); return; }
    this.ui.close(this);
    const seed = this.opts.seed ?? ((Date.now() / 1000) | 0);
    this.ctx.events.emit('hub:depart', { planet: p.id, seed });
  }
}
