import { h } from '../dom.js';
import { Screen, btn } from '../screen.js';
export default class ConfirmScreen extends Screen {
  constructor(ui, opts) { super(ui, opts); this.pauses = true; this.hideHud = false; this.done = false; }
  build() {
    const o = this.opts;
    const yes = btn(o.yes || 'Confirm', () => this.finish(true), { class: 'btn solid interactive' + (o.danger ? ' danger' : ''), 'data-key': 'yes' });
    const no = btn(o.no || 'Cancel', () => this.finish(false), { class: 'btn solid interactive', 'data-key': 'no', 'data-autofocus': '' });
    return h('div', { class: 'screen dim', role: 'alertdialog', 'aria-label': o.title }, h('div', { class: 'confirm panel' }, h('h2', null, o.title || 'Are you sure?'), o.text ? h('div', { class: 't-dim' }, o.text) : null, h('div', { class: 'acts' }, no, yes)));
  }
  finish(v) { if (this.done) return; this.done = true; this.ui.close(this); this.opts.resolve?.(v); }
  back() { this.finish(false); }
}
