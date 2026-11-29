// UI subsystem installer (owner H). Sets ctx.ui. All DOM lives in #ui-root; pointer-events are enabled only on
// interactive elements and open screens. Menu navigation works with mouse, keyboard and gamepad.
import { h, setText } from './dom.js';
import { Hud } from './hud.js';
import { MetaView } from './metaAdapter.js';
import { makeRepeater, stickDir } from './logic/focusNav.js';
import { glyphForPromptKey, deviceOf, glyphFor } from './glyphs.js';
import { icon } from './icons.js';

const SCREENS = {
  pause: () => import('./screens/pause.js'),
  settings: () => import('./screens/settings.js'),
  controls: () => import('./screens/controls.js'),
  inventory: () => import('./screens/inventory.js'),
  map: () => import('./screens/map.js'),
  runEnd: () => import('./screens/runEnd.js'),
  boon: () => import('./screens/boon.js'),
  shop: () => import('./screens/shop.js'),
  forge: () => import('./screens/forge.js'),
  quests: () => import('./screens/quests.js'),
  planets: () => import('./screens/planets.js'),
  stash: () => import('./screens/stash.js'),
  slots: () => import('./screens/slots.js'),
  credits: () => import('./screens/credits.js'),
  confirm: () => import('./screens/confirm.js'),
  rekindle: () => import('./screens/rekindle.js'),
  titleMenu: () => import('./screens/titleMenu.js'),
};

const KEY_INTENTS = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right',
  Enter: 'confirm', NumpadEnter: 'confirm', Space: 'confirm', Escape: 'back', Backspace: 'back',
  KeyQ: 'tabPrev', KeyE: 'tabNext', PageUp: 'tabPrev', PageDown: 'tabNext', BracketLeft: 'tabPrev', BracketRight: 'tabNext', KeyX: 'alt', KeyC: 'alt2',
};
const PAD_INTENTS = { 0: 'confirm', 1: 'back', 2: 'alt', 3: 'alt2', 4: 'tabPrev', 5: 'tabNext', 12: 'up', 13: 'down', 14: 'left', 15: 'right' };

export class UIManager {
  constructor(ctx) {
    this.ctx = ctx; this.root = ctx.uiRoot || document.getElementById('ui-root');
    this.meta = new MetaView(ctx);
    this.stack = []; this.mode = 'none'; this.device = deviceOf(ctx); this.loadingScreen = null;
    this._pausedByUi = false; this.captureNext = null; this.keyQueue = []; this.prevPad = new Set(); this.rep = makeRepeater(0.36, 0.1);
    this.gameMenus = true; // pause/inventory/map hotkeys allowed
    this.hudLayer = h('div', { class: 'ui-layer' }); this.screenLayer = h('div', { class: 'ui-layer' }); this.overLayer = h('div', { class: 'ui-layer' });
    this.fadeEl = h('div', { class: 'fade' });
    this.hudLayer.style.zIndex = '1'; this.screenLayer.style.zIndex = '20'; this.overLayer.style.zIndex = '30'; this.fadeEl.style.zIndex = '40';
    this.root.append(this.hudLayer, this.screenLayer, this.overLayer, this.fadeEl);
    this.toastsEl = h('div', { class: 'toasts' }); this.overLayer.append(this.toastsEl);
    this.promptEl = h('div', { class: 'prompt plate hidden' }); this.overLayer.append(this.promptEl); this.promptKey = null;
    this.fpsEl = h('div', { class: 'fps' }); this.overLayer.append(this.fpsEl); this._fpsT = 0;
    this.hud = new Hud(ctx, this); this.hudLayer.append(this.hud.el);
    this._applySettings();
    ctx.settings.onChange(() => this._applySettings());
    this._bindEvents();
  }

  // ---------------------------------------------------------------- settings → CSS
  _applySettings() {
    const s = this.ctx.settings; const r = this.root;
    r.style.setProperty('--ts', String(s.get('textScale') || 1));
    r.classList.toggle('reduced-motion', !!s.get('reducedMotion'));
    r.classList.toggle('high-contrast', !!s.get('highContrastTelegraphs'));
    const cb = s.get('colorblindMode'); if (cb && cb !== 'off') r.dataset.cb = cb; else delete r.dataset.cb;
    this.fpsEl.style.display = s.get('showFps') ? '' : 'none';
  }

  // ---------------------------------------------------------------- events
  _bindEvents() {
    const ev = this.ctx.events;
    ev.on('ui:toast', (p) => this.toast(typeof p === 'string' ? p : p?.text, p));
    ev.on('ui:prompt', (p) => (p && (p.text || p.key) && !p.clear ? this.prompt(p.text, p.key) : this.clearPrompt()));
    ev.on('ui:prompt:clear', () => this.clearPrompt());
    ev.on('interact:prompt', (p) => (p && p.text ? this.prompt(p.text, p.key || 'interact') : this.clearPrompt()));
    ev.on('ui:boonChoice', (p) => this.open('boon', p));
    ev.on('ui:runEnd', (p) => this.showRunEnd(p));
    ev.on('ui:open', (p) => this.open(p?.name || p, p));
    ev.on('scene:leaving', () => { this._sceneGen = (this._sceneGen || 0) + 1; this.closeAll(); this.clearPrompt(); this.hud.reset(); });
    ev.on('scene:entered', ({ name, params }) => {
      if (name === 'dungeon') { this.runPlanet = params?.planet || this.meta.run()?.planet || 'kharon'; this.runStart = performance.now(); }
      this.setMode(name === 'title' ? 'title' : name === 'hub' ? 'hub' : name === 'lab' || name === 'dungeon' ? 'combat' : 'none');
      this._runEndShown = false;
    });
    // F (meta) events.
    ev.on('boon:offer', (p) => setTimeout(() => { if (!this.isOpen('boon') && this.meta.m?.pendingBoonOffer) this.open('boon', { options: p?.choices || [] }); }, 0));
    this.dialogue = {};
    ev.on('npc:dialogue', (d) => { if (d?.npc) this.dialogue[d.npc] = d; });
    ev.on('quest:complete', (q) => { this.hud.banner(q?.quest?.title || 'Contract complete', 'Contract complete'); if (q?.line) setTimeout(() => this.toast(q.line, { title: (q.rewards || []).join(' · ') }), 600); this.sound('quest'); });
    ev.on('run:end', (summary) => { this.lastRunSummary = summary; });
    ev.on('scene:entered', () => { if (window.__game && !window.__game.ui) window.__game.ui = { ui: this, open: (n, o) => this.open(n, o), close: () => this.close(), toast: (t) => this.toast(t), boon: () => this.meta.m?.offerBoons?.({}), runEnd: (o) => this.showRunEnd(o || { outcome: 'death', preview: true }), loot: (it) => this.hud.loot(it) }; });
    window.addEventListener('keydown', (e) => this._onKey(e), true);
    window.addEventListener('mousedown', (e) => { if (this.captureNext && e.button <= 4) { e.preventDefault(); e.stopPropagation(); this._capture('Mouse' + e.button); } }, true);
    window.addEventListener('resize', () => this.hud.onResize?.());
  }
  _onKey(e) {
    if (e.repeat && !KEY_INTENTS[e.code]) return;
    if (this.captureNext) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) this._capture(e.code); return; }
    const top = this.top();
    if (top || this.loadingScreen) {
      const intent = KEY_INTENTS[e.code];
      // Allow the inventory/map toggle keys to close their own screens.
      const b = this.ctx.input.bindings;
      if (!e.repeat && top && ((b.inventory || []).includes(e.code) && top.name === 'inventory' || (b.map || []).includes(e.code) && top.name === 'map')) { e.preventDefault(); this.close(top); return; }
      if (intent) { e.preventDefault(); this.keyQueue.push(intent); }
      if (e.code === 'Tab') e.preventDefault();
      return;
    }
    if (e.repeat) return;
    this._hotkey(e.code) && e.preventDefault();
  }
  _hotkey(code) {
    if (!this.gameMenus || (this.mode !== 'combat' && this.mode !== 'hub') || this.ctx.scenes.loading) return false;
    const b = this.ctx.input.bindings;
    if ((b.pause || []).includes(code)) { this.open('pause'); return true; }
    if ((b.inventory || []).includes(code)) { this.open('inventory'); return true; }
    if ((b.map || []).includes(code) && this.mode === 'combat') { this.open('map'); return true; }
    return false;
  }
  _capture(code) { const f = this.captureNext; this.captureNext = null; f?.(code); }
  _pollPad(dt) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = [...pads].find(Boolean); const intents = [];
    if (!pad) { this.rep(null, dt); return intents; }
    const cur = new Set(); pad.buttons.forEach((b, i) => { if (b.pressed || b.value > 0.5) cur.add(i); });
    for (const i of cur) if (!this.prevPad.has(i)) {
      if (this.captureNext) { this._capture('Pad0:' + i); continue; }
      if (this.top()) {
        if (i === 9) intents.push(this.top().name === 'pause' ? 'back' : 'back');
        else if (PAD_INTENTS[i]) intents.push(PAD_INTENTS[i]);
        else if (i === 8 && this.top().name === 'inventory') this.close(this.top());
      } else this._hotkey('Pad0:' + i);
    }
    this.prevPad = cur;
    const dir = stickDir(pad.axes[0] || 0, -(pad.axes[1] || 0), 0.55);
    if (this.top() && this.rep(dir, dt) && dir) intents.push(dir);
    return intents;
  }

  // ---------------------------------------------------------------- per-frame
  update(dt) {
    dt = Math.max(0, dt);
    const dev = deviceOf(this.ctx);
    if (dev !== this.device) { this.device = dev; this.top()?.refreshHints?.(); this.hud.onDevice?.(); if (this.promptKey !== null) this._renderPrompt(); this.titleRefresh?.(); }
    const intents = this._pollPad(dt);
    const top = this.top();
    if (top) {
      for (const it of this.keyQueue.concat(intents)) { const t = this.top(); if (t) t.onIntent(it); }
      // Menus own input while open: drain gameplay press edges so nothing fires on resume.
      if (top.pauses !== false || top.ownsInput) this.ctx.input.consumePresses();
      top.update?.(dt);
    }
    this.keyQueue.length = 0;
    // Engine pause while a pausing screen is open.
    const wantPause = this.stack.some((s) => s.pauses !== false);
    if (wantPause && !this._pausedByUi) { this._pausedByUi = true; this.ctx.engine.paused = true; }
    else if (!wantPause && this._pausedByUi) { this._pausedByUi = false; this.ctx.engine.paused = false; }
    this.hud.setHidden(this.stack.some((s) => s.hideHud) || this.mode === 'title' || this.mode === 'none');
    const hidePrompt = this.stack.length > 0; if (hidePrompt !== this._promptHidden) { this._promptHidden = hidePrompt; this.promptEl.style.visibility = hidePrompt ? 'hidden' : ''; }
    this.hud.update(dt);
    if (this.ctx.settings.get('showFps')) { this._fpsT -= dt; if (this._fpsT <= 0) { this._fpsT = 0.25; const st = this.ctx.engine.stats; setText(this.fpsEl, `${st.fps.toFixed(0)} FPS · ${st.frameMs.toFixed(1)} ms`); } }
  }

  // ---------------------------------------------------------------- screens
  top() { return this.stack[this.stack.length - 1] || null; }
  isOpen(name) { return name ? this.stack.some((s) => s.name === name) : this.stack.length > 0; }
  async open(name, opts = {}) {
    if (!SCREENS[name]) { console.warn('[ui] unknown screen', name); return null; }
    if (this.isOpen(name) && name !== 'confirm') return this.stack.find((s) => s.name === name);
    this.loadingScreen = name; const gen = this._sceneGen = this._sceneGen || 0; const sceneAt = this.ctx.scenes.currentName;
    try {
      const mod = await SCREENS[name]();
      await this.meta.ready;
      // Scene changed while loading (e.g. title menu still importing when a scene switch happened) → drop it.
      if (!opts.global && (this._sceneGen || 0) !== gen && sceneAt !== this.ctx.scenes.currentName) return null;
      const Cls = mod.default; const s = new Cls(this, opts); s.name = name;
      this.stack.push(s); s.mount(this.screenLayer);
      this.sound('open');
      return s;
    } catch (e) { console.error('[ui] failed to open', name, e); return null; } finally { this.loadingScreen = null; }
  }
  close(screen = this.top()) {
    if (!screen) return; const i = this.stack.indexOf(screen); if (i < 0) return;
    this.stack.splice(i, 1); screen.destroy(); screen.opts?.onClose?.();
    const t = this.top(); if (t) { t.onResume?.(); if (!t.focusEl || !t.el.contains(t.focusEl)) t.focusDefault(); }
  }
  closeAll() { while (this.stack.length) this.close(this.top()); }
  setMode(mode) { this.mode = mode; this.hud.setMode(mode); }
  showRunEnd(p = {}) { this._runEndShown = true; clearTimeout(this._deathTimer); this.closeAll(); return this.open('runEnd', p); }
  /** Modal confirm → Promise<boolean>. */
  confirm(title, text, { yes = 'Confirm', no = 'Cancel', danger = false } = {}) {
    return new Promise((resolve) => { this.open('confirm', { title, text, yes, no, danger, resolve }); });
  }
  /** Boon modal → Promise<option>. Also driven by `ui:boonChoice`. */
  boonChoice(options) { return new Promise((resolve) => this.open('boon', { options, onPick: resolve })); }

  // ---------------------------------------------------------------- overlays
  toast(text, opts = {}) {
    if (!text) return;
    const el = h('div', { class: `toast panel plain ${opts.kind || ''}` }, opts.title ? h('span', { class: 'tk' }, opts.title) : null, text);
    this.toastsEl.append(el);
    while (this.toastsEl.children.length > 4) this.toastsEl.firstChild.remove();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 400); }, (opts.duration || 2.6) * 1000);
    this.sound(opts.kind === 'danger' ? 'error' : 'toast');
  }
  prompt(text, key = 'interact') { if (this._promptText === text && this.promptKey === key && !this.promptEl.classList.contains('hidden')) return; this._promptText = text; this.promptKey = key; this._renderPrompt(); }
  _renderPrompt() {
    const el = this.promptEl; el.textContent = '';
    el.append(glyphForPromptKey(this.ctx, this.promptKey), h('span', { class: 'pt', html: escapeHtml(this._promptText || '').replace(/\*(.+?)\*/g, '<b>$1</b>') }));
    el.classList.remove('hidden');
  }
  clearPrompt() { this.promptKey = null; this._promptText = null; this.promptEl.classList.add('hidden'); }
  /** Fade to black and back. Returns promise resolving at full black. */
  fade(on, ms = 450) {
    const instant = this.ctx.settings.get('reducedMotion');
    this.fadeEl.style.transitionDuration = (instant ? 0 : ms) + 'ms';
    this.fadeEl.classList.toggle('on', on);
    return new Promise((r) => setTimeout(r, instant ? 0 : ms));
  }
  sound(name) {
    const map = { focus: 'ui_hover', confirm: 'ui_confirm', back: 'ui_back', open: 'ui_click', tab: 'ui_click', tick: 'ui_hover', toast: 'ui_click', error: 'ui_back' };
    const id = map[name] || (name.startsWith('loot_') ? null : 'ui_confirm'); if (!id) return;
    const now = performance.now(); if (name === 'focus' || name === 'tick') { if (now - (this._lastHover || 0) < 45) return; this._lastHover = now; }
    try { this.ctx.audio?.play?.(id, { bus: 'ui', volume: name === 'focus' ? 0.5 : 0.8 }); } catch { /* audio optional */ }
  }
  glyph(action) { return glyphFor(this.ctx, action); }
  icon(name) { return icon(name); }
}

function escapeHtml(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }

export default function install(ctx) {
  const ui = new UIManager(ctx);
  ctx.ui = ui;
  if (typeof window !== 'undefined') window.__ui = ui;
  return ui;
}
