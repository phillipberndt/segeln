// Screenshots of the wind moment and of strong wind and lull. Usage: node tools/shots2.mjs URL OUTDIR
import { createRequire } from 'module';
const require = createRequire('/local/home/pberndt/Code/investigations/cahier/implementation/package.json');
const { chromium } = require('playwright');
const [url, out] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
const logs = []; page.on('pageerror', e => logs.push('ERROR ' + e.message));
await page.goto(url); await page.waitForTimeout(3000);
await page.evaluate(() => { window.sailing.state.forced = [{ dice: ['N', 'N'], kind: 'wind', wind: { dir: 'N', strong: true } }, { dice: ['N', 'S'], kind: 'lull', wind: null }]; });
await page.click('#go');
for (const t of [2200, 1000, 1000]) { await page.waitForTimeout(t); await page.screenshot({ path: `${out}/w-${Date.now()}.png` }); }
await page.waitForFunction(() => !!window.sailing.state.pick, null, { timeout: 60000 }); await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/x-strong-select.png` });
await page.evaluate(() => window.sailing.pick(0)); await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/x-strong-sail.png` });
console.log(logs.join('\n')); await browser.close();
