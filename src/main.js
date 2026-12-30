// Sailing: game flow, cameras, move selection and HUD.
import * as THREE from 'three';
import { World, shared, waveHeight } from './world.js';
import { Boat } from './boat.js';
import { Ambience } from './audio.js';
import { Captain } from './ai.js';
import { t, translatePage } from './i18n.js';
import { Tutorial } from './tutorial.js';
import { throwWind, movesFor, passesChannel, startDots, restartSquare, tightSpot, windShadow, flow } from './rules.js';

const PLAYERS = [0xe63946, 0x1d7fe0, 0xffc300, 0x2a9d4b, 0x8e44ad, 0xf77f00].map((color, i) => [t.colors[i], color]);
translatePage();
const $ = id => document.getElementById(id);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fd8fb); scene.fog = new THREE.Fog(0xbfe6ff, 60, 160);
const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 300);
scene.add(new THREE.HemisphereLight(0xcfeaff, 0x5f8a4a, 1.3));
const sun = new THREE.DirectionalLight(0xfff1d6, 2.6); sun.position.set(12.5 + 14, 22, 16.5 + 8); sun.target.position.set(12.5, 0, 16.5);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -24, right: 24, top: 24, bottom: -24, near: 1, far: 70 });
sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02; scene.add(sun, sun.target);

const terrain = await (await fetch('./terrain.json')).json();
const grid = terrain.grid, world = new World(scene, terrain), audio = new Ambience(), captain = new Captain(grid);
const center = (c, r) => new THREE.Vector3(c + 0.5, 0, r + 0.5);

// ---------- adaptive quality ----------
// Level 3 is everything we have; each step down trades detail for frame rate. The game starts high (one level
// lower on small devices), measures the frame rate while things move, steps down when it stays below 45 fps,
// and tries one level up again after a long smooth stretch. ?q=0..3 pins a level.
const pinned = new URLSearchParams(location.search).get('q');
const quality = {
  level: pinned !== null ? +pinned : (navigator.hardwareConcurrency <= 4 || navigator.deviceMemory <= 4 ? 2 : 3),
  frames: 0, time: 0, good: 0, cooldown: 0, ups: 0,
};
function applyQuality(level) {
  quality.level = level;
  renderer.setPixelRatio(Math.min(devicePixelRatio, [0.75, 1, 1.5, 2][level]));
  resize();
  const shadows = level >= 1, size = level >= 3 ? 2048 : 1024;
  if (sun.castShadow !== shadows || sun.shadow.mapSize.x !== size) {
    sun.castShadow = shadows; sun.shadow.mapSize.set(size, size); sun.shadow.map?.dispose(); sun.shadow.map = null;
  }
  world.setDetail(level);
}
/** Called for every frame rendered while something animates; dt in seconds. */
function measure(dt) {
  if (pinned !== null) return;
  if (quality.cooldown > 0) { quality.cooldown -= dt; return; }
  quality.frames++; quality.time += dt;
  if (quality.time < 2) return;
  const fps = quality.frames / quality.time; quality.frames = 0; quality.time = 0;
  if (fps < 45 && quality.level > 0) { applyQuality(quality.level - 1); quality.cooldown = 1.5; quality.good = 0; }
  else if (fps > 57) {
    if (++quality.good >= 15 && quality.level < 3 && quality.ups < 2) { quality.ups++; applyQuality(quality.level + 1); quality.cooldown = 1.5; quality.good = 0; }
  } else quality.good = 0;
}

// ---------- animation and camera ----------
let skip = false, last = performance.now() / 1000, frame = 0, time = 0;
const anims = [], frameHooks = [];
/** Runs fn(k) with k going 0..1 over dur seconds; a tap makes it run faster. */
const anim = (dur, fn) => new Promise((resolve, reject) => anims.push({ t: 0, dur, fn, resolve, reject }));
/** Thrown into everything awaiting an animation when cancelAnims() drops them. */
const STOP = new Error('animation cancelled');
const cancelAnims = () => { for (const a of anims.splice(0)) a.reject(STOP); };
const wait = s => anim(s, () => {});
const cam = { pos: new THREE.Vector3(12.5, 45, 30), look: new THREE.Vector3(12.5, 0, 16.5), follow: null, rate: 2.5 };
const setCam = (pos, look, rate = 2.5) => { cam.follow = () => [pos, look]; cam.rate = rate; };

/**
 * Top-down view framing all points, tilted a little so the 3D still shows.
 * bottom: pixels at the bottom of the screen covered by a panel; the points are framed in the space above it.
 */
function topDown(points, rate = 2.5, bottom = 0) {
  const box = new THREE.Box3().setFromPoints(points).expandByScalar(1.2), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  const f = Math.min(0.6, bottom / innerHeight), v = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const d = Math.max(s.z / 2 / v / (1 - f), s.x / 2 / v / camera.aspect, 6);
  c.z += f * d * v;
  setCam(c.clone().add(new THREE.Vector3(0, d, d * 0.22)), c, rate);
}
const wholeLake = () => topDown([new THREE.Vector3(0, 0, 0), new THREE.Vector3(25, 0, 33)]);

function resize() {
  renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();

// ---------- HUD ----------
let bannerTimer;
function banner(title, text = '', secs = 2) {
  $('bannerTitle').textContent = title; $('bannerText').textContent = text; $('banner').classList.add('show');
  clearTimeout(bannerTimer); bannerTimer = setTimeout(() => $('banner').classList.remove('show'), secs * 1000);
}
const hint = t => { $('hint').textContent = t; };
function who(ship) {
  $('whoDot').style.background = '#' + ship.color.toString(16).padStart(6, '0'); $('whoName').textContent = ship.name;
  $('whoTag').style.display = ship.cpu ? '' : 'none';
}
function compass(wind) {
  const a = $('arrow');
  if (!wind) { a.style.opacity = 0.25; return; }
  const [dx, dz] = flow(wind.dir); a.style.opacity = 1;   // the arrow shows where the wind blows to
  a.style.transform = `rotate(${Math.atan2(dx, -dz) * 180 / Math.PI}deg) scale(${wind.strong ? 1.25 : 1})`;
}

// ---------- game state ----------
const state = { ships: [], wind: null, first: 0, places: [], pick: null, moves: [], overview: false };
let gameActive = false;
let wakeLock = null;
let wakeLockRequestPending = false;

async function keepScreenAwake() {
  gameActive = true;
  if (!('wakeLock' in navigator) || document.hidden || wakeLock || wakeLockRequestPending) return;
  wakeLockRequestPending = true;
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    if (!gameActive) {
      await sentinel.release();
      return;
    }
    sentinel.addEventListener('release', () => {
      if (wakeLock === sentinel) wakeLock = null;
    });
    wakeLock = sentinel;
  } catch (error) {
    console.warn('Could not keep the screen awake.', error);
  } finally {
    wakeLockRequestPending = false;
  }
}

async function letScreenSleep() {
  gameActive = false;
  const sentinel = wakeLock;
  wakeLock = null;
  if (sentinel) {
    try {
      await sentinel.release();
    } catch (error) {
      console.warn('Could not release the screen wake lock.', error);
    }
  }
}

const random = Math.random;
const SAVE_KEY = 'sailing.activeGame';
const directions = new Set(['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW']);

function validWind(wind) {
  return wind === null || (directions.has(wind?.dir) && typeof wind.strong === 'boolean');
}

function loadGame() {
  let raw;
  try {
    raw = localStorage.getItem(SAVE_KEY);
  } catch (error) {
    console.error('Could not read the saved game.', error);
    return null;
  }
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw), { humans, cpus, ships, progress } = saved;
    const count = humans + cpus;
    const validProgress = progress && ['round', 'wind', 'turns'].includes(progress.phase)
      && Number.isInteger(progress.turnIndex) && progress.turnIndex >= 0 && progress.turnIndex <= count
      && (progress.phase === 'round'
        ? progress.turnIndex === 0 && progress.pendingRes === null
        : progress.pendingRes && ['wind', 'same', 'lull'].includes(progress.pendingRes.kind)
          && (progress.pendingRes.kind === 'lull'
            ? progress.pendingRes.wind === null
            : validWind(progress.pendingRes.wind) && progress.pendingRes.wind !== null)
          && (progress.phase !== 'wind' || progress.turnIndex === 0));
    const validShips = Array.isArray(ships) && ships.length === count && ships.every(ship =>
      Array.isArray(ship.pos) && ship.pos.length === 2 && ship.pos.every(Number.isInteger)
      && Array.isArray(ship.start) && ship.start.length === 2 && ship.start.every(Number.isInteger)
      && [ship.x, ship.z, ship.heading].every(Number.isFinite)
      && typeof ship.passed === 'boolean' && typeof ship.finished === 'boolean');
    if (saved.version !== 1 || !Number.isInteger(humans) || !Number.isInteger(cpus)
      || humans < 0 || cpus < 0 || count < 1 || count > 6 || !validShips
      || !validWind(saved.wind) || !Number.isInteger(saved.first) || saved.first < 0 || saved.first >= count
      || !Array.isArray(saved.places) || saved.places.some(i => !Number.isInteger(i) || i < 0 || i >= count)
      || !validProgress) throw new Error('Saved game data is invalid.');
    return saved;
  } catch (error) {
    console.warn('Discarding an invalid saved game.', error);
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch (storageError) {
      console.error('Could not remove the invalid saved game.', storageError);
    }
    return null;
  }
}

function saveGame(progress) {
  const humans = state.ships.filter(ship => !ship.cpu).length;
  const cpus = state.ships.length - humans;
  const saved = {
    version: 1, humans, cpus,
    ships: state.ships.map(({ start, pos, x, z, passed, finished, boat }) => ({
      start, pos, x, z, passed, finished, heading: boat.heading,
    })),
    wind: state.wind, first: state.first,
    places: state.places.map(ship => state.ships.indexOf(ship)),
    progress,
  };
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(saved));
  } catch (error) {
    console.error('Could not save the game.', error);
  }
}

function clearSavedGame() {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch (error) {
    console.error('Could not clear the saved game.', error);
  }
}

/** Seats people first, then computer captains, one ship per harbour buoy. */
function makeShips(humans, cpus) {
  const dots = startDots(grid);
  for (const s of state.ships) scene.remove(s.boat.group);
  state.ships.length = 0;
  for (let i = 0; i < humans + cpus; i++) {
    const [name, color] = PLAYERS[i], boat = new Boat(color);
    scene.add(boat.group);
    state.ships.push({ name, color, boat, cpu: i >= humans, start: dots[i], pos: dots[i], passed: false, finished: false, x: dots[i][0] + 0.5, z: dots[i][1] + 0.5 });
  }
}

// ---------- move markers ----------
/** Where the other ships are, for courses that keep clear of them. */
const others = ship => state.ships.filter(s => s !== ship).map(s => [s.x, s.z]);
const markers = new THREE.Group(); markers.renderOrder = 5; scene.add(markers);
function showMarkers(ship, moves) {
  markers.clear();
  for (const m of moves) {
    const [c, r] = m.target, p = center(c, r);
    const home = m.legal && (ship.passed || passesChannel(ship.pos, m.path)) && grid[r][c] === 'S';
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.28, home ? 0.48 : 0.42, 40), new THREE.MeshBasicMaterial({
      color: m.legal && home ? 0xffc93c : ship.color,
      transparent: true, opacity: m.legal ? 1 : 0.35, depthWrite: false,
    }));
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.28, 32), new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: m.legal ? 0.75 : 0.15, depthWrite: false,
    }));
    for (const o of [ring, disc]) {
      o.rotation.x = -Math.PI / 2; o.position.set(p.x, 0.24, p.z);
      if (m.legal) o.userData.pulse = true;
      markers.add(o);
    }
    if (m.legal) {
      const pts = world.route(ship.pos, m.path, others(ship)).map(v => v.clone().setY(0.22));
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.15, gapSize: 0.1, transparent: true, opacity: 0.8 }));
      line.computeLineDistances(); markers.add(line);
    } else {
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([center(...ship.pos).setY(0.21), p.clone().setY(0.21)]),
        new THREE.LineDashedMaterial({ color: ship.color, dashSize: 0.15, gapSize: 0.1, transparent: true, opacity: 0.35 }));
      line.computeLineDistances(); markers.add(line);
    }
  }
}

/** Blinks the target circle a computer captain picked, so everyone sees where it is going. */
async function flash(ship, [c, r]) {
  const p = center(c, r);
  const parts = markers.children.filter(o => o.userData.pulse && Math.abs(o.position.x - p.x) < 0.01 && Math.abs(o.position.z - p.z) < 0.01);
  const ring = parts.find(o => o.geometry.type === 'RingGeometry'), disc = parts.find(o => o.geometry.type === 'CircleGeometry');
  const base = ring.material.color.getHex();
  await anim(0.6, k => {
    const on = Math.sin(k * Math.PI * 4) > 0;
    ring.material.color.set(on ? 0xffffff : base); disc.material.color.set(on ? base : 0xffffff);
  });
  ring.material.color.set(base); disc.material.color.set(0xffffff);
}

// ---------- input ----------
const ray = new THREE.Raycaster(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.2);
let down = null;
addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
addEventListener('pointerup', e => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 12 || e.target.closest('button')) return;
  if (!state.pick) { if (anims.length && !tutorial.active) skip = true; return; }
  ray.setFromCamera(new THREE.Vector2(e.clientX / innerWidth * 2 - 1, -e.clientY / innerHeight * 2 + 1), camera);
  const hit = ray.ray.intersectPlane(ground, new THREE.Vector3()); if (!hit) return;
  // forgiving: take the nearest legal target within a square and a half of the tap
  let best = null, bd = 1.5;
  for (const m of state.moves) if (m.legal) { const d = hit.distanceTo(center(...m.target).setY(0.2)); if (d < bd) { bd = d; best = m; } }
  if (best) { const p = state.pick; state.pick = null; p(best); }
});
$('mute').onclick = () => { audio.muted = !audio.muted; audio.setMuted(audio.muted); $('waves').style.opacity = audio.muted ? 0 : 1; };
$('overview').onclick = () => {
  if (!state.pick) return;
  state.overview = !state.overview;
  state.overview ? wholeLake() : frameMoves(state.current, state.moves);
};

// ---------- game flow ----------
function frameMoves(ship, moves) {
  topDown([center(...ship.pos), ...moves.map(m => center(...m.target))]);
}

/** The wind changes. The camera stays put; sea, streaks, trees and sails turn to the new wind. */
async function windMoment(res) {
  if (res.kind === 'lull') banner(t.lull, t.lullText, 2.2);
  else if (res.kind === 'same') banner(t.holds, t.holdsText(t.from[res.wind.dir], res.wind.strong), 2.2);
  else banner(res.wind.strong ? t.strongWind : t.turns, t.nowText(t.from[res.wind.dir], res.wind.strong), 2.2);
  await blowWind(res.kind === 'lull' ? null : res.wind);
}

/** Turns sea, streaks, trees, sails, sound and compass to a new wind over dur seconds; null is a lull. */
async function blowWind(wind, dur = 2.2) {
  const from = shared.wind.value.clone(), fromS = shared.strength.value;
  const to = wind ? new THREE.Vector2(...flow(wind.dir)).normalize() : from.clone();
  const toS = !wind ? 0.12 : wind.strong ? 2 : 1;
  const a0 = Math.atan2(from.y, from.x); let da = Math.atan2(to.y, to.x) - a0; da = Math.atan2(Math.sin(da), Math.cos(da));
  shared.waveA.value.copy(shared.waveB.value); shared.waveB.value.copy(to); shared.mix.value = 0;
  audio.setWind(toS);
  compass(wind);
  await anim(dur, k => {
    const e = k * k * (3 - 2 * k), a = a0 + da * e;
    shared.wind.value.set(Math.cos(a), Math.sin(a)); shared.strength.value = fromS + (toS - fromS) * e; shared.mix.value = e;
  });
}

/** Top-down view of the water around a ship. */
function frameShip(ship) {
  const p = new THREE.Vector3(ship.x, 0, ship.z);
  topDown([p.clone().add(new THREE.Vector3(-3.5, 0, -3.5)), p.clone().add(new THREE.Vector3(3.5, 0, 3.5))]);
}

/** Sails a boat along its path; a hero move gets a chase camera behind the boat. */
async function sail(ship, move, hero) {
  const pts = world.route(ship.pos, move.path, others(ship));
  const seg = []; let total = 0;
  for (let i = 1; i < pts.length; i++) { const l = pts[i].distanceTo(pts[i - 1]); seg.push(l); total += l; }
  const dir = pts[pts.length - 1].clone().sub(pts[0]).normalize();
  const goal = Math.atan2(-dir.x, -dir.z);
  const b = ship.boat, h0 = b.heading; let dh = goal - h0; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
  const side = new THREE.Vector3(-dir.z, 0, dir.x);
  await anim(Math.max(1.4, total / (1.6 + shared.strength.value)), (k, dt) => {
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    let s = e * total, i = 0; while (i < seg.length - 1 && s > seg[i]) s -= seg[i++];
    const p = pts[i].clone().lerp(pts[i + 1], Math.min(1, s / seg[i]));
    ship.x = p.x; ship.z = p.z;
    // bow follows the curve: the first quarter turns from the old heading, then the course's own direction
    const tng = pts[i + 1].clone().sub(pts[i]).normalize(), local = Math.atan2(-tng.x, -tng.z);
    let dl = local - (h0 + dh); dl = Math.atan2(Math.sin(dl), Math.cos(dl));
    b.heading = h0 + (dh + dl) * Math.min(1, k * 4);
    const bow = p.clone().addScaledVector(tng, 0.35), lside = new THREE.Vector3(-tng.z, 0, tng.x);
    if (Math.random() < 0.8) world.emitSpray(bow.x, 0.05, bow.z, lside, shared.strength.value * (1 - Math.abs(2 * e - 1) * 0.6));
    if (hero) { cam.follow = () => [p.clone().addScaledVector(dir, -1.9).addScaledVector(side, 0.6).setY(0.75), p.clone().addScaledVector(dir, 1.0).setY(0.3)]; cam.rate = 5; }
  });
  ship.pos = move.target;
}

/** No legal move: the boat runs aground and starts over from a free dot. */
async function crash(ship) {
  const b = ship.boat; cam.follow = null;
  setCam(new THREE.Vector3(ship.x + 1.6, 1.4, ship.z + 1.8), new THREE.Vector3(ship.x, 0.2, ship.z), 3);
  banner(t.aground(ship.name), t.agroundText, 2.4);
  audio.crash();
  await anim(1.4, k => { b.heel = Math.sin(k * 30) * 0.15 * (1 - k) + k * 0.8; b.sink = k * k * 0.7; });
  const [c, r] = restartSquare(grid, state.ships, ship);
  ship.pos = [c, r]; ship.x = c + 0.5; ship.z = r + 0.5; ship.passed = false; b.heading = 0;
  setCam(new THREE.Vector3(ship.x + 1.6, 1.4, ship.z + 1.8), new THREE.Vector3(ship.x, 0.2, ship.z), 3);
  await anim(1.0, k => { b.sink = (1 - k) * 0.7; b.heel = (1 - k) * 0.5; });
}

async function turn(ship) {
  skip = false; state.current = ship; who(ship);
  const shadow = windShadow(state.ships, ship, state.wind);
  if (shadow) {
    frameShip(ship); hint('');
    banner(t.becalmed(ship.name), t.becalmedText(shadow.name, ship.name), 2.6);
    ship.boat.luffing = true; await wait(2.4); ship.boat.luffing = false;
    return;
  }
  const moves = movesFor(grid, state.ships, ship, state.wind);
  if (!moves.some(m => m.legal)) {
    state.moves = moves; state.overview = false;
    showMarkers(ship, moves); frameMoves(ship, moves);
    await anim(0.5, k => { world.gridMat.opacity = 0.35 * k; });
    await wait(2.5);
    markers.clear(); world.gridMat.opacity = 0;
    return crash(ship);
  }
  state.moves = moves; state.overview = false;
  showMarkers(ship, moves); frameMoves(ship, moves);
  world.gridMat.opacity = 0;
  anim(0.5, k => { world.gridMat.opacity = 0.35 * k; });
  let move;
  if (ship.cpu) {
    hint(t.choosing(ship.name));
    await wait(1 + Math.random());
    move = captain.choose(ship, moves);
    await flash(ship, move.target);
  } else {
    hint(ship.passed ? t.pickHome(ship.name) : t.pickChannel(ship.name));
    move = await new Promise(res => { state.pick = res; });
  }
  hint(''); markers.clear(); world.gridMat.opacity = 0; skip = false;
  const from = ship.pos, channel = !ship.passed && passesChannel(from, move.path);
  const finishing = (ship.passed || channel) && grid[move.target[1]][move.target[0]] === 'S';
  await sail(ship, move, channel || finishing || tightSpot(grid, state.ships, ship, move));
  if (channel) { ship.passed = true; banner(t.channel(ship.name), t.channelText); await wait(1.2); }
  if (finishing) {
    ship.finished = true; state.places.push(ship);
    banner(t.home(ship.name), t.place(state.places.length), 2.6);
    const c = new THREE.Vector3(ship.x, 0.2, ship.z), a0 = Math.atan2(cam.pos.z - c.z, cam.pos.x - c.x);
    await anim(2.4, k => { const a = a0 + k * 1.6; cam.follow = () => [c.clone().add(new THREE.Vector3(Math.cos(a) * 2.6, 1.3 + k * 0.8, Math.sin(a) * 2.6)), c]; cam.rate = 4; });
  }
}

async function play(progress = { phase: 'round', turnIndex: 0, pendingRes: null }) {
  keepScreenAwake();
  saveGame(progress);
  wholeLake(); await wait(1.5);
  while (state.ships.some(s => !s.finished)) {
    if (progress.phase === 'round') {
      skip = false;
      const n0 = state.ships.length; let fi = state.first; while (state.ships[fi].finished) fi = (fi + 1) % n0;
      who(state.ships[fi]); frameShip(state.ships[fi]); await wait(0.9);
      const res = state.forced ? state.forced.shift() : throwWind(random, state.wind);
      if (state.forced && !state.forced.length) state.forced = null;
      progress = { phase: 'wind', turnIndex: 0, pendingRes: res };
      saveGame(progress);
    }
    const res = progress.pendingRes;
    if (progress.phase === 'wind') {
      await windMoment(res);
      if (res.kind !== 'lull') state.wind = res.wind;
      progress = { phase: 'turns', turnIndex: 0, pendingRes: res };
      saveGame(progress);
    }
    const n = state.ships.length;
    if (res.kind !== 'lull') {
      for (let i = progress.turnIndex; i < n; i++) {
        const ship = state.ships[(state.first + i) % n];
        if (!ship.finished) await turn(ship);
        progress = { phase: 'turns', turnIndex: i + 1, pendingRes: res };
        saveGame(progress);
      }
    }
    do state.first = (state.first + 1) % n; while (state.ships[state.first].finished && state.ships.some(s => !s.finished));
    progress = { phase: 'round', turnIndex: 0, pendingRes: null };
    saveGame(progress);
  }
  clearSavedGame();
  letScreenSleep();
  $('places').innerHTML = state.places.map(s => `<li>${s.name}${s.cpu ? ` <span class="tag">${t.cpu}</span>` : ''}</li>`).join('');
  $('end').style.display = '';
}

// ---------- start screen ----------
const pick = { humans: 2, cpus: 1 };
function counts() {
  for (const [id, key, min] of [['humans', 'humans', 0], ['cpus', 'cpus', 0]]) {
    const row = $(id); row.innerHTML = '';
    for (let n = min; n <= 6; n++) {
      const b = document.createElement('button'); b.className = 'n' + (n === pick[key] ? ' on' : ''); b.textContent = n;
      const other = key === 'humans' ? pick.cpus : pick.humans;
      b.disabled = n + other > 6 || n + other < 1;
      b.onclick = () => { pick[key] = n; counts(); makeShips(pick.humans, pick.cpus); };
      row.append(b);
    }
  }
}
counts(); makeShips(pick.humans, pick.cpus);
$('go').onclick = () => { $('start').style.display = 'none'; $('menu').style.display = ''; audio.start(); play(); };
// back to the main menu, after asking; a reload is the cleanest reset of a running race
$('menu').onclick = () => { $('leave').style.display = ''; };
$('stay').onclick = () => { $('leave').style.display = 'none'; };
$('leaveYes').onclick = () => { clearSavedGame(); letScreenSleep(); location.reload(); };
// the tutorial plays its lessons with the game's own world, boats, markers and cameras
const tutorial = new Tutorial({
  grid, world, shared, state, captain, camera, cam, frameHooks, STOP,
  anim, wait, cancelAnims, setCam, topDown, center, showMarkers, markers, flash, sail, crash, blowWind, banner, who,
  /**
   * Puts ships on squares, one boat per entry in seat order, e.g. [{ pos: [12, 21], start: [7, 31], passed: false, heading: 0 }].
   * start (where a crash restarts it) defaults to pos; heading 0 faces north.
   */
  ships(list) {
    if (state.ships.length !== list.length) makeShips(list.length, 0);
    list.forEach(({ pos, start = pos, passed = false, heading = 0 }, i) => {
      const ship = state.ships[i];
      Object.assign(ship, { pos, start, x: pos[0] + 0.5, z: pos[1] + 0.5, passed, finished: false, cpu: false });
      Object.assign(ship.boat, { heading, heel: 0, sink: 0, luffing: false });
    });
    return state.ships;
  },
  /** Back to the plain HUD: no current ship, no banner. */
  hudReset() {
    $('whoName').textContent = t.title; $('whoDot').style.background = ''; $('whoTag').style.display = 'none';
    clearTimeout(bannerTimer); $('banner').classList.remove('show');
  },
  close() {
    makeShips(pick.humans, pick.cpus); state.wind = null; compass(null); blowWind({ dir: 'N', strong: false }, 0.01);
    this.hudReset();
    cam.pos.set(12.5, 45, 30); cam.look.set(12.5, 0, 16.5);
    setCam(new THREE.Vector3(5, 3, 34), new THREE.Vector3(10, 0, 28), 0.6);
    $('start').style.display = '';
  },
});
$('learn').onclick = () => { $('start').style.display = 'none'; audio.start(); tutorial.open(); };
const savedGame = loadGame();
if (savedGame) {
  pick.humans = savedGame.humans; pick.cpus = savedGame.cpus;
  counts(); makeShips(pick.humans, pick.cpus);
  savedGame.ships.forEach((saved, i) => {
    const ship = state.ships[i];
    Object.assign(ship, { start: saved.start, pos: saved.pos, x: saved.x, z: saved.z, passed: saved.passed, finished: saved.finished });
    ship.boat.heading = saved.heading;
  });
  state.wind = savedGame.wind; state.first = savedGame.first;
  state.places = savedGame.places.map(i => state.ships[i]);
  shared.wind.value.set(...(state.wind ? flow(state.wind.dir) : [0, -1]));
  shared.strength.value = state.wind ? (state.wind.strong ? 2 : 1) : 0.12;
  $('start').style.display = 'none'; $('menu').style.display = '';
  audio.start(); play(savedGame.progress);
}
setCam(new THREE.Vector3(5, 3, 34), new THREE.Vector3(10, 0, 28), 0.6);

// ---------- render loop ----------
function loop() {
  const now = performance.now() / 1000;
  if (state.pick && anims.length === 0 && ++frame % 2) return;   // waiting for a tap: render at half rate
  const raw = now - last, dt = Math.min(0.06, raw); last = now;
  if (anims.length && raw < 0.5) measure(raw);
  time += dt; shared.time.value = time;
  for (let i = anims.length - 1; i >= 0; i--) {
    const a = anims[i]; a.t += dt * (skip ? 6 : 1); const k = Math.min(1, a.t / a.dur); a.fn(k, dt);
    if (k >= 1) { anims.splice(i, 1); a.resolve(); }
  }
  if (cam.follow) { const [p, l] = cam.follow(); const f = 1 - Math.exp(-cam.rate * dt); cam.pos.lerp(p, f); cam.look.lerp(l, f); }
  // never inside an island: keep the camera above the terrain around it
  let ground = 0;
  for (const [ox, oz] of [[0, 0], [0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]]) ground = Math.max(ground, world.heightAt(cam.pos.x + ox, cam.pos.z + oz));
  cam.pos.y = Math.max(cam.pos.y, ground + 0.7);
  camera.position.copy(cam.pos); camera.lookAt(cam.look); camera.updateMatrixWorld();
  for (const f of frameHooks) f(dt);
  for (const s of state.ships) {
    s.boat.trim(shared.wind.value, s.boat.luffing ? 0.1 : shared.strength.value, time, dt);
    s.boat.place(s.x, s.z, waveHeight(s.x, s.z, time), time);
  }
  for (const m of markers.children) if (m.userData.pulse) m.scale.setScalar(1 + Math.sin(time * 5) * 0.08);
  world.update(dt, time);
  renderer.render(scene, camera);
}
applyQuality(quality.level);
renderer.setAnimationLoop(loop);
// The loader stays until the first frames are drawn (shader compilation is the slow part), then fades out.
requestAnimationFrame(() => requestAnimationFrame(() => { $('loading').classList.add('done'); setTimeout(() => $('loading').remove(), 600); }));
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === '127.0.0.1' || location.hostname === 'localhost')) navigator.serviceWorker.register('./sw.js').catch(() => {});

// In the background, the game freezes and the sound stops.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { renderer.setAnimationLoop(null); audio.pause(); }
  else {
    if (gameActive) keepScreenAwake();
    last = performance.now() / 1000; quality.frames = quality.time = 0; quality.cooldown = 1; renderer.setAnimationLoop(loop); audio.resume();
  }
});

window.sailing = { state, scene, camera, cam, shared, audio, quality, world, pick: i => state.pick && state.pick(state.moves.filter(m => m.legal)[i]),
  pickTarget: (c, r) => { const m = state.moves.find(m => m.legal && m.target[0] === c && m.target[1] === r); if (m && state.pick) { const p = state.pick; state.pick = null; p(m); return true; } return false; },
  setup: (h, c) => { pick.humans = h; pick.cpus = c; counts(); makeShips(h, c); },
  place: (i, c, r, passed) => Object.assign(state.ships[i], { pos: [c, r], x: c + 0.5, z: r + 0.5, passed }), skip: () => { skip = true; } };
