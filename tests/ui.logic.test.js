import { describe, it, expect } from 'vitest';
import { formatDelta, compareStats, summarize, formatStat, rarityInfo } from '../src/ui/logic/compare.js';
import { spatialNext, gridMove, listMove, stickDir, makeRepeater } from '../src/ui/logic/focusNav.js';
import { findConflicts, applyRebind, keyLabel, codesFor, conflictsFor, padInfo } from '../src/ui/logic/bindings.js';
import { stepTrail, edgePoint, formatDuration, formatCompact } from '../src/ui/logic/format.js';

describe('item comparison formatting', () => {
  it('higher-is-better stat shows + and up arrow', () => {
    const d = formatDelta('damage', 42, 30);
    expect(d).toMatchObject({ sign: '+', arrow: '▲', verdict: 'better', text: '+12' });
  });
  it('lower-is-better stat (cooldown) inverts verdict but keeps sign honest', () => {
    const d = formatDelta('cooldown', 2.5, 3);
    expect(d.verdict).toBe('better'); expect(d.text).toBe('-0.5s'); expect(d.arrow).toBe('▲');
    expect(formatDelta('cooldown', 4, 3).verdict).toBe('worse');
  });
  it('percent stats format as percentages', () => {
    expect(formatDelta('critChance', 0.15, 0.05).text).toBe('+10%');
    expect(formatStat(0.125, 'pct')).toBe('12.5%');
  });
  it('equal values report same with no colour-only cue', () => {
    const d = formatDelta('armor', 10, 10); expect(d.verdict).toBe('same'); expect(d.text).toBe('±0'); expect(d.arrow).toBe('=');
  });
  it('compareStats includes stats only on equipped item as losses', () => {
    const rows = compareStats({ damage: 20 }, { damage: 10, armor: 5 });
    expect(rows.map((r) => r.key)).toEqual(['damage', 'armor']);
    expect(rows[1]).toMatchObject({ verdict: 'worse', text: '-5', missing: true });
    expect(summarize(rows).verdict).toBe('mixed');
  });
  it('compareStats without equipped item has no verdicts', () => {
    const rows = compareStats({ damage: 20 }, null); expect(rows[0].verdict).toBeUndefined(); expect(rows[0].value).toBe('20');
  });
  it('rarity info always has a shape and pip count', () => {
    for (const r of ['common', 'rare', 'legendary', 2, 'unknown']) { const i = rarityInfo(r); expect(i.pips).toBeGreaterThan(0); expect(i.shape).toBeTruthy(); }
    expect(rarityInfo(2).label).toBe('Rare');
  });
});

describe('focus navigation', () => {
  const grid = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) grid.push({ id: `${r}-${c}`, x: c * 60, y: r * 60, w: 50, h: 50 });
  it('moves spatially in a grid', () => {
    expect(spatialNext(grid, '1-1', 'right')).toBe('1-2');
    expect(spatialNext(grid, '1-1', 'left')).toBe('1-0');
    expect(spatialNext(grid, '1-1', 'up')).toBe('0-1');
    expect(spatialNext(grid, '1-1', 'down')).toBe('2-1');
    expect(spatialNext(grid, '0-0', 'up')).toBe(null);
    expect(spatialNext(grid, '0-3', 'right')).toBe(null);
  });
  it('prefers aligned items over diagonal ones', () => {
    const rects = [{ id: 'a', x: 0, y: 100, w: 100, h: 40 }, { id: 'b', x: 0, y: 160, w: 100, h: 40 }, { id: 'c', x: 300, y: 150, w: 100, h: 40 }];
    expect(spatialNext(rects, 'a', 'down')).toBe('b');
    expect(spatialNext(rects, 'b', 'right')).toBe('c');
  });
  it('a wide button below a row of narrow ones is reachable from any of them', () => {
    const rects = [{ id: 'l', x: 0, y: 0, w: 40, h: 40 }, { id: 'r', x: 200, y: 0, w: 40, h: 40 }, { id: 'wide', x: 0, y: 80, w: 240, h: 40 }];
    expect(spatialNext(rects, 'r', 'down')).toBe('wide');
    expect(spatialNext(rects, 'wide', 'up')).toBeTruthy();
  });
  it('unknown from id returns the first element', () => expect(spatialNext(grid, 'zz', 'down')).toBe('0-0'));
  it('gridMove clamps and handles ragged last row', () => {
    expect(gridMove(0, 4, 10, 'left')).toBe(0);
    expect(gridMove(5, 4, 10, 'down')).toBe(9);
    expect(gridMove(7, 4, 10, 'down')).toBe(9);
    expect(gridMove(3, 4, 10, 'right')).toBe(3);
    expect(gridMove(3, 4, 10, 'right', true)).toBe(0);
    expect(gridMove(1, 4, 10, 'up', true)).toBe(9);
  });
  it('listMove wraps', () => { expect(listMove(0, 3, -1)).toBe(2); expect(listMove(2, 3, 1)).toBe(0); expect(listMove(2, 3, 1, false)).toBe(2); });
  it('stickDir uses dominant axis with deadzone', () => {
    expect(stickDir(0.1, 0.2)).toBe(null); expect(stickDir(0.9, 0.3)).toBe('right'); expect(stickDir(0.2, -0.9)).toBe('down');
  });
  it('repeater fires on press then after delay at rate', () => {
    const rep = makeRepeater(0.3, 0.1); let n = 0;
    if (rep('up', 0)) n++;
    for (let i = 0; i < 50; i++) if (rep('up', 0.01)) n++; // 0.5 s held: fires at 0.3, 0.4, 0.5
    expect(n).toBe(4);
    expect(rep(null, 0.01)).toBe(false);
  });
});

describe('bindings', () => {
  const base = { attack: ['Mouse0', 'Pad0:7'], dash: ['Space', 'Pad0:0'], interact: ['KeyF', 'Pad0:2'], up: ['KeyW', 'ArrowUp'] };
  it('labels keys, mouse and pad codes', () => {
    expect(keyLabel('KeyW')).toBe('W'); expect(keyLabel('Mouse0')).toBe('LMB'); expect(keyLabel('Pad0:0')).toBe('A'); expect(keyLabel('Digit3')).toBe('3'); expect(keyLabel('Escape')).toBe('Esc');
    expect(padInfo('Pad0:5').kind).toBe('bumper');
  });
  it('splits codes by device', () => { expect(codesFor(base, 'dash', 'pad')).toEqual(['Pad0:0']); expect(codesFor(base, 'up', 'kbm')).toEqual(['KeyW', 'ArrowUp']); });
  it('finds conflicts', () => {
    expect(findConflicts(base)).toEqual([]);
    const c = findConflicts({ ...base, heal: ['Space'] });
    expect(c).toEqual([{ code: 'Space', actions: ['dash', 'heal'] }]);
    expect(findConflicts({ ...base, heal: ['Space'] }, [['dash', 'heal']])).toEqual([]);
    expect(conflictsFor(base, 'interact', 'Space')).toEqual(['dash']);
  });
  it('rebind with swap gives the displaced action the old key', () => {
    const out = applyRebind(base, 'interact', 'Space', 'swap');
    expect(out.interact).toEqual(['Space', 'Pad0:2']); expect(out.dash).toEqual(['KeyF', 'Pad0:0']);
    expect(findConflicts(out)).toEqual([]);
    expect(base.interact).toEqual(['KeyF', 'Pad0:2']); // immutable
  });
  it('rebind steal removes the code from the other action', () => {
    const out = applyRebind(base, 'interact', 'Space', 'steal'); expect(out.dash).toEqual(['Pad0:0']);
  });
  it('pad rebind only replaces the pad code', () => {
    const out = applyRebind(base, 'attack', 'Pad0:5'); expect(out.attack).toEqual(['Mouse0', 'Pad0:5']);
  });
  it('primary kbm rebind keeps secondary', () => {
    const out = applyRebind(base, 'up', 'KeyI'); expect(out.up).toEqual(['KeyI', 'ArrowUp']);
  });
});

describe('format helpers', () => {
  it('trail holds then drains to value', () => {
    const s = { trail: 1, last: 1, hold: 0 };
    stepTrail(s, 0.5, 0.016); expect(s.trail).toBe(1);
    for (let i = 0; i < 200; i++) stepTrail(s, 0.5, 0.016);
    expect(s.trail).toBeCloseTo(0.5, 5);
    stepTrail(s, 0.9, 0.016); expect(s.trail).toBe(0.9);
  });
  it('edgePoint clamps to screen margin', () => {
    const p = edgePoint(1000, 500, 1, 0, 50); expect(p.x).toBeCloseTo(950); expect(p.y).toBeCloseTo(250);
    const q = edgePoint(1000, 500, 0, -1, 50); expect(q.y).toBeCloseTo(50);
  });
  it('durations and compact numbers', () => { expect(formatDuration(65)).toBe('1:05'); expect(formatDuration(3725)).toBe('1:02:05'); expect(formatCompact(12500)).toBe('12.5K'); });
});
