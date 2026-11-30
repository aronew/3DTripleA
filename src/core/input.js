// Unified input: keyboard+mouse and gamepad, remappable actions, per-tick press edges with
// timestamps (consumers implement buffering), and a virtual layer for automated tests.
export const DEFAULT_BINDINGS = {
  up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  attack: ['Mouse0', 'Pad0:7'],      // light attack  (LMB / RT)
  heavy: ['Mouse2', 'Pad0:5'],       // heavy attack  (RMB / RB)
  special: ['KeyQ', 'Pad0:3'],       // special/skill (Q / Y)
  ranged: ['KeyE', 'Pad0:6'],        // sidearm shot  (E / LT)
  dash: ['Space', 'Pad0:0'],         // dodge dash    (Space / A)
  interact: ['KeyF', 'Pad0:2'],      // interact      (F / X)
  swap: ['Tab', 'Pad0:4'],           // swap weapon   (Tab / LB)
  heal: ['KeyH', 'Pad0:12'],         // ember flask   (H / D-pad up)
  reload: ['KeyR', 'Pad0:1'],        // reload gun    (R / B)
  inventory: ['KeyI', 'Pad0:8'],
  map: ['KeyM', 'Pad0:13'],
  pause: ['Escape', 'Pad0:9'],
};
export const ACTIONS = Object.keys(DEFAULT_BINDINGS);

export class Input {
  constructor(canvas) {
    this.canvas = canvas; this.bindings = structuredClone(DEFAULT_BINDINGS);
    this.down = new Set(); this.pressedQueue = []; // {action,time}
    this.mouse = { x: 0, y: 0, ndcX: 0, ndcY: 0, moved: false };
    this.gamepadIndex = -1; this.device = 'kbm'; // 'kbm' | 'pad' | 'virtual'
    this.deadzone = 0.22; this.prevPad = new Set();
    this.virtual = null; // {move:[x,y], aim:[x,y] (world dir) or aimPoint:[x,z], held:Set}
    this.time = 0; this.listeners = [];
    const on = (t, el, fn, o) => { el.addEventListener(t, fn, o); this.listeners.push(() => el.removeEventListener(t, fn, o)); };
    on('keydown', window, (e) => { if (e.repeat) return; if (['Tab', 'Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault(); this._press(e.code); this.device = 'kbm'; });
    on('keyup', window, (e) => this._release(e.code));
    on('mousedown', canvas, (e) => { this._press('Mouse' + e.button); this.device = 'kbm'; });
    on('mouseup', window, (e) => this._release('Mouse' + e.button));
    on('contextmenu', canvas, (e) => e.preventDefault());
    on('mousemove', window, (e) => { const r = canvas.getBoundingClientRect(); this.mouse.x = e.clientX - r.left; this.mouse.y = e.clientY - r.top; this.mouse.ndcX = (this.mouse.x / r.width) * 2 - 1; this.mouse.ndcY = -(this.mouse.y / r.height) * 2 + 1; this.mouse.moved = true; this.device = 'kbm'; });
    on('gamepadconnected', window, (e) => { this.gamepadIndex = e.gamepad.index; });
    on('blur', window, () => this.down.clear());
  }
  _actionsFor(code) { const out = []; for (const a in this.bindings) if (this.bindings[a].includes(code)) out.push(a); return out; }
  _press(code) { if (this.down.has(code)) return; this.down.add(code); for (const a of this._actionsFor(code)) this.pressedQueue.push({ action: a, time: this.time }); this._lastCode = code; }
  _release(code) { this.down.delete(code); }
  /** Call once per frame before simulation. */
  poll(now) {
    this.time = now;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = this.gamepadIndex >= 0 ? pads[this.gamepadIndex] : [...pads].find(Boolean);
    this.pad = pad || null;
    if (pad) {
      const cur = new Set(); pad.buttons.forEach((b, i) => { if (b.pressed || b.value > 0.5) cur.add('Pad0:' + i); });
      for (const c of cur) if (!this.prevPad.has(c)) { this._press(c); this.device = 'pad'; }
      for (const c of this.prevPad) if (!cur.has(c)) this._release(c);
      this.prevPad = cur;
      const [lx, ly, rx, ry] = pad.axes; if (Math.hypot(lx, ly) > this.deadzone || Math.hypot(rx, ry) > this.deadzone) this.device = 'pad';
    }
  }
  held(action) { if (this.virtual?.held?.has(action)) return true; return this.bindings[action]?.some((c) => this.down.has(c)) || false; }
  /** Drain press edges since last call. Each: {action,time(seconds)} */
  consumePresses() { const q = this.pressedQueue; this.pressedQueue = []; return q; }
  /** Movement vector in screen space (x right, y up), magnitude 0..1 with radial deadzone. */
  moveVector() {
    if (this.virtual?.move) return { x: this.virtual.move[0], y: this.virtual.move[1] };
    let x = (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0); let y = (this.held('up') ? 1 : 0) - (this.held('down') ? 1 : 0);
    const l = Math.hypot(x, y); if (l > 0) { x /= l; y /= l; }
    if (this.pad && l === 0) { const ax = this.pad.axes[0], ay = -this.pad.axes[1]; const m = Math.hypot(ax, ay); if (m > this.deadzone) { const s = Math.min(1, (m - this.deadzone) / (1 - this.deadzone)) / m; x = ax * s; y = ay * s; } }
    return { x, y };
  }
  /** Right-stick aim in screen space or null. */
  stickAim() { if (!this.pad) return null; const ax = this.pad.axes[2], ay = -this.pad.axes[3]; const m = Math.hypot(ax, ay); return m > 0.35 ? { x: ax / m, y: ay / m } : null; }
  /** Virtual (test) control. pressAction() injects a press edge. */
  setVirtual(v) { this.virtual = v ? { held: new Set(), ...v, held: new Set(v.held || []) } : null; if (v) this.device = 'virtual'; }
  pressAction(action) { this.pressedQueue.push({ action, time: this.time }); }
  rebind(action, codes) { this.bindings[action] = codes.slice(); }
  dispose() { this.listeners.forEach((f) => f()); }
}
