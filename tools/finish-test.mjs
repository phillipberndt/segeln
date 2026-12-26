// Checks that a ship which has passed the channel finishes on a red buoy, and screenshots the moments.
// Usage: node tools/finish-test.mjs URL OUTDIR
import { createRequire } from 'module';
const require = createRequire('/local/home/pberndt/Code/investigations/cahier/implementation/package.json');
const { chromium } = require('playwright');
const [url, out] = process.argv.slice(2);
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.goto(url); await page.waitForTimeout(3000);
await page.evaluate(() => window.sailing.setup(2, 0));
await page.waitForTimeout(300);
await page.evaluate(() => {
  const s = window.sailing;
  s.place(0, 11, 28, true);          // Red, already through the channel, 4 squares north of buoy L33
  s.place(1, 10, 2, false);          // Blue, just west of the channel gate
  s.state.forced = [{ kind: 'wind', wind: { dir: 'N', strong: false } }, { kind: 'wind', wind: { dir: 'W', strong: false } }];
});
await page.click('#go');
const waitPick = () => page.waitForFunction(() => !!window.sailing.state.pick, null, { timeout: 90000 });
await page.waitForTimeout(3200); await page.screenshot({ path: out + '/1-wind-topdown.png' });
await waitPick(); await page.waitForTimeout(1500); await page.screenshot({ path: out + '/2-red-select.png' });
const ok1 = await page.evaluate(() => window.sailing.pickTarget(11, 32));
await page.waitForTimeout(1300); await page.screenshot({ path: out + '/3-red-finish-hero.png' });
await page.waitForTimeout(2500); await page.screenshot({ path: out + '/4-red-home-orbit.png' });
await waitPick();
const finished = await page.evaluate(() => window.sailing.state.places.map(s => s.name));
// Blue: wind from north means flow south; pick any legal move
await page.evaluate(() => window.sailing.pick(0));
// second wind from the west: Blue sails east through the gate
await waitPick(); await page.waitForTimeout(1200); await page.screenshot({ path: out + '/5-blue-select.png' });
const ok2 = await page.evaluate(() => { const m = window.sailing.state.moves.find(m => m.legal && m.target[0] > 10 && m.target[1] <= 2); return m ? window.sailing.pickTarget(...m.target) : 'no east move: ' + JSON.stringify(window.sailing.state.ships[1].pos); });
await page.waitForTimeout(1200); await page.screenshot({ path: out + '/6-blue-channel-hero.png' });
await page.waitForTimeout(2500);
const passed = await page.evaluate(() => window.sailing.state.ships[1].passed);
// background tab
const hidden = await page.evaluate(async () => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
  document.dispatchEvent(new Event('visibilitychange'));
  const t0 = window.sailing.shared.time.value; await new Promise(r => setTimeout(r, 700));
  return { frozen: window.sailing.shared.time.value === t0 };
});
console.log(JSON.stringify({ ok1, finished, ok2, passed, hidden, errors }));
await browser.close();
