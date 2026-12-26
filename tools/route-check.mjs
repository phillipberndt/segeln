// Sails every possible move on the map (every water square, 8 directions, 1-8 steps, empty lake) and reports
// courses that come too close to land, and how often a course keeps more or less distance from shore than the
// straight line would, and harbour props that stand in a sailable square.
// Usage: node tools/route-check.mjs URL
import { createRequire } from 'module';
const require = createRequire('/local/home/pberndt/Code/investigations/cahier/implementation/package.json');
const { chromium } = require('playwright');
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage(); await page.goto(process.argv[2]);
await page.waitForFunction(() => window.sailing?.world, null, { timeout: 60000 });
const r = await page.evaluate(() => {
  const w = window.sailing.world, g = w.t.grid, R = g.length, C = g[0].length, water = (c, r) => r >= 0 && r < R && c >= 0 && c < C && g[r][c] !== '#';
  const D = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]], bad = []; let moves = 0, worst = 0, gain = 0, loss = 0, bent = 0; const steering = [], wiggles = [];
  const lowestStraight = (c0, r0, c, r) => { let m = Infinity; for (let t = 0; t <= 1.0001; t += 0.02) m = Math.min(m, w.seaDistance(c0 + 0.5 + (c - c0) * t, r0 + 0.5 + (r - r0) * t)); return m; };
  for (let r0 = 0; r0 < R; r0++) for (let c0 = 0; c0 < C; c0++) if (water(c0, r0)) for (const [dc, dr] of D) {
    const path = [];
    for (let n = 1; n <= 8; n++) {
      const c = c0 + dc * n, r = r0 + dr * n; if (!water(c, r)) break; path.push([c, r]); moves++;
      const pts = w.route([c0, r0], path), lc = Math.min(...pts.map(p => w.seaDistance(p.x, p.z))), ls = lowestStraight(c0, r0, c, r);
      if (pts.some(p => Math.abs((p.x - c0 - 0.5) * (r - r0) - (p.z - r0 - 0.5) * (c - c0)) / Math.hypot(c - c0, r - r0) > 0.05)) bent++; if (lc > ls + 0.01) gain++; if (lc < ls - 0.01 && lc < 0.6) loss++;
      // steering: count direction changes of the sideways offset (0 straight, 1 arc, 2 S-curve)
      { const off = pts.map(p => ((p.x - c0 - 0.5) * (r - r0) - (p.z - r0 - 0.5) * (c - c0)) / Math.hypot(c - c0, r - r0));
        let turns = 0, d0 = 0; for (let i = 1; i < off.length; i++) { const d = Math.sign(Math.round((off[i] - off[i - 1]) * 1e4)); if (d && d0 && d !== d0) turns++; if (d) d0 = d; }
        if (turns > 1) steering.push(`${c0},${r0}->${c},${r}: ${turns}`); if (turns > 2) wiggles.push(`${c0},${r0}->${c},${r}: ${turns}`); }
      for (const p of pts) { const k = w.clearance(p.x, p.z); if (k < 0) { worst = Math.min(worst, k); bad.push(`${c0},${r0} -> ${c},${r} at ${p.x.toFixed(2)},${p.z.toFixed(2)} (${k.toFixed(3)})`); break; } }
    }
  }
  return { moves, bad: bad.length, worst, bent, sCurves: steering.length, sExamples: steering.slice(0, 5), moreThanS: wiggles.length, wiggleExamples: wiggles.slice(0, 8), fartherFromShoreThanStraight: gain, closerThanStraight: loss, examples: bad.slice(0, 15) };
});
console.log(JSON.stringify(r, null, 1)); await browser.close();
