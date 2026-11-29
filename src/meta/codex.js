// Codex: short lore entries unlocked by normalized meta events (see quests.js) or granted by quest rewards.
import { planetId } from './loot.js';

export const CODEX = [
  { id: 'the_warden', category: 'People', title: 'The Warden', unlock: { type: 'start' },
    text: 'Hood, harness, a blade that never cools. The station logs list no name — only a role, and a count of returns.' },
  { id: 'last_ember_station', category: 'Places', title: 'The Last Ember', unlock: { type: 'start' },
    text: 'A reactor-hulled waystation drifting between dead suns. Every Ember Shard fed to its heart warms another deck.' },
  { id: 'kharon_vault', category: 'Places', title: 'Cinder Vault of Kharon-7', unlock: { type: 'enter', planet: 'kharon' },
    text: 'A forge-cathedral that kept working after its congregation died. The magma still flows on schedule.' },
  { id: 'ilyth_tide', category: 'Places', title: 'Glasswater Necropolis', unlock: { type: 'enter', planet: 'ilyth' },
    text: 'Ilyth buried its dead in crystal and let the sea in. The tide still sings their names, slightly off-key.' },
  { id: 'varn_archive', category: 'Places', title: 'Hollow Sun Archive', unlock: { type: 'enter', planet: 'varn' },
    text: 'Varn built a library around its star to read by. When the star failed, the library kept reading.' },
  { id: 'anvil_sovereign', category: 'Guardians', title: 'The Anvil Sovereign', unlock: { type: 'boss', planet: 'kharon' },
    text: 'High smith of Kharon, rebuilt so many times that only the hammer remembers the original.' },
  { id: 'choir_leviathan', category: 'Guardians', title: 'The Choir Leviathan', unlock: { type: 'boss', planet: 'ilyth' },
    text: 'A tide-warden grown vast on grief. Its shell resonates with every voice the city ever lost.' },
  { id: 'eclipsed_archivist', category: 'Guardians', title: 'The Eclipsed Archivist', unlock: { type: 'boss', planet: 'varn' },
    text: 'Many hands, one task: never let anything be forgotten — including the dark that ate the sun.' },
  { id: 'ember_nature', category: 'Lore', title: 'On Ember', unlock: { type: 'status', status: 'burn', count: 25 },
    text: 'Ember is not fire. It is the memory of fire — warmth that refuses to forget what it was.' },
  { id: 'pell_pages', category: 'Lore', title: 'Pell\'s Marginalia', unlock: { type: 'quest' },
    text: '"Entropy always wins. I merely intend to make it file the paperwork." — Archivist Pell' },
  { id: 'last_ember', category: 'Lore', title: 'Rekindled', unlock: { type: 'quest' },
    text: 'Three hearths returned. The Last Ember is no longer the last.' },
];
export const CODEX_BY_ID = Object.fromEntries(CODEX.map((c) => [c.id, c]));

/** Check event-based unlocks. profile.codex = string[]; profile.stats.statusCounts used for counted entries. → new ids */
export function checkCodex(profile, ev) {
  const out = [];
  for (const c of CODEX) {
    if (profile.codex.includes(c.id)) continue;
    const u = c.unlock; let ok = false;
    if (u.type === 'start' && ev.type === 'start') ok = true;
    else if (u.type === ev.type && (u.type === 'boss' || u.type === 'enter')) ok = planetId(ev.planet) === u.planet;
    else if (u.type === 'status' && ev.type === 'status' && ev.status === u.status) ok = (profile.stats.statusCounts?.[u.status] || 0) >= u.count;
    if (ok) { profile.codex.push(c.id); out.push(c.id); }
  }
  return out;
}
export function unlockCodex(profile, ids) { const out = []; for (const id of ids || []) if (CODEX_BY_ID[id] && !profile.codex.includes(id)) { profile.codex.push(id); out.push(id); } return out; }
