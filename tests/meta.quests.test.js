import { describe, it, expect } from 'vitest';
import { EventBus } from '../src/core/events.js';
import { Meta } from '../src/meta/index.js';
import { memoryStorage } from '../src/meta/save.js';
import { QUESTS, NPCS, processQuestEvent, acceptQuest } from '../src/meta/quests.js';
import { defaultProfile } from '../src/meta/save.js';

const mk = () => { const events = new EventBus(); const meta = new Meta({ events }, { storage: memoryStorage(), autoload: false, now: () => 0 }); meta.newGame('0', 'q'); return { events, meta }; };

describe('quests via events', () => {
  it('main quest auto-accepted and progresses from gameplay events', () => {
    const { events, meta } = mk();
    const log = []; events.on('quest:complete', (e) => log.push(e.quest.id));
    expect(meta.profile.quests.active.m1_cold_start).toBeTruthy();
    meta.startRun({ planet: 'kharon', seed: 's' });
    for (let i = 0; i < 15; i++) events.emit('death', { entity: { kind: 'enemy', team: 'enemy', tier: 'standard' } });
    expect(meta.profile.quests.active.m1_cold_start.progress).toEqual([15, 0]);
    events.emit('room:enter', { room: { depth: 4 } });
    expect(log).toContain('m1_cold_start');
    expect(meta.profile.quests.active.m2_anvil).toBeTruthy();
    const shards = meta.wallet.shards;
    events.emit('death', { entity: { kind: 'boss', team: 'enemy' } });
    expect(log).toContain('m2_anvil');
    expect(meta.profile.unlocks.planets).toContain('ilyth');
    expect(meta.profile.codex).toContain('anvil_sovereign');
    expect(meta.wallet.shards).toBeGreaterThanOrEqual(shards + 50);
    expect(meta.profile.quests.active.m3_glasswater).toBeTruthy();
  });
  it('planet filter: kills elsewhere do not count', () => {
    const { events, meta } = mk();
    meta.startRun({ planet: 'ilyth' });
    for (let i = 0; i < 5; i++) events.emit('death', { entity: { kind: 'enemy', team: 'enemy' } });
    expect(meta.profile.quests.active.m1_cold_start.progress[0]).toBe(0);
  });
  it('side quests: accept via NPC, status/collect/forge/kill-with-status objectives', () => {
    const p = defaultProfile();
    expect(acceptQuest(p, 'ysolde_temper').reason).toBe('locked');
    p.hub.stage = 2;
    expect(acceptQuest(p, 'ysolde_temper').ok).toBe(true);
    expect(processQuestEvent(p, { type: 'forge', action: 'level' }).completed[0].id).toBe('ysolde_temper');
    acceptQuest(p, 'ysolde_quench');
    for (let i = 0; i < 59; i++) processQuestEvent(p, { type: 'status', status: 'burn' });
    expect(processQuestEvent(p, { type: 'status', status: 'shock' }).completed).toHaveLength(0);
    expect(processQuestEvent(p, { type: 'status', status: 'burn' }).completed[0].id).toBe('ysolde_quench');
    acceptQuest(p, 'pell_lost_pages');
    processQuestEvent(p, { type: 'collect', tag: 'lore_page', count: 3 });
    expect(processQuestEvent(p, { type: 'collect', tag: 'lore_page', count: 3 }).completed[0].id).toBe('pell_lost_pages');
    acceptQuest(p, 'pell_field_notes');
    processQuestEvent(p, { type: 'kill', statuses: ['burn'] });
    expect(p.quests.active.pell_field_notes.progress[0]).toBe(0);
    processQuestEvent(p, { type: 'kill', statuses: ['corrode'] });
    expect(p.quests.active.pell_field_notes.progress[0]).toBe(1);
  });
  it('npc talk returns voice line and offers; pickup tags feed collect', () => {
    const { events, meta } = mk();
    const t = meta.talk('mox'); expect(t.name).toBe('Mox'); expect(NPCS.mox.greet).toContain(t.line);
    expect(t.offers.map((o) => o.id)).toContain('mox_bulk_order');
    expect(meta.acceptQuest('mox_bulk_order').ok).toBe(true);
    meta.profile.hub.stage = 2; meta.acceptQuest('pell_lost_pages');
    events.emit('pickup', { item: { tag: 'lore_page', count: 2 } });
    expect(meta.profile.quests.active.pell_lost_pages.progress[0]).toBe(2);
  });
  it('every quest has givers, objectives, rewards and lines', () => {
    for (const q of QUESTS) { expect(NPCS[q.giver]).toBeTruthy(); expect(q.objectives.length).toBeGreaterThan(0); expect(q.lines.offer).toBeTruthy(); expect(q.lines.complete).toBeTruthy(); }
    expect(QUESTS.filter((q) => q.chain === 'main')).toHaveLength(6);
  });
});
