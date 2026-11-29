// Capture tool: node tools/capture.mjs --url "http://localhost:5173/?scene=lab" --out captures/x.png
//   [--w 1280 --h 720] [--wait 4000] [--script file.js]  (script: async ({page, game}) => {...} evaluated in node)
//   [--frames N --every ms --prefix captures/seq]  (sequence capture; combine into mp4 with ffmpeg)
// Prints JSON: {errors, stats, consoleErrors}
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]] : a), []));
const url = args.url || 'http://localhost:5173/?scene=lab';
const w = +(args.w || 1280), h = +(args.h || 720);
const browser = await pw.chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
const consoleErrors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleErrors.push(m.type() + ': ' + m.text()); });
page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.__ready === true, null, { timeout: 120000 }).catch(() => consoleErrors.push('timeout waiting for __ready'));
await page.waitForTimeout(+(args.wait || 3000));
if (args.script) { const mod = await import(new URL(args.script, 'file://' + process.cwd() + '/').href); await mod.default({ page, args }); }
if (args.frames) { const n = +args.frames, every = +(args.every || 100); for (let i = 0; i < n; i++) { await page.screenshot({ path: `${args.prefix || 'captures/tmp/seq'}_${String(i).padStart(4, '0')}.png` }); await page.waitForTimeout(every); } }
if (args.out) await page.screenshot({ path: args.out });
const stats = await page.evaluate(() => window.__game?.stats?.()).catch(() => null);
const errors = await page.evaluate(() => window.__game?.errors).catch(() => null);
console.log(JSON.stringify({ stats, errors, consoleErrors: consoleErrors.slice(0, 30) }, null, 1));
await browser.close();
