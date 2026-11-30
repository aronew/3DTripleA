// Pooled DOM damage numbers projected from world space. Readability cues beyond colour: crits are larger, heavier,
// italic with a "!" suffix and a gold underline; status ticks are small and lowercase-weight; player damage uses a
// dark plate. Positions are written with transform only (no layout thrash).
import * as THREE from 'three';
import { frand } from './util.js';

const STYLE = `
.fx-dmg-layer{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:5;contain:strict}
.fx-dmg{position:absolute;left:0;top:0;font:700 17px/1 "Segoe UI",system-ui,sans-serif;color:#f4efe6;letter-spacing:.02em;
  text-shadow:0 1px 0 #000,0 0 3px #000,0 0 8px rgba(0,0,0,.8);white-space:nowrap;will-change:transform,opacity;display:none}
.fx-dmg.crit{font-size:25px;font-style:italic;font-weight:900;color:#ffe7a3;text-shadow:0 1px 0 #3a2200,0 0 4px #000,0 0 12px rgba(255,190,80,.55)}
.fx-dmg.crit::after{content:"";position:absolute;left:8%;right:8%;bottom:-4px;height:2px;background:linear-gradient(90deg,transparent,#ffd36b,transparent)}
.fx-dmg.ember{color:#ffb070}.fx-dmg.arc{color:#9df2ff}.fx-dmg.void{color:#d3a6ff}
.fx-dmg.tick{font-size:13px;font-weight:600;opacity:.9}
.fx-dmg.player{color:#ff9b9b;font-size:18px;padding:1px 5px;background:rgba(20,6,8,.55);border-radius:3px}
.fx-dmg.blocked{color:#a9b3bd;font-size:14px;font-weight:600}
`;

const _p = new THREE.Vector3();

export class DamageNumbers {
  constructor(container, count = 32) {
    this.items = []; this.enabled = true;
    if (typeof document === 'undefined' || !container) { this.layer = null; return; }
    if (!document.getElementById('fx-dmg-style')) { const st = document.createElement('style'); st.id = 'fx-dmg-style'; st.textContent = STYLE; document.head.appendChild(st); }
    this.layer = document.createElement('div'); this.layer.className = 'fx-dmg-layer'; container.appendChild(this.layer);
    for (let i = 0; i < count; i++) { const el = document.createElement('div'); el.className = 'fx-dmg'; this.layer.appendChild(el); this.items.push({ el, active: false, age: 0, life: 0.8, x: 0, y: 0, z: 0, ox: 0, drift: 0, cls: '', key: null, value: 0, crit: false, tick: false, blocked: false, hits: 0, stack: 0 }); }
    this.next = 0;
  }
  /**
   * V1-09: numbers for the same target within MERGE s roll into one total (re-pops); otherwise new numbers stack upward
   * above the target's live ones, with a small random horizontal spread so rapid multi-hits never overprint.
   */
  spawn(x, y, z, value, { crit = false, element = 'physical', tick = false, player = false, blocked = false, key = null } = {}) {
    if (!this.layer || !this.enabled) return;
    const MERGE = 0.38;
    if (key && blocked) for (const it of this.items) if (it.active && it.key === key && it.blocked) { it.age = Math.min(it.age, 0.04); return; } // N8: one 'blocked' per target
    if (key && !blocked) {
      for (const it of this.items) {
        if (it.active && it.key === key && it.age < MERGE && it.tick === tick && !it.blocked) {
          it.value += value; it.crit = it.crit || crit; it.el.textContent = Math.round(it.value) + (it.crit ? '!' : '');
          if (crit && !it.cls.includes('crit')) { it.cls += ' crit'; it.el.className = it.cls; }
          it.age = Math.min(it.age, 0.04); it.life = Math.max(it.life, crit ? 0.95 : 0.8); it.x = x; it.y = y; it.z = z; it.hits++; return;
        }
      }
    }
    let stack = 0;
    if (key) for (const it of this.items) {
      if (!it.active || it.key !== key) continue;
      if (it.age > 0.3) it.life = Math.min(it.life, it.age + 0.08); // older numbers for this target clear out quickly
      else stack = Math.max(stack, it.stack + 1);
    }
    const it = this.items[this.next]; this.next = (this.next + 1) % this.items.length;
    const cls = 'fx-dmg' + (crit ? ' crit' : '') + (element !== 'physical' ? ' ' + element : '') + (tick ? ' tick' : '') + (player ? ' player' : '') + (blocked ? ' blocked' : '');
    if (it.cls !== cls) { it.el.className = cls; it.cls = cls; }
    it.el.textContent = blocked ? 'blocked' : Math.round(value) + (crit ? '!' : '');
    it.active = true; it.age = 0; it.life = crit ? 0.95 : tick ? 0.6 : 0.75; it.x = x; it.y = y; it.z = z;
    it.key = key; it.value = value; it.crit = crit; it.tick = tick; it.blocked = blocked; it.hits = 1; it.stack = Math.min(stack, 4);
    it.ox = (frand() - 0.5) * 30; it.drift = (frand() - 0.5) * 14;
    it.el.style.display = 'block';
  }
  update(dt, camera, w, h) {
    if (!this.layer) return;
    for (const it of this.items) {
      if (!it.active) continue; it.age += dt; const t = it.age / it.life;
      if (t >= 1 || !camera) { it.active = false; it.key = null; it.el.style.display = 'none'; continue; }
      _p.set(it.x, it.y, it.z).project(camera);
      if (_p.z > 1) { it.el.style.opacity = '0'; continue; }
      const pop = t < 0.12 ? 1 + (1 - t / 0.12) * (it.crit ? 0.6 : 0.3) : 1;
      const sx = (_p.x * 0.5 + 0.5) * w + it.ox + it.drift * t, sy = (-_p.y * 0.5 + 0.5) * h - 26 * Math.sqrt(t) - 10 - it.stack * 20;
      it.el.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) translate(-50%,-50%) scale(${pop.toFixed(3)})`;
      it.el.style.opacity = t < 0.7 ? '1' : String(((1 - t) / 0.3).toFixed(3));
    }
  }
  clear() { for (const it of this.items) { it.active = false; it.el.style.display = 'none'; } }
  dispose() { this.layer?.remove(); }
}
