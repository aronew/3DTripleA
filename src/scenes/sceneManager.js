// Scene = a game mode (title, hub, combat lab, dungeon). Interface:
//  constructor(ctx); async enter(params); exit(); fixedUpdate(dt); update(realDt);
//  .scene (THREE.Scene) .camera (THREE.Camera); optional hitstopUpdate(realDt)
export class SceneManager {
  constructor(ctx) { this.ctx = ctx; this.registry = new Map(); this.current = null; this.currentName = null; this.loading = false; }
  register(name, factory) { this.registry.set(name, factory); }
  async go(name, params = {}) {
    if (!this.registry.has(name)) throw new Error('Unknown scene ' + name);
    this.loading = true; this.ctx.events.emit('scene:leaving', { from: this.currentName, to: name });
    try { this.current?.exit?.(); } catch (e) { console.error(e); }
    const Factory = this.registry.get(name); const sc = await Factory(this.ctx);
    this.current = null; await sc.enter?.(params); this.current = sc; this.currentName = name; this.loading = false;
    this.ctx.events.emit('scene:entered', { name, params });
    return sc;
  }
}
