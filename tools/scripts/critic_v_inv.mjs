export default async function ({ page }) {
  const r = await page.evaluate(async () => { const u = window.__game.ui; if (!u) return 'no ui'; await u.open('inventory'); return 'ok'; }).catch((e) => String(e));
  console.log('inv', r); await page.waitForTimeout(1500);
  await page.screenshot({ path: (process.env.CV_OUT || 'captures/tmp/critic_v_inventory') + '.png' });
  const h = await page.$$eval('.item, [class*=slot], [class*=cell]', (els) => els.length).catch(() => -1); console.log('cells', h);
  // hover first item if any
  const el = await page.$('[class*=item]'); if (el) { await el.hover(); await page.waitForTimeout(600); await page.screenshot({ path: (process.env.CV_OUT || 'captures/tmp/critic_v_inventory') + '_hover.png' }); }
}
