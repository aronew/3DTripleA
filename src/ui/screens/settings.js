// Settings screen bound to ctx.settings (persisted by core Settings). Tabs: Audio / Gameplay / Accessibility / Video.
import { h } from '../dom.js';
import { Screen, btn } from '../screen.js';
import { frame } from './common.js';
import { DEFAULT_SETTINGS } from '../../core/settings.js';

const pct = (v) => `${Math.round(v * 100)}%`;
export const SETTINGS_TABS = [
  { id: 'audio', label: 'Audio', rows: [
    { k: 'masterVolume', t: 'slider', label: 'Master volume', min: 0, max: 1, step: 0.05, fmt: pct },
    { k: 'musicVolume', t: 'slider', label: 'Music', min: 0, max: 1, step: 0.05, fmt: pct },
    { k: 'sfxVolume', t: 'slider', label: 'Effects', min: 0, max: 1, step: 0.05, fmt: pct },
    { k: 'ambienceVolume', t: 'slider', label: 'Ambience', min: 0, max: 1, step: 0.05, fmt: pct },
    { k: 'uiVolume', t: 'slider', label: 'Interface', min: 0, max: 1, step: 0.05, fmt: pct },
  ] },
  { id: 'gameplay', label: 'Gameplay', rows: [
    { k: 'aimAssist', t: 'slider', label: 'Aim assist', desc: 'Gamepad aim magnetism toward nearby targets.', min: 0, max: 1, step: 0.1, fmt: pct },
    { k: 'damageNumbers', t: 'toggle', label: 'Damage numbers' },
    { k: 'screenShake', t: 'slider', label: 'Screen shake', min: 0, max: 1.5, step: 0.1, fmt: pct },
    { k: 'hitstop', t: 'toggle', label: 'Hit-stop', desc: 'Brief freeze frames on heavy impacts.' },
  ] },
  { id: 'access', label: 'Accessibility', rows: [
    { k: 'textScale', t: 'slider', label: 'Text scale', desc: 'Scales all interface text and panels.', min: 0.8, max: 1.6, step: 0.1, fmt: pct },
    { k: 'reducedMotion', t: 'toggle', label: 'Reduced motion', desc: 'Disables interface animation and camera sway.' },
    { k: 'flashes', t: 'toggle', label: 'Screen flashes', desc: 'Full-screen flashes and pulsing warnings.' },
    { k: 'highContrastTelegraphs', t: 'toggle', label: 'High-contrast telegraphs', desc: 'Stronger enemy attack warnings and opaque UI panels.' },
    { k: 'colorblindMode', t: 'choice', label: 'Colour-blind palette', options: [['off', 'Off'], ['protanopia', 'Protanopia'], ['deuteranopia', 'Deuteranopia'], ['tritanopia', 'Tritanopia']] },
  ] },
  { id: 'video', label: 'Video', rows: [
    { k: 'quality', t: 'choice', label: 'Quality preset', options: [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['ultra', 'Ultra']] },
    { k: 'resolutionScale', t: 'slider', label: 'Resolution scale', min: 0.5, max: 1.25, step: 0.05, fmt: pct },
    { k: 'showFps', t: 'toggle', label: 'Show FPS' },
  ] },
];

export function settingRow(ctx, row, onChange) {
  const s = ctx.settings; const get = () => s.get(row.k); const set = (v) => { s.set(row.k, v); onChange?.(row.k, v); upd(); };
  const el = h('div', { class: 'srow interactive', 'data-focus': '', 'data-key': row.k, role: row.t === 'toggle' ? 'switch' : 'group', 'aria-label': row.label },
    h('div', { class: 'sl' }, h('span', { class: 'nm' }, row.label), row.desc ? h('span', { class: 'ds' }, row.desc) : null));
  const ctl = h('div', { class: 'ctl' }); el.append(ctl);
  let upd;
  if (row.t === 'slider') {
    const fill = h('i', { class: 'sf' }), knob = h('i', { class: 'sk' }), val = h('span', { class: 'sval t-num' });
    const bar = h('div', { class: 'slider' }, fill, knob); ctl.append(bar, val);
    const norm = (v) => (v - row.min) / (row.max - row.min);
    upd = () => { const v = get() ?? row.min; const n = Math.max(0, Math.min(1, norm(v))); fill.style.width = n * 100 + '%'; knob.style.left = n * 100 + '%'; val.textContent = row.fmt ? row.fmt(v) : v; el.setAttribute('aria-valuenow', v); };
    const snap = (v) => Math.round(Math.max(row.min, Math.min(row.max, v)) / row.step) * row.step;
    el._adjust = (d) => set(+snap((get() ?? row.min) + d * row.step).toFixed(3));
    const drag = (e) => { const r = bar.getBoundingClientRect(); set(+snap(row.min + ((e.clientX - r.left) / r.width) * (row.max - row.min)).toFixed(3)); };
    bar.addEventListener('pointerdown', (e) => { drag(e); bar.setPointerCapture(e.pointerId); const mv = (ev) => drag(ev); bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', () => bar.removeEventListener('pointermove', mv), { once: true }); });
    el.addEventListener('click', () => {});
  } else if (row.t === 'toggle') {
    const t = h('span', { class: 'toggle' }, h('span', { class: 'tk' }), h('span', { class: 'tv' })); ctl.append(t);
    upd = () => { const on = !!get(); t.classList.toggle('on', on); t.lastChild.textContent = on ? 'On' : 'Off'; el.setAttribute('aria-checked', on); };
    el.addEventListener('click', () => set(!get())); el._adjust = () => set(!get());
  } else {
    const prev = h('span', { class: 'arr' }, '◀'), next = h('span', { class: 'arr' }, '▶'), cv = h('div', { class: 'cv' }), dots = h('div', { class: 'dots' });
    ctl.append(h('div', { class: 'choice' }, prev, h('div', null, cv, dots), next));
    const idx = () => Math.max(0, row.options.findIndex((o) => o[0] === get()));
    upd = () => { const i = idx(); cv.textContent = row.options[i][1]; dots.replaceChildren(...row.options.map((_, j) => h('i', { class: j === i ? 'on' : '' }))); };
    el._adjust = (d) => set(row.options[(idx() + d + row.options.length) % row.options.length][0]);
    prev.addEventListener('click', (e) => { e.stopPropagation(); el._adjust(-1); }); next.addEventListener('click', (e) => { e.stopPropagation(); el._adjust(1); });
    el.addEventListener('click', () => el._adjust(1));
  }
  upd();
  return el;
}

export default class SettingsScreen extends Screen {
  constructor(ui, opts) { super(ui, opts); this.tabIdx = opts.tab ? Math.max(0, SETTINGS_TABS.findIndex((t) => t.id === opts.tab)) : 0; this.pauses = opts.pauses ?? true; }
  build() {
    const tab = SETTINGS_TABS[this.tabIdx];
    const tabs = h('div', { class: 'tabs', role: 'tablist' }, SETTINGS_TABS.map((t, i) => { const b = h('button', { class: 'tab interactive' + (i === this.tabIdx ? ' active' : ''), role: 'tab', 'aria-selected': i === this.tabIdx, type: 'button' }, t.label); b.addEventListener('click', () => { this.tabIdx = i; this.rerender(); }); return b; }));
    const rows = h('div', { class: 'rows' }, tab.rows.map((r) => settingRow(this.ctx, r, (k) => this.ui.sound('tick'))));
    const acts = h('div', { style: { display: 'flex', gap: '.5em', marginTop: '1em' } },
      btn('Controls & remapping', () => this.ui.open('controls'), { 'data-key': 'controls', class: 'btn solid interactive' }),
      btn('Restore defaults', () => { for (const r of tab.rows) this.ctx.settings.set(r.k, DEFAULT_SETTINGS[r.k]); this.rerender(); }, { 'data-key': 'defaults', class: 'btn solid interactive' }));
    return h('div', { class: 'screen dim' }, frame({ eyebrow: 'Options', title: 'Settings', sub: 'Changes apply immediately and are saved on this device.', tabs, body: h('div', null, rows, acts),
      foot: this.hints([{ intent: 'tabPrev', label: 'Prev tab' }, { intent: 'tabNext', label: 'Next tab' }, { intent: 'confirm', label: 'Toggle / select' }, { intent: 'back', label: 'Back' }]) }));
  }
  tab(d) { this.tabIdx = (this.tabIdx + d + SETTINGS_TABS.length) % SETTINGS_TABS.length; this.focusEl = null; this.rerender(); this.focusDefault(); this.ui.sound('tab'); }
}
