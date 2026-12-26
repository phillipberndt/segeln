// Plays full games with simple bots to check that the rules and map let every ship finish.
// Usage: node tools/simulate.mjs [games]
import fs from 'fs';
import { Captain } from '../src/ai.js';
import { throwWind, windShadow, movesFor, passesChannel, startDots, restartSquare } from '../src/rules.js';
const grid = JSON.parse(fs.readFileSync(new URL('../public/terrain.json', import.meta.url))).grid;
const R = grid.length, C = grid[0].length, water = (c, r) => r >= 0 && r < R && c >= 0 && c < C && grid[r][c] !== '#';
// distance to finishing for state (c, r, passed), over single steps in 8 directions
const key = (c, r, p) => `${c},${r},${p}`, dist = new Map(), q = [];
for (const [c, r] of startDots(grid)) { dist.set(key(c, r, 1), 0); q.push([c, r, 1]); }
while (q.length) {
  const [c, r, p] = q.shift(), d = dist.get(key(c, r, p));
  for (let dc = -1; dc <= 1; dc++) for (let dr = -1; dr <= 1; dr++) {
    const pc = c - dc, pr = r - dr; if ((!dc && !dr) || !water(pc, pr)) continue;
    for (const pp of [0, 1]) {   // predecessor state that steps (pc,pr)->(c,r)
      const np = pp || (passesChannel([pc, pr], [[c, r]]) ? 1 : 0);
      if (np !== p || dist.has(key(pc, pr, pp))) continue;
      dist.set(key(pc, pr, pp), d + 1); q.push([pc, pr, pp]);
    }
  }
}
let seed = 1; const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const games = +(process.argv[2] || 50);
const t0 = Date.now(), cap = new Captain(grid); console.log(`AI table built in ${Date.now() - t0} ms; harbour start value ${cap.value(6, 29, false).toFixed(1)} wind changes`);
for (const mode of ['greedy', 'ai']) {
let done = 0, rounds = 0, crashes = 0, turns = 0; seed = 1;
for (let g = 0; g < games; g++) {
  const dots = startDots(grid), ships = dots.map(d => ({ start: d, pos: d, passed: false, finished: false }));
  let wind = null, first = 0, n;
  for (n = 0; n < 3000 && ships.some(s => !s.finished); n++) {
    const res = throwWind(random, wind);
    if (res.kind !== 'lull') {
      wind = res.wind;
      for (let i = 0; i < ships.length; i++) {
        const s = ships[(first + i) % ships.length]; if (s.finished || windShadow(ships, s, wind)) continue;
        const legal = movesFor(grid, ships, s, wind).filter(m => m.legal);
        if (!legal.length) { s.pos = restartSquare(grid, ships, s); s.passed = false; crashes++; continue; }
        const score = m => (dist.get(key(...m.target, s.passed || passesChannel(s.pos, m.path) ? 1 : 0)) ?? 999) + random() * 3;
        const m = mode === 'ai' ? cap.choose(s, legal) : legal.sort((a, b) => score(a) - score(b))[0];
        if (passesChannel(s.pos, m.path)) s.passed = true;
        s.pos = m.target;
        if (s.passed && grid[s.pos[1]][s.pos[0]] === 'S') { s.finished = true; turns += n; }
      }
    }
    first = (first + 1) % ships.length;
  }
  if (ships.every(s => s.finished)) done++; rounds += n;
}
console.log(`${mode}: ${done}/${games} games finished; ship finishes after ${Math.round(turns / games / 6)} wind changes on average; ${crashes} crashes`);
}
