// Bootstrap. Builds the shared ctx and registers game scenes (lazy-loaded).
import { EventBus } from './core/events.js';
import { Input } from './core/input.js';
import { Engine } from './core/engine.js';
import { Settings } from './core/settings.js';
import { Graphics } from './render/renderer.js';
import { SceneManager } from './scenes/sceneManager.js';
import { installDebugApi } from './debug/api.js';

const canvas = document.getElementById('game');
const params = new URLSearchParams(location.search);
// Hash shortcuts for hosts that strip query strings: #lab, #hub, #title, #dungeon-kharon|ilyth|varn, #lab-rifle|scatter|lance
{
  const [hs, ha] = location.hash.slice(1).split('-');
  if (['lab', 'hub', 'title', 'dungeon'].includes(hs) && !params.has('scene')) {
    params.set('scene', hs);
    if (hs === 'dungeon') { params.set('planet', ['kharon', 'ilyth', 'varn'].includes(ha) ? ha : 'kharon'); params.set('depth', '1'); if (!params.has('seed')) params.set('seed', String((Date.now() % 9973) + 1)); }
    if (hs === 'lab' && ['rifle', 'scatter', 'lance'].includes(ha)) params.set('loadout', ha + ',glaive');
  }
}
const ctx = { params, canvas, uiRoot: document.getElementById('ui-root') };
ctx.events = new EventBus();
ctx.settings = new Settings();
ctx.input = new Input(canvas);
if (ctx.settings.get('bindings')) Object.assign(ctx.input.bindings, ctx.settings.get('bindings'));
ctx.gfx = new Graphics(canvas, ctx.settings);
ctx.scenes = new SceneManager(ctx);
ctx.engine = new Engine(ctx);

// Optional subsystems — each module default-exports an installer (ctx) => void. Missing modules are tolerated
// during development so parallel workstreams can land independently.
const optional = [
  ['audio', () => import('./audio/index.js')],
  ['fx', () => import('./fx/index.js')],
  ['meta', () => import('./meta/index.js')],
  ['ui', () => import('./ui/index.js')],
];
for (const [name, load] of optional) {
  try { const m = await load(); await m.default(ctx); } catch (e) { if (!String(e).includes('Failed to fetch') && !String(e).includes('does not provide')) console.warn('[boot] subsystem', name, 'failed:', e); }
}

ctx.scenes.register('lab', async (c) => new (await import('./scenes/labScene.js')).LabScene(c));
ctx.scenes.register('hub', async (c) => new (await import('./scenes/hubScene.js')).HubScene(c));
ctx.scenes.register('dungeon', async (c) => new (await import('./scenes/dungeonScene.js')).DungeonScene(c));
ctx.scenes.register('title', async (c) => new (await import('./scenes/titleScene.js')).TitleScene(c));

installDebugApi(ctx);
const start = params.get('scene') || 'title';
const startParams = Object.fromEntries(params.entries());
try { await ctx.scenes.go(start, startParams); } catch (e) { console.error('[boot] scene', start, 'failed, falling back to lab', e); await ctx.scenes.go('lab', startParams); }
if (params.get('manual') === '1') ctx.engine.manualStep = true;
ctx.engine.start();
window.__ready = true;
