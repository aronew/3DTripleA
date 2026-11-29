// Death / Victory (return) screen: what was kept vs lost, per F's persistence rules (meta.lastRunSummary).
import { h, svgEl } from '../dom.js';
import { Screen, btn } from '../screen.js';
import { icon } from '../icons.js';
import { PLANET_INFO } from '../metaAdapter.js';
import { formatDuration } from '../logic/format.js';

export default class RunEndScreen extends Screen {
  constructor(ui, opts) {
    super(ui, opts); this.pauses = opts.pauses ?? true;
    const m = this.meta.m; const run = m?.run;
    this.planet = opts.planet || run?.planet || ui.runPlanet; this.depth = opts.depth ?? run?.maxDepth ?? run?.depth;
    this.time = opts.time ?? (ui.runStart ? (performance.now() - ui.runStart) / 1000 : null);
    let summary = opts.summary || null;
    if (!summary && run && !opts.preview) { try { summary = m.endRun({ died: opts.outcome !== 'victory' }); } catch (e) { console.warn(e); } }
    this.s = this.meta.runSummary({ ...(summary ? { summary } : {}), outcome: opts.outcome || (summary ? (summary.died ? 'death' : 'victory') : 'death'), planet: this.planet, depth: this.depth, time: this.time, killedBy: opts.killedBy });
  }
  build() {
    const s = this.s; const death = s.outcome === 'death'; const p = PLANET_INFO.find((x) => x.id === s.planet);
    const title = this.opts.abandoned ? 'Withdrawn' : death ? 'Fallen' : this.opts.bossKilled ? 'Victorious' : 'Returned';
    const stat = (k, v) => h('div', { class: 'stat' }, h('div', { class: 'sv t-num' }, v), h('div', { class: 'sk' }, k));
    const col = (cls, t, rows) => h('div', { class: 'col ' + cls }, h('h3', null, t), rows.length ? rows.map((r) => h('div', { class: 'row' }, h('span', null, r.label), h('span', { class: 't-num' }, r.value))) : h('div', { class: 't-faint', style: { fontSize: '.85em' } }, 'Nothing'));
    const inHub = this.ctx.scenes.currentName === 'hub';
    const go = btn(inHub ? 'Continue' : 'Return to The Last Ember', () => this.done(), { class: 'btn solid interactive', 'data-autofocus': '', 'data-key': 'go' });
    return h('div', { class: 'screen dim' }, h('div', { class: `runend panel ${death ? 'death' : 'victory'}` },
      h('div', { style: { marginTop: '1.6em', color: death ? 'var(--crimson)' : 'var(--molten)' } }, h('span', { style: { display: 'inline-block', width: '2.6em', height: '2.6em' } }, svgEl(icon(death ? 'skull' : 'ember')))),
      h('div', { class: 't-eyebrow' }, p ? p.name : 'Expedition'), h('h1', null, title),
      s.killedBy ? h('div', { class: 't-dim' }, `Slain by ${s.killedBy}`) : h('div', { class: 't-dim t-display', style: { fontStyle: 'italic' } }, death ? 'The Ember gutters, but does not go out.' : 'You carry the heat home.'),
      h('div', { class: 'stats' }, stat('Depth', s.depth ?? '—'), stat('Kills', s.kills), s.time != null ? stat('Time', formatDuration(s.time)) : null),
      h('div', { class: 'keptlost' }, col('kept', '✓ Kept', s.kept), col('lost', '✕ Lost', s.lost)),
      h('div', { style: { display: 'flex', justifyContent: 'center', padding: '1.4em' } }, go)));
  }
  back() { /* must confirm */ }
  async done() {
    this.ui.close(this); this.opts.onClose = null;
    if (this.ctx.scenes.currentName === 'hub') { this.meta.autosave(); this.ui.toast('Progress saved', { title: 'The Last Ember' }); return; }
    await this.ui.fade(true, 400); await this.ctx.scenes.go('hub', { from: 'run', outcome: this.s.outcome, shown: true }); this.ui.fade(false, 600);
  }
}
