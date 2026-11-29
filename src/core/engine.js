// Main loop: fixed-step simulation (60 Hz) with interpolation-free render, global time scale
// and hit-stop. Gameplay code receives scaled dt; UI/camera can use real dt.
export const FIXED_DT = 1 / 60;
export class Engine {
  constructor(ctx) {
    this.ctx = ctx; this.acc = 0; this.last = 0; this.running = false; this.timeScale = 1; this.hitstop = 0; this.simTime = 0; this.realTime = 0; this.frame = 0;
    this.stats = { fps: 0, frameMs: 0, simMs: 0, renderMs: 0, history: new Float32Array(240), hi: 0 };
    this.paused = false; this.manualStep = false;
  }
  /** Freeze gameplay for `seconds` of real time (clamped, non-stacking: takes max). */
  addHitstop(seconds) { if (this.ctx.settings?.get('hitstop') === false) return; this.hitstop = Math.max(this.hitstop, Math.min(seconds, 0.2)); }
  start() { this.running = true; this.last = performance.now(); const loop = (t) => { if (!this.running) return; this.tick(t); requestAnimationFrame(loop); }; requestAnimationFrame(loop); }
  stop() { this.running = false; }
  /** Advance simulation deterministically by n fixed steps (used by tests/automation). */
  stepFrames(n) { for (let i = 0; i < n; i++) this._fixed(); this._render(FIXED_DT); }
  tick(now) {
    let realDt = Math.max(0, Math.min(0.1, (now - this.last) / 1000)); this.last = now; this.realTime += realDt; this.frame++;
    const s = this.stats; s.frameMs = realDt * 1000; s.history[s.hi++ % s.history.length] = s.frameMs; s.fps = s.fps * 0.95 + (1 / Math.max(realDt, 1e-4)) * 0.05;
    const t0 = performance.now();
    if (!this.manualStep) {
      this.ctx.input.poll(this.realTime);
      if (!this.paused) {
        if (this.hitstop > 0) { this.hitstop -= realDt; this.ctx.scenes.current?.hitstopUpdate?.(realDt); }
        else { this.acc += realDt * this.timeScale; let n = 0; while (this.acc >= FIXED_DT && n < 5) { this._fixed(); this.acc -= FIXED_DT; n++; } if (n === 5) this.acc = 0; }
      }
    }
    const t1 = performance.now(); s.simMs = t1 - t0;
    this._render(realDt);
    s.renderMs = performance.now() - t1;
  }
  _fixed() { this.simTime += FIXED_DT; this.ctx.scenes.current?.fixedUpdate?.(FIXED_DT); this.ctx.events.emit('fixedTick', FIXED_DT); }
  _render(realDt) { const sc = this.ctx.scenes.current; sc?.update?.(realDt); this.ctx.ui?.update?.(realDt); if (sc?.scene && sc?.camera) this.ctx.gfx.render(sc.scene, sc.camera, realDt); }
}
