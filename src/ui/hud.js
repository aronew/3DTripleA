// In-run HUD. Reads player/boss state each frame through tolerant probes (prefers `player.hudState()` when A
// provides it), and reacts to gameplay events. No per-frame allocations in steady state; DOM writes are diffed.
import * as THREE from 'three';
import { h, setText, toggleClass, svgEl } from './dom.js';
import { icon, itemIcon } from './icons.js';
import { glyphFor } from './glyphs.js';
import { stepTrail, edgePoint, clamp01, formatInt } from './logic/format.js';
import { rarityInfo } from './logic/compare.js';
import { drawMap, getMapState } from './mapDraw.js';

const STATUS_STYLE = {
  burn: { icon: 'burn', color: '#ff8a2a', label: 'Burn' },
  shock: { icon: 'shock', color: '#7fe9ff', label: 'Shock' },
  corrode: { icon: 'corrode', color: '#b48cff', label: 'Corrode' },
  slow: { icon: 'slow', color: '#9fb4c8', label: 'Slowed' },
  ward: { icon: 'shield', color: '#e8d9b0', label: 'Ward' },
  might: { icon: 'might', color: '#ffd27a', label: 'Might' },
};
const _v = new THREE.Vector3();

/** Read a normalised HUD snapshot from a player entity. Reuses `out`. */
export function readPlayer(p, out) {
  const s = p.hudState?.() || p.hud?.() || null;
  const T = p.T || {};
  const g = (a, b, c) => (a ?? b ?? c);
  out.hp = g(s?.hp, p.hp, 0); out.maxHp = Math.max(1, g(s?.maxHp, p.maxHp, 100));
  out.flasks = g(s?.flasks, p.flasks, p.flask?.charges ?? p.healCharges ?? null);
  out.maxFlasks = g(s?.maxFlasks, p.maxFlasks, p.flask?.max ?? T.flask?.charges ?? p.stats?.flaskCharges ?? (out.flasks != null ? 3 : null));
  out.dash = g(s?.dashCharges, p.dashCharges, p.dash?.charges ?? null);
  out.maxDash = g(s?.maxDashCharges, p.maxDashCharges, p.dash?.max ?? T.dash?.charges ?? p.stats?.dashCharges ?? (out.dash != null ? 2 : null));
  out.dashRecharge = s?.dashRecharge01 ?? (T.dash?.recharge && p.dashRecharge != null ? 1 - Math.min(1, p.dashRecharge / T.dash.recharge) : 0);
  out.ammo = g(s?.ammo, p.ammo, p.sidearm?.ammo ?? null);
  out.maxAmmo = g(s?.maxAmmo ?? s?.ammoMax, p.maxAmmo, p.sidearm?.maxAmmo ?? p.sidearm?.def?.ammo?.max ?? null);
  out.reloading = !!g(s?.reloading, p.reloading, p.sidearm?.reloading);
  out.weapons = g(s?.weapons, p.weapons, p.loadout ? p.loadout.map((id) => ({ id, name: weaponName(id), archetype: id, icon: id })) : null);
  out.weaponIndex = g(s?.weaponIndex, p.weaponIndex, p.activeWeapon ?? 0);
  out.statuses = g(s?.statuses, p.statuses, null);
  out.name = s?.name || p.name || 'Warden';
  out.level = s?.level ?? p.level ?? null;
  return out;
}

const WDEFS = Object.assign({}, ...Object.values(import.meta.glob(['../game/weapons/defs.js', '../game/weapons/guns.js'], { eager: true })).map((m) => ({ ...(m.WEAPONS || {}), ...(m.GUNS || {}) })));
const WNAMES = {};
function weaponName(id) { return WNAMES[id] ||= WDEFS[id]?.name || String(id).replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()); }

export class Hud {
  constructor(ctx, ui) {
    this.ctx = ctx; this.ui = ui; this.mode = 'none'; this.state = {}; this.hpTrail = { trail: 1, last: 1, hold: 0 };
    this.bossTrail = { trail: 1, last: 1, hold: 0 }; this.boss = null; this.bossPhase = 0; this.dirs = []; this.mapT = 0; this.lowT = 0;
    this._build(); this._events();
  }
  _build() {
    const pipRow = (cls) => h('div', { class: 'pips ' + cls });
    this.hpFill = h('div', { class: 'fill' }); this.hpTrailEl = h('div', { class: 'trail' }); this.hpLabel = h('div', { class: 'label t-num' });
    this.hpBar = h('div', { class: 'bar hp', role: 'meter', 'aria-label': 'Health' }, this.hpTrailEl, this.hpFill, h('div', { class: 'ticks' }), this.hpLabel);
    this.nameEl = h('span', { class: 'n' }, 'WARDEN'); this.lvlEl = h('span', { class: 'v' }, '');
    this.flaskRow = pipRow('flask'); this.dashRow = pipRow('dash');
    this.flaskWrap = h('div', { class: 'res-row' }, h('span', { class: 'lbl' }, 'Flask'), this.flaskRow, h('span', { class: 'fk' }));
    this.dashWrap = h('div', { class: 'res-row' }, h('span', { class: 'lbl' }, 'Dash'), this.dashRow, h('span', { class: 'dk' }));
    this.statusEl = h('div', { class: 'statuses', 'aria-label': 'Status effects' });
    this.tl = h('div', { class: 'hud-tl' }, h('div', { class: 'hud-name' }, this.nameEl, this.lvlEl), this.hpBar, this.flaskWrap, this.dashWrap, this.statusEl);

    this.weaponsEl = h('div', { class: 'weapons' });
    this.ammoCt = h('div', { class: 'ct t-num' }); this.ammoCells = h('div', { class: 'cells' }); this.ammoReload = h('div', { class: 'reload' });
    this.ammoEl = h('div', { class: 'ammo plate' }, h('div', { class: 't-eyebrow' }, 'Sidearm'), this.ammoCt, this.ammoCells, this.ammoReload);
    this.bl = h('div', { class: 'hud-bl' }, this.weaponsEl, this.ammoEl);

    this.scripV = h('span', { class: 'v t-num' }, '0'); this.shardV = h('span', { class: 'v t-num' }, '0');
    this.scripEl = h('div', { class: 'cur scrip', title: 'Scrip (run currency)' }, svgEl(icon('scrip')), this.scripV);
    this.shardEl = h('div', { class: 'cur shards', title: 'Ember Shards (kept on death)' }, svgEl(icon('shard')), this.shardV);
    this.curEl = h('div', { class: 'currency plate' }, this.scripEl, this.shardEl);
    this.mmCanvas = h('canvas', { width: 220, height: 220 });
    this.mmLabel = h('div', { class: 'mm-label' }, '');
    this.mmEl = h('div', { class: 'minimap panel plain' }, this.mmCanvas, this.mmLabel); this.mmEl.style.display = 'none';
    this.questEl = h('div', { class: 'quests plate' });
    this.tr = h('div', { class: 'hud-tr' }, this.curEl, this.mmEl, this.questEl);

    this.bossName = h('div', { class: 'bn' }); this.bossTitle = h('div', { class: 'bt' }); this.bossPhases = h('div', { class: 'phases', 'aria-label': 'Boss phases' });
    this.bossFill = h('div', { class: 'fill' }); this.bossTrailEl = h('div', { class: 'trail' }); this.stagFill = h('div', { class: 'fill' });
    this.stagBar = h('div', { class: 'bar stagger', 'aria-label': 'Boss stagger' }, this.stagFill);
    this.bossEl = h('div', { class: 'boss hidden' }, h('div', { class: 'bh' }, h('div', null, this.bossTitle, this.bossName), this.bossPhases), h('div', { class: 'bar bhp' }, this.bossTrailEl, this.bossFill, h('div', { class: 'ticks' })), this.stagBar);

    this.vignette = h('div', { class: 'vignette' });
    this.dirLayer = h('div', { class: 'ui-layer' });
    for (let i = 0; i < 4; i++) { const el = h('div', { class: 'dmgdir' }); this.dirLayer.append(el); this.dirs.push({ el, t: 0, attacker: null, x: 0, z: 0 }); }
    this.lootEl = h('div', { class: 'loot' });
    this.objective = h('div', { class: 'objective' }); this.objective.style.opacity = '0';
    this.combatEls = [this.tl, this.bl, this.bossEl, this.vignette, this.dirLayer];
    this.el = h('div', { class: 'hud hidden' }, this.vignette, this.dirLayer, this.tl, this.bl, this.tr, this.bossEl, this.lootEl, this.objective);
    this._cache = { flasks: -1, maxFlasks: -1, dash: -1, maxDash: -1, ammo: -1, maxAmmo: -1, wkey: '', skey: '', scrip: -1, shards: -1, qkey: '', dashP: -1 };
  }
  _events() {
    const ev = this.ctx.events;
    ev.on('hit', (e) => { if (e?.target?.kind === 'player' && e.attacker && e.attacker !== e.target) this._damageDir(e.attacker); });
    ev.on('boss:phase', (e) => { if (e?.boss) { this.boss = e.boss; this.bossPhase = e.phase ?? this.bossPhase; this._buildBoss(); } });
    ev.on('boss:spawn', (e) => { if (e?.boss) { this.boss = e.boss; this.bossPhase = 0; this._buildBoss(); } });
    ev.on('pickup', (e) => this.loot(e?.item ?? e));
    ev.on('room:clear', () => this.banner('Chamber Cleared', 'The air settles'));
    ev.on('meta:changed', () => { this._cache.qkey = ''; });
    ev.on('quest:progress', () => { this._cache.qkey = ''; });
  }
  reset() { this.boss = null; this.bossEl.classList.add('hidden'); this.hpTrail = { trail: 1, last: 1, hold: 0 }; for (const d of this.dirs) { d.t = 0; d.el.style.opacity = '0'; } this.lootEl.textContent = ''; this.mmEl.style.display = 'none'; this.mapState = null; }
  setMode(m) { this.mode = m; const combat = m === 'combat'; for (const e of this.combatEls) e.style.display = combat ? '' : 'none'; this._cache.qkey = ''; }
  setHidden(v) { toggleClass(this.el, 'hidden', v); }
  onDevice() { this._cache.wkey = ''; this._cache.flasks = -1; this._cache.dash = -1; }

  update(dt) {
    if (this.el.classList.contains('hidden') && this.mode !== 'combat') return;
    const scene = this.ctx.scenes.current;
    const player = scene?.world?.player || scene?.player || null;
    if (this.mode === 'combat' && player) this._player(player, dt, scene);
    this._currency(); this._quests();
    if (this.mode === 'combat') { this._bossUpdate(dt, scene); this._dirUpdate(dt, scene); this._minimap(dt, scene); }
  }

  _player(p, dt, scene) {
    const s = readPlayer(p, this.state); const c = this._cache;
    const r = clamp01(s.hp / s.maxHp);
    stepTrail(this.hpTrail, r, dt);
    this.hpFill.style.transform = `scaleX(${r})`; this.hpTrailEl.style.transform = `scaleX(${this.hpTrail.trail})`;
    setText(this.hpLabel, `${Math.ceil(Math.max(0, s.hp))} / ${Math.round(s.maxHp)}`);
    const low = r > 0 && r <= 0.3; toggleClass(this.hpBar, 'low', low);
    setText(this.nameEl, String(s.name).toUpperCase()); setText(this.lvlEl, s.level ? `Lv ${s.level}` : '');
    // Low-health vignette: intensity rises as HP falls; pulsing only when flashes are allowed and motion not reduced.
    const flashes = this.ctx.settings.get('flashes') !== false, rm = this.ctx.settings.get('reducedMotion');
    const vig = low ? (0.35 + (0.3 - r) * 2) * (flashes ? 1 : 0.6) : 0;
    this.vignette.style.opacity = vig.toFixed(2); toggleClass(this.vignette, 'pulse', low && flashes && !rm);
    if (s.flasks != null) {
      if (s.flasks !== c.flasks || s.maxFlasks !== c.maxFlasks) { c.flasks = s.flasks; c.maxFlasks = s.maxFlasks; this._pips(this.flaskRow, s.maxFlasks, s.flasks, 'flask'); this.flaskWrap.lastChild.replaceChildren(glyphFor(this.ctx, 'heal')); }
      this.flaskWrap.style.display = '';
    } else this.flaskWrap.style.display = 'none';
    if (s.dash != null) {
      if (s.dash !== c.dash || s.maxDash !== c.maxDash) { c.dash = s.dash; c.maxDash = s.maxDash; this._pips(this.dashRow, s.maxDash, s.dash, ''); this.dashWrap.lastChild.replaceChildren(glyphFor(this.ctx, 'dash')); }
      const next = this.dashRow.children[s.dash]; if (next) next.style.setProperty('--p', `${Math.round(clamp01(s.dashRecharge) * 100)}%`);
      this.dashWrap.style.display = '';
    } else this.dashWrap.style.display = 'none';
    // Ammo
    if (s.ammo != null && s.maxAmmo) {
      this.ammoEl.style.display = '';
      if (s.ammo !== c.ammo || s.maxAmmo !== c.maxAmmo) {
        c.ammo = s.ammo; c.maxAmmo = s.maxAmmo; setText(this.ammoCt, `${Math.floor(s.ammo)} / ${s.maxAmmo}`);
        if (this.ammoCells.children.length !== s.maxAmmo) { this.ammoCells.textContent = ''; for (let i = 0; i < s.maxAmmo; i++) this.ammoCells.append(h('i', { class: 'cell' })); }
        [...this.ammoCells.children].forEach((e, i) => toggleClass(e, 'off', i >= Math.floor(s.ammo)));
      }
      setText(this.ammoReload, s.reloading ? 'Recharging' : s.ammo <= 0 ? 'Empty' : '');
    } else this.ammoEl.style.display = 'none';
    // Weapons
    const ws = s.weapons; const wkey = ws ? ws.map((w) => w?.id || w?.name || w).join(',') + '|' + s.weaponIndex : 'none';
    if (wkey !== c.wkey) {
      c.wkey = wkey; this.weaponsEl.textContent = '';
      const list = ws && ws.length ? ws : [{ id: 'ember_glaive', name: 'Ember Glaive', archetype: 'glaive' }];
      list.forEach((w, i) => {
        const active = i === (s.weaponIndex | 0);
        const name = typeof w === 'string' ? w : w.name || w.id;
        const el = h('div', { class: 'wslot' + (active ? ' active' : ''), title: name, 'aria-label': `${name}${active ? ' (active)' : ''}` }, svgEl(itemIcon(typeof w === 'string' ? { icon: w } : w)), active ? h('div', { class: 'tag' }, name) : null);
        if (!active && list.length > 1) el.append(h('div', { class: 'key' }, glyphFor(this.ctx, 'swap')));
        this.weaponsEl.append(el);
      });
    }
    // Statuses
    const st = s.statuses; let skey = '';
    if (st) for (const [id, v] of (st instanceof Map ? st : Object.entries(st))) { const stacks = typeof v === 'object' ? v.stacks ?? 1 : v; if (stacks > 0) skey += id + stacks + ','; }
    if (skey !== c.skey) {
      c.skey = skey; this.statusEl.textContent = '';
      if (st) for (const [id, v] of (st instanceof Map ? st : Object.entries(st))) {
        const stacks = typeof v === 'object' ? v.stacks ?? 1 : v; if (!(stacks > 0)) continue;
        const sty = STATUS_STYLE[id] || { icon: 'relic', color: '#ccc', label: id };
        const el = h('div', { class: 'status', title: `${sty.label} ×${stacks}`, 'aria-label': `${sty.label} ${stacks} stacks`, vars: { '--c': sty.color } }, svgEl(icon(sty.icon)), stacks > 1 ? h('span', { class: 'stk' }, stacks) : null, h('i', { class: 'dur' }));
        el.dataset.id = id; this.statusEl.append(el);
      }
    }
    if (st && this.statusEl.children.length) for (const el of this.statusEl.children) {
      const v = st instanceof Map ? st.get(el.dataset.id) : st[el.dataset.id];
      const d = v && typeof v === 'object' && v.duration ? clamp01((v.t ?? v.remaining ?? v.duration) / v.duration) : 1;
      el.lastChild.style.setProperty('--d', d.toFixed(2));
    }
  }
  _pips(row, max, on, cls) {
    row.textContent = '';
    for (let i = 0; i < (max | 0); i++) row.append(h('i', { class: `pip ${cls} ${i < on ? 'on' : i === on ? 'charging' : ''}` }));
    row.setAttribute('aria-label', `${on} of ${max}`);
  }
  _currency() {
    const c = this._cache; const cur = this.ui.meta.currencies();
    if (cur.scrip !== c.scrip) { if (c.scrip >= 0 && cur.scrip > c.scrip) this._bump(this.scripEl); c.scrip = cur.scrip; setText(this.scripV, formatInt(cur.scrip)); }
    if (cur.shards !== c.shards) { if (c.shards >= 0 && cur.shards > c.shards) this._bump(this.shardEl); c.shards = cur.shards; setText(this.shardV, formatInt(cur.shards)); }
  }
  _bump(el) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  _quests() {
    if (this.ui.meta == null) return;
    this._qT = (this._qT || 0) - 1; if (this._qT > 0 && this._cache.qkey) return; this._qT = 30;
    const q = this.ui.meta.quests().active.slice(0, 3); const key = q.map((x) => `${x.id}${x.progress}/${x.goal}`).join('|');
    if (key === this._cache.qkey) return; this._cache.qkey = key;
    this.questEl.textContent = '';
    if (!q.length) { this.questEl.style.display = 'none'; return; }
    this.questEl.style.display = '';
    this.questEl.append(h('div', { class: 't-eyebrow' }, 'Contracts'));
    for (const x of q) this.questEl.append(h('div', { class: 'q' + (x.done ? ' done' : '') }, h('i', { class: 'mk' }), h('div', null, h('div', { class: 'tt' }, x.title, x.done ? ' — complete' : ''), h('div', { class: 'pg t-num' }, `${Math.min(x.progress, x.goal)} / ${x.goal}`))));
  }

  // ---------------------------------------------------------------- boss
  _findBoss(scene) {
    if (this.boss && this.boss.alive !== false) return this.boss;
    const list = scene?.world?.enemies || scene?.world?.entities; if (!list) return null;
    for (let i = 0; i < list.length; i++) { const e = list[i]; if (e.kind === 'boss' && e.alive !== false) { this.boss = e; this._buildBoss(); return e; } }
    return null;
  }
  _buildBoss() {
    const b = this.boss; if (!b) return;
    setText(this.bossName, b.displayName || b.name || b.def?.name || 'Guardian'); setText(this.bossTitle, b.title || b.def?.title || 'Planetary Guardian');
    const phases = b.phaseCount || b.phases?.length || b.def?.phases?.length || b.def?.phaseCount || 3;
    const cur = Math.max(0, (this.bossPhase ?? b.phase ?? 1) - (b.phaseBase ?? 1)); // C's phases are 1-based
    this.bossPhases.textContent = '';
    for (let i = 0; i < phases; i++) this.bossPhases.append(h('i', { class: 'pip' + (i >= cur ? ' on' : ''), title: `Phase ${i + 1}` }));
    this.bossPhases.setAttribute('aria-label', `Phase ${cur + 1} of ${phases}`);
  }
  _bossUpdate(dt, scene) {
    const b = this._findBoss(scene);
    if (!b || b.alive === false || b.hp <= 0) { if (!this.bossEl.classList.contains('hidden')) this.bossEl.classList.add('hidden'); if (b && (b.alive === false || b.hp <= 0)) this.boss = null; return; }
    this.bossEl.classList.remove('hidden');
    const info = b.ui?.() || null; // C's boss snapshot {name,hp,maxHp,phase,stagger 0..1,staggered}
    const phase = info?.phase ?? b.phase;
    if (phase != null && phase !== this.bossPhase) { this.bossPhase = phase; this._buildBoss(); }
    if (info?.name && this.bossName.textContent !== info.name) setText(this.bossName, info.name);
    const r = clamp01((info?.hp ?? b.hp) / ((info?.maxHp ?? b.maxHp) || 1)); stepTrail(this.bossTrail, r, dt);
    this.bossFill.style.transform = `scaleX(${r})`; this.bossTrailEl.style.transform = `scaleX(${this.bossTrail.trail})`;
    const mp = b.maxPoise || 0; const pr = info?.stagger != null ? clamp01(info.stagger) : mp ? clamp01(1 - (b.poise ?? mp) / mp) : 0; // fill = accumulated stagger
    const stg = info ? info.staggered : b.staggered;
    this.stagFill.style.transform = `scaleX(${stg ? 1 : pr})`; toggleClass(this.stagBar, 'broken', !!stg);
  }

  // ---------------------------------------------------------------- damage direction
  _damageDir(att) {
    let d = this.dirs.find((x) => x.attacker === att) || this.dirs.reduce((a, b) => (a.t < b.t ? a : b));
    d.attacker = att; d.t = 1.2; d.x = att.pos?.x ?? 0; d.z = att.pos?.z ?? 0;
  }
  _dirUpdate(dt, scene) {
    const cam = scene?.camera; const W = this.el.clientWidth || innerWidth, H = this.el.clientHeight || innerHeight;
    for (const d of this.dirs) {
      if (d.t <= 0) continue; d.t -= dt;
      if (d.t <= 0 || !cam) { d.el.style.opacity = '0'; continue; }
      if (d.attacker?.pos) { d.x = d.attacker.pos.x; d.z = d.attacker.pos.z; }
      _v.set(d.x, 1, d.z).project(cam);
      const behind = _v.z > 1;
      const onScreen = !behind && Math.abs(_v.x) < 0.92 && Math.abs(_v.y) < 0.9;
      if (onScreen) { d.el.style.opacity = '0'; continue; }
      let dx = _v.x, dy = -_v.y; if (behind) { dx = -dx; dy = -dy; }
      const p = edgePoint(W, H, dx, dy, 70);
      d.el.style.opacity = Math.min(1, d.t / 0.5).toFixed(2);
      d.el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) rotate(${(p.angle + Math.PI / 2).toFixed(3)}rad)`;
    }
  }

  // ---------------------------------------------------------------- minimap
  _minimap(dt, scene) {
    this.mapT -= dt; if (this.mapT > 0) return; this.mapT = 0.2;
    const ms = getMapState(scene);
    if (!ms) { this.mmEl.style.display = 'none'; return; }
    this.mmEl.style.display = '';
    drawMap(this.mmCanvas, ms, { mini: true });
    setText(this.mmLabel, ms.label || ms.roomName || '');
  }

  // ---------------------------------------------------------------- loot + banners
  loot(item) {
    if (!item) return;
    const isCur = item.kind === 'scrip' || item.kind === 'shards' || item.type === 'currency' || item.currency;
    let el;
    if (isCur) {
      const cur = item.currency || item.kind; const amt = item.amount ?? item.value ?? 0;
      el = h('div', { class: 'lootn plate', vars: { '--rc': cur === 'shards' ? '#ffb347' : '#ff8a2a' } }, h('div', { class: 'ico' }, svgEl(icon(cur === 'shards' ? 'shard' : 'scrip'))), h('div', null, h('div', { class: 'nm' }, `+${amt} ${cur === 'shards' ? 'Ember Shards' : 'Scrip'}`)));
    } else {
      const ri = rarityInfo(item.rarity); const pips = h('span', { class: 'rpips' }); for (let i = 0; i < ri.pips; i++) pips.append(h('i'));
      el = h('div', { class: 'lootn plate', vars: { '--rc': ri.color } }, h('div', { class: 'ico' }, svgEl(itemIcon(item))), h('div', null, h('div', { class: 'nm' }, item.name || 'Unknown item'), h('div', { class: 'rr' }, h('i', { class: 'rshape ' + ri.shape }), ri.label, pips, item.level ? ` · Lv ${item.level}` : '')));
      this.ui.sound('loot_' + (item.rarity || 'common'));
    }
    this.lootEl.append(el);
    while (this.lootEl.children.length > 5) this.lootEl.firstChild.remove();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 450); }, 3200);
  }
  banner(title, sub = '') {
    this.objective.replaceChildren(h('div', { class: 'ob-s' }, sub), h('div', { class: 'ob-t' }, title));
    this.objective.style.transition = 'opacity .4s'; this.objective.style.opacity = '1';
    clearTimeout(this._banT); this._banT = setTimeout(() => { this.objective.style.opacity = '0'; }, 2200);
  }
}
