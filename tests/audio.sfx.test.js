import { describe, it, expect } from 'vitest';
import { SFX_NAMES, renderSfx, VARIANTS, SFX } from '../src/audio/sfx.js';
import { stats } from '../src/audio/dsp.js';
import { classify } from '../src/audio/index.js';

describe('synthesized SFX', () => {
  it('every recipe renders finite, unclipped, non-silent audio within length budget', () => {
    for (const name of SFX_NAMES) {
      for (let v = 0; v < (VARIANTS[name] || 1); v++) {
        const b = renderSfx(name, 22050, v); const s = stats(b, 22050);
        expect(s.nan, name).toBe(0); expect(s.clipped, name).toBe(0); expect(s.silent, name).toBe(false);
        expect(s.peak, name).toBeLessThanOrEqual(0.9); expect(s.duration, name).toBeLessThan(3.5);
      }
    }
  });
  it('is deterministic per (name, variant)', () => {
    const a = renderSfx('hit_body', 22050, 1), b = renderSfx('hit_body', 22050, 1), c = renderSfx('hit_body', 22050, 0);
    expect(a).toEqual(b); expect(a).not.toEqual(c);
  });
  it('loop sounds start and end near the same phase (seamless)', () => {
    for (const name of SFX_NAMES.filter((n) => SFX[n].loop)) { const b = renderSfx(name, 22050); expect(Math.abs(b[0] - b[b.length - 1]), name).toBeLessThan(0.05); }
  });
  it('classifies telegraph attack class from shape', () => {
    const e = { pos: { x: 0, z: 0 } };
    expect(classify(e, { type: 'line', x: 0, z: 0 })).toBe('charge');
    expect(classify(e, { type: 'circle', x: 6, z: 0, r: 1.5 })).toBe('cast');
    expect(classify(e, { type: 'ring', x: 0, z: 0, r: 3 })).toBe('slam');
    expect(classify(e, { type: 'sector', x: 0, z: 0, r: 2 })).toBe('melee');
  });
});
