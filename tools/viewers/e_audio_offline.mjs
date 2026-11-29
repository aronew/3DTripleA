// Capture script for tools/viewers/e_sfx.html: runs the in-page OfflineAudioContext analysis (real mixer, music, ambience),
// prints the table and writes music WAVs to captures/tmp/audio/ for spectrograms.
// usage: node tools/capture.mjs --url "http://localhost:5173/tools/viewers/e_sfx.html" --script tools/viewers/e_audio_offline.mjs --out captures/tmp/e_sfx_page.png
import { writeFileSync, mkdirSync } from 'fs';
export default async function ({ page }) {
  const res = await page.evaluate(async () => { const r = await window.__analyze(); return { rows: window.__analysis.rows, ms: r.ms, wavs: window.__analysis.wavs }; });
  mkdirSync('captures/tmp/audio', { recursive: true });
  for (const [k, b64] of Object.entries(res.wavs)) writeFileSync(`captures/tmp/audio/${k}.wav`, Buffer.from(b64, 'base64'));
  console.log('name'.padEnd(22), 'kind'.padEnd(11), 'dur'.padStart(6), 'peak'.padStart(6), 'rms'.padStart(6), 'crest'.padStart(6), 'clip', 'nan', 'silent');
  for (const r of res.rows) console.log(r.name.padEnd(22), r.kind.padEnd(11), r.duration.toFixed(2).padStart(6), r.peakDb.toFixed(1).padStart(6), r.rmsDb.toFixed(1).padStart(6), r.crestDb.toFixed(1).padStart(6), String(r.clipped).padStart(4), String(r.nan).padStart(3), r.silent);
  console.log(`offline renders: ${res.rows.length} in ${res.ms.toFixed(0)} ms`);
}
