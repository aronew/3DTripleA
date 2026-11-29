// Pause menu: Resume / Inventory / Map / Settings / Controls / Abandon run (or return to title).
import { h } from '../dom.js';
import { Screen, btn } from '../screen.js';
import { PLANET_INFO } from '../metaAdapter.js';
import { formatDuration } from '../logic/format.js';

export default class PauseScreen extends Screen {
  build() {
    const sc = this.ctx.scenes.currentName; const run = this.meta.run(); const inDungeon = sc === 'dungeon';
    const items = [
      btn('Resume', () => this.ui.close(this), { 'data-key': 'resume', 'data-autofocus': '' }),
      btn('Inventory', () => this.ui.open('inventory'), { 'data-key': 'inv' }),
      sc !== 'hub' ? btn('Map', () => this.ui.open('map'), { 'data-key': 'map' }) : null,
      btn('Settings', () => this.ui.open('settings'), { 'data-key': 'settings' }),
      btn('Controls', () => this.ui.open('controls'), { 'data-key': 'controls' }),
      h('div', { class: 'rule' }),
      inDungeon ? btn('Abandon run', () => this.abandon(), { class: 'btn danger interactive', 'data-key': 'abandon' })
        : sc === 'lab' ? btn('Return to The Last Ember', () => this.ctx.scenes.go('hub'), { 'data-key': 'hub' }) : null,
      btn('Quit to title', () => this.quit(), { class: 'btn danger interactive', 'data-key': 'quit' }),
    ];
    const info = h('div', { class: 'pause-info panel' });
    const kv = (k, v) => h('div', { class: 'kv' }, h('span', null, k), h('span', { class: 't-num' }, v));
    if (run) {
      const p = PLANET_INFO.find((x) => x.id === run.planet);
      info.append(h('div', { class: 't-eyebrow' }, 'Expedition'), h('div', { class: 't-display', style: { fontSize: '1.2em' } }, p?.name || run.planet), h('div', { class: 'rule' }),
        kv('Depth', run.depth || 0), kv('Rooms cleared', run.rooms || 0), kv('Kills', run.kills || 0), kv('Scrip (at risk)', run.scrip || 0), kv('Ember Shards found', run.shards || 0), kv('Boons', (run.boons || []).length));
    } else {
      const si = this.meta.stageInfo(); const hu = this.meta.hunter();
      info.append(h('div', { class: 't-eyebrow' }, 'The Last Ember'), h('div', { class: 't-display', style: { fontSize: '1.2em' } }, si.name), h('div', { class: 'rule' }), kv('Hunter level', hu.level), kv('Station stage', `${si.stage} / ${si.max}`), kv('Session', formatDuration(this.ctx.engine.realTime)));
    }
    return h('div', { class: 'screen dim-light' }, h('div', { class: 'pause-side' }, h('div', { class: 't-eyebrow' }, 'Paused'), h('h1', null, 'Respite'), h('div', { class: 'rule' }), ...items.filter(Boolean),
      h('div', { style: { flex: 1 } }), this.hints([{ intent: 'confirm', label: 'Select' }, { intent: 'back', label: 'Resume' }])), info);
  }
  async abandon() {
    const ok = await this.ui.confirm('Abandon the expedition?', 'You will return to The Last Ember. Run Scrip, uncommitted loot and boons are lost, as if you had fallen.', { yes: 'Abandon', danger: true });
    if (!ok) return;
    let summary = null; try { summary = this.meta.m?.endRun?.({ died: true, abandoned: true }); } catch (e) { console.warn(e); }
    this.ctx.events.emit('run:abandon', { summary });
    this.ui.showRunEnd({ outcome: 'death', summary, abandoned: true });
  }
  async quit() {
    const ok = await this.ui.confirm('Quit to title?', this.meta.run() ? 'Your expedition will be counted as abandoned.' : 'Progress at The Last Ember is saved.', { yes: 'Quit', danger: true });
    if (!ok) return;
    if (this.meta.run()) { try { this.meta.m.endRun({ died: true, abandoned: true }); } catch { /* ignore */ } } else this.meta.save();
    this.ui.closeAll(); await this.ui.fade(true, 300); await this.ctx.scenes.go('title'); this.ui.fade(false, 400);
  }
}
