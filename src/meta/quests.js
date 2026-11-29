// Quests: definitions, NPC voices, event-driven progress tracking. Pure logic over a serializable state:
// qstate = { active: { [questId]: { progress: number[] } }, completed: string[], flags: {} }
//
// Normalized quest events (the facade in index.js translates raw game events into these):
//   {type:'kill', enemyType, planet, tier, statuses:string[]}   {type:'boss', planet, boss}
//   {type:'depth', planet, depth}   {type:'collect', tag, count}   {type:'talk', npc}
//   {type:'forge', action}          {type:'status', status}        {type:'extract', planet}
import { planetId } from './loot.js';

export const NPCS = {
  mox: {
    name: 'Mox', role: 'Quartermaster', station: 'quartermaster',
    voice: 'Wry, mercenary, secretly sentimental. Prices everything, including feelings.',
    greet: ['"Back already? Good. Dead customers are terrible for repeat business."', '"Shop\'s open. Shop\'s always open. Where else would I go?"'],
  },
  ysolde: {
    name: 'Ysolde', role: 'Forge-mistress', station: 'forge',
    voice: 'Terse, proud, speaks in heat and metal. Respect is earned in sparks.',
    greet: ['"Put it on the anvil. Let me hear what it\'s made of."', '"Steel remembers every blow. So do I."'],
  },
  pell: {
    name: 'Pell', role: 'Archivist', station: 'archive',
    voice: 'Fussy, verbose, archaic diction; fears entropy more than death.',
    greet: ['"Ah. The Warden. Do mind the shelves — they are older than several stars."', '"Every fact you bring me is one more candle against the dark. Wipe your boots."'],
  },
};

export const QUESTS = [
  // ------------------------------------------------ main chain: rekindling The Last Ember
  { id: 'm1_cold_start', chain: 'main', auto: true, giver: 'mox', title: 'Cold Start',
    summary: 'Dive into the Cinder Vault of Kharon-7 and bring back proof the Ember still burns.',
    objectives: [{ type: 'kill', planet: 'kharon', count: 15, text: 'Destroy constructs on Kharon-7' }, { type: 'depth', planet: 'kharon', depth: 4, text: 'Reach depth 4 of the Cinder Vault' }],
    rewards: { shards: 20, xp: 100 }, requires: {},
    lines: { offer: 'Mox: "Station\'s freezing, Warden. Go set something on fire and bring the heat home."', complete: 'Mox: "Shards! Real ones. I\'d hug you if you weren\'t smoking."' } },
  { id: 'm2_anvil', chain: 'main', auto: true, giver: 'ysolde', title: 'The Anvil Sovereign',
    summary: 'The forge-priest at the Vault\'s heart hoards Kharon\'s Ember. Break it.',
    objectives: [{ type: 'boss', planet: 'kharon', text: 'Defeat The Anvil Sovereign' }],
    rewards: { shards: 50, xp: 300, unlockPlanet: 'ilyth', codex: ['anvil_sovereign'] }, requires: { quests: ['m1_cold_start'] },
    lines: { offer: 'Ysolde: "It was a smith once. Now it is only a hammer. Show it the difference."', complete: 'Ysolde: "Good. The metal listens to you now."' } },
  { id: 'm3_glasswater', chain: 'main', auto: true, giver: 'pell', title: 'Tides of Ilyth',
    summary: 'Chart the drowned Glasswater Necropolis. Pell needs depth readings.',
    objectives: [{ type: 'depth', planet: 'ilyth', depth: 8, text: 'Reach depth 8 of the Necropolis' }, { type: 'kill', planet: 'ilyth', count: 25, text: 'Silence the drowned wardens' }],
    rewards: { shards: 40, xp: 400, codex: ['ilyth_tide'] }, requires: { quests: ['m2_anvil'] },
    lines: { offer: 'Pell: "The tide-records of Ilyth are, regrettably, underwater. Fetch me their depths, if you would."', complete: 'Pell: "Splendid. Damp, but splendid."' } },
  { id: 'm4_choir', chain: 'main', auto: true, giver: 'pell', title: 'The Choir Leviathan',
    summary: 'A crystal serpent sings over Ilyth\'s Ember. End the song.',
    objectives: [{ type: 'boss', planet: 'ilyth', text: 'Defeat The Choir Leviathan' }],
    rewards: { shards: 90, xp: 700, unlockPlanet: 'varn', codex: ['choir_leviathan'] }, requires: { quests: ['m3_glasswater'] },
    lines: { offer: 'Pell: "It sings a requiem for a city. Rather long-winded. Do cut it short."', complete: 'Pell: "Quiet at last. I had grown quite tired of the harmonies."' } },
  { id: 'm5_hollow_sun', chain: 'main', auto: true, giver: 'pell', title: 'Into the Hollow Sun',
    summary: 'Recover archive fragments from the eclipsed library of Varn.',
    objectives: [{ type: 'collect', tag: 'archive_fragment', count: 3, text: 'Recover archive fragments' }, { type: 'depth', planet: 'varn', depth: 10, text: 'Reach depth 10 of the Archive' }],
    rewards: { shards: 80, xp: 900, codex: ['varn_archive'] }, requires: { quests: ['m4_choir'] },
    lines: { offer: 'Pell: "Varn kept everything. Everything! And then the sun went out. Bring me what you can."', complete: 'Pell: "Oh. Oh, these are exquisite. And slightly screaming."' } },
  { id: 'm6_archivist', chain: 'main', auto: true, giver: 'ysolde', title: 'The Eclipsed Archivist',
    summary: 'The last Ember is held in the hands of the void scribe. Take it home.',
    objectives: [{ type: 'boss', planet: 'varn', text: 'Defeat The Eclipsed Archivist' }],
    rewards: { shards: 150, xp: 1500, codex: ['eclipsed_archivist', 'last_ember'], flag: 'heart_ready' }, requires: { quests: ['m5_hollow_sun'] },
    lines: { offer: 'Ysolde: "Three hearths. Two lit. Finish it, Warden."', complete: 'Ysolde: "...Hear that? The station is breathing."' } },

  // ------------------------------------------------ side quests
  { id: 'mox_bulk_order', chain: 'side', giver: 'mox', title: 'Bulk Order',
    summary: 'Mox has "buyers" for construct scrap. Lots of it.',
    objectives: [{ type: 'kill', count: 40, text: 'Destroy constructs (any planet)' }], rewards: { scrip: 150, xp: 80 }, requires: {},
    lines: { offer: 'Mox: "Forty scrapheaps. Don\'t ask who\'s buying. I don\'t."', complete: 'Mox: "Pleasure doing business. Mostly the pleasure is mine."' } },
  { id: 'mox_market_research', chain: 'side', giver: 'mox', title: 'Market Research',
    summary: 'Bring back rare (or better) gear so Mox can "appraise" it.',
    objectives: [{ type: 'collect', tag: 'rare+', count: 3, text: 'Find Rare or better gear' }], rewards: { scrip: 200, shards: 10 }, requires: { quests: ['mox_bulk_order'] },
    lines: { offer: 'Mox: "I need to know what the good stuff looks like. For, uh, quality control."', complete: 'Mox: "Gorgeous. Keep them. I took notes. And measurements."' } },
  { id: 'ysolde_temper', chain: 'side', giver: 'ysolde', title: 'Temper the Blade',
    summary: 'Upgrade a piece of gear at the Forge.',
    objectives: [{ type: 'forge', action: 'level', count: 1, text: 'Level up an item at the Forge' }], rewards: { ash: 10, alloy: 2, xp: 50 }, requires: { hubStage: 1 },
    lines: { offer: 'Ysolde: "Bring me something you trust. I will make you trust it more."', complete: 'Ysolde: "Hear that ring? That is a blade that knows its name."' } },
  { id: 'ysolde_quench', chain: 'side', giver: 'ysolde', title: 'Quench in Fire',
    summary: 'Set 60 enemies Burning. Ysolde wants to see how the Ember behaves in the field.',
    objectives: [{ type: 'status', status: 'burn', count: 60, text: 'Apply Burn' }], rewards: { shards: 25, xp: 150, codex: ['ember_nature'] }, requires: { quests: ['ysolde_temper'] },
    lines: { offer: 'Ysolde: "Fire is honest. Show me what it says when it touches them."', complete: 'Ysolde: "As I thought. It is hungry, but it is ours."' } },
  { id: 'pell_lost_pages', chain: 'side', giver: 'pell', title: 'Lost Pages',
    summary: 'Recover lore pages scattered through the dungeons.',
    objectives: [{ type: 'collect', tag: 'lore_page', count: 5, text: 'Recover lore pages' }], rewards: { shards: 30, xp: 120, codex: ['pell_pages'] }, requires: { hubStage: 2 },
    lines: { offer: 'Pell: "Pages, Warden. Torn, burned, drowned — I am not particular. Well. I am. But bring them."', complete: 'Pell: "My word. Half of this is a recipe. The other half is a confession."' } },
  { id: 'pell_field_notes', chain: 'side', giver: 'pell', title: 'Field Notes on Entropy',
    summary: 'Destroy 15 Corroded enemies so Pell can study the Void\'s effect.',
    objectives: [{ type: 'kill', status: 'corrode', count: 15, text: 'Destroy Corroded enemies' }], rewards: { shards: 20, xp: 120 }, requires: { quests: ['pell_lost_pages'] },
    lines: { offer: 'Pell: "Decay is my oldest enemy. I should like to watch it lose for once."', complete: 'Pell: "Fascinating. Horrifying. Fascinating."' } },
];
export const QUEST_BY_ID = Object.fromEntries(QUESTS.map((q) => [q.id, q]));

export const createQuestState = () => ({ active: {}, completed: [], flags: {} });

export function prerequisitesMet(q, profile) {
  const r = q.requires || {};
  const done = profile.quests?.completed || [];
  if (r.quests && !r.quests.every((id) => done.includes(id))) return false;
  if (r.hubStage != null && (profile.hub?.stage || 0) < r.hubStage) return false;
  return true;
}

/** Quests an NPC can offer right now (not active, not completed, prerequisites met). */
export function availableQuests(profile, npc = null) {
  const qs = profile.quests;
  return QUESTS.filter((q) => (!npc || q.giver === npc) && !qs.active[q.id] && !qs.completed.includes(q.id) && prerequisitesMet(q, profile));
}

export function acceptQuest(profile, id) {
  const q = QUEST_BY_ID[id]; if (!q) return { ok: false, reason: 'unknown' };
  const qs = profile.quests;
  if (qs.active[id] || qs.completed.includes(id)) return { ok: false, reason: 'already' };
  if (!prerequisitesMet(q, profile)) return { ok: false, reason: 'locked' };
  qs.active[id] = { progress: q.objectives.map(() => 0) };
  return { ok: true, quest: q };
}

/** Auto-accept main-chain quests whose prerequisites are met. Returns newly accepted ids. */
export function refreshAutoQuests(profile) {
  const out = [];
  for (const q of QUESTS) if (q.auto && acceptQuest(profile, q.id).ok) out.push(q.id);
  return out;
}

const objectiveTarget = (o) => (o.type === 'boss' || o.type === 'depth' || o.type === 'talk' ? 1 : o.count || 1);

/** Does event `ev` advance objective `o`? Returns increment (0 = no). */
function matches(o, ev) {
  if (o.type !== ev.type) return 0;
  const evPlanet = ev.planet != null ? planetId(ev.planet) : null;
  if (o.planet && evPlanet !== o.planet) return 0;
  switch (o.type) {
    case 'kill':
      if (o.enemyType && ev.enemyType !== o.enemyType) return 0;
      if (o.status && !(ev.statuses || []).includes(o.status)) return 0;
      return 1;
    case 'boss': return 1;
    case 'depth': return (ev.depth || 0) >= o.depth ? 1 : 0;
    case 'collect': return ev.tag === o.tag ? (ev.count || 1) : 0;
    case 'talk': return ev.npc === o.npc ? 1 : 0;
    case 'forge': return !o.action || ev.action === o.action ? 1 : 0;
    case 'status': return ev.status === o.status ? 1 : 0;
    case 'extract': return 1;
    default: return 0;
  }
}

/**
 * Advance active quests with an event. Completed quests move to `completed` (rewards are applied by caller via
 * grantRewards). → { progressed:[id], completed:[quest] }
 */
export function processQuestEvent(profile, ev) {
  const qs = profile.quests; const progressed = []; const completed = [];
  for (const [id, st] of Object.entries(qs.active)) {
    const q = QUEST_BY_ID[id]; if (!q) { delete qs.active[id]; continue; }
    let changed = false;
    q.objectives.forEach((o, i) => {
      const tgt = objectiveTarget(o);
      if (st.progress[i] >= tgt) return;
      const inc = matches(o, ev);
      if (inc) { st.progress[i] = Math.min(tgt, st.progress[i] + inc); changed = true; }
    });
    if (changed) progressed.push(id);
    if (q.objectives.every((o, i) => st.progress[i] >= objectiveTarget(o))) {
      delete qs.active[id]; qs.completed.push(id); completed.push(q);
    }
  }
  return { progressed, completed };
}

/** Readable progress for UI. */
export function questProgress(profile, id) {
  const q = QUEST_BY_ID[id]; const st = profile.quests.active[id];
  if (!q) return null;
  const done = profile.quests.completed.includes(id);
  return { id, title: q.title, chain: q.chain, giver: q.giver, summary: q.summary, done,
    objectives: q.objectives.map((o, i) => ({ text: o.text, have: done ? objectiveTarget(o) : st?.progress[i] || 0, need: objectiveTarget(o) })) };
}

/** Apply a quest's rewards to a profile. Returns list of readable reward strings. */
export function grantRewards(profile, q) {
  const r = q.rewards || {}; const out = [];
  const w = profile.wallet;
  for (const k of ['shards', 'scrip', 'ash', 'alloy', 'prism', 'emberCore']) if (r[k]) { w[k] = (w[k] || 0) + r[k]; out.push(`+${r[k]} ${k === 'shards' ? 'Ember Shards' : k}`); }
  if (r.xp) { profile.hunter.xp += r.xp; out.push(`+${r.xp} XP`); }
  if (r.unlockPlanet && !profile.unlocks.planets.includes(r.unlockPlanet)) { profile.unlocks.planets.push(r.unlockPlanet); out.push(`Planet unlocked: ${r.unlockPlanet}`); }
  if (r.flag) profile.quests.flags[r.flag] = true;
  return { lines: out, codex: r.codex || [] };
}
