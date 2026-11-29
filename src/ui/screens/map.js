import { h } from '../dom.js';
import { Screen } from '../screen.js';
import { frame } from './common.js';
import { drawMap, getMapState, KIND_LABEL } from '../mapDraw.js';
import { PLANET_INFO } from '../metaAdapter.js';
export default class MapScreen extends Screen {
  build() {
    const run = this.meta.run(); const p = PLANET_INFO.find((x) => x.id === run?.planet);
    this.canvas = h('canvas'); this.ms = getMapState(this.ctx.scenes.current);
    const legend = h('div', { class: 'legend' }, h('span', null, h('i', { style: { background: '#3fe3ff', clipPath: 'polygon(50% 0,100% 100%,50% 70%,0 100%)' } }), 'You'),
      ...['start', 'shrine', 'vault', 'elite', 'boss', 'exit'].map((k) => h('span', null, h('i', { style: { background: { start: '#d4b07a', shrine: '#7fe9ff', vault: '#ffb347', elite: '#ff8a98', boss: '#e0304a', exit: '#62e09a' }[k], transform: 'rotate(45deg) scale(.8)' } }), `${KIND_LABEL[k][0]} · ${KIND_LABEL[k]}`)));
    const body = this.ms ? h('div', null, h('div', { class: 'mapview panel plain', 'data-focus': '', tabindex: '-1' }, this.canvas), h('div', { style: { height: '.6em' } }), legend)
      : h('div', { class: 'mapview panel plain', style: { display: 'flex', alignItems: 'center', justifyContent: 'center' }, 'data-focus': '' }, h('div', { class: 't-dim', style: { textAlign: 'center' } }, h('div', { class: 't-display', style: { fontSize: '1.3em', color: 'var(--text)' } }, 'No survey data'), 'Cartography is only available inside a vault.'));
    return h('div', { class: 'screen dim' }, frame({ eyebrow: p ? p.name : 'Survey', title: 'Map', sub: run ? `Depth ${run.depth || 0} · ${run.rooms || 0} chambers cleared` : '', body, foot: this.hints([{ intent: 'back', label: 'Close' }]) }));
  }
  onMount() { if (this.ms) requestAnimationFrame(() => this.canvas && drawMap(this.canvas, this.ms, { mini: false })); }
  update(dt) { this.t = (this.t || 0) - dt; if (this.t <= 0 && this.ms) { this.t = 0.5; this.ms = getMapState(this.ctx.scenes.current) || this.ms; drawMap(this.canvas, this.ms, {}); } }
}
