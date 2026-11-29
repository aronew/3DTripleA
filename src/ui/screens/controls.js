// Controls remapping for keyboard/mouse and gamepad. Writes settings.bindings and ctx.input.rebind.
import { h } from '../dom.js';
import { Screen, btn } from '../screen.js';
import { frame } from './common.js';
import { glyphForCode } from '../glyphs.js';
import { ACTION_LABELS, PAD_FIXED, codesFor, applyRebind, findConflicts, isPadCode, RESERVED, keyLabel } from '../logic/bindings.js';
import { DEFAULT_BINDINGS, ACTIONS } from '../../core/input.js';

export default class ControlsScreen extends Screen {
  constructor(ui, opts) { super(ui, opts); this.listening = null; }
  build() {
    const b = this.ctx.input.bindings; const conflicts = findConflicts(b); const bad = new Set(conflicts.map((c) => c.code));
    const grid = h('div', { class: 'bindgrid', role: 'grid' }, h('div', { class: 'bh' }, 'Action'), h('div', { class: 'bh', style: { textAlign: 'center' } }, 'Keyboard / Mouse'), h('div', { class: 'bh', style: { textAlign: 'center' } }, 'Gamepad'));
    for (const a of ACTIONS) {
      grid.append(h('div', { class: 'ba' }, ACTION_LABELS[a] || a));
      for (const dev of ['kbm', 'pad']) {
        const codes = codesFor(b, a, dev); const fixed = dev === 'pad' && PAD_FIXED.has(a) || a === 'pause';
        const key = `${a}:${dev}`; const listening = this.listening === key;
        const cell = h('div', { class: `bindcell interactive ${fixed ? 'fixed' : ''} ${listening ? 'listening' : ''} ${codes.some((c) => bad.has(c)) ? 'conflict' : ''}`, 'data-focus': '', 'data-key': key, role: 'button',
          'aria-label': `${ACTION_LABELS[a]} ${dev === 'pad' ? 'gamepad' : 'keyboard'}: ${fixed && dev === 'pad' && PAD_FIXED.has(a) ? 'left stick' : codes.map(keyLabel).join(' or ') || 'unbound'}${fixed ? ' (fixed)' : ''}` });
        if (listening) cell.append(h('span', { class: 't-molten' }, dev === 'pad' ? 'Press a button…' : 'Press a key…'));
        else if (dev === 'pad' && PAD_FIXED.has(a)) cell.append(h('span', { class: 't-dim', style: { fontSize: '.8em' } }, 'Left stick'));
        else if (!codes.length) cell.append(h('span', { class: 't-faint' }, '—'));
        else codes.slice(0, 2).forEach((c) => cell.append(glyphForCode(c)));
        if (codes.some((c) => bad.has(c))) cell.append(h('span', { class: 'warn', title: 'Conflict' }, '!'));
        if (!fixed) cell.addEventListener('click', () => this.listen(a, dev));
        grid.append(cell);
      }
    }
    const note = conflicts.length ? h('div', { class: 't-bad', style: { margin: '.6em 0', fontSize: '.85em' } }, `! ${conflicts.length} conflict(s): ` + conflicts.map((c) => `${keyLabel(c.code)} → ${c.actions.map((x) => ACTION_LABELS[x]).join(' & ')}`).join('; '))
      : h('div', { class: 't-dim', style: { margin: '.6em 0', fontSize: '.8em' } }, 'Select a binding, then press the new key or button. Taken keys are swapped. Esc cancels.');
    const acts = h('div', { style: { display: 'flex', gap: '.5em' } }, btn('Reset to defaults', () => this.reset(), { class: 'btn solid interactive', 'data-key': 'reset' }));
    return h('div', { class: 'screen dim' }, frame({ eyebrow: 'Settings', title: 'Controls', body: h('div', null, note, grid, h('div', { style: { height: '.8em' } }), acts),
      foot: this.hints([{ intent: 'confirm', label: 'Rebind' }, { intent: 'back', label: 'Back' }]) }));
  }
  listen(action, dev) {
    this.listening = `${action}:${dev}`; this.rerender();
    // Defer so the confirming key/button itself isn't captured.
    setTimeout(() => { this.ui.captureNext = (code) => this.assign(action, dev, code); }, 120);
  }
  assign(action, dev, code) {
    this.listening = null;
    if (RESERVED.has(code) || code === 'Escape') { this.rerender(); return; }
    if ((dev === 'pad') !== isPadCode(code)) { this.ui.toast(dev === 'pad' ? 'Press a gamepad button' : 'Press a key or mouse button', { kind: 'danger' }); this.rerender(); return; }
    const before = this.ctx.input.bindings;
    const taken = Object.keys(before).filter((a) => a !== action && before[a].includes(code));
    const next = applyRebind(before, action, code, 'swap');
    this.commit(next);
    if (taken.length) this.ui.toast(`${keyLabel(code)} swapped from ${taken.map((a) => ACTION_LABELS[a]).join(', ')}`);
    this.rerender();
  }
  commit(next) { for (const a of Object.keys(next)) this.ctx.input.rebind(a, next[a]); this.ctx.settings.set('bindings', structuredClone(this.ctx.input.bindings)); }
  reset() { this.commit(structuredClone(DEFAULT_BINDINGS)); this.ctx.settings.set('bindings', null); this.rerender(); this.ui.toast('Controls reset to defaults'); }
  back() { if (this.listening) { this.listening = null; this.ui.captureNext = null; this.rerender(); return; } super.back(); }
  onDestroy() { this.ui.captureNext = null; }
}
