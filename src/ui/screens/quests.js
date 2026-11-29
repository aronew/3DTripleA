// Archivist (Pell) quest board: active contracts with objective progress, offers to accept, completed log.
import { h } from '../dom.js';
import { Screen } from '../screen.js';
import { frame, npcLine } from './common.js';
import { MAT_LABEL } from '../metaAdapter.js';
export default class QuestScreen extends Screen {
  constructor(ui, opts) { super(ui, opts); this.tabIdx = 0; this.line = opts.line || null; }
  build() {
    const q = this.meta.quests(); const names = ['Active', 'Available', 'Completed']; const lists = [q.active, q.board, q.completed];
    const tabs = h('div', { class: 'tabs' }, names.map((t, i) => { const b = h('button', { class: 'tab interactive' + (i === this.tabIdx ? ' active' : ''), type: 'button' }, `${t} (${lists[i].length})`); b.addEventListener('click', () => { this.tabIdx = i; this.rerender(); }); return b; }));
    const list = h('div', { class: 'list' }); const cur = lists[this.tabIdx];
    if (!cur.length) list.append(h('div', { class: 't-dim', 'data-focus': '' }, ['No active contracts. Speak with the crew or check Available.', 'No new contracts right now. Progress unlocks more.', 'Nothing completed yet.'][this.tabIdx]));
    for (const x of cur) {
      const pct = x.goal ? Math.min(1, x.progress / x.goal) : 0;
      const li = h('button', { class: 'li interactive', type: 'button', 'data-focus': '', 'data-key': x.id, style: { gridTemplateColumns: 'auto 1fr auto' } },
        h('span', { class: x.chain === 'main' ? 't-molten' : 't-cyan', title: x.chain === 'main' ? 'Main contract' : 'Side contract' }, x.chain === 'main' ? '◆' : '◇'),
        h('div', null, h('div', { class: 'lt' }, x.title), h('div', { class: 'ld' }, x.desc), this.tabIdx === 0 ? h('div', { class: 'progress', style: { marginTop: '.35em' } }, h('i', { style: { width: pct * 100 + '%' } })) : null),
        h('span', { class: 't-dim t-num', style: { fontSize: '.8em' } }, this.tabIdx === 0 ? `${x.progress}/${x.goal}` : this.tabIdx === 1 ? 'Accept' : '✓'));
      li._q = x; li.addEventListener('click', () => this.activate(x)); list.append(li);
    }
    this.detail = h('div');
    return h('div', { class: 'screen dim' }, frame({ eyebrow: 'The Archive', title: 'Contracts', tabs, body: h('div', null, npcLine(this.line), h('div', { class: 'cols' }, list, this.detail)),
      foot: this.hints([{ intent: 'tabPrev', label: 'Prev' }, { intent: 'tabNext', label: 'Next' }, { intent: 'confirm', label: this.tabIdx === 1 ? 'Accept' : 'Select' }, { intent: 'back', label: 'Leave' }]) }));
  }
  onMount() { this.onFocus(this.focusEl); }
  onFocus(el) {
    if (!this.detail) return; const x = el?._q; if (!x) { this.detail.replaceChildren(); return; }
    const giver = x.giver ? this.meta.npc(x.giver) : null;
    const d = h('div', { class: 'detail panel plain' }, h('div', { class: 't-eyebrow' }, x.chain === 'main' ? 'Main contract' : 'Side contract'), h('div', { class: 't-display', style: { fontSize: '1.25em' } }, x.title), giver ? h('div', { class: 't-dim', style: { fontSize: '.8em' } }, `Issued by ${giver.name}, ${giver.role}`) : null, h('div', null, x.desc));
    if (x.objectives) d.append(h('div', { class: 'rule' }), ...x.objectives.map((o) => h('div', { class: 'kv' }, h('span', null, (o.have >= o.need ? '✓ ' : '○ ') + o.text), h('span', { class: 't-num' }, `${Math.min(o.have, o.need)}/${o.need}`))));
    if (x.rewards) d.append(h('div', { class: 'rule' }), h('div', { class: 't-eyebrow' }, 'Rewards'), h('div', { class: 't-molten' }, Object.entries(x.rewards).filter(([k]) => k !== 'codex' && k !== 'flag').map(([k, v]) => k === 'unlockPlanet' ? `Unlocks ${v}` : `${v} ${MAT_LABEL[k] || k.toUpperCase()}`).join(' · ')));
    if (x.offer) d.append(h('p', { class: 'npc-line' }, x.offer));
    this.detail.replaceChildren(d);
  }
  activate(x) {
    if (this.tabIdx !== 1) return;
    const r = this.meta.acceptQuest(x.id);
    if (!r?.ok) this.ui.toast(r?.reason === 'locked' ? 'Prerequisites not met' : 'Cannot accept', { kind: 'danger' });
    this.rerender();
  }
  tab(d) { this.tabIdx = (this.tabIdx + d + 3) % 3; this.focusEl = null; this.rerender(); this.focusDefault(); }
}
