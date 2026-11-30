// Original line-art icon set (24x24, stroke = currentColor). Returned as SVG strings.
const S = (body, fill = false) => `<svg viewBox="0 0 24 24" fill="${fill ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
export const ICONS = {
  glaive: S('<path d="M5 19 17 7"/><path d="M15 3c3 0 6 3 6 6-2-1-4-1-5 0l-2-2c1-1 1-3 1-4z" fill="currentColor" fill-opacity=".25"/><path d="M4 18l2 2"/><circle cx="5" cy="19" r="1.3"/>'),
  blade: S('<path d="M19 3 9 13"/><path d="M19 3l-1 5-8 7-2-2 7-8z" fill="currentColor" fill-opacity=".2"/><path d="M7 13l4 4M5 19l3-3"/>'),
  hammer: S('<path d="M5 20 14 11"/><rect x="12" y="3" width="9" height="6" transform="rotate(45 16.5 6)" fill="currentColor" fill-opacity=".2"/>'),
  scythe: S('<path d="M6 21 15 4"/><path d="M15 4c-5-1-9 1-11 5 4-2 7-2 10-1"/>'),
  gauntlet: S('<path d="M7 21v-7l-2-3 2-2 2 2V5h2v6h1V4h2v7h1V6h2v9l-3 6z" fill="currentColor" fill-opacity=".15"/>'),
  pistol: S('<path d="M3 8h15l2 2v2H11l-1 2H8l-1 5H4l1-6-2-2z" fill="currentColor" fill-opacity=".2"/><path d="M18 8V6"/>'),
  rifle: S('<path d="M2 11h16l3-2v4H12l-2 2H7l-1 4H4l1-5H2z" fill="currentColor" fill-opacity=".2"/>'),
  scatter: S('<path d="M2 10h11l3-2h4v8h-4l-3-2H2z" fill="currentColor" fill-opacity=".2"/><path d="M20 9l2-1M20 12h2.5M20 15l2 1M5 14v4h3l1-4"/>'),
  lance: S('<path d="M2 12h13" stroke-width="2.4"/><path d="M15 9l7 3-7 3z" fill="currentColor" fill-opacity=".35"/><circle cx="6" cy="12" r="2.6"/><path d="M9 8v8"/>'),
  chakram: S('<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2l2 4M22 12l-4 2M12 22l-2-4M2 12l4-2"/>'),
  armor: S('<path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6z" fill="currentColor" fill-opacity=".15"/><path d="M12 7v10M8.5 10h7"/>'),
  charm: S('<circle cx="12" cy="14" r="5" fill="currentColor" fill-opacity=".15"/><path d="M12 9V3M9 4h6"/><circle cx="12" cy="14" r="1.6"/>'),
  relic: S('<path d="M12 2l3 6 6 1-4.5 4 1 7L12 17l-5.5 3 1-7L3 9l6-1z" fill="currentColor" fill-opacity=".15"/>'),
  flask: S('<path d="M10 3h4M10 3v5l-4 7a4 4 0 0 0 3.5 6h5A4 4 0 0 0 18 15l-4-7V3"/><path d="M7.5 14h9" />'),
  dash: S('<path d="M4 12h10M7 8h9M7 16h9"/><path d="M15 6l5 6-5 6"/>'),
  scrip: S('<circle cx="12" cy="12" r="8" fill="currentColor" fill-opacity=".2"/><circle cx="12" cy="12" r="4.5"/><path d="M12 7.5v9"/>'),
  shard: S('<path d="M12 2 18 10 12 22 6 10z" fill="currentColor" fill-opacity=".3"/><path d="M6 10h12M12 2v20"/>'),
  burn: S('<path d="M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-4 3-6 0 2 1 3 2 3 0-3-1-5 1-8z" fill="currentColor" fill-opacity=".35"/>'),
  shock: S('<path d="M13 2 5 14h6l-2 8 8-12h-6z" fill="currentColor" fill-opacity=".35"/>'),
  corrode: S('<path d="M12 3c3 5 6 8 6 12a6 6 0 0 1-12 0c0-4 3-7 6-12z" fill="currentColor" fill-opacity=".3"/><circle cx="10" cy="15" r="1.2"/><circle cx="14" cy="17" r=".8"/>'),
  slow: S('<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>'),
  shield: S('<path d="M12 3 5 6v6c0 4 3 7 7 9 4-2 7-5 7-9V6z"/>'),
  might: S('<path d="M12 3 4 21h16z" fill="currentColor" fill-opacity=".25"/><path d="M12 9v6M12 17v1"/>'),
  quest: S('<path d="M6 3h10l3 3v15H6z" fill="currentColor" fill-opacity=".12"/><path d="M9 9h7M9 13h7M9 17h4"/>'),
  map: S('<path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><path d="M9 3v15M15 6v15"/>'),
  lock: S('<rect x="5" y="10" width="14" height="11" rx="1.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.4"/>'),
  skull: S('<path d="M5 11a7 7 0 0 1 14 0v4l-2 1v3H7v-3l-2-1z"/><circle cx="9" cy="12" r="1.6" fill="currentColor"/><circle cx="15" cy="12" r="1.6" fill="currentColor"/><path d="M11 19v-2M13 19v-2"/>'),
  ember: S('<path d="M12 2c2 5 7 7 7 13a7 7 0 0 1-14 0c0-4 3-6 4-9 1 3 2 4 3 4 0-3-1-5 0-8z" fill="currentColor" fill-opacity=".3"/><circle cx="12" cy="16" r="2.5"/>'),
  forge: S('<path d="M3 10h13l5-3v4l-4 2v3H7v-3L3 12z" fill="currentColor" fill-opacity=".2"/><path d="M8 16l-2 5M14 16l2 5M5 21h14"/>'),
  astrolabe: S('<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="9" ry="3.5"/><ellipse cx="12" cy="12" rx="3.5" ry="9" transform="rotate(30 12 12)"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>'),
  stash: S('<rect x="3" y="7" width="18" height="13" rx="1"/><path d="M3 11h18M10 11v3h4v-3M7 7V4h10v3"/>'),
  dummy: S('<circle cx="12" cy="5" r="2.5"/><path d="M12 8v13M7 11h10M9 21h6"/>'),
  boon: S('<path d="M12 2l2.5 7.5H22l-6 4.5 2.5 8L12 17l-6.5 5 2.5-8-6-4.5h7.5z"/>'),
  heart: S('<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z" fill="currentColor" fill-opacity=".25"/>'),
  salvage: S('<path d="M4 20 20 4M14 4h6v6"/><path d="M4 14v6h6"/>'),
  check: S('<path d="M5 12l5 5 9-10"/>'),
  cross: S('<path d="M6 6l12 12M18 6 6 18"/>'),
  gear: S('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>'),
};
export function icon(name) { return ICONS[name] || ICONS.relic; }
/** Pick an icon for an item by slot/type. */
export function itemIcon(item) {
  const t = String(item?.icon || item?.weaponType || item?.archetype || item?.type || item?.slot || '').toLowerCase();
  for (const k of ['scatter', 'lance', 'chakram', 'glaive', 'blade', 'hammer', 'scythe', 'gauntlet', 'pistol', 'rifle', 'armor', 'charm', 'relic', 'flask']) if (t.includes(k)) return ICONS[k];
  if (t.includes('cannon') || t.includes('shotgun')) return ICONS.scatter;
  if (t.includes('beam')) return ICONS.lance;
  if (t.includes('sword') || t.includes('saber')) return ICONS.blade;
  if (t.includes('gun') || t.includes('sidearm') || t.includes('ranged')) return ICONS.pistol;
  if (t.includes('weapon') || t.includes('melee')) return ICONS.glaive;
  if (t.includes('cloak') || t.includes('body') || t.includes('chest')) return ICONS.armor;
  if (t.includes('ring') || t.includes('amulet') || t.includes('trinket')) return ICONS.charm;
  return ICONS.relic;
}
