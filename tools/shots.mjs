// Headless screenshots of a short game, for checking the look. Usage: node tools/shots.mjs URL OUTDIR
import { createRequire } from 'module';
const require = createRequire('/local/home/pberndt/Code/investigations/cahier/implementation/package.json');
const { chromium } = require('playwright');
const [url, out] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
const logs = []; page.on('console', m => logs.push(m.type() + ': ' + m.text())); page.on('pageerror', e => logs.push('ERROR ' + e.message));
await page.goto(url); await page.waitForTimeout(4000);
await page.screenshot({ path: out + '/0-start.png' });
await page.click('#go');
const waitPick = () => page.waitForFunction(() => !!window.sailing.state.pick, null, { timeout: 120000 });
await page.waitForTimeout(3500); await page.screenshot({ path: out + '/1-wind.png' });
for (let turn = 0; turn < 3; turn++) {
  await waitPick(); await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/${2 + turn * 2}-select.png` });
  if (turn === 1) { await page.click('#overview'); await page.waitForTimeout(2500); await page.screenshot({ path: out + '/9-overview.png' }); await page.click('#overview'); await page.waitForTimeout(1500); }
  await page.evaluate(() => window.sailing.pick(0));
  await page.waitForTimeout(1200); await page.screenshot({ path: `${out}/${3 + turn * 2}-sail.png` });
}
console.log(logs.join('\n'));
await browser.close();
