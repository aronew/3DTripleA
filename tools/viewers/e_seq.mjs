// Capture helper for e_fx.html in manual mode: --steps "0.1,0.05,0.2" advances by each delta and screenshots.
// usage: node tools/capture.mjs --url ".../e_fx.html?fx=impact&manual=1&t=0" --script tools/viewers/e_seq.mjs --steps 0.1,0.1 --prefix captures/tmp/e_imp
export default async function ({ page, args }) {
  const steps = String(args.steps || '0.1').split(',').map(Number); const prefix = args.prefix || 'captures/tmp/e_seq';
  for (let i = 0; i < steps.length; i++) {
    await page.evaluate((s) => window.__fxv.advance(s), steps[i]);
    await page.screenshot({ path: `${prefix}_${i}.png` });
  }
}
