// Renders every synthesized SFX (src/audio/sfx.js — same code the game runs) to WAV and reports QA numbers:
// duration, peak/RMS dBFS, crest factor, clipped samples, NaN count, silence, onset.
// usage: node tools/audio_analyze.mjs [--out captures/tmp/audio] [--png name1,name2]  (PNG = ffmpeg spectrogram+waveform)
import { writeFileSync, mkdirSync } from 'fs';
import { execFileSync } from 'child_process';
import { SFX_NAMES, renderSfx, SFX } from '../src/audio/sfx.js';
import { stats } from '../src/audio/dsp.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1]]] : a), []));
const out = args.out || 'captures/tmp/audio'; mkdirSync(out, { recursive: true });
const SR = 44100;
export function wav(buf, sr) {
  const n = buf.length, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(buf[i] * 32767))), 44 + i * 2);
  return b;
}
const rows = []; let bad = 0; const t0 = Date.now();
for (const name of SFX_NAMES) {
  const b = renderSfx(name, SR, 0); const s = stats(b, SR);
  writeFileSync(`${out}/${name}.wav`, wav(b, SR));
  const issues = [s.nan && 'NaN', s.clipped && 'CLIP', s.silent && 'SILENT', s.duration > 3.5 && 'LONG', s.onsetMs > 30 && !SFX[name].amb && 'LATE'].filter(Boolean);
  if (issues.length) bad++;
  rows.push({ name, dur: s.duration.toFixed(3), peakDb: s.peakDb.toFixed(1), rmsDb: s.rmsDb.toFixed(1), crestDb: s.crestDb.toFixed(1), clipped: s.clipped, nan: s.nan, onsetMs: s.onsetMs?.toFixed(1), audibleMs: s.audibleMs.toFixed(0), loop: !!SFX[name].loop, issues: issues.join(' ') || 'ok' });
}
const ms = Date.now() - t0;
console.log('name'.padEnd(15), 'dur(s)'.padStart(7), 'peak'.padStart(6), 'rms'.padStart(6), 'crest'.padStart(6), 'clip', 'nan', 'onset', 'audible', 'status');
for (const r of rows) console.log(r.name.padEnd(15), r.dur.padStart(7), r.peakDb.padStart(6), r.rmsDb.padStart(6), r.crestDb.padStart(6), String(r.clipped).padStart(4), String(r.nan).padStart(3), String(r.onsetMs).padStart(5), String(r.audibleMs).padStart(7), r.issues);
console.log(`\n${rows.length} sounds rendered in ${ms} ms; ${bad} with issues. WAVs in ${out}`);
writeFileSync(`${out}/stats.json`, JSON.stringify(rows, null, 1));
if (args.png) for (const name of args.png.split(',')) {
  try {
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', `${out}/${name}.wav`, '-filter_complex',
      `[0:a]asplit=2[a][b];[a]showspectrumpic=s=640x240:legend=1:scale=log:fscale=log:color=magma[s];[b]showwavespic=s=744x120:colors=#3fe3ff[w];[s]scale=744:300[s2];[s2][w]vstack`, `${out}/${name}.png`]);
  } catch (e) { console.error('png failed', name, String(e).slice(0, 200)); }
}
process.exitCode = bad ? 1 : 0;
