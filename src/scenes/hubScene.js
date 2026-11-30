// THE LAST EMBER — hub sanctuary (owner H). A derelict station deck around a reactor heart that rekindles with
// progression (ctx.meta hub stage). Stations: Astrolabe console + departure gate (north), Forge/Ysolde (west),
// Quartermaster/Mox (east), Archive/Pell quest board (south-west), training corner → combat lab (south-east), stash.
// The player walks with A's Player/GameWorld/CameraRig (combat inputs are filtered out; nothing can hurt you here).
// Built from D's kit + THEMES.ember when available; every piece has a primitive fallback.
import * as THREE from 'three';
import { CollisionWorld } from '../core/collision.js';
import { RNG } from '../core/rng.js';
import { createYsolde, createMox, createPell, createDummy } from '../ui/hub/npcs.js';

const MODS = import.meta.glob(['../art/env/themes.js', '../art/env/kit.js', '../art/env/geo.js', '../art/env/lighting.js', '../art/env/atmosphere.js', '../art/env/landmarks.js', '../art/materials/index.js', '../art/characters/hunter.js', '../art/characters/weapons.js', '../game/world.js', '../game/player/player.js', '../render/camera.js']);
const load = async (p) => { const f = MODS[p]; if (!f) return null; try { return await f(); } catch (e) { console.warn('[hub] optional module failed', p, e); return null; } };

const B = { minX: -18, maxX: 18, minZ: -15, maxZ: 13 };
const REACTOR = { x: 0, z: -3, r: 4.9 };
const GATE = { x: 0, z: -15 };
const COMBAT_ACTIONS = new Set(['attack', 'heavy', 'special', 'ranged', 'heal', 'swap']);
const PLANET_COLOR = { kharon: 0xff7a1a, ilyth: 0x3fe3ff, varn: 0xa46bff };

export class HubScene {
  constructor(ctx) {
    this.ctx = ctx; this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.5, 200);
    this.disposables = []; this.unsub = []; this.npcs = []; this.interactables = []; this.active = null; this.course = null; this.t = 0; this.gateT = 0; this.departing = false;
    this._look = new THREE.Vector3();
  }

  async enter(params = {}) {
    const ctx = this.ctx; if (params.result && !params.from) params = { ...params, from: 'run', outcome: params.result.outcome }; this.params = params; const rng = new RNG('last-ember'); this.rng = rng;
    const [themes, kit, geo, lighting, atmo, landmarks, mats, hunter, weapons, worldMod, playerMod, camMod] = await Promise.all(
      ['../art/env/themes.js', '../art/env/kit.js', '../art/env/geo.js', '../art/env/lighting.js', '../art/env/atmosphere.js', '../art/env/landmarks.js', '../art/materials/index.js', '../art/characters/hunter.js', '../art/characters/weapons.js', '../game/world.js', '../game/player/player.js', '../render/camera.js'].map(load));
    this.mats = mats; this.kit = kit;
    const meta = ctx.ui?.meta; await meta?.ready;
    this.stage = meta ? meta.stage() : 0; this.perks = meta ? meta.hubPerks() : { stations: ['astrolabe', 'quartermaster', 'forge', 'archive'], npcs: ['mox', 'ysolde', 'pell'] };
    const theme = themes?.THEMES?.ember || null; this.theme = theme;
    let M = null; try { M = theme && mats ? mats.getThemeMaterials(theme) : null; } catch (e) { console.warn('[hub] materials', e); }
    this.M = M || this._fallbackMats();
    // ---- collision: deck rectangle walkable
    const col = new CollisionWorld({ cellSize: 2, width: 22, height: 18, originX: -22, originZ: -18 }); col.solid.fill(1);
    for (let cz = 0; cz < 18; cz++) for (let cx = 0; cx < 22; cx++) { const [x, z] = col.cellCenter(cx, cz); if (x > B.minX && x < B.maxX && z > B.minZ && z < B.maxZ) col.setCell(cx, cz, false); }
    this.col = col;
    // ---- geometry
    const statics = new THREE.Group(); statics.name = 'hubStatic'; this.occluders = [];
    this._buildShell(statics, kit, rng);
    this._buildStations(statics, kit, rng);
    const merged = geo?.mergeStatic ? geo.mergeStatic(statics) : statics; this.scene.add(merged); this.staticRoot = merged;
    this.occluders = []; merged.traverse((o) => { if (o.userData.occluder && o !== merged) this.occluders.push(o); });
    this._buildReactor(landmarks, rng);
    this._buildGateFx();
    this._buildNpcs();
    // ---- lighting
    this.lighting = null;
    if (lighting?.applyLighting && theme) { try { this.lighting = lighting.applyLighting(this.scene, theme, { bounds: B, renderer: ctx.gfx?.renderer, shadowHalf: 16, maxPracticals: 7 }); } catch (e) { console.warn('[hub] lighting failed', e); } }
    if (!this.lighting) this._fallbackLights();
    this.scene.userData.grade = { ...(this.scene.userData.grade || {}), uVignette: 0.42 };
    if (atmo?.createParticles && theme) { try { this.particles = atmo.createParticles(theme, rng.fork('p'), { bounds: B, floorY: -0.2, count: 140 + this.stage * 40 }); this.scene.add(this.particles); } catch (e) { console.warn(e); } }
    // ---- player
    const spawn = params.spawn === 'reactor' ? { x: 0, z: 3.4 } : params.from === 'run' ? { x: 0, z: -10.5 } : { x: 0, z: 6.5 };
    this.cameraRig = camMod?.CameraRig ? new camMod.CameraRig({ settings: ctx.settings, events: ctx.events, distance: 19 }) : null;
    if (this.cameraRig) this.camera = this.cameraRig.camera;
    if (worldMod?.GameWorld && playerMod?.Player) {
      try {
        this.world = new worldMod.GameWorld(ctx, { scene: this.scene, collision: col, rng: rng.fork('world'), cameraRig: this.cameraRig });
        let rig = null; if (hunter?.createHunter) { try { rig = hunter.createHunter({}); } catch (e) { console.warn('[hub] hunter', e); } }
        this.player = new playerMod.Player(ctx, this.world, { x: spawn.x, z: spawn.z, rig, weaponFactory: weapons?.createWeaponModel });
        this.player.facing = params.from === 'run' ? 0 : Math.PI; this.player.godMode = true;
        this.world.addEntity(this.player);
      } catch (e) { console.warn('[hub] GameWorld/Player unavailable, using simple walker', e); this.world = null; this.player = null; }
    }
    if (!this.player) this._simpleWalker(spawn);
    if (this.cameraRig) { this.cameraRig.follow(this.player); this.cameraRig.setBounds({ minX: B.minX + 7, maxX: B.maxX - 7, minZ: B.minZ + 4, maxZ: B.maxZ - 3 }); this.cameraRig.setOccluders(this.occluders); }
    // ---- events / UI
    this.unsub.push(ctx.events.on('hub:depart', (p) => this.setCourse(p)));
    this.unsub.push(ctx.events.on('hub:stage', () => this._applyStage(true)));
    this.unsub.push(ctx.events.on('meta:changed', (p) => { if (p?.reason === 'hub') this._applyStage(true); }));
    ctx.ui?.setMode?.('hub');
    this._applyStage(false);
    const ui = ctx.ui;
    if (ui) {
      if (params.from === 'run') { if (params.shown) { meta?.autosave(); ui.toast('Progress saved', { title: 'Welcome back, Warden' }); } else setTimeout(() => ui.open('runEnd', { preview: true, summary: meta?.m?.lastRunSummary, outcome: params.outcome || (meta?.m?.lastRunSummary?.died === false ? 'victory' : 'death'), planet: params.result?.planet, depth: params.result?.depth, bossKilled: !!params.result?.bossDefeated, rooms: params.result?.roomsCleared }), 300); }
      else if (params.from === 'new') setTimeout(() => ui.toast('The station is cold. Find Mox by the cargo racks — then the Astrolabe.', { title: 'The Last Ember', duration: 5 }), 600);
      setTimeout(() => ui.hud?.banner?.('The Last Ember', meta ? `Stage ${this.stage} · ${meta.stageInfo().name}` : 'Sanctuary'), 200);
    }
    if (window.__game) window.__game.hub = { scene: this, setCourse: (p, s) => this.setCourse({ planet: p, seed: s }), depart: () => this.depart(), interact: (id) => this.interactables.find((i) => i.id === id)?.action(), teleport: (x, z) => { this.player.pos.set(x, 0, z); this.cameraRig?.follow(this.player); } };
  }

  // ---------------------------------------------------------------- building
  _fallbackMats() {
    const m = (o) => { const x = new THREE.MeshStandardMaterial(o); this.disposables.push(x); return x; };
    const glow = m({ color: 0x200800, emissive: 0xff7a1a, emissiveIntensity: 2.5 });
    return { floor: m({ color: 0x3a3d43, roughness: 0.8, metalness: 0.2 }), floorAlt: m({ color: 0x33363c, roughness: 0.8 }), wall: m({ color: 0x1f2227, roughness: 0.85 }), coping: m({ color: 0x4a4e55, roughness: 0.6, metalness: 0.5 }),
      metal: m({ color: 0x6b5541, metalness: 0.85, roughness: 0.45 }), metalDark: m({ color: 0x2c2f35, metalness: 0.7, roughness: 0.5 }), glow, energy: m({ color: 0x001018, emissive: 0x3fe3ff, emissiveIntensity: 2.5 }), carved: m({ color: 0x2a2d33, roughness: 0.8 }), screen: m({ color: 0x001018, emissive: 0x3fe3ff, emissiveIntensity: 1.2 }) };
  }
  _box(parent, w, h, d, mat, x, y, z, ry = 0) { const g = new THREE.BoxGeometry(w, h, d); this.disposables.push(g); const o = new THREE.Mesh(g, mat); o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = o.receiveShadow = true; parent.add(o); return o; }
  _place(parent, obj, x, z, ry = 0, collide = true) {
    obj.position.set(x, 0, z); obj.rotation.y = ry; parent.add(obj);
    if (collide && obj.userData.collider) { const c = obj.userData.collider; this.col.circles.push({ x: x + c.x, z: z + c.z, r: c.r }); }
    return obj;
  }
  _buildShell(g, K, rng) {
    const M = this.M; const th = this.theme;
    // floor
    const cells = [];
    for (let x = B.minX + 1; x < B.maxX; x += 2) for (let z = B.minZ + 1; z < B.maxZ; z += 2) {
      const d = Math.hypot(x - REACTOR.x, z - REACTOR.z); if (d < 4.2) continue;
      cells.push({ x, z, variant: d < 7.5 ? 'alt' : (Math.abs(x) <= 1 && z < -6) ? 'carved' : rng.chance(0.08) ? 'cracked' : 'plain' });
    }
    if (K?.floorField && th) g.add(K.floorField(th, rng.fork('floor'), { cells }));
    else { const f = this._box(g, B.maxX - B.minX, 0.3, B.maxZ - B.minZ, M.floor, 0, -0.15, (B.minZ + B.maxZ) / 2); f.castShadow = false; }
    // perimeter: tall north/side walls, low south parapet (keeps the camera view clear)
    const wallAt = (x, z, len, h, ry, opts = {}) => {
      let w; if (K?.wall && th) w = K.wall(th, rng, { length: len, height: h, panel: h >= 3, runes: opts.runes }); else { w = new THREE.Group(); this._box(w, len, h, 0.8, M.wall, 0, h / 2, 0); if (h > 2.5) w.userData.occluder = true; }
      w.position.set(x, 0, z); w.rotation.y = ry; g.add(w);
      const hl = len / 2, ht = 0.45; if (Math.abs(Math.sin(ry)) > 0.5) this.col.boxes.push({ minX: x - ht, maxX: x + ht, minZ: z - hl, maxZ: z + hl }); else this.col.boxes.push({ minX: x - hl, maxX: x + hl, minZ: z - ht, maxZ: z + ht });
    };
    for (const x of [-15, -9, 9, 15]) wallAt(x, B.minZ - 0.4, 6, 5, 0, { runes: Math.abs(x) === 9 });
    wallAt(-4.5, B.minZ - 0.4, 3, 5, 0); wallAt(4.5, B.minZ - 0.4, 3, 5, 0);
    for (const z of [-12, -6, 0, 6, 10.5]) { const len = z === 10.5 ? 5 : 6; wallAt(B.minX - 0.4, z, len, 3, Math.PI / 2); wallAt(B.maxX + 0.4, z, len, 3, -Math.PI / 2); }
    for (const x of [-15, -9, -3, 3, 9, 15]) wallAt(x, B.maxZ + 0.4, 6, 1.2, Math.PI);
    // corner + mid pillars
    for (const [x, z] of [[B.minX, B.minZ], [B.maxX, B.minZ], [B.minX, B.maxZ], [B.maxX, B.maxZ], [B.minX, -3], [B.maxX, -3]]) {
      let p; if (K?.pillar && th) p = K.pillar(th, rng, { height: z === B.maxZ ? 2 : 5.5, width: 1.6 }); else { p = new THREE.Group(); this._box(p, 1.4, 5, 1.4, M.wall, 0, 2.5, 0); }
      p.position.set(x, 0, z); g.add(p); if (z !== B.maxZ) p.userData.occluder = true; this.col.circles.push({ x, z, r: 0.9 });
    }
    // conduits along the side walls (cold → glowing by stage handled by lights; geometry static)
    if (K?.emberConduit && th) for (const s of [-1, 1]) { const c = K.emberConduit(th, rng, { length: 8, y: 0.45 }); c.position.set(s * (B.maxX - 1.1), 0, 4); c.rotation.y = Math.PI / 2; g.add(c); this.col.boxes.push({ minX: s * (B.maxX - 1.1) - 0.4, maxX: s * (B.maxX - 1.1) + 0.4, minZ: 0, maxZ: 8 }); }
    // hanging chains and banners for verticality
    if (K?.chain && th) for (const [x, z] of [[-6, -13.5], [6, -13.5], [-16.5, 2], [16.5, 2]]) { const c = K.chain(th, rng, { length: 3, top: 6 }); c.position.set(x, 0, z); g.add(c); }
    if (K?.banner && th) for (const [x, rz] of [[-12, 0], [12, 0]]) { const b = K.banner(th, rng, { height: 3, width: 1.2, top: 5 }); b.position.set(x, 0, B.minZ + 0.5); b.rotation.y = rz; g.add(b); }
    // ring railing around the reactor (low, breaks the floor/drum edge); leaves a south gap to the rekindle console
    const railMat = M.metal; const rr = 5.2; const segs = 18;
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * Math.PI * 2, a1 = ((i + 1) / segs) * Math.PI * 2; const am = (a0 + a1) / 2;
      if (Math.abs(Math.atan2(Math.sin(am - Math.PI / 2), Math.cos(am - Math.PI / 2))) < 0.3) continue; // gap facing +Z
      const x = REACTOR.x + Math.cos(am) * rr, z = REACTOR.z + Math.sin(am) * rr; const len = 2 * rr * Math.sin(Math.PI / segs);
      const bar = this._box(g, len, 0.08, 0.08, railMat, x, 0.95, z, -am + Math.PI / 2); void bar;
      this._box(g, 0.1, 0.95, 0.1, railMat, REACTOR.x + Math.cos(a0) * rr, 0.475, REACTOR.z + Math.sin(a0) * rr);
    }
    this.col.circles.push({ x: REACTOR.x, z: REACTOR.z, r: REACTOR.r });
  }
  _buildStations(g, K, rng) {
    const M = this.M, th = this.theme, has = (s) => !this.perks?.stations || this.perks.stations.includes(s);
    const kitOr = (fn, opts, fb) => (K?.[fn] && th ? K[fn](th, rng, opts) : fb());
    const consoleFb = () => { const o = new THREE.Group(); this._box(o, 1.2, 1, 0.8, M.metalDark, 0, 0.5, 0); this._box(o, 1.1, 0.05, 0.7, M.screen, 0, 1.03, 0.05); o.userData.collider = { x: 0, z: 0, r: 0.6 }; return o; };
    // Astrolabe console (north, east of the gate)
    this._place(g, kitOr('consoleProp', {}, consoleFb), 3.6, -12.2, -0.5);
    this._place(g, kitOr('consoleProp', {}, consoleFb), -3.6, -12.2, 0.5);
    // Forge (west)
    const forgeOn = has('forge');
    this._place(g, kitOr('machinery', {}, () => { const o = new THREE.Group(); this._box(o, 2, 2, 1.6, M.metalDark, 0, 1, 0); o.userData.collider = { x: 0, z: 0, r: 1.1 }; return o; }), -15.3, -7.5, Math.PI / 2);
    const anvil = new THREE.Group(); this._box(anvil, 0.6, 0.55, 0.5, M.metalDark, 0, 0.275, 0); this._box(anvil, 1.1, 0.25, 0.42, M.metal, 0, 0.67, 0); this._box(anvil, 0.35, 0.18, 0.3, M.metal, 0.62, 0.7, 0);
    this._place(g, anvil, -12.6, -7.2, 0.3, false); this.col.circles.push({ x: -12.6, z: -7.2, r: 0.6 });
    if (K?.brazier && th && forgeOn) for (const [x, z] of [[-15.6, -3.8], [-10.2, -9.4]]) this._place(g, K.brazier(th, rng, { light: true, priority: 2 }), x, z);
    this._power(g, K, rng, has);
    // Quartermaster (east): cargo racks + console
    this._place(g, kitOr('consoleProp', {}, consoleFb), 14.8, -5.2, -Math.PI / 2);
    for (const [x, z, s, r] of [[15.6, -8.6, 1.1, 0.2], [14.3, -9.4, 0.9, -0.3], [15.5, -9.2, 0.7, 0.6], [16.0, -1.8, 1.0, 0.1], [14.9, -1.4, 0.75, -0.4]]) {
      const c = new THREE.Group(); this._box(c, s, s * 0.8, s, M.carved || M.wall, 0, s * 0.4, 0); this._box(c, s + 0.04, 0.06, s + 0.04, M.metal, 0, s * 0.8, 0); this._box(c, s + 0.04, 0.06, s + 0.04, M.metal, 0, 0.06, 0);
      this._place(g, c, x, z, r, false); this.col.circles.push({ x, z, r: s * 0.6 });
    }
    // Archive (south-west): monolith + shelves + quest board console
    const archOn = has('archive');
    this._place(g, kitOr('monolith', { height: 3.2 }, () => { const o = new THREE.Group(); this._box(o, 1.2, 3.2, 0.6, M.wall, 0, 1.6, 0); o.userData.collider = { x: 0, z: 0, r: 0.7 }; return o; }), -16.2, 8.2, Math.PI / 2);
    for (const [x, z] of [[-16.6, 4.2], [-16.6, 11.4]]) { const sh = new THREE.Group(); this._box(sh, 0.7, 2.4, 2.4, M.metalDark, 0, 1.2, 0); for (let i = 0; i < 4; i++) this._box(sh, 0.5, 0.42, 2.1, i % 2 ? M.carved || M.wall : M.coping || M.metal, 0.08, 0.35 + i * 0.55, 0); this._place(g, sh, x, z, 0, false); this.col.boxes.push({ minX: x - 0.4, maxX: x + 0.4, minZ: z - 1.25, maxZ: z + 1.25 }); }
    this._place(g, kitOr('consoleProp', {}, consoleFb), -12.4, 11.2, Math.PI);
    // Training corner (south-east)
    if (K?.banner && th) { const b = K.banner(th, rng, { height: 2.4, width: 1, top: 3.8 }); b.position.set(16.5, 0, 11.6); g.add(b); }
    if (K?.rubble && th) for (const [x, z] of [[-6, -13.4], [16.4, 6.2], [-16.4, -12.4]]) this._place(g, K.rubble(th, rng, { radius: 0.9, count: 6 }), x, z, 0, false);
    // stash chest
    const chest = new THREE.Group(); this._box(chest, 1.3, 0.6, 0.8, M.metalDark, 0, 0.3, 0); this._box(chest, 1.36, 0.08, 0.86, M.metal, 0, 0.62, 0); this._box(chest, 0.2, 0.12, 0.05, M.energy, 0, 0.45, 0.42);
    this._place(g, chest, -5.2, 11.4, 0, false); this.col.boxes.push({ minX: -5.9, maxX: -4.5, minZ: 11, maxZ: 11.8 });
    // statues flanking the gate
    if (K?.statue && th) for (const s of [-1, 1]) { const st = K.statue(th, rng, { height: 4.2 }); st.position.set(s * 6.5, 0, -13.2); st.rotation.y = 0; g.add(st); st.userData.occluder = true; this.col.circles.push({ x: s * 6.5, z: -13.2, r: 0.9 }); }
    // light markers for practicals (only for online stations)
    const mark = (x, y, z, color, intensity, distance, priority) => { const o = new THREE.Object3D(); o.position.set(x, y, z); o.userData.lightSpec = { color, intensity, distance, decay: 1.6, priority, flicker: false, minSpacing: 3 }; g.add(o); };
    mark(0, 3, -12.5, 0x3fe3ff, 4, 10, 3);                // astrolabe
    mark(14.2, 2.6, -5, 0xffb070, 4, 9, 2);                // quartermaster lamp
    if (forgeOn) mark(-13, 2.2, -6.5, 0xff7a1a, 6, 10, 3);
    if (archOn) mark(-13.5, 2.6, 8.5, 0xffc080, 4, 9, 2);
    mark(13, 2.8, 9, 0x9fd8ff, 2.5, 8, 1);                 // training corner
  }
  /** Power conduits from the reactor to each station + station dais pads. Online stations glow (cyan), offline stay dark. */
  _power(g, K, rng, has) {
    const M = this.M; const mk = (o) => { const m = new THREE.MeshStandardMaterial(o); this.disposables.push(m); return m; };
    const on = mk({ color: 0x001018, emissive: 0x3fe3ff, emissiveIntensity: 2.2, roughness: 0.4 }), off = mk({ color: 0x15181c, emissive: 0x401008, emissiveIntensity: 0.35, roughness: 0.6 });
    const warm = mk({ color: 0x200800, emissive: 0xff7a1a, emissiveIntensity: 2.4 });
    const stations = [
      { x: 0, z: -11.4, on: true, r: 1.9 }, { x: -12, z: -6.2, on: has('forge'), r: 2.1, warm: true }, { x: 12.4, z: -6.2, on: true, r: 2.0 },
      { x: -12.2, z: 9, on: has('archive'), r: 2.0 }, { x: 13.1, z: 8.6, on: true, r: 1.8 }, { x: -5.2, z: 9.9, on: true, r: 1.3 }, { x: 0, z: 6.5, on: true, r: 2.2, landing: true },
    ];
    for (const st of stations) {
      const mat = st.on ? (st.warm ? warm : on) : off;
      // dais: bronze-rimmed plate + inset light ring (shape + light, not colour alone: offline rings are dark)
      const plate = new THREE.CylinderGeometry(st.r, st.r + 0.12, 0.08, 40); const ring = new THREE.TorusGeometry(st.r - 0.28, 0.035, 6, 48); const rim = new THREE.TorusGeometry(st.r + 0.06, 0.05, 6, 48);
      this.disposables.push(plate, ring, rim);
      const pm = new THREE.Mesh(plate, M.floorAlt || M.floor); pm.position.set(st.x, 0.04, st.z); pm.receiveShadow = true; g.add(pm);
      const rm = new THREE.Mesh(ring, mat); rm.rotation.x = Math.PI / 2; rm.position.set(st.x, 0.09, st.z); g.add(rm);
      const bm = new THREE.Mesh(rim, M.metal); bm.rotation.x = Math.PI / 2; bm.position.set(st.x, 0.06, st.z); g.add(bm);
      if (st.landing) { for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; this._box(g, 0.5, 0.03, 0.12, mat, st.x + Math.cos(a) * (st.r - 0.75), 0.09, st.z + Math.sin(a) * (st.r - 0.75), -a); } }
      // conduit from the reactor rim to the dais
      const dx = st.x - REACTOR.x, dz = st.z - REACTOR.z, L = Math.hypot(dx, dz); const ux = dx / L, uz = dz / L;
      const a0 = 5.6, a1 = L - st.r - 0.1; if (a1 <= a0) continue;
      const len = a1 - a0, cx = REACTOR.x + ux * (a0 + len / 2), cz = REACTOR.z + uz * (a0 + len / 2), ry = Math.atan2(ux, uz);
      const body = this._box(g, 0.34, 0.1, len, M.metalDark || M.metal, cx, 0.05, cz, ry); body.castShadow = false;
      const strip = this._box(g, 0.08, 0.03, len - 0.2, mat, cx, 0.11, cz, ry); strip.castShadow = false;
      for (let t = a0 + 1; t < a1 - 0.5; t += 2.2) this._box(g, 0.48, 0.14, 0.16, M.metal, REACTOR.x + ux * t, 0.07, REACTOR.z + uz * t, ry);
    }
    // south-wall dressing: crate stacks, consoles and lamp posts so the arrival area isn't empty
    for (const [x, z, sz, r] of [[8.5, 11.6, 0.9, 0.2], [9.5, 11.7, 0.7, -0.3], [-9, 11.6, 0.8, 0.4], [16, 4.4, 0.8, 0.1], [-16.2, -0.2, 0.9, -0.2]]) {
      const c = new THREE.Group(); this._box(c, sz, sz * 0.8, sz, M.carved || M.wall, 0, sz * 0.4, 0); this._box(c, sz + 0.04, 0.06, sz + 0.04, M.metal, 0, sz * 0.8, 0);
      this._place(g, c, x, z, r, false); this.col.circles.push({ x, z, r: sz * 0.6 });
    }
    for (const [x, z] of [[-4, 4.5], [4, 4.5], [-7.5, -11], [7.5, -11]]) {
      const lp = new THREE.Group(); this._box(lp, 0.14, 2.6, 0.14, M.metal, 0, 1.3, 0); this._box(lp, 0.5, 0.1, 0.5, M.metalDark || M.metal, 0, 0.05, 0); this._box(lp, 0.34, 0.22, 0.34, on, 0, 2.7, 0);
      this._place(g, lp, x, z, 0, false); this.col.circles.push({ x, z, r: 0.25 });
    }
  }
  _buildReactor(landmarks, rng) {
    const th = this.theme;
    if (landmarks?.reactor && th) { try { const r = landmarks.reactor(th, rng); r.position.set(REACTOR.x, 0, REACTOR.z); this.scene.add(r); this.reactorBase = r; } catch (e) { console.warn('[hub] reactor landmark', e); } }
    if (!this.reactorBase) { const g = new THREE.CylinderGeometry(4.2, 4.4, 1.6, 16); this.disposables.push(g); const m = new THREE.Mesh(g, this.M.metalDark); m.position.set(REACTOR.x, 0.8, REACTOR.z); this.scene.add(m); }
    // The heart: floating core + counter-rotating rings; brightness/colour follow the hub stage.
    const heart = new THREE.Group(); heart.position.set(REACTOR.x, 3.6, REACTOR.z); this.scene.add(heart); this.heart = heart;
    const coreG = new THREE.IcosahedronGeometry(0.9, 2); const shellG = new THREE.IcosahedronGeometry(1.25, 1); this.disposables.push(coreG, shellG);
    this.coreMat = new THREE.MeshStandardMaterial({ color: 0x220800, emissive: 0xff7a1a, emissiveIntensity: 1, roughness: 0.4 });
    this.shellMat = new THREE.MeshStandardMaterial({ color: 0x5b4a3a, metalness: 0.9, roughness: 0.35, wireframe: true, emissive: 0x401000, emissiveIntensity: 0.6 });
    this.disposables.push(this.coreMat, this.shellMat);
    this.core = new THREE.Mesh(coreG, this.coreMat); heart.add(this.core); this.shell = new THREE.Mesh(shellG, this.shellMat); heart.add(this.shell);
    this.rings = [];
    for (let i = 0; i < 3; i++) { const rg = new THREE.TorusGeometry(1.7 + i * 0.45, 0.05 + i * 0.01, 8, 48); this.disposables.push(rg); const r = new THREE.Mesh(rg, this.M.metal); r.rotation.x = Math.PI / 2 + (i - 1) * 0.5; r.castShadow = true; heart.add(r); this.rings.push(r); }
    this.heartLight = new THREE.PointLight(0xff7a1a, 10, 16, 1.4); this.heartLight.position.set(REACTOR.x, 3.6, REACTOR.z); this.scene.add(this.heartLight);
    const beamG = new THREE.CylinderGeometry(0.5, 1.6, 30, 16, 1, true); this.disposables.push(beamG);
    this.beamMat = new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }); this.disposables.push(this.beamMat);
    const beam = new THREE.Mesh(beamG, this.beamMat); beam.position.set(REACTOR.x, 17, REACTOR.z); this.scene.add(beam);
  }
  _buildGateFx() {
    // Astrolabe ring hovering over the gate: lights up in the chosen planet's colour.
    const g = new THREE.TorusGeometry(2.3, 0.07, 8, 64), g2 = new THREE.TorusGeometry(1.9, 0.03, 6, 64); this.disposables.push(g, g2);
    this.ringMat = new THREE.MeshStandardMaterial({ color: 0x001018, emissive: 0x3fe3ff, emissiveIntensity: 0.6, metalness: 0.6, roughness: 0.3 }); this.disposables.push(this.ringMat);
    const grp = new THREE.Group(); grp.position.set(GATE.x, 3.0, GATE.z + 0.9); this.scene.add(grp); this.astro = grp;
    const a = new THREE.Mesh(g, this.ringMat), b = new THREE.Mesh(g2, this.ringMat); grp.add(a, b); this.astroRings = [a, b];
    const pg = new THREE.CircleGeometry(1.85, 48); this.disposables.push(pg);
    this.portalMat = new THREE.MeshBasicMaterial({ color: 0x3fe3ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }); this.disposables.push(this.portalMat);
    this.portal = new THREE.Mesh(pg, this.portalMat); grp.add(this.portal);
    // gate leaves via D's kit (closed until a course is set)
    if (this.kit?.gate && this.theme) { this.gate = this.kit.gate(this.theme, this.rng, { width: 4, height: 4, open: false }); this.gate.position.set(GATE.x, 0, GATE.z); this.scene.add(this.gate); this.occluders.push(this.gate); }
    this.gateBox = { minX: -3, maxX: 3, minZ: GATE.z - 0.75, maxZ: GATE.z + 0.75 }; this.col.boxes.push(this.gateBox);
  }
  _buildNpcs() {
    const meta = this.ctx.ui?.meta; const has = (n) => !this.perks?.npcs || this.perks.npcs.includes(n);
    const put = (npc, x, z, ry) => { npc.root.position.set(x, 0, z); npc.root.rotation.y = ry; this.scene.add(npc.root); this.npcs.push(npc); this.col.circles.push({ x, z, r: 0.5 }); return npc; };
    const say = (id, screen) => () => {
      this.ctx.events.emit('npc:talk', { npc: id });
      const d = this.ctx.ui?.dialogue?.[id]; this.ctx.ui?.open(screen, { line: d?.line });
    };
    const I = (o) => this.interactables.push(o);
    if (has('mox')) { put(createMox(), 12.2, -6.6, -Math.PI / 2 + 0.4); I({ id: 'mox', x: 12.2, z: -6.6, r: 2.4, text: 'Trade with *Mox*', action: say('mox', 'shop') }); }
    if (has('ysolde')) { put(createYsolde(), -11.6, -5.6, Math.PI / 2 - 0.3); I({ id: 'ysolde', x: -11.8, z: -6.2, r: 2.6, text: 'Forge with *Ysolde*', action: say('ysolde', 'forge') }); }
    else I({ id: 'forge_cold', x: -12.6, z: -7.2, r: 2.4, text: 'The forge is cold — *rekindle the station*', action: () => this.ctx.ui?.toast('Rekindle the reactor heart (stage 1) to wake the forge.') });
    if (has('pell')) { put(createPell(), -12, 8.6, Math.PI / 2); I({ id: 'pell', x: -12, z: 9.2, r: 2.6, text: 'Contracts with *Pell*', action: say('pell', 'quests') }); }
    else I({ id: 'archive_dark', x: -12.4, z: 10.6, r: 2.2, text: 'Quest board (*Archive dark*)', action: () => this.ctx.ui?.open('quests') });
    const dummy = createDummy(); dummy.root.position.set(13.6, 0, 9); dummy.root.rotation.y = -2.4; this.scene.add(dummy.root); this.npcs.push(dummy); this.col.circles.push({ x: 13.6, z: 9, r: 0.6 });
    I({ id: 'lab', x: 13, z: 8.4, r: 2.4, text: 'Enter the *Combat Laboratory*', action: () => this._go('lab', {}) });
    I({ id: 'astrolabe', x: 0, z: -11.6, r: 2.6, text: 'Consult the *Astrolabe*', action: () => this.ctx.ui?.open('planets') });
    I({ id: 'stash', x: -5.2, z: 10.6, r: 1.9, text: 'Open *Stash*', action: () => this.ctx.ui?.open('stash') });
    I({ id: 'reactor', x: 0, z: 2.4, r: 2.0, text: 'Tend the *Reactor Heart*', action: () => this.ctx.ui?.open('rekindle', { onRekindle: () => { this._applyStage(true); setTimeout(() => this._go('hub', { from: 'rekindle', spawn: 'reactor' }), 1400); } }) });
    void meta;
  }
  _fallbackLights() {
    const s = this.scene; s.background = new THREE.Color(0x05070a); s.fog = new THREE.FogExp2(0x070a0e, 0.016);
    s.add(new THREE.HemisphereLight(0x46505e, 0x120c08, 0.7));
    const key = new THREE.DirectionalLight(0xdce8ff, 1.5); key.position.set(-10, 20, 9); key.castShadow = true; Object.assign(key.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20 }); key.shadow.mapSize.set(2048, 2048); s.add(key);
  }
  _simpleWalker(spawn) {
    // Minimal player stand-in if A's Player is unavailable.
    const g = new THREE.CapsuleGeometry(0.35, 1.0, 4, 10); this.disposables.push(g); const m = new THREE.Mesh(g, this.M.metal); m.position.y = 0.9; const root = new THREE.Group(); root.add(m); this.scene.add(root);
    this.player = { pos: new THREE.Vector3(spawn.x, 0, spawn.z), facing: Math.PI, root, simple: true, aimDir: { x: 0, z: -1 }, vel: new THREE.Vector3() };
    if (!this.cameraRig) { this.camera.position.set(spawn.x, 16, spawn.z + 12); this.camera.lookAt(spawn.x, 0, spawn.z); }
  }

  // ---------------------------------------------------------------- progression
  _applyStage(announce) {
    const meta = this.ctx.ui?.meta; const prev = this.stage; this.stage = meta ? meta.stage() : this.stage; const s = this.stage; const k = s / 5;
    // reactor heart: dim ember (stage 0) → bright molten-gold (stage 5)
    this.coreMat.emissive.setHSL(0.07 + k * 0.03, 1, 0.5); this.coreMat.emissiveIntensity = 0.8 + k * 4.5;
    this.shellMat.emissiveIntensity = 0.3 + k * 1.6; this.heartLight.intensity = 6 + k * 34; this.heartLight.distance = 12 + k * 12;
    this.beamMat.opacity = s >= 3 ? 0.04 + (k - 0.6) * 0.18 : 0;
    this.heartSpin = 0.15 + k * 0.6;
    if (announce && s > prev) { this.ctx.ui?.hud?.banner?.(meta.stageInfo().name, 'The Last Ember rekindles'); this.ctx.events.emit('camera:shake', { strength: 0.25 }); this.ctx.gfx?.screenFlash?.(0xff9a40, 0.18); }
  }

  // ---------------------------------------------------------------- departure
  setCourse(p) {
    if (!p?.planet) return;
    this.course = { planet: p.planet, seed: p.seed ?? ((Date.now() / 1000) | 0) };
    const c = PLANET_COLOR[p.planet] || 0x3fe3ff; this.ringMat.emissive.setHex(c); this.portalMat.color.setHex(c);
    const i = this.col.boxes.indexOf(this.gateBox); if (i >= 0) this.col.boxes.splice(i, 1);
    const name = this.ctx.ui?.meta?.planets().find((x) => x.id === p.planet)?.name || p.planet;
    this.ctx.ui?.toast(`Course set: ${name}. Walk through the Astrolabe gate to descend.`, { title: 'The Astrolabe', duration: 4 });
    this.ctx.events.emit('camera:shake', { strength: 0.12 });
  }
  async depart() {
    if (this.departing || !this.course) return; this.departing = true;
    const { planet, seed } = this.course; const meta = this.ctx.ui?.meta;
    this.ctx.ui?.clearPrompt();
    meta?.autosave();
    const runSeed = meta ? meta.startRun(planet, seed) : seed;
    this.ctx.events.emit('hub:departed', { planet, seed: runSeed });
    await this._go('dungeon', { planet, seed: runSeed, depth: 1 });
  }
  async _go(scene, params) {
    const ui = this.ctx.ui; ui?.clearPrompt(); if (ui) await ui.fade(true, 450);
    try { await this.ctx.scenes.go(scene, params); } catch (e) { console.error('[hub] scene change failed', e); this.departing = false; }
    ui?.fade(false, 600);
  }

  // ---------------------------------------------------------------- loop
  fixedUpdate(dt) {
    // Hub = sanctuary: strip combat presses before the player drains the queue; catch interact here.
    const q = this.ctx.input.pressedQueue; let interact = false;
    for (let i = q.length - 1; i >= 0; i--) { const a = q[i].action; if (a === 'interact') { interact = true; q.splice(i, 1); } else if (COMBAT_ACTIONS.has(a)) q.splice(i, 1); }
    if (this.world) this.world.fixedUpdate(dt); else this._walk(dt);
    if (this.player && this.player.hp !== undefined && this.player.hp < this.player.maxHp) this.player.hp = this.player.maxHp;
    if (interact && this.active && !this.departing) this.active.action();
    // gate trigger
    const p = this.player.pos;
    // Trigger zone sits in front of the gate leaves: the floor collision ends ~0.4 m short of z=-14,
    // so the old threshold (z < GATE.z + 1) was unreachable and departure never fired.
    if (this.course && !this.departing && Math.abs(p.x - GATE.x) < 2.4 && p.z < GATE.z + 2.4) this.depart();
  }
  _walk(dt) {
    const mv = this.ctx.input.moveVector(); const p = this.player; const sp = 6;
    const r = this.col.move(p.pos.x, p.pos.z, 0.4, mv.x * sp * dt, -mv.y * sp * dt); p.pos.x = r.x; p.pos.z = r.z;
    if (Math.hypot(mv.x, mv.y) > 0.1) p.facing = Math.atan2(mv.x, -mv.y);
    p.root.position.set(p.pos.x, 0, p.pos.z); p.root.rotation.y = p.facing;
  }
  update(dt) {
    dt = Math.max(0, dt); const fl = this.ctx.gfx?.flash; if (fl && fl.a > 1) fl.a = 0; // guard: engine can pass a negative first dt (inflates flash) — reported to lead
    this.t += dt; const rm = this.ctx.settings.get('reducedMotion');
    this.world?.update(dt);
    if (this.cameraRig) this.cameraRig.update(dt, [this.player]);
    else if (this.player.simple) { this.camera.position.set(this.player.pos.x, 16, this.player.pos.z + 12); this.camera.lookAt(this.player.pos.x, 0, this.player.pos.z); }
    this.mats?.tickMaterials?.(dt);
    if (this.lighting) { this.lighting.updateShadowFollow?.(this.player.pos); this.lighting.update?.(dt); }
    // heart animation
    const sp = (this.heartSpin || 0.2) * (rm ? 0.3 : 1);
    this.core.rotation.y += dt * sp; this.shell.rotation.y -= dt * sp * 0.6; this.shell.rotation.x += dt * sp * 0.3;
    this.rings.forEach((r, i) => { r.rotation.z += dt * sp * (i % 2 ? -1 : 1) * (0.6 + i * 0.3); });
    this.heart.position.y = 3.6 + (rm ? 0 : Math.sin(this.t * 0.8) * 0.12);
    const pulse = 1 + Math.sin(this.t * 2.1) * 0.06; this.core.scale.setScalar(pulse);
    // gate / astrolabe
    this.gateT += ((this.course ? 1 : 0) - this.gateT) * Math.min(1, dt * 2.5);
    this.gate?.userData?.setOpen?.(this.gateT);
    this.astroRings[0].rotation.y += dt * (0.2 + this.gateT); this.astroRings[1].rotation.x += dt * (0.3 + this.gateT * 1.4);
    this.ringMat.emissiveIntensity = 0.6 + this.gateT * 3; this.portalMat.opacity = this.gateT * (0.35 + Math.sin(this.t * 3) * 0.05);
    // NPCs
    const pp = this.player.pos;
    for (const n of this.npcs) { const d = n.root.position.distanceTo(pp); n.update(dt, d < 6 ? pp : null); }
    // interaction prompt
    let best = null, bd = Infinity;
    for (const it of this.interactables) { const d = Math.hypot(pp.x - it.x, pp.z - it.z); if (d < it.r && d < bd) { bd = d; best = it; } }
    if (this.course && !best && pp.z < -9 && Math.abs(pp.x) < 3) best = { id: 'gate', text: 'Walk through the gate to *descend*', action: () => {} };
    if (best !== this.active) { this.active = best; if (best) this.ctx.events.emit('ui:prompt', { text: best.text, key: 'interact' }); else this.ctx.events.emit('ui:prompt', { clear: true }); }
  }
  hitstopUpdate(dt) { this.world?.hitstopUpdate?.(dt); }
  /** Minimal map state so the map screen/minimap can also show the station (rooms = stations). */
  getMapState() { return null; }

  exit() {
    this.unsub.forEach((f) => f()); this.unsub.length = 0;
    this.ctx.events.emit('ui:prompt', { clear: true });
    try { this.world?.dispose?.(); } catch (e) { console.warn(e); }
    this.cameraRig?.dispose?.(); this.lighting?.dispose?.();
    for (const n of this.npcs) n.dispose?.();
    this.scene.traverse((o) => { if (o.isMesh && o.geometry && !o.geometry.userData?.shared) o.geometry.dispose(); });
    for (const d of this.disposables) d.dispose?.();
    this.particles?.material?.dispose?.();
    if (window.__game?.hub?.scene === this) delete window.__game.hub;
  }
}
