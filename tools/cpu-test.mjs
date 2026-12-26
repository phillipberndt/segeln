// Plays a whole game with computer captains only (animations sped up) and checks that it ends.
// Usage: node tools/cpu-test.mjs URL OUTDIR [cpus]
import { createRequire } from 'module';
const require = createRequire('/local/home/pberndt/Code/investigations/cahier/implementation/package.json');
const { chromium } = require('playwright');
const [url, out, n = 3] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.goto(url); await page.waitForTimeout(2500);
await page.screenshot({ path: out + '/0-start.png' });
await page.evaluate(n => window.sailing.setup(0, n), +n);
await page.click('#go');
await page.waitForTimeout(6000); await page.screenshot({ path: out + '/1-cpu-turn.png' });
await page.evaluate(() => setInterval(() => window.sailing.skip(), 50));
const t0 = Date.now();
await page.waitForFunction(() => document.getElementById('end').style.display !== 'none', null, { timeout: 900000, polling: 2000 });
await page.screenshot({ path: out + '/2-end.png' });
console.log(JSON.stringify({ seconds: Math.round((Date.now() - t0) / 1000), places: await page.evaluate(() => window.sailing.state.places.map(s => s.name)), errors }));
await browser.close();
