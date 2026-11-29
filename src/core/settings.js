// Persistent player settings (separate from save slots).
const KEY = 'ashcircuit.settings.v1';
export const DEFAULT_SETTINGS = {
  masterVolume: 0.8, musicVolume: 0.6, sfxVolume: 0.9, ambienceVolume: 0.7, uiVolume: 0.7,
  screenShake: 1.0, hitstop: true, flashes: true, reducedMotion: false, textScale: 1.0, highContrastTelegraphs: false,
  colorblindMode: 'off', aimAssist: 0.5, damageNumbers: true, quality: 'high', resolutionScale: 1.0, showFps: false, bindings: null,
};
export class Settings {
  constructor(storage = globalThis.localStorage) { this.storage = storage; this.values = { ...DEFAULT_SETTINGS }; this.subs = new Set(); try { const raw = storage?.getItem(KEY); if (raw) Object.assign(this.values, JSON.parse(raw)); } catch {} }
  get(k) { return this.values[k]; }
  set(k, v) { this.values[k] = v; try { this.storage?.setItem(KEY, JSON.stringify(this.values)); } catch {} this.subs.forEach((f) => f(k, v)); }
  onChange(f) { this.subs.add(f); return () => this.subs.delete(f); }
}
