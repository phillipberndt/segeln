// Game rules for Sailing: wind dice, legal moves, crashes, channel and finish.
// Grid coordinates: [col, row], col 0 = west edge, row 0 = north edge.

export const DIRS = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
export const VEC = { N: [0, -1], NO: [1, -1], O: [1, 0], SO: [1, 1], S: [0, 1], SW: [-1, 1], W: [-1, 0], NW: [-1, -1] };
/** Wind is named as in sailing, by where it comes FROM: a north wind blows toward the south. */
export const flow = dir => VEC[DIRS[(DIRS.indexOf(dir) + 4) % 8]];
const COMBINE = { 'N+O': 'NO', 'O+S': 'SO', 'S+W': 'SW', 'N+W': 'NW' };
const FACES = ['N', 'O', 'S', 'W', null, null];
// Steps by rotation away from the wind direction, in 45° units: with the wind 4, diagonal forward 3, sideways 2, diagonal back 1.
const STEPS = [4, 3, 2, 1];

/**
 * Throws both wind dice.
 * @param {() => number} random uniform [0, 1)
 * @param {{dir: string, strong: boolean} | null} last previous wind, repeated on blank + blank
 * @returns {{dice: (string|null)[], kind: 'wind'|'same'|'lull', wind: {dir: string, strong: boolean} | null}}
 *   e.g. {dice: ['N', 'O'], kind: 'wind', wind: {dir: 'NO', strong: false}}
 */
export function throwWind(random, last) {
  const dice = [FACES[Math.floor(random() * 6)], FACES[Math.floor(random() * 6)]];
  const [a, b] = dice;
  if (!a && !b) return last ? { dice, kind: 'same', wind: last } : { dice, kind: 'lull', wind: null };
  if (!a || !b) return { dice, kind: 'wind', wind: { dir: a || b, strong: false } };
  if (a === b) return { dice, kind: 'wind', wind: { dir: a, strong: true } };
  const dir = COMBINE[[a, b].sort((x, y) => 'NOSW'.indexOf(x) - 'NOSW'.indexOf(y)).join('+')];
  return dir ? { dice, kind: 'wind', wind: { dir, strong: false } } : { dice, kind: 'lull', wind: null };
}

export function isWater(grid, c, r) {
  return r >= 0 && r < grid.length && c >= 0 && c < grid[0].length && grid[r][c] !== '#';
}

/**
 * Lists the 7 candidate moves of one ship.
 * @returns {{dir: string, path: number[][], target: number[], legal: boolean}[]}
 *   path holds every square entered, ending with target; an illegal path ends where it was blocked.
 */
export function movesFor(grid, ships, ship, wind) {
  const occupied = new Set(ships.filter(s => s !== ship).map(s => s.pos.join(',')));
  const w = (DIRS.indexOf(wind.dir) + 4) % 8, out = [];   // downwind
  for (let k = -3; k <= 3; k++) {
    const dir = DIRS[(w + k + 8) % 8], [dc, dr] = VEC[dir];
    const n = STEPS[Math.abs(k)] * (wind.strong ? 2 : 1);
    const path = []; let [c, r] = ship.pos, legal = true;
    for (let i = 0; i < n; i++) {
      c += dc; r += dr;
      if (!isWater(grid, c, r) || occupied.has(c + ',' + r)) { legal = false; break; }
      path.push([c, r]);
    }
    out.push({ dir, path, target: [ship.pos[0] + dc * n, ship.pos[1] + dr * n], legal });
  }
  return out;
}

/**
 * The ship whose square is right upwind of this ship (one step toward where the wind comes from), or undefined.
 * That ship takes the wind out of this one's sails, so it skips its turn.
 */
export function windShadow(ships, ship, wind) {
  const [dc, dr] = VEC[wind.dir], c = ship.pos[0] + dc, r = ship.pos[1] + dr;
  return ships.find(s => s !== ship && s.pos[0] === c && s.pos[1] === r);
}

/** True when a path crosses the channel gate from K2 to L2 (col 10 -> 11 in row 1), heading east. */
export function passesChannel(from, path) {
  let prev = from;
  for (const p of path) { if (prev[0] <= 10 && p[0] >= 11 && (p[1] === 1 || prev[1] === 1)) return true; prev = p; }
  return false;
}

export function startDots(grid) {
  const dots = [];
  grid.forEach((row, r) => [...row].forEach((ch, c) => { if (ch === 'S') dots.push([c, r]); }));
  return dots.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

/** Restart square after a crash: own dot if free, else the first free dot. */
export function restartSquare(grid, ships, ship) {
  const taken = new Set(ships.filter(s => s !== ship).map(s => s.pos.join(',')));
  if (!taken.has(ship.start.join(','))) return ship.start;
  return startDots(grid).find(d => !taken.has(d.join(',')));
}

/**
 * True when the move squeezes through a gap: a diagonal step between two corner-touching obstacles,
 * or a straight step into a square with land or ships on both sides. The board edge does not count.
 */
export function tightSpot(grid, ships, ship, move) {
  const occ = new Set(ships.filter(s => s !== ship).map(s => s.pos.join(',')));
  const R = grid.length, C = grid[0].length;
  const blocked = (c, r) => r >= 0 && r < R && c >= 0 && c < C && (grid[r][c] === '#' || occ.has(c + ',' + r));
  let [pc, pr] = ship.pos;
  for (const [c, r] of move.path) {
    const dc = c - pc, dr = r - pr;
    if (dc && dr ? blocked(pc + dc, pr) && blocked(pc, pr + dr) : blocked(c + dr, r + dc) && blocked(c - dr, r - dc)) return true;
    pc = c; pr = r;
  }
  return false;
}
