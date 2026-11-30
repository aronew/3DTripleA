// Dungeon scene (owner G): procedural planet dungeon. URL: ?scene=dungeon&planet=kharon&seed=123&depth=1
// Integrates defensively with A (GameWorld, Player, camera), B (hunter rig), C (EnemySystem, EncounterDirector, bosses),
// D (themes, materials, kit), F (ctx.meta run/loot events). Every optional module has a fallback.
import * as THREE from 'three';
import { generateDungeon } from '../world/generator.js';
import { buildDungeon } from '../world/build.js';
import { getPlanet } from '../world/planets.js';
import { MapState } from '../world/mapState.js';
import { HazardSystem } from '../world/hazards.js';
import { FollowCamera } from '../world/followCamera.js';
import { CELL } from '../world/tiles.js';
import { Pickups } from '../world/pickups.js';

const opt = async (load) => { try { return await load(); } catch (e) { if (!/Failed to fetch|does not provide|Cannot find|404/.test(String(e))) console.warn('[dungeon] optional module failed:', e); return null; } };
// Optional collaborator modules (absent files are simply missing from the map → fallbacks). Lazy chunks in builds.
const OPTIONAL = import.meta.glob(['../art/env/*.js', '../game/player/overlay.js', '../art/materials/index.js', '../art/characters/index.js', '../game/world.js', '../game/player/player.js', '../render/camera.js', '../game/enemies/system.js', '../game/enemies/director.js', '../game/enemies/boss.js']);
const DOOR_DIRS = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
const ENTER_MARGIN = 2.6; // m from any door before a combat room seals

export class DungeonScene {
  constructor(ctx) {
    this.ctx = ctx; this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.5, 140);
    this.offs = []; this.roomState = []; this.frame = 0; this.ended = false; this.deathT = -1; this.interactHeld = false;
  }

  async enter(params = {}) {
    const ctx = this.ctx;
    const planetId = String(params.planet || 'kharon'); const planet = this.planet = getPlanet(planetId);
    const seedRaw = params.seed ?? Math.floor((performance.now() * 1000) % 1e6); const seed = /^-?\d+$/.test(String(seedRaw)) ? Number(seedRaw) : String(seedRaw);
    const depth = Math.max(1, Math.min(10, Number(params.depth) || 1));
    this.layout = generateDungeon({ seed, planet: planet.id, depth });
    const L = this.layout;

    // ── optional modules ──
    const [themesM, matsM, kitM, geoM, worldM, playerM, camM, sysM, dirM, bossM, charM, atmoM, lmM, lightM, ovM] = await Promise.all([
      '../art/env/themes.js', '../art/materials/index.js', '../art/env/kit.js', '../art/env/geo.js', '../game/world.js', '../game/player/player.js',
      '../render/camera.js', '../game/enemies/system.js', '../game/enemies/director.js', '../game/enemies/boss.js', '../art/characters/index.js',
      '../art/env/atmosphere.js', '../art/env/landmarks.js', '../art/env/lighting.js', '../game/player/overlay.js',
    ].map((path) => (OPTIONAL[path] ? opt(OPTIONAL[path]) : Promise.resolve(null))));
    this.mods = { themesM, matsM, sysM, dirM, bossM };
    const theme = themesM?.THEMES?.[planet.theme] || null;
    let materials = null; try { if (theme && matsM?.getThemeMaterials) materials = matsM.getThemeMaterials(theme); } catch (e) { console.warn('[dungeon] theme materials failed', e); }
    this.tickMaterials = matsM?.tickMaterials || null;

    // ── scene look ──
    const s = this.scene;
    const bg = new THREE.Color(theme?.background || planet.fog.color); s.background = bg;
    s.fog = new THREE.FogExp2(new THREE.Color(theme?.fog?.color || planet.fog.color), (theme?.fog?.density ?? planet.fog.density) * 0.85);
    const Lt = theme?.lights || {};
    this.lighting = null;
    if (theme && lightM?.applyLighting) {
      try { this.lighting = lightM.applyLighting(s, theme, { renderer: ctx.gfx?.renderer, maxPracticals: 0, shadowHalf: 22 }); s.fog.density *= 0.85; } catch (e) { console.warn('[dungeon] applyLighting failed, using fallback lights', e); this.lighting = null; }
    }
    if (!this.lighting) {
      this.hemi = new THREE.HemisphereLight(new THREE.Color(Lt.hemi?.sky || '#4a5060'), new THREE.Color(Lt.hemi?.ground || '#120a06'), (Lt.hemi?.intensity ?? 0.55) * 1.1); s.add(this.hemi);
      const key = this.key = new THREE.DirectionalLight(new THREE.Color(Lt.key?.color || '#ffe1c2'), Lt.key?.intensity ?? 1.6);
      this.keyDir = new THREE.Vector3(...(Lt.key?.dir || [-0.55, 1.0, 0.42])).normalize().multiplyScalar(30);
      key.castShadow = true; key.shadow.mapSize.set(2048, 2048); const sc = key.shadow.camera; sc.left = -24; sc.right = 24; sc.top = 24; sc.bottom = -24; sc.near = 1; sc.far = 80; key.shadow.bias = -0.0006; key.shadow.normalBias = 0.03;
      s.add(key, key.target);
      if (Lt.rim) { const rim = new THREE.DirectionalLight(new THREE.Color(Lt.rim.color), Lt.rim.intensity); rim.position.set(...Lt.rim.dir).multiplyScalar(20); s.add(rim); }
      if (theme?.grade) s.userData.grade = theme.grade; if (theme?.bloom) s.userData.bloom = theme.bloom;
    }
    if (theme?.exposure && ctx.gfx?.renderer) { this._prevExposure = ctx.gfx.renderer.toneMappingExposure; ctx.gfx.renderer.toneMappingExposure = theme.exposure; }

    // ── geometry + collision ──
    this.built = buildDungeon(L, ctx, { theme, materials, kit: theme && kitM ? kitM : null, geo: geoM, atmosphere: theme ? atmoM : null, landmarks: theme ? lmM?.LANDMARKS : null });
    s.add(this.built.group);

    // ── world + player ──
    const [sx, sz] = L.start.pos;
    if (worldM?.GameWorld) this.world = new worldM.GameWorld(ctx, { scene: s, collision: this.built.collision, seed: `${seed}|${planet.id}|${depth}` });
    else this.world = new MiniWorld(s, this.built.collision);
    let rig = null; try { rig = charM?.createHunter?.({}) || null; } catch (e) { console.warn('[dungeon] hunter rig failed', e); }
    if (playerM?.Player) { this.player = new playerM.Player(ctx, this.world, { x: sx, z: sz, rig: rig || undefined }); this.world.addEntity(this.player); }
    else { this.player = new MiniPlayer(ctx, sx, sz); this.world.addEntity(this.player); }
    this.player.facing = Math.PI; // face "up" the screen (−Z)

    // camera: A's rig if it exposes the expected API, else ours
    let rigCam = null;
    try {
      if (camM?.CameraRig) {
        const rig = new camM.CameraRig({ settings: ctx.settings, events: ctx.events, fov: 38 });
        if (rig.camera && rig.screenToGround && rig.follow) {
          this.camera = rig.camera; const player = this.player, world = this.world;
          rigCam = { rig, get yaw() { return rig.yaw; }, setBounds: (b) => rig.setBounds?.(b), update: (dt) => rig.update(dt, world.entities), snap: () => rig.follow(player, true), screenToGround: (x, y, o) => rig.screenToGround(x, y, o), setFraming: (t) => rig.setFraming?.(t), dispose: () => rig.dispose?.() };
          rig.follow(player, true);
        }
      }
    } catch (e) { console.warn('[dungeon] camera rig failed, using fallback', e); rigCam = null; }
    this.camRig = rigCam || new FollowCamera(this.camera, { events: ctx.events });
    this.world.cameraRig = this.camRig; this.camRig.snap?.(sx, sz);

    // ── enemies ──
    this.sys = null;
    try { if (sysM?.getEnemySystem && this.world.addEntity && worldM) this.sys = sysM.getEnemySystem(this.world, { depth: depth - 1, seed: L.attemptSeed }); } catch (e) { console.warn('[dungeon] enemy system unavailable', e); }

    // ── systems ──
    this.hazards = new HazardSystem(L, planet, { scene: s, events: ctx.events, materials });
    try { this.overlay = ovM?.PlayerOverlay ? new ovM.PlayerOverlay(s) : null; } catch (e) { console.warn('[dungeon] overlay failed', e); this.overlay = null; }
    this.pickups = new Pickups(s, ctx.events, this.built.collision);
    this.map = new MapState(L); this.map.visit(sx, sz, this.player.facing); this._frameRoom(L.startRoom);
    this.roomState = L.rooms.map((r) => ({ state: r.encounter ? 'idle' : 'clear', director: null, boss: null }));

    // ── meta / events ──
    const meta = ctx.meta;
    try { if (meta && !meta.run) meta.startRun({ planet: planet.id, seed: `${seed}|${depth}` }); ctx.events.emit('dungeon:depth', { depth }); } catch (e) { console.warn('[dungeon] meta run start failed', e); }
    const on = (t, f) => this.offs.push(ctx.events.on(t, f));
    on('encounter:clear', (p) => { const i = this.roomState.findIndex((r) => r.director && r.director === p?.director); if (i >= 0) this._roomCleared(i, true); });
    on('death', (p) => { const e = p?.entity; if (!e) return; const i = this.roomState.findIndex((r) => r.boss === e); if (i >= 0) this._bossDefeated(i); });
    on('boss:defeated', (p) => { const i = this.layout.bossRoom; if (this.roomState[i]?.state === 'active' && (!p?.boss || p.boss === this.roomState[i].boss)) this._bossDefeated(i); }); // C's boss.js owns the event
    on('player:death', () => { if (this.deathT < 0) this.deathT = 0; });
    on('loot:drop', (p) => { if (p?.item) this.pickups.spawn(p.item, p.pos || this.player.pos, p.rarityColor || 0xffd27a); });
    on('attack:start', (p) => { if (p?.entity === this.player) this._tryBreakNear(3.2, true); });

    this._installDebug(seed);
    ctx.events.emit('dungeon:enter', { planet: planet.id, seed, depth, layout: L });
    ctx.events.emit('ui:toast', { text: `${planet.name} — depth ${depth}` });
  }

  // ───────────────────────────────────────────────────────────── simulation
  fixedUpdate(dt) {
    if (!this.world) return;
    this.frame++;
    this.world.fixedUpdate(dt);
    if (!this.sys?.driven) this.sys?.fixedUpdate?.(dt);
    const p = this.player;
    this.hazards.fixedUpdate(dt, this.world.entities || [p], this.world.dealHit ? this.world : null);
    if (this.frame % 4 === 0) {
      const entered = this.map.visit(p.pos.x, p.pos.z, p.facing);
      if (entered != null && entered >= 0) { this.ctx.events.emit('room:enter', { room: this._roomInfo(entered) }); this._frameRoom(entered); }
    }
    if (this.ctx.engine?.manualStep) this.camRig.update(dt, p.pos.x, p.pos.z); // deterministic captures: camera advances per sim step
    this._encounters();
    this._interact();
    if (this.deathT >= 0 && !this.ended) { this.deathT += dt; if (this.deathT > 2.6) this._end('death'); }
  }
  hitstopUpdate(realDt) { this.world?.hitstopUpdate?.(realDt); }
  update(realDt) {
    if (!this.world) return;
    realDt = Math.min(0.1, Math.max(0, realDt || 0)); // rAF timestamps can precede the engine's start stamp → negative dt
    const fl = this.ctx.gfx?.flash; if (fl && fl.a > 1) fl.a = 0; // guard: a negative engine dt inflates the flash alpha (reported to lead)
    this.world.update(realDt);
    const p = this.player;
    if (!this.ctx.engine?.manualStep) this.camRig.update(realDt, p.pos.x, p.pos.z);
    this.built.update(realDt, p.pos.x, p.pos.z);
    this.hazards.update(realDt);
    this.pickups.update(realDt, p);
    const crig = this.camRig.rig; // A's CameraRig (occlusion ghost)
    if (crig) { this.overlay?.update(realDt, p, crig); p.rig?.setXray?.(!!crig.playerOccluded); }
    if (this.lighting) { this.lighting.updateShadowFollow(p.pos); this.lighting.update?.(realDt); }
    else { this.key.position.set(p.pos.x + this.keyDir.x, this.keyDir.y, p.pos.z + this.keyDir.z); this.key.target.position.set(p.pos.x, 0, p.pos.z); }
    this.tickMaterials?.(realDt);
  }

  // ───────────────────────────────────────────────────────────── encounters
  /** Clamp the camera focus to the current room so the void beyond the cut-away south walls is never framed. */
  _frameRoom(i) {
    const b = this.layout.rooms[i]?.bounds; if (!b) return;
    const MX = 9, MN = 4.5, MS = 7.5; const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    const ax = Math.max(0, (b.maxX - b.minX) / 2 - MX), minZ = b.minZ + MN, maxZ = b.maxZ - MS;
    const zc = minZ > maxZ ? (minZ + maxZ) / 2 : null; void cz;
    const bounds = { minX: cx - ax, maxX: cx + ax, minZ: zc ?? minZ, maxZ: zc ?? maxZ };
    this.camRig.setBounds?.(bounds);
  }
  _roomInfo(i) { const r = this.layout.rooms[i]; return { id: r.id, type: r.type, name: r.name, depth: this.layout.depth, mainIndex: r.mainIndex, bounds: r.bounds }; }
  _insideRoom(i, x, z) {
    const L = this.layout; const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL); if (L.cellRoom[cz * L.width + cx] !== i) return false;
    for (const d of L.rooms[i].doors) {
      if (Math.hypot(d.pos[0] - x, d.pos[1] - z) < ENTER_MARGIN) return false;
      // Doorway cells belong to the room, so distance alone could seal the gate with the player still on the
      // corridor side (playtest bug: locked out of the boss arena). Require the player to be well past the gate
      // plane along the door's outward axis before sealing.
      const o = DOOR_DIRS[d.dir]; if (!o) continue;
      const outward = (x - d.pos[0]) * o[0] + (z - d.pos[1]) * o[1], lateral = Math.abs((x - d.pos[0]) * o[1] - (z - d.pos[1]) * o[0]);
      if (lateral < 4 && outward > -ENTER_MARGIN) return false;
    }
    return true;
  }
  _encounters() {
    const p = this.player; if (!p.alive) return;
    const i = this.map.currentRoom; if (i < 0) return;
    const st = this.roomState[i]; if (st.state !== 'idle' || !this._insideRoom(i, p.pos.x, p.pos.z)) return;
    const room = this.layout.rooms[i];
    st.state = 'active'; this.built.setRoomLocked(i, true);
    this.ctx.events.emit('encounter:start', { room: this._roomInfo(i), encounter: room.encounter });
    if (room.encounter.tier === 'boss') return this._startBoss(i);
    const D = this.mods.dirM?.EncounterDirector;
    if (D && this.sys) {
      try {
        const e = room.encounter; const depth0 = this.layout.depth - 1;
        const pIdx = this._enemyPlanetIndex();
        const intensity = Math.max(0, Math.min(1, (e.budget - 5 - depth0 * 1.6) / 6 + (e.tier === 'elite' ? 0.35 : 0)));
        const pad = 2.5; const b = room.bounds;
        st.director = new D(this.world, { planet: pIdx, depth: depth0, intensity, waves: e.waves + (e.tier === 'elite' ? 1 : 0), area: { minX: b.minX + pad, minZ: b.minZ + pad, maxX: b.maxX - pad, maxZ: b.maxZ - pad }, room: this._roomInfo(i), seed: `${this.layout.attemptSeed}:${i}` }).start();
        if (!st.director.waveSize || st.director.log?.[0]?.placed === 0) { st.director.stop(); st.director = null; this._roomCleared(i, false); }
        return;
      } catch (err) { console.warn('[dungeon] director failed, clearing room', err); }
    }
    // no enemy module available: room resolves after a short beat so traversal still works
    st.state = 'active'; st.timer = 1.0;
    setTimeout(() => this._roomCleared(i, false), 600);
  }
  _enemyPlanetIndex() { const d = this.mods.sysM && this.mods.dirM; void d; return this.planet.index || 1; }
  _startBoss(i) {
    const room = this.layout.rooms[i]; const st = this.roomState[i]; const [bx, bz] = room.bossSpawn;
    let type = this.layout.bossId;
    try {
      if (this.sys && this.mods.bossM?.BOSS_DEFS) {
        if (!this.mods.bossM.BOSS_DEFS[type]) type = Object.keys(this.mods.bossM.BOSS_DEFS)[0]; // planets 2–3 bosses not authored yet
        st.boss = this.sys.spawnBoss(type, bx, bz, { depth: this.layout.depth - 1 });
      } else if (this.sys) st.boss = this.sys.spawn('brute', bx, bz, { kind: 'boss', hpMult: 6, depth: this.layout.depth - 1 });
    } catch (e) { console.warn('[dungeon] boss spawn failed', e); }
    this.ctx.events.emit('boss:start', { boss: st.boss, id: type, name: this.planet.bossName });
    if (st.boss) this.camRig.setFraming?.(st.boss);
    if (!st.boss) setTimeout(() => this._bossDefeated(i), 600);
  }
  _roomCleared(i, viaDirector) {
    const st = this.roomState[i]; if (st.state === 'clear') return; st.state = 'clear'; st.director = null;
    this.built.setRoomLocked(i, false); this.map.setCleared(i);
    for (const it of this.built.interactables) if (it.room === i && it.reward?.onClear) this.built.activateReward(it);
    if (!viaDirector) this.ctx.events.emit('room:clear', { room: this._roomInfo(i) });
    this.ctx.events.emit('ui:toast', { text: 'Chamber cleansed' });
  }
  _bossDefeated(i) {
    const st = this.roomState[i]; if (st.state === 'clear') return; st.state = 'clear';
    this.camRig.setFraming?.(null); this.built.setRoomLocked(i, false); this.built.unlockBossDoors(); this.map.setCleared(i); this.map.bossDefeated = true;
    for (const it of this.built.interactables) if (it.room === i && it.reward?.kind === 'boss_reward') this.built.activateReward(it);
    this.ctx.events.emit('room:clear', { room: this._roomInfo(i) });
    this.ctx.events.emit('ui:toast', { text: `${this.planet.bossName} has fallen — the Return Gate opens` });
  }

  // ───────────────────────────────────────────────────────────── interaction
  _interact() {
    const held = !!this.ctx.input?.held?.('interact'); const pressed = held && !this.interactHeld; this.interactHeld = held;
    const p = this.player;
    let best = null, bd = Infinity;
    for (const it of this.built.interactables) {
      if (!it.active || it.used) continue; const d = Math.hypot(it.pos[0] - p.pos.x, it.pos[1] - p.pos.z); if (d < it.radius && d < bd) { bd = d; best = it; }
    }
    if (best !== this.prompt) { this.prompt = best; this.ctx.events.emit('interact:prompt', best ? { kind: best.kind, pos: best.pos, text: promptText(best, this.map.bossDefeated) } : null); }
    if (!pressed || !best || !p.alive) return;
    this._use(best);
  }
  _use(it) {
    const ev = this.ctx.events, p = this.player;
    if (it.kind === 'portal') { if (!this.map.bossDefeated) { ev.emit('ui:toast', { text: 'The Return Gate is dormant.' }); return; } it.used = true; this._end('extract'); return; }
    if (it.kind === 'breakable') { this._breakWall(it); return; }
    it.used = true;
    if (it.kind === 'shrine') {
      p.hp = p.maxHp ?? p.hp; if (p.flasks !== undefined && p.T?.flask) p.flasks = p.T.flask.charges;
      ev.emit('shrine:use', { pos: it.pos }); ev.emit('ui:toast', { text: 'The Ember Shrine restores you.' });
      if (it.mesh.userData.crystal) it.mesh.userData.crystal.visible = false;
      return;
    }
    ev.emit('chest:open', { pos: { x: it.pos[0], y: 0.6, z: it.pos[1] }, kind: it.kind, rarityBias: it.reward?.rarityBias || 0 });
    if (it.kind === 'secret_cache' || it.kind === 'vault_chest') this.pickups.spawn({ tag: this.planet.id === 'varn' ? 'archive_fragment' : 'lore_page', count: 1, planet: this.planet.id }, { x: it.pos[0], z: it.pos[1] }, 0x3fe3ff);
    if (it.reward?.rarityBias >= 2) ev.emit('chest:open', { pos: { x: it.pos[0], y: 0.6, z: it.pos[1] }, kind: it.kind, bonus: true }); // secrets/bosses pay double
  }
  _tryBreakNear(range, needFacing) {
    const p = this.player;
    for (const it of this.built.interactables) {
      if (it.kind !== 'breakable' || it.used) continue;
      const dx = it.pos[0] - p.pos.x, dz = it.pos[1] - p.pos.z, d = Math.hypot(dx, dz); if (d > range) continue;
      if (needFacing && (dx * Math.sin(p.facing) + dz * Math.cos(p.facing)) / (d || 1) < 0.3) continue;
      this._breakWall(it);
    }
  }
  _breakWall(it) {
    if (!this.built.breakWall(it.breakable)) return; it.used = true;
    this.ctx.events.emit('camera:shake', { strength: 0.35, duration: 0.25 });
    this.ctx.events.emit('secret:found', { room: it.breakable.secretRoom, pos: it.pos });
    this.ctx.events.emit('ui:toast', { text: 'A hidden passage crumbles open.' });
  }
  _end(kind) {
    if (this.ended) return; this.ended = true;
    const L = this.layout;
    const result = { outcome: kind === 'extract' ? 'victory' : 'death', planet: L.planet, seed: L.seed, depth: L.depth, explored: Math.round(this.map.exploredFraction() * 100) / 100, roomsCleared: this.roomState.filter((r) => r.state === 'clear').length, bossDefeated: this.map.bossDefeated };
    if (kind === 'extract') this.ctx.events.emit('run:extract', { result });
    this.ctx.events.emit('dungeon:exit', { result });
    Promise.resolve().then(() => this.ctx.scenes.go('hub', { result })).catch((e) => console.error('[dungeon] could not return to hub', e));
  }

  // ───────────────────────────────────────────────────────────── debug / UI API
  getMapState() { return this.map.getMapState(); }
  _installDebug(seed) {
    if (typeof window === 'undefined' || !window.__game) return;
    const self = this;
    window.__game.dungeon = {
      get layout() { return self.layout; }, seed, scene: self,
      getMapState: () => self.map.getMapState(),
      revealMap: () => { self.map.revealAll(); return self.map.getMapState(); },
      /** Teleport to room i (centre-most open floor cell or its spawn/start). opts.clear marks it cleared first. */
      teleportToRoom(i, opts = {}) {
        const r = self.layout.rooms[i]; if (!r) return null;
        if (opts.clear && self.roomState[i].state !== 'clear') self.roomState[i].state = 'clear', self.map.setCleared(i);
        const pt = r.startPos || roomFocus(self.layout, r);
        const p = self.player; const res = self.world.collision.resolve(pt[0], pt[1], p.radius || 0.4); p.pos.set(res.x, 0, res.z); p.vel?.set(0, 0, 0); p.moveVel?.set(0, 0, 0);
        self._frameRoom(i); self.camRig.snap?.(res.x, res.z); self.map.visit(res.x, res.z, p.facing); return [res.x, res.z];
      },
      teleport(x, z) { const p = self.player; p.pos.set(x, 0, z); self.camRig.snap?.(x, z); self.map.visit(x, z, p.facing); },
      clearRoom(i = self.map.currentRoom) { const st = self.roomState[i]; if (!st) return; if (self.sys) for (const e of [...(self.sys.list || [])]) if (e.alive) e.die?.(null, 'debug'); if (st.director) st.director.stop(); if (self.layout.rooms[i].type === 'boss') self._bossDefeated(i); else self._roomCleared(i, false); },
      roomStates: () => self.roomState.map((r, i) => ({ id: i, type: self.layout.rooms[i].type, state: r.state })),
      interact: () => { const p = self.player; let best = null, bd = Infinity; for (const it of self.built.interactables) { if (!it.active || it.used) continue; const d = Math.hypot(it.pos[0] - p.pos.x, it.pos[1] - p.pos.z); if (d < it.radius && d < bd) { bd = d; best = it; } } if (best) self._use(best); return best?.kind || null; },
      stats: () => ({ rooms: self.layout.rooms.length, hash: self.layout.hash, lightsActive: self.built.lights.lights.filter((l) => l.intensity > 0.05).length, visibleRooms: self.built.rooms.filter((r) => r.group.visible).length }),
    };
  }

  exit() {
    for (const off of this.offs) off?.(); this.offs = [];
    try { this.sys?.dispose?.(); } catch (e) { console.warn(e); }
    try { this.world?.dispose?.(); } catch (e) { console.warn(e); }
    this.hazards?.dispose(); this.pickups?.dispose(); this.overlay?.dispose?.(); this.built?.dispose(); this.camRig?.dispose?.();
    if (this._prevExposure !== undefined && this.ctx.gfx?.renderer) this.ctx.gfx.renderer.toneMappingExposure = this._prevExposure;
    this.key?.shadow?.map?.dispose(); this.lighting?.dispose?.();
    if (typeof window !== 'undefined' && window.__game?.dungeon?.scene === this) delete window.__game.dungeon;
    this.scene.clear(); this.world = null;
  }
}

function promptText(it, bossDown) {
  return { chest: 'Open cache', vault_chest: 'Open reliquary', secret_cache: 'Open hidden cache', elite_chest: 'Claim trophy', clear_chest: 'Open cache', boss_reward: 'Claim the Sovereign’s ember', shrine: 'Kneel at the Ember Shrine', portal: bossDown ? 'Return to The Last Ember' : 'The gate is dormant', breakable: 'Break the cracked wall' }[it.kind] || 'Interact';
}
function roomFocus(L, r) {
  // walkable cell closest to the room centre (deterministic)
  let best = null, bd = Infinity; const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) {
    const i = y * L.width + x; if (L.cellRoom[i] !== r.id) continue; const t = L.tiles[i]; if (t !== 1 && t !== 7 && t !== 4) continue;
    if (L.landmarks.some((m) => m.cell[0] === x && m.cell[1] === y) || L.props.some((m) => m.cell[0] === x && m.cell[1] === y)) continue;
    const d = (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2; if (d < bd) { bd = d; best = [(x + 0.5) * CELL, (y + 0.5) * CELL]; }
  }
  return best || r.center;
}

// ───────────────────────────────────────────────────────────── fallbacks (only used if A's modules are missing)
class MiniWorld {
  constructor(scene, collision) { this.scene = scene; this.collision = collision; this.entities = []; this.enemies = []; this.player = null; this.time = 0; }
  addEntity(e) { this.entities.push(e); if (e.kind === 'player') this.player = e; if (e.root) this.scene.add(e.root); return e; }
  fixedUpdate(dt) { this.time += dt; for (const e of this.entities) { e.fixedUpdate?.(dt, this); const r = this.collision.move(e.pos.x, e.pos.z, e.radius, e.vel.x * dt, e.vel.z * dt); e.pos.x = r.x; e.pos.z = r.z; } }
  update(dt) { for (const e of this.entities) { e.root?.position.set(e.pos.x, 0, e.pos.z); if (e.root) e.root.rotation.y = e.facing; } }
  dispose() { for (const e of this.entities) e.root?.removeFromParent(); }
}
class MiniPlayer {
  constructor(ctx, x, z) {
    this.ctx = ctx; this.kind = 'player'; this.team = 'player'; this.id = 'player'; this.pos = new THREE.Vector3(x, 0, z); this.vel = new THREE.Vector3(); this.radius = 0.4; this.facing = 0; this.alive = true; this.hp = this.maxHp = 100;
    this.root = new THREE.Mesh(new THREE.CapsuleGeometry(0.4, 1.0, 6, 12), new THREE.MeshStandardMaterial({ color: 0x8899aa })); this.root.geometry.translate(0, 0.9, 0); this.root.castShadow = true;
  }
  fixedUpdate() { const m = this.ctx.input.moveVector(); this.vel.set(m.x * 7, 0, -m.y * 7); if (Math.hypot(m.x, m.y) > 0.1) this.facing = Math.atan2(m.x, -m.y); }
  takeHit(hit) { this.hp -= hit.damage || 0; if (this.hp <= 0 && this.alive) { this.alive = false; this.ctx.events.emit('player:death', { entity: this }); } return { damage: hit.damage, killed: !this.alive }; }
}
