// COMBAT LABORATORY (owner A). Arena + hunter + enemies + tuning panel (toggle with ` backquote).
// Integrates other workstreams defensively: art/env (arena + lighting), art/characters (hunter rig + weapon
// models), game/enemies (EnemySystem). Every integration has a local fallback so the lab always runs.
// URL: ?scene=lab[&debug=hitboxes][&enemies=husk:3,dummy:1][&manual=1]
import * as THREE from 'three';
import { CollisionWorld } from '../core/collision.js';
import { RNG } from '../core/rng.js';
import { GameWorld } from '../game/world.js';
import { Player } from '../game/player/player.js';
import { createEntity } from '../game/combat/entity.js';
import { CameraRig } from '../render/camera.js';
import { PlayerOverlay } from '../game/player/overlay.js';
import { WEAPONS } from '../game/weapons/defs.js';
import { GUNS } from '../game/weapons/guns.js';
const ALL_WEAPON_IDS = [...Object.keys(WEAPONS), ...Object.keys(GUNS)];

// Vite resolves these at transform time → no 404s for modules other owners have not landed yet.
const ENV = import.meta.glob(['../art/env/arena.js', '../art/env/lighting.js', '../art/env/themes.js']);
const CHAR = import.meta.glob(['../art/characters/index.js', '../art/characters/hunter.js', '../art/characters/weapons.js']);
const ENEMY = import.meta.glob(['../game/enemies/index.js', '../game/enemies/system.js', '../game/enemies/defs.js']);
const load = async (map, path) => { const f = map[path]; if (!f) return null; try { return await f(); } catch (e) { console.warn('[lab] optional module failed', path, e); return null; } };

const HALF = 15; // fallback arena half-size (30×30 m)

export class LabScene {
  constructor(ctx) {
    this.ctx = ctx; this.scene = new THREE.Scene();
    this.cameraRig = new CameraRig({ settings: ctx.settings, events: ctx.events }); this.camera = this.cameraRig.camera;
    this.disposables = []; this.unsub = []; this.enemySystem = null; this.enemyTypes = ['dummy']; this.arena = null; this.lighting = null;
  }

  async enter(params = {}) {
    const ctx = this.ctx; this.params = params; this.rng = new RNG(params.seed || 'lab');
    // ---- arena
    const col = new CollisionWorld({ cellSize: 2, width: 30, height: 30, originX: -30, originZ: -30 }); col.solid.fill(0);
    const [arenaMod, lightMod, themeMod] = await Promise.all([load(ENV, '../art/env/arena.js'), load(ENV, '../art/env/lighting.js'), load(ENV, '../art/env/themes.js')]);
    let bounds = { minX: -HALF, maxX: HALF, minZ: -HALF, maxZ: HALF }, occluders = [], spawn = { player: { x: 0, z: 6 }, enemies: [] };
    let theme = null;
    if (arenaMod?.buildArena && themeMod) {
      try {
        theme = themeMod.getTheme?.(params.planet || 'kharon') || themeMod.THEMES?.kharon;
        const A = arenaMod.buildArena(theme, this.rng.fork('arena'), {});
        this.arena = A; this.scene.add(A.group);
        for (const c of A.colliders || []) { if (c.r !== undefined) col.circles.push({ x: c.x, z: c.z, r: c.r }); else col.boxes.push({ minX: c.minX, minZ: c.minZ, maxX: c.maxX, maxZ: c.maxZ }); }
        bounds = A.bounds || bounds; occluders = A.occluders || []; spawn = A.spawnPoints || spawn;
      } catch (e) { console.warn('[lab] arena build failed, using placeholder', e); this.arena = null; }
    }
    if (!this.arena) this._placeholderArena(col);
    // close off outside the bounds (keeps characters inside even if the arena provides no walls)
    const pad = 0.6;
    col.boxes.push({ minX: bounds.minX - 6, maxX: bounds.minX, minZ: bounds.minZ - 6, maxZ: bounds.maxZ + 6 }, { minX: bounds.maxX, maxX: bounds.maxX + 6, minZ: bounds.minZ - 6, maxZ: bounds.maxZ + 6 },
      { minX: bounds.minX - 6, maxX: bounds.maxX + 6, minZ: bounds.minZ - 6, maxZ: bounds.minZ }, { minX: bounds.minX - 6, maxX: bounds.maxX + 6, minZ: bounds.maxZ, maxZ: bounds.maxZ + 6 });
    this.bounds = bounds;
    // ---- lighting
    if (lightMod?.applyLighting && theme) {
      try { this.lighting = lightMod.applyLighting(this.scene, theme, { bounds, renderer: ctx.gfx?.renderer }); } catch (e) { console.warn('[lab] lighting failed', e); this.lighting = null; }
    }
    if (!this.lighting) this._placeholderLights();
    // ---- world + player
    this.world = new GameWorld(ctx, { scene: this.scene, collision: col, rng: this.rng.fork('world'), cameraRig: this.cameraRig, debugHitboxes: params.debug === 'hitboxes' });
    let rig = null, weaponFactory = null;
    const charMod = (await load(CHAR, '../art/characters/index.js')) || (await load(CHAR, '../art/characters/hunter.js'));
    if (charMod?.createHunter) { try { rig = await charMod.createHunter({}); } catch (e) { console.warn('[lab] createHunter failed, using fallback rig', e); rig = null; } }
    const wMod = await load(CHAR, '../art/characters/weapons.js');
    if (wMod?.createWeaponModel) weaponFactory = wMod.createWeaponModel;
    const loadout = params.loadout ? String(params.loadout).split(',') : undefined;
    this.player = new Player(ctx, this.world, { x: spawn.player.x, z: spawn.player.z, rig, weaponFactory, loadout });
    this.overlay = new PlayerOverlay(this.scene);
    this.player.facing = Math.PI; // face north (up-screen)
    this.world.addEntity(this.player);
    this.spawnPoint = { ...spawn.player };
    this.cameraRig.follow(this.player); this.cameraRig.setBounds({ minX: bounds.minX + 5, maxX: bounds.maxX - 5, minZ: bounds.minZ + 3, maxZ: bounds.maxZ - 4.5 }); // N3: keep the south lava band out from behind the HUD
    this.cameraRig.setOccluders(occluders.length ? occluders : this._findOccluders());
    // ---- enemies
    const sysMod = (await load(ENEMY, '../game/enemies/index.js')) || (await load(ENEMY, '../game/enemies/system.js'));
    const defsMod = await load(ENEMY, '../game/enemies/defs.js');
    if (sysMod?.getEnemySystem) {
      try { this.enemySystem = sysMod.getEnemySystem(this.world, { ctx }); } catch (e) { console.warn('[lab] enemy system failed', e); }
    }
    const defs = sysMod?.ENEMY_DEFS || defsMod?.ENEMY_DEFS;
    if (this.enemySystem && defs) this.enemyTypes = ['dummy', ...Object.keys(defs).filter((k) => !defs[k].boss)];
    // ---- events
    this.unsub.push(ctx.events.on('player:death', () => { this._respawnT = 2.0; }));
    // ---- panel + automation
    this._buildPanel();
    const lab = { spawn: (t, n) => this.spawn(t, n), clear: () => this.clear(), player: this.player, world: this.world, camera: this.cameraRig, types: this.enemyTypes, weapons: ALL_WEAPON_IDS, setLoadout: (ids, active) => this.player.setLoadout(ids, active), reset: () => this.reset(), scene: this };
    if (window.__game) window.__game.lab = lab;
    // initial enemies: ?enemies=husk:3,dummy:1  (default: two training dummies)
    const spec = params.enemies ?? 'dummy:2';
    for (const part of String(spec).split(',').filter(Boolean)) { const [t, n] = part.split(':'); this.spawn(t, +(n || 1)); }
  }

  // ----------------------------------------------------------------- spawning
  spawn(type = 'dummy', n = 1) {
    const out = []; const p = this.player.pos;
    for (let i = 0; i < n; i++) {
      // ring in front (north) of the player, avoiding colliders
      let x = 0, z = 0;
      for (let tries = 0; tries < 20; tries++) {
        const a = Math.PI + (this.rng.next() - 0.5) * 2.2; const r = 4 + this.rng.next() * 5;
        x = p.x + Math.sin(a) * r; z = p.z + Math.cos(a) * r;
        x = Math.max(this.bounds.minX + 1.5, Math.min(this.bounds.maxX - 1.5, x)); z = Math.max(this.bounds.minZ + 1.5, Math.min(this.bounds.maxZ - 1.5, z));
        if (!this.world.collision.overlaps(x, z, 0.9)) break;
      }
      if (type === 'dummy' || !this.enemySystem) out.push(this._spawnDummy(x, z));
      else { try { out.push(this.enemySystem.spawn(type, x, z, {})); } catch (e) { console.warn('[lab] spawn failed', type, e); out.push(this._spawnDummy(x, z)); } }
    }
    return out;
  }
  _spawnDummy(x, z) {
    const rig = createDummyRig(); const e = createEntity({ kind: 'enemy', team: 'enemy', type: 'dummy', x, z, hp: 400, maxPoise: 60, armor: 0, radius: 0.55, mass: 3, rig, staggerTime: 0.8 });
    e.height = 1.7; e.keepCorpse = true; e.facing = Math.atan2(this.player.pos.x - x, this.player.pos.z - z);
    e.fixedUpdate = (dt) => { e.vel.set(0, 0, 0); if (!e.alive) { if (e.deadT > 1.6) { e.alive = true; e.hp = e.maxHp; e.statuses.clear(); e.deadT = 0; } } };
    e.update = (dt) => rig.update(dt, e);
    return this.world.addEntity(e);
  }
  clear() { this.enemySystem?.killAll?.(); for (const e of [...this.world.entities]) if (e !== this.player) { if (e.sys?.despawn) e.sys.despawn(e); else this.world.removeEntity(e); } this.world.clearEnemies(); }
  reset() { this.clear(); this.player.reset(this.spawnPoint.x, this.spawnPoint.z); this.player.facing = Math.PI; this.cameraRig.follow(this.player); }

  // ----------------------------------------------------------------- loop
  fixedUpdate(dt) {
    this.world.fixedUpdate(dt);
    // deterministic captures (?manual=1 / __game.step(n)) render once per n steps → advance the camera per step
    if (this.ctx.engine.manualStep) { this._camStepped = true; this.cameraRig.update(dt, this._charList()); }
    if (this._respawnT > 0) { this._respawnT -= dt; if (this._respawnT <= 0) this.player.reset(this.spawnPoint.x, this.spawnPoint.z); }
  }
  update(realDt) {
    this.world.update(realDt);
    if (!this._camStepped) this.cameraRig.update(realDt, this._charList()); else this.cameraRig.update(0, this._charList());
    this._camStepped = false;
    this.overlay?.update(realDt, this.player, this.cameraRig);
    this.player.rig?.setXray?.(!!this.cameraRig.playerOccluded);
    this.arena?.update?.(realDt);
    if (this.lighting) { this.lighting.updateShadowFollow?.(this.player.pos); this.lighting.update?.(realDt); }
    this._panelTick(realDt);
  }
  _charList() {
    const c = this._chars || (this._chars = []); c.length = 0; c.push(this.player); let boss = null;
    for (const e of this.world.enemies) { if (!e.alive) continue; if (e.kind === 'boss' && !boss) boss = e; if (c.length < 10) c.push(e); }
    if (boss && !c.includes(boss)) c.push(boss);
    this.cameraRig.setFraming(boss); return c;
  }
  hitstopUpdate(realDt) { this.world.hitstopUpdate(realDt); }

  exit() {
    this.unsub.forEach((f) => f()); this.unsub.length = 0;
    this.panel?.remove(); window.removeEventListener('keydown', this._onKey);
    try { this.enemySystem?.dispose?.(); } catch (e) { console.warn(e); }
    this.overlay?.dispose(); this.world?.dispose(); this.cameraRig.dispose(); this.lighting?.dispose?.(); this.arena?.dispose?.();
    this.scene.traverse((o) => { if (o.isMesh) { o.geometry?.dispose?.(); } });
    for (const d of this.disposables) d.dispose?.();
    if (window.__game?.lab?.scene === this) delete window.__game.lab;
  }

  // ----------------------------------------------------------------- fallbacks
  _placeholderArena(col) {
    const s = this.scene; s.background = new THREE.Color(0x07080b); s.fog = new THREE.FogExp2(0x07080b, 0.018);
    const floorM = new THREE.MeshStandardMaterial({ color: 0x2a2d34, roughness: 0.85 }), wallM = new THREE.MeshStandardMaterial({ color: 0x17191e, roughness: 0.9 }), trimM = new THREE.MeshStandardMaterial({ color: 0x3fe3ff, emissive: 0x3fe3ff, emissiveIntensity: 1.6 });
    this.disposables.push(floorM, wallM, trimM);
    const floor = new THREE.Mesh(new THREE.BoxGeometry(HALF * 2, 0.3, HALF * 2), floorM); floor.position.y = -0.15; floor.receiveShadow = true; s.add(floor);
    const grid = new THREE.GridHelper(HALF * 2, HALF, 0x3a3f48, 0x22252c); grid.position.y = 0.005; s.add(grid); this.disposables.push(grid.geometry, grid.material);
    for (const [x, z, w, d] of [[0, -HALF - 0.4, HALF * 2 + 1.6, 0.8], [0, HALF + 0.4, HALF * 2 + 1.6, 0.8], [-HALF - 0.4, 0, 0.8, HALF * 2], [HALF + 0.4, 0, 0.8, HALF * 2]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 1.2, d), wallM); m.position.set(x, 0.6, z); m.castShadow = m.receiveShadow = true; s.add(m);
    }
    this._pillars = [];
    for (const [x, z] of [[-6, -5], [6, -5], [-6, 4.5], [6, 4.5]]) {
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.85, 4.5, 8), wallM); p.position.set(x, 2.25, z); p.castShadow = p.receiveShadow = true; p.userData.occluder = true; s.add(p);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.05, 6, 16), trimM); ring.rotation.x = Math.PI / 2; ring.position.y = 1.0; p.add(ring);
      col.circles.push({ x, z, r: 0.85 }); this._pillars.push(p);
    }
    const cover = new THREE.Mesh(new THREE.BoxGeometry(3, 1.1, 0.9), wallM); cover.position.set(0, 0.55, -1); cover.castShadow = true; s.add(cover);
    col.boxes.push({ minX: -1.5, maxX: 1.5, minZ: -1.45, maxZ: -0.55 });
  }
  _placeholderLights() {
    const s = this.scene; s.add(new THREE.HemisphereLight(0x5a7a90, 0x1a1008, 0.7));
    const sun = new THREE.DirectionalLight(0xffd6a8, 2.4); sun.position.set(10, 22, 8); sun.castShadow = true;
    const sc = sun.shadow.camera; sc.left = -18; sc.right = 18; sc.top = 18; sc.bottom = -18; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; s.add(sun);
  }
  _findOccluders() { const out = []; this.scene.traverse((o) => { if (o.userData.occluder) out.push(o); }); return out; }

  // ----------------------------------------------------------------- lab panel (DOM)
  _buildPanel() {
    const root = this.ctx.uiRoot || document.body;
    const el = document.createElement('div'); el.className = 'lab-panel';
    el.style.cssText = 'position:absolute;top:12px;right:12px;width:240px;padding:10px 12px;background:rgba(10,12,16,.86);border:1px solid #2c3440;border-radius:6px;color:#cfd8e3;font:12px/1.5 system-ui,sans-serif;z-index:50;pointer-events:auto;display:none';
    const opts = this.enemyTypes.map((t) => `<option value="${t}">${t}</option>`).join('');
    el.innerHTML = `<div style="font-weight:600;letter-spacing:.08em;color:#3fe3ff;margin-bottom:6px">COMBAT LAB <span style="float:right;color:#6b7685;font-weight:400">\` to hide</span></div>
      <div style="display:flex;gap:4px;margin-bottom:6px"><select data-k="type" style="flex:1">${opts}</select><input data-k="count" type="number" min="1" max="30" value="3" style="width:44px"><button data-a="spawn">Spawn</button></div>
      <div style="display:flex;gap:4px;margin-bottom:6px;align-items:center">Primary<select data-k="w0" style="flex:1">${ALL_WEAPON_IDS.map((w) => `<option ${w === this.player.loadout[0] ? 'selected' : ''}>${w}</option>`).join('')}</select>2nd<select data-k="w1" style="flex:1">${ALL_WEAPON_IDS.map((w) => `<option ${w === this.player.loadout[1] ? 'selected' : ''}>${w}</option>`).join('')}</select></div>
      <div style="display:flex;gap:4px;margin-bottom:6px"><button data-a="clear" style="flex:1">Clear</button><button data-a="reset" style="flex:1">Reset</button><button data-a="swap" style="flex:1">Swap wpn</button></div>
      <label style="display:block"><input type="checkbox" data-k="god"> Invincible</label>
      <label style="display:block"><input type="checkbox" data-k="hitboxes" ${this.world.debug ? 'checked' : ''}> Show hitboxes</label>
      <label style="display:block"><input type="checkbox" data-k="ai" checked> Enemy AI</label>
      <label style="display:block">Time scale <span data-v="ts">1.00</span><input type="range" data-k="ts" min="0.1" max="1.5" step="0.05" value="1" style="width:100%"></label>
      <label style="display:block">Aim assist <span data-v="aa"></span><input type="range" data-k="aa" min="0" max="1" step="0.05" value="${this.ctx.settings.get('aimAssist') ?? 0.5}" style="width:100%"></label>
      <pre data-v="info" style="margin:6px 0 0;font:11px/1.35 ui-monospace,monospace;color:#9fb0c2;white-space:pre-wrap"></pre>`;
    root.appendChild(el); this.panel = el;
    const q = (s) => el.querySelector(s);
    el.addEventListener('click', (e) => {
      const a = e.target.dataset?.a; if (!a) return;
      if (a === 'spawn') this.spawn(q('[data-k=type]').value, Math.max(1, Math.min(30, +q('[data-k=count]').value || 1)));
      if (a === 'clear') this.clear(); if (a === 'reset') this.reset(); if (a === 'swap') this.player._swap();
      e.target.blur();
    });
    el.addEventListener('input', (e) => {
      const k = e.target.dataset?.k;
      if (k === 'god') this.player.godMode = e.target.checked;
      if (k === 'hitboxes') this.world.setDebug(e.target.checked);
      if (k === 'ai') this.enemySystem?.setAI?.(e.target.checked);
      if (k === 'ts') { this.ctx.engine.timeScale = +e.target.value; }
      if (k === 'aa') this.ctx.settings.set('aimAssist', +e.target.value);
      if (k === 'w0' || k === 'w1') { this.player.setLoadout([q('[data-k=w0]').value, q('[data-k=w1]').value], k === 'w0' ? 0 : 1); e.target.blur(); }
    });
    this._onKey = (e) => { if (e.code === 'Backquote') { el.style.display = el.style.display === 'none' ? 'block' : 'none'; } };
    window.addEventListener('keydown', this._onKey);
    if (this.params.panel === '1') el.style.display = 'block';
    this._panelAcc = 0;
  }
  _panelTick(dt) {
    if (!this.panel || this.panel.style.display === 'none') return;
    this._panelAcc += dt; if (this._panelAcc < 0.2) return; this._panelAcc = 0;
    const p = this.player, q = (s) => this.panel.querySelector(s);
    q('[data-v=ts]').textContent = (+this.ctx.engine.timeScale).toFixed(2); q('[data-v=aa]').textContent = (+this.ctx.settings.get('aimAssist')).toFixed(2);
    const lat = p.latency.slice(-4).map((l) => `${l.action}:${l.frames}f`).join(' ');
    const h = p.hud(); const gunTxt = h.gun ? (h.heat !== null ? `heat ${(h.heat * 100) | 0}%${h.overheated ? ' OVERHEAT' : ''}` : `mag ${h.mag}/${h.magMax}`) + (h.empowered ? ' EMP' : '') + (h.reload ? ` reload ${(h.reload.t * 100) | 0}%` : '') : `sidearm ${p.ammo}`;
    q('[data-v=info]').textContent = `state ${p.state}  hp ${p.hp}/${p.maxHp}\nweapon ${p.weaponId}  dash ${p.dashCharges}  ${gunTxt}  flask ${p.flasks}\nenemies ${this.world.enemies.filter((e) => e.alive).length}  latency ${lat || '-'}`;
  }
}

/** Training dummy visual (implements setTint/update; not a full CharacterRig). */
function createDummyRig() {
  const root = new THREE.Group(); const body = new THREE.Group(); root.add(body);
  const wood = new THREE.MeshStandardMaterial({ color: 0x5b4a3a, roughness: 0.8 }), plate = new THREE.MeshStandardMaterial({ color: 0x3c3f44, metalness: 0.8, roughness: 0.5 }), mark = new THREE.MeshStandardMaterial({ color: 0xd2243a, emissive: 0x5a0a12, roughness: 0.6 });
  const mats = [wood, plate, mark]; const geos = [];
  const add = (g, m, x, y, z, parent = body) => { geos.push(g); const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o; };
  add(new THREE.CylinderGeometry(0.5, 0.6, 0.2, 10), plate, 0, 0.1, 0, root);
  add(new THREE.CylinderGeometry(0.08, 0.08, 1.0, 6), wood, 0, 0.6, 0);
  add(new THREE.CapsuleGeometry(0.34, 0.5, 4, 10), plate, 0, 1.15, 0);
  add(new THREE.SphereGeometry(0.2, 10, 8), wood, 0, 1.72, 0);
  add(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 12), mark, 0, 1.2, 0.33).rotation.x = Math.PI / 2;
  add(new THREE.BoxGeometry(1.1, 0.08, 0.08), wood, 0, 1.35, 0);
  let wob = 0, wobV = 0, wobX = 0, wobXV = 0, dead = 0;
  return {
    root, sockets: {}, height: 1.8, radius: 0.55, clips: [], isFallback: true,
    setTint(c, a) { for (const m of mats) { m.emissive.setHex(c); m.emissiveIntensity = a * 1.4; } if (a <= 0) mark.emissive.setHex(0x5a0a12), mark.emissiveIntensity = 1; },
    update(dt, e) {
      if (e.hitReact && e.hitReact.t < 0.05) { wobV += e.hitReact.dirLocal.x * 6 * e.hitReact.strength; wobXV += e.hitReact.dirLocal.z * 6 * e.hitReact.strength; }
      const k = 120, c = 9; wobV += (-k * wob - c * wobV) * dt; wob += wobV * dt; wobXV += (-k * wobX - c * wobXV) * dt; wobX += wobXV * dt;
      dead = e.alive ? Math.max(0, dead - dt * 3) : Math.min(1, dead + dt * 3);
      body.rotation.set(wobX * 0.25 + dead * 1.2, 0, -wob * 0.25 + (e.staggerT > 0 ? Math.sin(performance.now() * 0.03) * 0.06 : 0));
    },
    dispose() { geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); },
  };
}
