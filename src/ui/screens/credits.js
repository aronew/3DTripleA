import { h } from '../dom.js';
import { Screen } from '../screen.js';
import { frame } from './common.js';
export default class CreditsScreen extends Screen {
  build() {
    const sec = (t, ...lines) => [h('h2', null, t), ...lines.map((l) => h('div', { class: 't-dim' }, l))];
    const body = h('div', { class: 'credits', 'data-focus': '', tabindex: '-1' },
      h('p', { class: 'npc-line', style: { textAlign: 'left' } }, 'Every model, texture, sound and line of interface in ASH CIRCUIT is procedurally authored in code.'),
      sec('Direction & Integration', 'Lead integration'), sec('Combat, Player & Camera', 'Workstream A'), sec('Characters & Animation', 'Workstream B'),
      sec('Enemies & Encounters', 'Workstream C'), sec('Environment, Materials & Lighting', 'Workstream D'), sec('Effects & Audio', 'Workstream E'),
      sec('RPG Systems', 'Workstream F'), sec('Procedural Worlds', 'Workstream G'), sec('Interface & The Last Ember', 'Workstream H'),
      sec('Built with', 'three.js · Vite · Vitest · Playwright'));
    return h('div', { class: 'screen dim' }, frame({ eyebrow: 'ASH CIRCUIT', title: 'Credits', body, foot: this.hints([{ intent: 'back', label: 'Back' }]) }));
  }
}
