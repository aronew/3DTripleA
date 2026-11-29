import { describe, it, expect } from 'vitest';
import { EventBus } from '../src/core/events.js';
import { SaveManager, memoryStorage, defaultProfile, createRunState, onRunEnd, deserialize, serialize, SAVE_VERSION, repairProfile } from '../src/meta/save.js';
import { createItem } from '../src/meta/items.js';
import { addItem, equip } from '../src/meta/inventory.js';
import { Meta } from '../src/meta/index.js';

const clock = () => 1000;

describe('save round-trip & slots', () => {
  it('round-trips a profile exactly', () => {
    const sm = new SaveManager(memoryStorage(), { now: clock });
    const p = defaultProfile({ seed: 'rt' }); p.wallet.shards = 77; p.hub.stage = 2; p.quests.completed.push('m1_cold_start'); p.codex.push('the_warden');
    addItem(p.inventory, createItem({ id: 'r1', baseId: 'ember_glaive', rarity: 'rare', level: 7, affixes: [{ id: 'dmg_pct', tier: 0, value: 6 }, { id: 'combo_ignite', tier: 0, value: 1 }] }));
    expect(sm.save('1', p).ok).toBe(true);
    const r = sm.load('1');
    expect(r.ok).toBe(true); expect(r.source).toBe('primary'); expect(r.repairs).toEqual([]);
    expect(JSON.parse(serialize(r.profile))).toEqual(JSON.parse(serialize(p)));
    expect(sm.list().find((s) => s.slot === '1')).toMatchObject({ exists: true, shards: 77, hubStage: 2 });
    expect(sm.list().find((s) => s.slot === '2').exists).toBe(false);
    expect(sm.load('2').ok).toBe(false);
  });
  it('uses the ashcircuit.save.<slot> key', () => {
    const st = memoryStorage(); new SaveManager(st).save('auto', defaultProfile());
    expect(st.getItem('ashcircuit.save.auto')).toBeTruthy();
  });
});

describe('migrations', () => {
  it('v1 → v2', () => {
    const v1 = { version: 1, seed: 'old', shards: 42, scrip: 13, xp: 500, hubLevel: 1, questsDone: ['m1_cold_start', 'bogus'], unlockedWeapons: ['riftbreaker_hammer'],
      items: [{ id: 'a', base: 'ember_glaive', rarity: 'refined', level: 3, mods: [{ id: 'dmg_pct', value: 5 }] }, { id: 'b', base: 'warden_coat', rarity: 'common', level: 1 }],
      equipped: { weapon: 'a', armor: 'b' } };
    const { profile, migrated } = deserialize(JSON.stringify(v1));
    expect(migrated).toEqual(['v1→v2']); expect(profile.version).toBe(SAVE_VERSION);
    expect(profile.wallet).toMatchObject({ shards: 42, scrip: 13 }); expect(profile.hunter.level).toBeGreaterThan(1);
    expect(profile.inventory.equipped.weapon).toBe('a'); expect(profile.inventory.items.find((i) => i.id === 'a').affixes[0]).toEqual({ id: 'dmg_pct', tier: 0, value: 5 });
    expect(profile.quests.completed).toEqual(['m1_cold_start']); expect(profile.unlocks.weapons).toEqual(['riftbreaker_hammer']); expect(profile.hub.stage).toBe(1);
  });
});

describe('corruption & repair', () => {
  it('corrupt primary falls back to backup without throwing', () => {
    const st = memoryStorage(); const sm = new SaveManager(st, { now: clock });
    const p = defaultProfile(); p.wallet.shards = 10; sm.save('0', p);
    p.wallet.shards = 20; sm.save('0', p); // first save rotated into .bak
    st.setItem('ashcircuit.save.0', '{"version":2, "wallet": {broken');
    const r = sm.load('0');
    expect(r.ok).toBe(true); expect(r.source).toBe('backup'); expect(r.profile.wallet.shards).toBe(10);
    expect(sm.load('0').source).toBe('primary'); // backup restored into primary
  });
  it('garbage everywhere → ok:false (caller creates new game), never throws', () => {
    const st = memoryStorage({ 'ashcircuit.save.0': 'nope', 'ashcircuit.save.0.bak': '[]', 'ashcircuit.save.1': '{"version":99}' });
    const sm = new SaveManager(st);
    expect(sm.load('0').ok).toBe(false); expect(sm.load('1').ok).toBe(false);
    expect(sm.list().find((s) => s.slot === '0').corrupt).toBe(true);
    const meta = new Meta({ events: new EventBus() }, { storage: st, slot: '0' });
    expect(meta.profile.inventory.equipped.weapon).toBeTruthy();
  });
  it('repairs invalid fields', () => {
    const p = JSON.parse(serialize(defaultProfile()));
    p.wallet.shards = 'lots'; p.wallet.scrip = -50; p.hub.stage = 99;
    p.inventory.items.push({ id: 'bad', baseId: 'nonexistent' }, { id: 'x', baseId: 'ember_glaive', rarity: 'legendary', level: 999, affixes: [{ id: 'dmg_pct', tier: 0, value: 999 }, { id: 'armor', tier: 0, value: 3 }] });
    p.inventory.equipped.weapon = 'ghost'; p.inventory.equipped.armor = 'x';
    p.quests.active = { nope: { progress: [1] }, m1_cold_start: { progress: ['a', 3] } };
    const { profile, repairs } = repairProfile(p);
    expect(profile.wallet.shards).toBe(0); expect(profile.wallet.scrip).toBe(0); expect(profile.hub.stage).toBe(5);
    const x = profile.inventory.items.find((i) => i.id === 'x'); expect(x.rarity).toBe('common'); expect(x.level).toBe(30); expect(x.affixes).toEqual([]);
    expect(profile.inventory.items.find((i) => i.id === 'bad')).toBeUndefined();
    expect(profile.inventory.equipped.weapon).toBeTruthy(); expect(profile.inventory.equipped.armor).not.toBe('x');
    expect(profile.quests.active).toEqual({ m1_cold_start: { progress: [0, 3] } });
    expect(repairs.length).toBeGreaterThan(3);
  });
});

describe('death persistence rules', () => {
  const setup = () => {
    const p = defaultProfile();
    p.run = createRunState({ seed: 's' });
    const a = createItem({ id: 'runA', baseId: 'ember_glaive', rarity: 'rare', level: 4 });
    const b = createItem({ id: 'runB', baseId: 'storm_lens', rarity: 'refined' });
    const c = createItem({ id: 'runC', baseId: 'ash_knot' });
    for (const it of [a, b, c]) { addItem(p.inventory, it); p.run.loot.push(it.id); }
    equip(p.inventory, 'runA');
    p.run.scrip = 120; p.run.materials = { ash: 9 }; p.run.shards = 15; p.wallet.shards = 15; p.run.boons = [{ id: 'pyre_heart', level: 2 }];
    p.unlocks.weapons.push('riftbreaker_hammer'); p.hub.stage = 1; p.quests.completed.push('m1_cold_start'); p.codex.push('the_warden');
    return p;
  };
  it('death: keeps shards/unlocks/hub/quests/codex + 1 reliquary item; loses scrip, materials, boons, other loot', () => {
    const p = setup();
    const s = onRunEnd(p, { died: true, reliquaryItemIds: ['runB', 'runC'] });
    expect(s.kept).toEqual(['Storm Lens']); expect(s.lost.length).toBe(2);
    expect(p.inventory.items.map((i) => i.id).sort()).toEqual(['runB', 'starter_coat', 'starter_glaive', 'starter_pistol']);
    expect(p.inventory.equipped.weapon).toBe('starter_glaive'); // equipped run weapon lost → fallback
    expect(p.wallet.scrip).toBe(0); expect(p.wallet.ash).toBe(0); expect(p.wallet.shards).toBe(15);
    expect(p.run).toBe(null); expect(s.boonsLost).toBe(1);
    expect(p.unlocks.weapons).toContain('riftbreaker_hammer'); expect(p.hub.stage).toBe(1); expect(p.quests.completed).toContain('m1_cold_start'); expect(p.codex).toContain('the_warden');
    expect(p.stats).toMatchObject({ runs: 1, deaths: 1 });
  });
  it('reliquary keep count grows with hub stage 3', () => {
    const p = setup(); p.hub.stage = 3;
    expect(onRunEnd(p, { died: true, reliquaryItemIds: ['runA', 'runB', 'runC'] }).kept).toHaveLength(2);
  });
  it('successful return banks scrip and materials and commits all loot', () => {
    const p = setup();
    const s = onRunEnd(p, { died: false });
    expect(p.wallet.scrip).toBe(120); expect(p.wallet.ash).toBe(9); expect(s.kept).toHaveLength(3);
    expect(p.inventory.equipped.weapon).toBe('runA'); expect(p.stats.extractions).toBe(1);
  });
  it('facade: player:death ends run, autosaves; abandoned run resolves as death on load', () => {
    const st = memoryStorage(); const events = new EventBus();
    const meta = new Meta({ events }, { storage: st, autoload: false, now: clock });
    meta.startRun({ seed: 'z' }); for (let i = 0; i < 10; i++) meta.onEnemyKilled({ kind: 'enemy', team: 'enemy', tier: 'elite' });
    const shards = meta.wallet.shards; expect(shards).toBeGreaterThan(0);
    events.emit('player:death');
    expect(meta.run).toBe(null); expect(meta.wallet.scrip).toBe(0); expect(meta.wallet.shards).toBe(shards);
    expect(new SaveManager(st).load('auto').profile.wallet.shards).toBe(shards);
    meta.startRun({ seed: 'y' }); meta.onEnemyKilled({ kind: 'enemy', team: 'enemy', tier: 'elite' }); meta.saveNow();
    const again = new Meta({ events: new EventBus() }, { storage: st, slot: '0', now: clock });
    expect(again.run).toBe(null); expect(again.lastRunSummary.abandoned).toBe(true); expect(again.profile.stats.deaths).toBe(2);
  });
});

describe('stash', () => {
  it('stash items persist through save and death', () => {
    const sm = new SaveManager(memoryStorage());
    const p = defaultProfile(); p.stash.items.push(createItem({ id: 'st1', baseId: 'storm_lens', rarity: 'rare' }));
    p.run = createRunState({}); onRunEnd(p, { died: true });
    sm.save('0', p); expect(sm.load('0').profile.stash.items.map((i) => i.id)).toEqual(['st1']);
  });
});
