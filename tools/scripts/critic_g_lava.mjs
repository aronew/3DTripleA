export default async function ({ page }) {
  const r = await page.evaluate(() => { const D = window.__game.dungeon, L = D.layout; const room = L.rooms[8]; let tiles = 0, haz = 0; const ids = {};
    for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) { const i = y * L.width + x; if (L.cellRoom[i] !== 8) continue; tiles++; const h = L.tileHazard?.[i]; if (h) { haz++; ids[h] = (ids[h] || 0) + 1; } }
    const hz = (L.hazards || []).filter((h) => h.room === 8 || (h.cell && L.cellRoom[h.cell[1] * L.width + h.cell[0]] === 8));
    const h8 = (L.hazards||[]).filter((h) => h.room === 8).map((h) => ({ id: h.id, kind: h.kind, n: h.cells?.length, dps: h.dps, cells: JSON.stringify(h.cells).slice(0,160) })); return { h8, tiles, hazardTiles: haz, ids, hazardsInRoom: hz.length, sample: JSON.stringify(L.hazards?.[0] || null).slice(0, 200), arenaHint: room.bossSpawn }; });
  console.log(JSON.stringify(r));
}
