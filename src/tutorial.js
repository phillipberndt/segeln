// The tutorial: one lesson per rule, each played out with the game's own lake, boats, markers and cameras.
import * as THREE from 'three';
import { t } from './i18n.js';
import { movesFor, windShadow, VEC } from './rules.js';

const GOLD = 0xffc93c;
// The race as one line: out of the harbour, up the west side, east through the channel, down the east side, home.
const COURSE = [[8.5, 30.5], [12, 28], [12.7, 25.6], [9, 22.5], [4.5, 19.5], [3, 17.6], [1.6, 16.3], [1.2, 14.6], [2.7, 11], [3, 7.5], [2.6, 4.5],
  [4.8, 2.4], [7.5, 1.5], [11, 1.5], [14.5, 1.5], [17, 1.4], [19.6, 1.4], [21, 2.8], [21.2, 5.5], [20, 8.5], [19.5, 11], [19.5, 13.6],
  [18.4, 15.5], [16.8, 17.6], [16.2, 20.5], [13.8, 24.2], [12.6, 26.4], [11.6, 28.6], [9.5, 30.4]];
const v3 = ([x, z], y = 0) => new THREE.Vector3(x, y, z);
const sq = ([c, r]) => [c + 0.5, r + 0.5];

/** A flat arrow on the water from a to b ([x, z] world points), for showing directions. */
function arrowMesh(a, b, color, width = 0.32) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), head = Math.min(0.9, len * 0.35), s = new THREE.Shape();
  s.moveTo(0, -width / 2); s.lineTo(len - head, -width / 2); s.lineTo(len - head, -width * 1.3); s.lineTo(len, 0);
  s.lineTo(len - head, width * 1.3); s.lineTo(len - head, width / 2); s.lineTo(0, width / 2); s.closePath();
  const m = new THREE.Mesh(new THREE.ShapeGeometry(s), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
  m.rotation.x = Math.PI / 2; m.rotation.z = Math.atan2(b[1] - a[1], b[0] - a[0]);
  m.position.set(a[0], 0.23, a[1]); m.renderOrder = 6;
  return m;
}

export class Tutorial {
  /**
   * @param {object} game what the tutorial borrows from main.js: the world and its state ({grid, world, shared, state,
   *   captain, camera, cam, frameHooks, STOP}), animation (anim, wait, cancelAnims), cameras (setCam, topDown),
   *   markers (center, showMarkers, markers, flash), moves (sail, crash, blowWind), HUD (banner, who, hudReset),
   *   ships(list) to place boats and close() to restore the start screen.
   */
  constructor(game) {
    this.g = game; this.active = false; this.index = 0; this.run = 0;
    this.group = new THREE.Group(); game.world.scene.add(this.group);
    this.labels = []; this.hooks = [];
    this.layer = document.createElement('div'); this.layer.className = 'tlayer'; document.body.append(this.layer);
    const p = this.panel = document.createElement('div'); p.className = 'lesson'; p.style.display = 'none';
    p.innerHTML = `<button class="x" aria-label="${t.tut.close}"><svg width="16" height="16" viewBox="0 0 16 16" stroke="#6a8499" stroke-width="2.4" stroke-linecap="round"><path d="M3 3l10 10M13 3L3 13"/></svg></button>
      <h2></h2><p class="text"></p><div class="art"></div>
      <nav><button class="plain back"></button><div class="dots"></div><button class="go next"></button></nav>`;
    document.body.append(p);
    this.el = sel => p.querySelector(sel);
    this.el('.x').onclick = () => this.close();
    this.el('.back').onclick = () => this.show(this.index - 1);
    this.el('.next').onclick = () => (this.index === this.steps.length - 1 ? this.close() : this.show(this.index + 1));
    this.el('.back').textContent = t.tut.back;
    addEventListener('keydown', e => {
      if (!this.active) return;
      if (e.key === 'ArrowRight') this.el('.next').click();
      else if (e.key === 'ArrowLeft' && this.index > 0) this.show(this.index - 1);
      else if (e.key === 'Escape') this.close();
    });
    addEventListener('resize', () => this.active && this.reframe?.());
    game.frameHooks.push(() => this.active && this.placeLabels());
    this.steps = ['goal', 'wind', 'dice', 'distance', 'pick', 'order', 'aground', 'shadow', 'channel', 'finish'];
    this.el('.dots').innerHTML = this.steps.map(() => '<i></i>').join('');
  }

  open() { this.active = true; this.panel.style.display = ''; this.show(0); }

  close() {
    this.reset(); this.active = false; this.panel.style.display = 'none';
    this.g.close();
  }

  /** Stops the running lesson and clears everything it put on the lake. */
  reset() {
    const { g } = this;
    this.run++; g.cancelAnims(); g.state.pick = null; g.state.moves = [];
    g.markers.clear(); g.world.gridMat.opacity = 0; this.group.clear(); this.clearLabels(); this.reframe = null;
    for (const h of this.hooks.splice(0)) g.frameHooks.splice(g.frameHooks.indexOf(h), 1);
    this.el('.art').innerHTML = ''; document.querySelector('.compass').classList.remove('glow'); g.hudReset();
  }

  async show(i) {
    this.reset(); this.index = i;
    const key = this.steps[i], text = t.tut[key];
    this.el('h2').textContent = text.title; this.el('.text').textContent = text.text;
    this.el('.back').disabled = i === 0;
    this.el('.next').textContent = i === this.steps.length - 1 ? t.tut.done : t.tut.next;
    this.el('.dots').querySelectorAll('i').forEach((d, k) => d.classList.toggle('on', k === i));
    try { await this[key](); } catch (e) { if (e !== this.g.STOP) throw e; }
  }

  // ---------- helpers ----------
  /** Frames [x, z] points in the part of the screen above the lesson panel. */
  view(points, rate = 2.5) {
    this.reframe = () => this.g.topDown(points.map(p => v3(p)), rate, this.panel.offsetHeight + 24);
    this.reframe();
  }
  /** Frames the squares around a square, radius in squares. */
  around([c, r], radius) { this.view([[c + 0.5 - radius, r + 0.5 - radius], [c + 0.5 + radius, r + 0.5 + radius]]); }

  /** A label at a world point ([x, z] or a function returning one), drawn over the canvas. */
  label(text, at, cls = '') {
    const el = document.createElement('div'); el.className = 'tl ' + cls; el.textContent = text; this.layer.append(el);
    const l = { el, at }; this.labels.push(l); return l;
  }
  clearLabels() { this.labels = []; this.layer.innerHTML = ''; }
  placeLabels() {
    const v = new THREE.Vector3();
    for (const { el, at } of this.labels) {
      const [x, z] = typeof at === 'function' ? at() : at;
      v.set(x, 0.3, z).project(this.g.camera);
      el.style.display = v.z > 1 ? 'none' : '';
      el.style.transform = `translate(${(v.x + 1) / 2 * innerWidth}px, ${(1 - v.y) / 2 * innerHeight}px) translate(-50%, -100%)`;
    }
  }

  /** Sets the wind at once (or over dur seconds) and remembers it as the game's wind. */
  async setWind(wind, dur = 0.01) { this.g.state.wind = wind; await this.g.blowWind(wind, dur); }

  /** Shows the move markers of a ship and fades in the grid; returns the moves. */
  showMoves(ship, wind) {
    const { g } = this, moves = movesFor(g.grid, g.state.ships, ship, wind);
    g.state.moves = moves; g.showMarkers(ship, moves); g.world.gridMat.opacity = 0.35;
    return moves;
  }
  /** Why an illegal move is blocked, for its label. */
  blockedBy(ship, move) {
    const [lc, lr] = move.path.at(-1) || ship.pos, [dc, dr] = VEC[move.dir], c = lc + dc, r = lr + dr, grid = this.g.grid;
    if (r < 0 || r >= grid.length || c < 0 || c >= grid[0].length) return t.tut.edge;
    return grid[r][c] === '#' ? t.tut.land : t.tut.ship;
  }
  clearMarkers() { this.g.markers.clear(); this.g.world.gridMat.opacity = 0; this.clearLabels(); }

  /** Two wind dice in the panel; roll() spins them and lands on the faces (N, O, S, W or null for blank). */
  makeDice(caption = '') {
    const art = this.el('.art');
    art.innerHTML = '<div class="dice"><div class="die"></div><div class="die"></div></div><div class="caption"></div>';
    const dice = art.querySelectorAll('.die'), cap = art.querySelector('.caption');
    const face = (d, f) => { d.textContent = f ? t.faces[f] : ''; d.classList.toggle('blank', !f); };
    cap.textContent = caption;
    return {
      caption: text => { cap.textContent = text; },
      roll: async (a, b, color) => {
        const faces = ['N', 'O', 'S', 'W', null, null];
        dice.forEach(d => { d.style.borderColor = color ? '#' + color.toString(16).padStart(6, '0') : ''; d.classList.add('rolling'); });
        let n = 0;
        await this.g.anim(0.7, () => { if (n++ % 4 === 0) dice.forEach(d => face(d, faces[Math.floor(Math.random() * 6)])); });
        dice.forEach(d => d.classList.remove('rolling'));
        face(dice[0], a); face(dice[1], b);
      },
    };
  }
  caption(text) {
    const art = this.el('.art'); let cap = art.querySelector('.caption');
    if (!cap) { cap = document.createElement('div'); cap.className = 'caption'; art.append(cap); }
    cap.textContent = text;
  }

  /** A big arrow on the water beside a point, turning with the wind as it blows. */
  windArrow([x, z]) {
    const a = arrowMesh([0, 0], [2.2, 0], 0xffffff, 0.22); a.material.opacity = 0.7; this.group.add(a);
    const hook = () => {
      const w = this.g.shared.wind.value, d = Math.hypot(w.x, w.y) || 1, dx = w.x / d, dz = w.y / d;
      a.position.set(x - dx * 1.1 - dz * 1.3, 0.24, z - dz * 1.1 + dx * 1.3); a.rotation.z = Math.atan2(dz, dx);
    };
    hook(); this.hooks.push(hook); this.g.frameHooks.push(hook);
  }

  // ---------- lessons ----------
  async goal() {
    const { g } = this;
    const [boat] = g.ships([{ pos: [7, 31] }, { pos: [9, 31] }, { pos: [11, 32] }]);
    await this.setWind({ dir: 'SW', strong: false });
    this.view([[0, 0], [25, 33]]);
    const curve = new THREE.CatmullRomCurve3(COURSE.map(p => v3(p)), false, 'centripetal'), N = 600, pts = curve.getSpacedPoints(N);
    // a ribbon along the course, revealed behind the boat
    const pos = [], idx = [];
    pts.forEach((p, i) => {
      const q = pts[Math.min(N, i + 1)], o = pts[Math.max(0, i - 1)], dx = q.x - o.x, dz = q.z - o.z, l = Math.hypot(dx, dz) || 1;
      pos.push(p.x - dz / l * 0.09, 0.23, p.z + dx / l * 0.09, p.x + dz / l * 0.09, 0.23, p.z - dx / l * 0.09);
      if (i < N) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
    });
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
    const ribbon = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
    ribbon.renderOrder = 6; this.group.add(ribbon);
    this.group.add(arrowMesh([8.6, 1.5], [13.6, 1.5], GOLD, 0.16));
    this.label(t.tut.startFinish, [11, 30.4]);
    this.label(t.tut.channelLabel, [11, 1.1]);
    for (;;) {
      geo.setDrawRange(0, 0); Object.assign(boat, { x: 7.5, z: 31.5 }); boat.boat.heading = 0;
      await g.wait(1);
      await g.anim(11, k => {
        const u = Math.min(0.999, k), p = curve.getPointAt(u), d = curve.getTangentAt(u);
        boat.x = p.x; boat.z = p.z; boat.boat.heading = Math.atan2(-d.x, -d.z);
        geo.setDrawRange(0, Math.floor(u * N) * 6);
      });
      await g.wait(2);
    }
  }

  async wind() {
    const { g } = this;
    g.ships([{ pos: [12, 21] }]);
    await this.setWind({ dir: 'N', strong: false });
    this.around([12, 21], 3.5);
    this.windArrow([12.5, 21.5]);
    document.querySelector('.compass').classList.add('glow');
    for (let k = 0; ; k = (k + 1) % 8) {
      const dir = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'][k];
      this.caption(t.tut.windFrom(t.from[dir]));
      await this.setWind({ dir, strong: false }, 1.4);
      await g.wait(1.8);
    }
  }

  async dice() {
    const { g } = this;
    g.ships([{ pos: [12, 21] }]);
    await this.setWind({ dir: 'W', strong: false });
    this.around([12, 21], 3.5);
    this.windArrow([12.5, 21.5]);
    const dice = this.makeDice();
    const examples = [['N', null, { dir: 'N', strong: false }], ['N', 'O', { dir: 'NO', strong: false }], ['O', 'O', { dir: 'O', strong: true }],
      [null, null, { dir: 'O', strong: true }], ['N', 'S', null]];
    for (;;) {
      for (let k = 0; k < examples.length; k++) {
        const [a, b, wind] = examples[k];
        dice.caption('\u00a0');
        await dice.roll(a, b);
        dice.caption(t.tut.diceCases[k]);
        await this.setWind(wind, 1.4);
        await g.wait(2.4);
      }
    }
  }

  async distance() {
    const { g } = this;
    const [ship] = g.ships([{ pos: [12, 21], heading: Math.PI }]);
    this.view([[5, 15], [20, 29]]);
    for (;;) {
      for (const [wind, caption] of [[{ dir: 'N', strong: false }, t.tut.normal], [{ dir: 'N', strong: true }, t.tut.strong], [{ dir: 'NO', strong: false }, t.tut.turned]]) {
        this.clearMarkers();
        this.caption(caption);
        await this.setWind(wind, 1.2);
        const moves = this.showMoves(ship, wind);
        for (const m of moves) {
          const n = Math.max(Math.abs(m.target[0] - ship.pos[0]), Math.abs(m.target[1] - ship.pos[1]));
          this.label(String(n), sq(m.target), 'num' + (m.legal ? '' : ' off'));
        }
        const [dc, dr] = VEC[wind.dir];
        this.label(t.tut.noWind, sq([ship.pos[0] + 2 * dc, ship.pos[1] + 2 * dr]), 'bad');
        await g.wait(3.6);
      }
    }
  }

  async pick() {
    const { g } = this;
    for (;;) {
      const [ship] = g.ships([{ pos: [20, 20] }, { pos: [17, 23], heading: 0.6 }]);
      const wind = { dir: 'NO', strong: false };
      await this.setWind(wind);
      this.view([[14.5, 16], [24, 26]]);
      const moves = this.showMoves(ship, wind);
      for (const m of moves) if (!m.legal) this.label(this.blockedBy(ship, m), sq(m.target), 'off');
      this.label(t.tut.tap, sq(moves.find(m => m.dir === 'N').target), 'tap');
      const move = await new Promise(res => { g.state.pick = res; });
      this.clearMarkers();
      await g.sail(ship, move, false);
      await g.wait(1.2);
    }
  }

  async order() {
    const { g } = this;
    const rounds = [[0, ['S', null], { dir: 'S', strong: false }], [1, ['S', 'W'], { dir: 'SW', strong: false }], [2, ['N', 'S'], null]];
    for (;;) {
      const ships = g.ships([{ pos: [6, 24] }, { pos: [10, 24] }, { pos: [14, 24] }]);
      await this.setWind({ dir: 'W', strong: false });
      this.view([[2, 13], [19, 26]]);
      const dice = this.makeDice();
      for (const [first, faces, wind] of rounds) {
        const thrower = ships[first];
        g.who(thrower); dice.caption(t.tut.throws(thrower.name));
        await dice.roll(...faces, thrower.color);
        await this.setWind(wind, 1.2);
        if (!wind) { dice.caption(t.lullText); await g.wait(2.4); continue; }
        const order = ships.map((_, i) => ships[(first + i) % ships.length]);
        order.forEach((s, i) => this.label(String(i + 1), () => [s.x, s.z - 0.5], 'num'));
        await g.wait(1);
        for (const s of order) {
          g.who(s);
          const moves = this.showMoves(s, wind), move = g.captain.choose(s, moves);
          await g.wait(0.7); await g.flash(s, move.target);
          g.markers.clear(); g.world.gridMat.opacity = 0;
          await g.sail(s, move, false);
        }
        this.clearLabels();
      }
      await g.wait(1.5);
    }
  }

  async aground() {
    const { g } = this;
    for (;;) {
      const [ship] = g.ships([{ pos: [1, 13], start: [7, 31], heading: 0 }, { pos: [2, 12], heading: 0.8 }]);
      const wind = { dir: 'N', strong: false };
      await this.setWind(wind);
      this.view([[-1, 9], [7, 19]]);
      const moves = this.showMoves(ship, wind);
      for (const m of moves) this.label(this.blockedBy(ship, m), sq(m.target), 'off');
      await g.wait(3);
      this.clearMarkers();
      await g.crash(ship);
      await g.wait(1.6);
    }
  }

  async shadow() {
    const { g } = this;
    const [ship, other] = g.ships([{ pos: [12, 22] }, { pos: [12, 21], heading: Math.PI / 2 }]);
    const wind = { dir: 'N', strong: false };
    await this.setWind(wind);
    this.around([12, 21.5], 2.6);
    this.windArrow([12.5, 21]);
    const shade = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x0d3050, transparent: true, opacity: 0.22, depthWrite: false }));
    shade.rotation.x = -Math.PI / 2; shade.position.set(12.5, 0.22, 22.5); this.group.add(shade);
    g.world.gridMat.opacity = 0.35;
    this.label(t.tut.upwind, () => [other.x, other.z - 0.45]);
    this.label(t.tut.skips, () => [ship.x, ship.z + 0.9], 'bad');
    if (!windShadow(g.state.ships, ship, wind)) throw new Error('shadow lesson: no wind shadow');
    ship.boat.luffing = true;
    for (;;) await g.wait(10);
  }

  async channel() {
    const { g } = this;
    for (;;) {
      const [ship] = g.ships([{ pos: [7, 1], heading: -Math.PI / 2 }]);
      const wind = { dir: 'W', strong: false };
      await this.setWind(wind);
      this.view([[4.5, -0.5], [16.5, 5]]);
      const arrow = arrowMesh([8.2, 1.5], [14.2, 1.5], GOLD); this.group.add(arrow);
      this.label(t.tut.channelLabel, [11.2, 1.1]);
      this.label(t.faces.W, [7.2, 2.4], 'num'); this.label(t.faces.O, [15.2, 2.4], 'num');
      await g.wait(2.4);
      const moves = this.showMoves(ship, wind), move = moves.find(m => m.dir === 'O');
      await g.wait(1.2); await g.flash(ship, move.target);
      this.clearMarkers(); this.group.remove(arrow);
      await g.sail(ship, move, true);
      g.banner(t.channel(ship.name), t.channelText, 2.4);
      await g.wait(2.6);
    }
  }

  async finish() {
    const { g } = this;
    for (;;) {
      const [ship] = g.ships([{ pos: [11, 28], passed: true, heading: Math.PI }, { pos: [9, 31] }, { pos: [15, 31] }]);
      const wind = { dir: 'N', strong: false };
      await this.setWind(wind);
      this.view([[6, 25.5], [17, 33]]);
      const moves = this.showMoves(ship, wind), move = moves.find(m => m.dir === 'S');
      this.label(t.tut.finishLabel, sq(move.target), 'gold');
      await g.wait(2.6); await g.flash(ship, move.target);
      this.clearMarkers();
      await g.sail(ship, move, true);
      g.banner(t.home(ship.name), t.place(1), 2.6);
      const c = new THREE.Vector3(ship.x, 0.2, ship.z), a0 = Math.atan2(g.cam.pos.z - c.z, g.cam.pos.x - c.x);
      await g.anim(2.4, k => { const a = a0 + k * 1.6; g.cam.follow = () => [c.clone().add(new THREE.Vector3(Math.cos(a) * 2.6, 1.3 + k * 0.8, Math.sin(a) * 2.6)), c]; g.cam.rate = 4; });
      await g.wait(1);
    }
  }
}
