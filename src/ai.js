// Computer captains for Sailing.
//
// The AI knows, for every square and both race phases (before / after the channel), the expected number of
// wind changes still needed to finish, given the wind odds of the dice. It is computed once by value iteration:
//   V(s) = 1 + sum over winds w of p(w) * min over legal moves m of V(m(s)),   V(finished) = 0,
// where a wind with no legal move means a crash back to the harbour. Other ships are ignored in V; they only
// count for the move actually chosen, which picks the legal move with the smallest V.
import { DIRS, VEC, isWater, passesChannel, startDots } from './rules.js';

const FACES = ['N', 'O', 'S', 'W', null, null];
const COMBINE = { 'N+O': 'NO', 'O+S': 'SO', 'S+W': 'SW', 'N+W': 'NW' };
const STEPS = [4, 3, 2, 1];

/** Wind outcomes that move ships, with their probability among all throws that move ships. */
function windOdds() {
  const odds = new Map();
  for (const a of FACES) for (const b of FACES) {
    let w = null;
    if (a && b && a === b) w = { dir: a, strong: true };
    else if (a && b) { const d = COMBINE[[a, b].sort((x, y) => 'NOSW'.indexOf(x) - 'NOSW'.indexOf(y)).join('+')]; if (d) w = { dir: d, strong: false }; }
    else if (a || b) w = { dir: a || b, strong: false };
    if (!w) continue;   // lull or "wind holds": no new information about where ships can go
    const k = w.dir + (w.strong ? '!' : ''); odds.set(k, { wind: w, p: (odds.get(k)?.p || 0) + 1 });
  }
  const total = [...odds.values()].reduce((s, o) => s + o.p, 0);
  return [...odds.values()].map(o => ({ wind: o.wind, p: o.p / total }));
}

/** Targets reachable from (c, r) in wind w on an empty lake: [{ c, r, gate }] where gate = path crosses the channel. */
function targets(grid, c0, r0, wind) {
  const w = (DIRS.indexOf(wind.dir) + 4) % 8, out = [];
  for (let k = -3; k <= 3; k++) {
    const [dc, dr] = VEC[DIRS[(w + k + 8) % 8]], n = STEPS[Math.abs(k)] * (wind.strong ? 2 : 1);
    const path = []; let c = c0, r = r0, ok = true;
    for (let i = 0; i < n && ok; i++) { c += dc; r += dr; ok = isWater(grid, c, r); path.push([c, r]); }
    if (ok) out.push({ c, r, gate: passesChannel([c0, r0], path) });
  }
  return out;
}

export class Captain {
  /** @param {string[]} grid map rows, '#' land, 'S' start/finish */
  constructor(grid) {
    const R = grid.length, C = grid[0].length, odds = windOdds(), idx = (c, r, p) => (p * R + r) * C + c;
    const V = new Float64Array(2 * R * C).fill(60), cells = [];
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) if (isWater(grid, c, r)) cells.push([c, r]);
    const moves = new Map(cells.map(([c, r]) => [c + ',' + r, odds.map(o => targets(grid, c, r, o.wind))]));
    const dots = startDots(grid), finish = (c, r, p) => p === 1 && grid[r][c] === 'S';
    for (let it = 0; it < 400; it++) {
      const crash = dots.reduce((s, [c, r]) => s + V[idx(c, r, 0)], 0) / dots.length;
      let delta = 0;
      for (const [c, r] of cells) for (const p of [0, 1]) {
        if (finish(c, r, p)) { V[idx(c, r, p)] = 0; continue; }
        const per = moves.get(c + ',' + r); let v = 1;
        odds.forEach((o, i) => {
          let best = crash;
          for (const t of per[i]) best = Math.min(best, V[idx(t.c, t.r, p || (t.gate ? 1 : 0))]);
          v += o.p * best;
        });
        delta = Math.max(delta, Math.abs(v - V[idx(c, r, p)])); V[idx(c, r, p)] = v;
      }
      if (delta < 1e-3) break;
    }
    this.V = V; this.idx = idx; this.grid = grid;
  }

  /** Expected wind changes left for a ship at (c, r); passed = through the channel. */
  value(c, r, passed) { return this.V[this.idx(c, r, passed ? 1 : 0)]; }

  /**
   * Picks a move for a ship.
   * @param {{pos: number[], passed: boolean}} ship
   * @param {{target: number[], path: number[][], legal: boolean}[]} moves from movesFor
   * @returns the chosen legal move, or null when there is none
   */
  choose(ship, moves) {
    let best = null, bv = Infinity;
    for (const m of moves) {
      if (!m.legal) continue;
      const p = ship.passed || passesChannel(ship.pos, m.path);
      const v = this.value(m.target[0], m.target[1], p);
      if (v < bv) { bv = v; best = m; }
    }
    return best;
  }
}
