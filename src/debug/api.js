// window.__game: automation + debugging surface used by capture tools, critics and tests.
export function installDebugApi(ctx) {
  const api = {
    ctx,
    scene: () => ctx.scenes.current,
    go: (name, params) => ctx.scenes.go(name, params),
    /** Run n fixed sim steps synchronously (deterministic), then render once. */
    step: (n = 1) => ctx.engine.stepFrames(n),
    setManual: (on) => { ctx.engine.manualStep = on; },
    /** Virtual controls: {move:[x,y], aimPoint:[x,z], held:[...actions]} or null */
    control: (v) => ctx.input.setVirtual(v),
    press: (action) => ctx.input.pressAction(action),
    stats: () => ({ ...ctx.engine.stats, history: undefined, scene: ctx.scenes.currentName, drawCalls: ctx.gfx.renderer.info.render.calls, triangles: ctx.gfx.renderer.info.render.triangles, geometries: ctx.gfx.renderer.info.memory.geometries, textures: ctx.gfx.renderer.info.memory.textures, heapMB: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null }),
    frameTimes: () => Array.from(ctx.engine.stats.history),
    errors: [],
  };
  window.addEventListener('error', (e) => api.errors.push(String(e.message)));
  window.addEventListener('unhandledrejection', (e) => api.errors.push(String(e.reason)));
  window.__game = api;
}
