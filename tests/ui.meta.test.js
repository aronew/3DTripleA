import { describe, it, expect } from 'vitest';
import { MetaView } from '../src/ui/metaAdapter.js';
import { Meta } from '../src/meta/index.js';
import { memoryStorage } from '../src/meta/save.js';
import { createItem } from '../src/meta/items.js';

const view = () => { const meta = new Meta({}, { storage: memoryStorage(), autoload: false }); return new MetaView({ meta }); };

describe('UI meta adapter over F facade', () => {
  it('reads currencies, stage and planets with lock reasons', () => {
    const v = view(); const c = v.currencies();
    expect(c).toMatchObject({ scrip: 0, shards: 0, inRun: false });
    const p = v.planets(); expect(p.map((x) => x.unlocked)).toEqual([true, false, false]); expect(p[1].lockReason).toMatch(/Anvil Sovereign/);
  });
  it('comparison rows carry arrow + sign + verdict word (never colour only)', () => {
    const v = view(); const better = createItem({ id: 'cand', baseId: 'ember_glaive', rarity: 'rare', level: 8 });
    const cmp = v.compare(better);
    expect(cmp.verdict).toBe('better'); expect(cmp.rows.length).toBeGreaterThan(0);
    for (const r of cmp.rows) { expect(['▲', '▼']).toContain(r.arrow); expect(['better', 'worse']).toContain(r.verdict); expect(r.text).toMatch(/^[+−-]/); }
  });
  it('run summary splits kept vs lost per persistence rules', () => {
    const v = view(); v.m.startRun({ planet: 'kharon', seed: 's' }); v.m.run.scrip = 120; v.m.run.shards = 7;
    v.m.endRun({ died: true });
    const s = v.runSummary({ outcome: 'death' });
    expect(s.outcome).toBe('death');
    expect(s.lost.find((r) => r.label === 'Run Scrip').value).toBe('−120');
    expect(s.kept.find((r) => r.label === 'Ember Shards').value).toBe('+7');
  });
  it('stash moves unequipped items and refuses equipped ones', () => {
    const v = view(); const inv = v.inventory(); const eq = inv.equipped.weapon;
    expect(v.toStash(eq.id).ok).toBe(false);
    const it = createItem({ id: 'spare', baseId: 'ash_knot' }); v.profile().inventory.items.push(it);
    expect(v.toStash('spare').ok).toBe(true); expect(v.stash().items.map((x) => x.id)).toContain('spare');
    expect(v.fromStash('spare').ok).toBe(true);
  });
});
