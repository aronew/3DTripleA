// Base class for modal screens: focus management (spatial nav), mouse hover focus, hint footer.
import { h } from './dom.js';
import { spatialNext } from './logic/focusNav.js';
import { glyphFor } from './glyphs.js';

export class Screen {
  constructor(ui, opts = {}) {
    this.ui = ui; this.ctx = ui.ctx; this.meta = ui.meta; this.opts = opts;
    this.el = null; this.focusEl = null; this.pauses = true; this.hideHud = true; this.name = 'screen'; this.offs = [];
  }
  /** Override: return root element. */
  build() { return h('div'); }
  mount(parent) {
    this.el = this.build(); this.el.classList.add('screen');
    this.el.addEventListener('pointerover', (e) => { const f = e.target.closest?.('[data-focus]'); if (f && this.el.contains(f) && f !== this.focusEl) this.setFocus(f, false); });
    parent.appendChild(this.el);
    this.onMount?.();
    this.focusDefault();
  }
  focusables() { return this.el ? [...this.el.querySelectorAll('[data-focus]')].filter((e) => e.offsetParent !== null || e.getClientRects().length) : []; }
  focusDefault() {
    const pref = this.el?.querySelector('[data-autofocus]') || this.focusables().find((e) => !e.classList.contains('is-disabled') && !e.disabled) || this.focusables()[0];
    if (pref) this.setFocus(pref, false);
  }
  setFocus(el, scroll = true) {
    if (this.focusEl === el) return;
    this.focusEl?.classList.remove('is-focus');
    this.focusEl = el; if (!el) return;
    el.classList.add('is-focus');
    if (scroll) el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    this.onFocus?.(el);
    this.ui.sound('focus');
  }
  move(dir) {
    const els = this.focusables(); if (!els.length) return;
    if (!this.focusEl || !this.el.contains(this.focusEl)) { this.setFocus(els[0]); return; }
    const rects = els.map((e, i) => { const r = e.getBoundingClientRect(); return { id: i, x: r.left, y: r.top, w: r.width, h: r.height }; });
    const cur = els.indexOf(this.focusEl);
    const next = spatialNext(rects, cur, dir);
    if (next != null) this.setFocus(els[next]);
  }
  /** Handle a UI intent. Return true if consumed. */
  onIntent(intent) {
    const f = this.focusEl;
    if ((intent === 'left' || intent === 'right') && f?._adjust) { f._adjust(intent === 'left' ? -1 : 1); return true; }
    if (['up', 'down', 'left', 'right'].includes(intent)) { this.move(intent); return true; }
    if (intent === 'confirm') { if (f && !f.disabled && !f.classList.contains('is-disabled')) { this.ui.sound('confirm'); f.click(); } return true; }
    if (intent === 'back') { this.back(); return true; }
    if (intent === 'tabPrev' || intent === 'tabNext') { this.tab?.(intent === 'tabPrev' ? -1 : 1); return true; }
    if (intent === 'alt' || intent === 'alt2') { this[intent]?.(); return true; }
    return false;
  }
  back() { this.ui.sound('back'); this.ui.close(this); }
  /** Rebuild keeping focus on the element with the same data-key. */
  rerender() {
    if (!this.el) return;
    const key = this.focusEl?.dataset.key; const scroll = this.el.querySelector('.screen-body')?.scrollTop;
    const parent = this.el.parentNode; const old = this.el;
    this.focusEl = null; this.el = this.build(); this.el.classList.add('screen'); this.el.style.animation = 'none';
    this.el.addEventListener('pointerover', (e) => { const f = e.target.closest?.('[data-focus]'); if (f && this.el.contains(f) && f !== this.focusEl) this.setFocus(f, false); });
    parent.replaceChild(this.el, old);
    const sb = this.el.querySelector('.screen-body'); if (sb && scroll) sb.scrollTop = scroll;
    const again = key && this.el.querySelector(`[data-key="${CSS.escape(key)}"]`);
    if (again) this.setFocus(again, false); else this.focusDefault();
    this.onMount?.();
  }
  /** Footer hint bar: [{intent|action, label, onClick?}] */
  hints(list) {
    const foot = h('div', { class: 'screen-foot' });
    for (const it of list) {
      const el = h('div', { class: 'fh interactive', 'data-hint': it.intent }, glyphFor(this.ctx, it.intent), h('span', null, it.label));
      el.addEventListener('click', () => (it.onClick ? it.onClick() : this.onIntent(it.intent)));
      foot.appendChild(el);
    }
    return foot;
  }
  refreshHints() { this.el?.querySelectorAll('[data-hint]').forEach((el) => el.replaceChild(glyphFor(this.ctx, el.dataset.hint), el.firstChild)); }
  update(dt) {}
  destroy() { this.offs.forEach((f) => f()); this.offs = []; this.onDestroy?.(); this.el?.remove(); this.el = null; }
}

/** Small focusable button. */
export function btn(label, onClick, attrs = {}) {
  const b = h('button', { class: 'btn interactive', 'data-focus': '', type: 'button', ...attrs }, label);
  b.addEventListener('click', (e) => { e.stopPropagation(); if (b.disabled || b.classList.contains('is-disabled')) return; onClick?.(e); });
  return b;
}
