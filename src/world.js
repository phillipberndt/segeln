// The 3D world of Sailing: islands, lake, trees, houses, wind streaks, spray and gulls.
// World units: one grid square = 1. x = column (east), z = row (south), y = up. Square centers sit at +0.5.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// wind: the direction the air flows toward (trees, sails, streaks follow it smoothly).
// waveA/waveB + mix: the sea crossfades from the old wave pattern to the new one instead of rotating it.
/** Outline of the hotel terrace by the start harbour, in grid units (x east, z south). */
const TERRACE = [[4.0, 28.6], [4.9, 28.3], [4.95, 28.9], [4.8, 29.9], [4.9, 30.9], [4.97, 31.4], [4.3, 31.3], [3.9, 30.0]];

/** Makes an instanced material bend and sway with the wind, more toward the top (position.y). */
function sway(mat) {
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uTime: shared.time, uWind: shared.wind, uStrength: shared.strength });
    sh.vertexShader = 'uniform float uTime; uniform vec2 uWind; uniform float uStrength;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec4 root = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      float ph = root.x * 1.3 + root.z * 0.7, k = max(position.y, 0.0);
      vec2 d = normalize(uWind + vec2(1e-4));
      float bend = uStrength * (0.10 + 0.06 * sin(uTime * (1.6 + uStrength) + ph)) + 0.02 * sin(uTime * 3.7 + ph * 2.0);
      transformed.xz += d * k * k * bend;`);
  };
  return mat;
}

export const shared = {
  time: { value: 0 }, wind: { value: new THREE.Vector2(0, -1) }, strength: { value: 1 },
  waveA: { value: new THREE.Vector2(0, -1) }, waveB: { value: new THREE.Vector2(0, -1) }, mix: { value: 1 },
};

function wave1(x, z, w, t) {
  const len = Math.hypot(w.x, w.y) || 1, dx = w.x / len, dz = w.y / len, pd = x * dx + z * dz, pp = -x * dz + z * dx;
  return Math.sin(pd * 3.0 - t * 2.2) + 0.5 * Math.sin(pd * 5.3 + pp * 1.7 - t * 3.1) + 0.3 * Math.sin(pp * 4.1 + pd * 2.0 - t * 1.7);
}
/** Height of the water surface at (x, z); the same sum of sines the water shader uses. */
export function waveHeight(x, z, t) {
  const m = shared.mix.value, a = 0.02 + 0.03 * shared.strength.value;
  return a * ((1 - m) * wave1(x, z, shared.waveA.value, t) + m * wave1(x, z, shared.waveB.value, t));
}
const WAVE_GLSL = `
uniform float uTime; uniform vec2 uWind; uniform float uStrength; uniform vec2 uWaveA; uniform vec2 uWaveB; uniform float uMix;
float wave1(vec2 p, vec2 w) {
  vec2 d = normalize(w + vec2(1e-4)); vec2 pr = vec2(-d.y, d.x); float pd = dot(p, d), pp = dot(p, pr);
  return sin(pd * 3.0 - uTime * 2.2) + 0.5 * sin(pd * 5.3 + pp * 1.7 - uTime * 3.1) + 0.3 * sin(pp * 4.1 + pd * 2.0 - uTime * 1.7);
}
float wave(vec2 p) { return (0.02 + 0.03 * uStrength) * mix(wave1(p, uWaveA), wave1(p, uWaveB), uMix); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
`;

function blur(src, w, h, r, passes) {
  let a = Float32Array.from(src), b = new Float32Array(a.length);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, n = 0; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w) { s += a[y * w + xx]; n++; } } b[y * w + x] = s / n;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, n = 0; for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < h) { s += b[yy * w + x]; n++; } } a[y * w + x] = s / n;
    }
  }
  return a;
}

export class World {
  /** @param {THREE.Scene} scene @param {object} terrain public/terrain.json */
  constructor(scene, terrain) {
    this.scene = scene; this.t = terrain; this.C = terrain.cols; this.R = terrain.rows;
    const P = terrain.res, W = this.C * P, H = this.R * P;
    const raw = Uint8Array.from(atob(terrain.heights), ch => ch.charCodeAt(0));
    // Where two island squares touch only at a corner and the other two squares are water, ships may sail
    // diagonally between them: cut a visible channel through that corner.
    const g = terrain.grid, isLand = (c, r) => r >= 0 && r < this.R && c >= 0 && c < this.C && g[r][c] === '#';
    this.gaps = [];
    for (let r = 0; r < this.R - 1; r++) for (let c = 0; c < this.C - 1; c++) {
      const a = isLand(c, r), b = isLand(c + 1, r), d = isLand(c, r + 1), e = isLand(c + 1, r + 1);
      if ((a && e && !b && !d) || (b && d && !a && !e)) this.gaps.push([c + 1, r + 1]);
    }
    for (const [gx, gz] of this.gaps) {
      const R0 = 0.42 * P;
      for (let y = Math.floor((gz - 0.5) * P); y < (gz + 0.5) * P; y++) for (let x = Math.floor((gx - 0.5) * P); x < (gx + 0.5) * P; x++) {
        if (x < 0 || y < 0 || x >= W || y >= H) continue;
        if (Math.hypot(x + 0.5 - gx * P, y + 0.5 - gz * P) < R0) raw[y * W + x] = 0;
      }
    }
    const land = Float32Array.from(raw, v => (v > 0 ? 1 : 0));
    this.shore = blur(land, W, H, 3, 2);          // 0 open water ... 1 inland
    this.heights = new Float32Array(raw.length);
    // Low relief: islands rise only a little above the water, as low lake islands do.
    const shoreK = 0.3, hillK = 0.15;
    for (let i = 0; i < raw.length; i++) this.heights[i] = (this.shore[i] - 0.5) * shoreK + raw[i] / 255 * terrain.maxHeight * hillK;
    // The harbour shore by the hotel is low and gentle, as on the board, and the terrace is level ground.
    const inside = (x, z, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
    for (let py = Math.floor(24.5 * P); py < H; py++) for (let px = 0; px < 12.5 * P; px++) {
      const i = py * W + px, h = this.heights[i], x = px / P, z = py / P;
      if (h > 0.12) this.heights[i] = 0.12 + (h - 0.12) * 0.25;
      if (inside(x, z, TERRACE)) this.heights[i] = 0.11;
    }
    this.W = W; this.H = H; this.P = P;
    this.islands = [this.buildIslands(2), this.buildIslands(1)]; this.buildSurroundings();
    this.waters = [this.buildWater(165, 195), this.buildWater(330, 390)]; this.clearings = []; this.houseSpots = []; this.buildHouses(); this.buildCountryside(); this.buildTrees(); this.buildFinish();
    this.buildStreaks(); this.buildSpray(); this.buildGulls(); this.buildGrid();
  }

  /** Distance in grid units from (x, z) to the nearest ground shallower than the safe depth (0 on land). */
  seaDistance(x, z) {
    if (!this.seaDist) {
      // chamfer distance transform over the height map, once
      const { W, H, P } = this, d = new Float32Array(W * H), INF = 1e9, a = 1, b = Math.SQRT2;
      for (let k = 0; k < W * H; k++) d[k] = this.heights[k] > -0.04 ? 0 : INF;
      const relax = (k, n, c) => { if (d[n] + c < d[k]) d[k] = d[n] + c; };
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = y * W + x;
        if (x > 0) relax(k, k - 1, a); if (y > 0) { relax(k, k - W, a); if (x > 0) relax(k, k - W - 1, b); if (x < W - 1) relax(k, k - W + 1, b); } }
      for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const k = y * W + x;
        if (x < W - 1) relax(k, k + 1, a); if (y < H - 1) { relax(k, k + W, a); if (x < W - 1) relax(k, k + W + 1, b); if (x > 0) relax(k, k + W - 1, b); } }
      for (let k = 0; k < W * H; k++) d[k] = Math.min(d[k], 4 * P) / P;   // beyond 4 squares it doesn't matter
      this.seaDist = d;
    }
    const px = Math.min(this.W - 1, Math.max(0, Math.floor(x * this.P))), pz = Math.min(this.H - 1, Math.max(0, Math.floor(z * this.P)));
    return this.seaDist[pz * this.W + px];
  }

  /**
   * The course a ship sails for a move, as points in world xz (y = 0): one smooth arc from start to target, the
   * way a helmsman bears away once and comes back. The arc is the straight line plus a sideways bulge
   * a·sin(πt); only when no single bulge keeps clear does it add an S-term b·sin(2πt), which still changes
   * direction once. It takes the gentlest arc that keeps 0.22 squares from every shore and 0.45 from every other ship,
   * or else the one with the most room. A last pass pushes anything still over shallow ground out to sea.
   * @param {number[]} from [col, row]; @param {number[][]} path squares entered, as movesFor returns them
   * @param {number[][]} ships other ships as [x, z] world positions, e.g. [[7.5, 31.5]]
   */
  route(from, path, ships = []) {
    // shores: 0.22 squares is enough to look natural; other ships get the wider 0.45 berth
    const SHORE = 0.22, SHIP = 0.45, ax = from[0] + 0.5, az = from[1] + 0.5, [tc, tr] = path[path.length - 1], bx = tc + 0.5, bz = tr + 0.5;
    const len = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / len, nz = (bx - ax) / len;
    const at = (a, b, t) => { const o = a * Math.sin(Math.PI * t) + b * Math.sin(2 * Math.PI * t); return [ax + (bx - ax) * t + nx * o, az + (bz - az) * t + nz * o]; };
    const n = Math.max(8, Math.ceil(len / 0.1));
    const room = (a, b) => {   // least distance to shore or ship along the arc; the ends are where they are
      let m = Infinity;
      for (let k = 1; k < n; k++) {
        const [x, z] = at(a, b, k / n), sea = this.seaDistance(x, z);
        if (sea <= 0.01 || this.clearance(x, z) < 0) return -1;
        let d = sea - SHORE;
        for (const [sx, sz] of ships) d = Math.min(d, Math.hypot(x - sx, z - sz) - 0.25 - SHIP);
        m = Math.min(m, d);
      }
      return m;
    };
    const lim = Math.min(0.9, len * 0.35);   // upper bound only: the gentlest arc that has room wins
    let best = [0, 0], bestRoom = room(0, 0);
    if (bestRoom < 0) {
      const cand = [];
      for (let a = -lim; a <= lim + 1e-6; a += lim / 12) cand.push([a, 0]);
      for (let a = -lim; a <= lim + 1e-6; a += lim / 8) for (let b = -lim * 0.6; b <= lim * 0.6 + 1e-6; b += lim / 10) if (Math.abs(b) > 1e-6) cand.push([a, b]);
      const steer = ([a, b]) => Math.abs(a) + 2 * Math.abs(b);
      const scored = cand.map(c => [c, room(...c)]);
      const ok = scored.filter(([, r]) => r >= 0).sort((x, y) => steer(x[0]) - steer(y[0]));
      if (ok.length) best = ok[0][0];
      else { scored.sort((x, y) => y[1] - x[1] || steer(x[0]) - steer(y[0])); if (scored[0][1] > bestRoom) best = scored[0][0]; }
    }
    const pts = []; for (let k = 0; k <= n * 2; k++) { const [x, z] = at(best[0], best[1], k / (n * 2)); pts.push(new THREE.Vector3(x, 0, z)); }
    const e = 0.04;
    for (let it = 0; it < 30; it++) {
      let moved = false;
      for (let i = 1; i < pts.length - 1; i++) {
        const p = pts[i]; if (this.clearance(p.x, p.z) >= 0) continue;
        const gx = this.seaDistance(p.x + e, p.z) - this.seaDistance(p.x - e, p.z), gz = this.seaDistance(p.x, p.z + e) - this.seaDistance(p.x, p.z - e), l = Math.hypot(gx, gz) || 1;
        p.x += gx / l * 0.02; p.z += gz / l * 0.02; moved = true;
      }
      if (!moved) break;
      for (let i = 1; i < pts.length - 1; i++) pts[i].lerp(pts[i - 1].clone().add(pts[i + 1]).multiplyScalar(0.5), 0.3);
    }
    return pts;
  }

  /** How far below the safe depth the shallowest point under a hull at (x, z) is: >= 0 means open water. */
  clearance(x, z) {
    let worst = Infinity;
    for (const [ox, oz] of [[0, 0], [0.12, 0], [-0.12, 0], [0, 0.12], [0, -0.12]]) worst = Math.min(worst, -0.04 - this.heightAt(x + ox, z + oz));
    return worst;
  }

  /** Terrain height at (x, z), interpolated the way the island mesh is, for things that lie on the ground. */
  heightSmooth(x, z) {
    const s = 1 / this.P, fx = x / s, fz = z / s, x0 = Math.floor(fx), z0 = Math.floor(fz), tx = fx - x0, tz = fz - z0;
    const h = (i, j) => this.heightAt(i * s + 0.001, j * s + 0.001);
    return Math.max(h(x0, z0) * (1 - tx) * (1 - tz) + h(x0 + 1, z0) * tx * (1 - tz) + h(x0, z0 + 1) * (1 - tx) * tz + h(x0 + 1, z0 + 1) * tx * tz,
      h(x0, z0), h(x0 + 1, z0), h(x0, z0 + 1), h(x0 + 1, z0 + 1)) ;
  }

  /** Terrain height at world (x, z); below zero is underwater. */
  heightAt(x, z) {
    const px = Math.min(this.W - 1, Math.max(0, Math.floor(x * this.P))), pz = Math.min(this.H - 1, Math.max(0, Math.floor(z * this.P)));
    return this.heights[pz * this.W + px];
  }

  /** Island terrain; step = height-map pixels per vertex (1 = full detail). */
  buildIslands(step) {
    const { W, H, P } = this, nx = W / step + 1, nz = H / step + 1;
    const geo = new THREE.PlaneGeometry(this.C, this.R, nx - 1, nz - 1); geo.rotateX(-Math.PI / 2); geo.translate(this.C / 2, 0, this.R / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, this.heightAt(pos.getX(i) - 0.01, pos.getZ(i) - 0.01));
    geo.computeVertexNormals();
    const col = new Float32Array(pos.count * 3), c = new THREE.Color(), nrm = geo.attributes.normal;
    const sand = new THREE.Color(0xf3dca2), grass = new THREE.Color(0x7cc65a), dark = new THREE.Color(0x4e9c3e), rock = new THREE.Color(0xc77b4c), wet = new THREE.Color(0xc9b585);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i), x = pos.getX(i), z = pos.getZ(i), ny = nrm.getY(i);
      const n = (Math.sin(x * 3.1 + Math.sin(z * 2.3)) + Math.sin(z * 4.7 + x * 1.3)) * 0.25 + 0.5;
      if (y < -0.05) c.copy(wet); else if (y < 0.08) c.copy(sand);
      else c.copy(grass).lerp(dark, n * 0.7);
      if (z < 7.2 && ny < 0.8 && y > 0.05) c.copy(rock).lerp(new THREE.Color(0x9a5a38), n * 0.5);
      else if (ny < 0.65 && y > 0.05) c.lerp(rock, 0.5);
      col.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
    mesh.receiveShadow = true; mesh.castShadow = true; this.scene.add(mesh); return mesh;
  }

  /** Lake bed under and around the board, rising to wooded hills beyond a margin. */
  buildSurroundings() {
    const S = 140, geo = new THREE.PlaneGeometry(S, S, 350, 350); geo.rotateX(-Math.PI / 2); geo.translate(this.C / 2, 0, this.R / 2);
    const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const out = Math.max(-x - 4, x - this.C - 4, -z - 4, z - this.R - 4);
      const n = Math.sin(x * 0.31) * Math.cos(z * 0.27) + Math.sin(x * 0.13 + z * 0.17);
      const y = out < 0 ? -0.45 : Math.min(out * 0.6, 3 + n * 1.5) - 0.45 + Math.max(0, n) * Math.min(out, 6) * 0.3;
      pos.setY(i, y);
      c.set(y < -0.2 ? 0xbca679 : y < 0.1 ? 0xeedaa0 : 0x5f9e45).lerp(new THREE.Color(0x3f7f36), Math.min(1, Math.max(0, y / 4)));
      col.set([c.r, c.g, c.b], i * 3);
    }
    geo.computeVertexNormals(); geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    mesh.receiveShadow = true; this.scene.add(mesh);
  }

  /** The lake surface with sx × sz segments. */
  buildWater(sx, sz) {
    const { W, H } = this, data = new Uint8Array(W * H);
    for (let i = 0; i < data.length; i++) data[i] = Math.round(Math.min(1, this.shore[i] * 1.0) * 255);
    const shoreTex = new THREE.DataTexture(data, W, H, THREE.RedFormat); shoreTex.magFilter = shoreTex.minFilter = THREE.LinearFilter; shoreTex.needsUpdate = true;
    const geo = new THREE.PlaneGeometry(this.C + 30, this.R + 30, sx, sz); geo.rotateX(-Math.PI / 2); geo.translate(this.C / 2, 0, this.R / 2);
    this.waterMat = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: { uTime: shared.time, uWind: shared.wind, uStrength: shared.strength, uWaveA: shared.waveA, uWaveB: shared.waveB, uMix: shared.mix, uShore: { value: shoreTex }, uSize: { value: new THREE.Vector2(this.C, this.R) },
        uSun: { value: new THREE.Vector3(0.5, 0.8, 0.3).normalize() } },
      vertexShader: WAVE_GLSL + `varying vec3 vW;
        void main() { vec4 w = modelMatrix * vec4(position, 1.0); w.y += wave(w.xz); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: WAVE_GLSL + `uniform sampler2D uShore; uniform vec2 uSize; uniform vec3 uSun; varying vec3 vW;
        void main() {
          float e = 0.05, h = wave(vW.xz);
          vec3 n = normalize(vec3(-(wave(vW.xz + vec2(e, 0)) - h) / e, 1.0, -(wave(vW.xz + vec2(0, e)) - h) / e));
          vec2 uv = vW.xz / uSize; float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
          float s = texture2D(uShore, uv).r * inside;
          vec3 v = normalize(cameraPosition - vW);
          float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
          vec3 deep = vec3(0.09, 0.47, 0.74), shallow = vec3(0.25, 0.80, 0.80), sky = vec3(0.78, 0.91, 1.0);
          vec3 col = mix(deep, shallow, smoothstep(0.0, 0.45, s));
          col = mix(col, sky, fres * 0.55);
          col += vec3(1.0, 0.97, 0.85) * pow(max(dot(reflect(-uSun, n), v), 0.0), 90.0) * 0.9;
          vec2 dw = normalize(uWaveB + vec2(1e-4));
          float nz = noise(vW.xz * 5.0 - dw * uTime * 0.6);
          float foam = smoothstep(0.18, 0.32, s + 0.12 * nz + 0.04 * sin(uTime * 2.0 + s * 30.0)) * (1.0 - smoothstep(0.42, 0.5, s));
          vec2 q = vec2(dot(vW.xz, dw), dot(vW.xz, vec2(-dw.y, dw.x)));
          float crest = smoothstep(0.6, 1.0, sin(q.x * 3.0 - uTime * 2.2));
          float caps = smoothstep(0.80, 0.9, noise(q * vec2(4.0, 1.6) - vec2(uTime * 0.7, 0.0))) * crest * smoothstep(1.1, 1.9, uStrength);
          col = mix(col, vec3(1.0), clamp(foam * 0.85 + caps * 0.8, 0.0, 1.0));
          gl_FragColor = vec4(col, mix(0.92, 0.6, smoothstep(0.2, 0.5, s)));
          #include <colorspace_fragment>
        }`,
    });
    const water = new THREE.Mesh(geo, this.waterMat); water.renderOrder = 1; this.scene.add(water); return water;
  }

  /** Trees where the board shows forest; they bend and sway with the wind. */
  buildTrees() {
    const blob = (r, x, y, z) => new THREE.IcosahedronGeometry(r, 2).translate(x, y, z);
    const leaf = mergeGeometries([blob(0.13, 0, 0.30, 0), blob(0.10, 0.08, 0.24, 0.04), blob(0.10, -0.07, 0.25, -0.05), blob(0.09, 0.02, 0.40, -0.02), blob(0.08, -0.03, 0.22, 0.09)]);
    const pine = mergeGeometries([0, 1, 2].map(i => new THREE.ConeGeometry(0.15 - i * 0.035, 0.26, 12).translate(0, 0.26 + i * 0.13, 0)));
    const trunk = new THREE.CylinderGeometry(0.02, 0.032, 0.24, 8); trunk.translate(0, 0.12, 0);
    // no trees on fields, paths and gardens, or inside buildings
    const inPoly = (x, z, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
    const pts = this.t.trees.filter(([x, z]) => this.heightAt(x, z) > 0.06
      && !this.clearings.some(p => inPoly(x, z, p)) && !this.houseSpots.some(([hx, hz, r]) => Math.hypot(x - hx, z - hz) < r));
    // shuffled, so showing only the first part of the list thins every forest evenly
    let sh = 11; const r2 = () => ((sh = (sh * 16807) % 2147483647) / 2147483647);
    for (let i = pts.length - 1; i > 0; i--) { const j = Math.floor(r2() * (i + 1)); [pts[i], pts[j]] = [pts[j], pts[i]]; }
    const meshes = [
      new THREE.InstancedMesh(leaf, sway(new THREE.MeshStandardMaterial({ color: 0x5aa63e, roughness: 0.85 })), pts.length),
      new THREE.InstancedMesh(pine, sway(new THREE.MeshStandardMaterial({ color: 0x2f7a3a, roughness: 0.85 })), pts.length),
      new THREE.InstancedMesh(trunk, new THREE.MeshStandardMaterial({ color: 0x7a5333 }), pts.length),
    ];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), cnt = [0, 0], tint = new THREE.Color();
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    pts.forEach(([x, z], i) => {
      const s = 0.8 + rnd() * 0.6, kind = rnd() < 0.35 ? 1 : 0, y = this.heightAt(x, z) - 0.02;
      m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s * (0.9 + rnd() * 0.3), s));
      meshes[kind].setMatrixAt(cnt[kind], m); meshes[kind].setColorAt(cnt[kind]++, tint.setHSL(0.27 + rnd() * 0.06, 0.5, 0.35 + rnd() * 0.12));
      meshes[2].setMatrixAt(i, m);
    });
    meshes[0].count = cnt[0]; meshes[1].count = cnt[1]; this.treeMeshes = meshes; this.treeCounts = [cnt[0], cnt[1], pts.length];
    for (const mesh of meshes) { mesh.castShadow = true; mesh.receiveShadow = true; this.scene.add(mesh); }
  }

  /** Buildings from the board: hotel and boathouse (SW), pavilion, island farms, farmhouse (SO). */
  buildHouses() {
    const wall = new THREE.MeshStandardMaterial({ color: 0xf6efe2, roughness: 0.85 }), roof = new THREE.MeshStandardMaterial({ color: 0xc8432c, roughness: 0.75 });
    const wood = new THREE.MeshStandardMaterial({ color: 0x8f6240, roughness: 0.9 }), glass = new THREE.MeshStandardMaterial({ color: 0x2f4a66, roughness: 0.2, metalness: 0.3 });
    const frame = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), stone = new THREE.MeshStandardMaterial({ color: 0x9c8f86, roughness: 1 });
    /**
     * A house: w along local x (ridge direction), d along z, wall height h, gable roof of height rh.
     * opts: floors (window rows), flat (flat roof), roof/wall materials, chimney, door.
     */
    const house = (x, z, w, d, h, rot, opts = {}) => {
      const g = new THREE.Group(), y = opts.y ?? Math.max(0.05, this.heightAt(x, z)), wm = opts.wall || wall;
      this.houseSpots.push([x, z, Math.max(w, d) / 2 + 0.15]);
      const add = (geo, mat, px, py, pz) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); g.add(m); return m; };
      add(new THREE.BoxGeometry(w + 0.04, 0.05, d + 0.04), stone, 0, 0.025, 0);                       // plinth
      add(new THREE.BoxGeometry(w, h, d), wm, 0, h / 2, 0);
      const rh = opts.flat ? 0 : (opts.roofH ?? d * 0.45), over = 0.05;
      if (opts.flat) add(new THREE.BoxGeometry(w + 0.04, 0.03, d + 0.04), frame, 0, h + 0.015, 0);
      else if (opts.hip) {
        // hip roof: four slopes up to a short ridge, with chimneys and dormers like the board's hotel
        const W = w / 2 + over, D = d / 2 + over, L = Math.max(0, W - D);
        const v = [[-W, 0, D], [W, 0, D], [L, rh, 0], [-L, rh, 0], [W, 0, -D], [-W, 0, -D]];
        const tri = [0, 1, 2, 0, 2, 3, 4, 5, 3, 4, 3, 2, 1, 4, 2, 5, 0, 3];
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(tri.flatMap(i => v[i]), 3)); geo.computeVertexNormals();
        add(geo, new THREE.MeshStandardMaterial({ color: (opts.roof || roof).color, roughness: 0.75, side: THREE.DoubleSide }), 0, h, 0);
        for (const cx of [-L * 0.6, L * 0.6]) add(new THREE.BoxGeometry(0.07, rh * 0.7, 0.09), wm, cx, h + rh * 0.85, 0);
        const slope = Math.atan2(rh, D);
        for (const dx of [-0.5, 0, 0.5].map(k => k * L)) {
          const dm = new THREE.Group(); dm.position.set(dx, h + rh * 0.35, D * 0.55); g.add(dm);
          const box = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.1), wm); box.position.y = 0.03; dm.add(box);
          const win = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.045, 0.01), glass); win.position.set(0, 0.03, 0.051); dm.add(win);
          const cap = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.05, 4), opts.roof || roof); cap.rotation.y = Math.PI / 4; cap.position.y = 0.095; dm.add(cap);
          void slope;
        }
      } else {
        const tri = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(0, rh), new THREE.Vector2(d / 2, 0)]);
        const gableGeo = new THREE.ExtrudeGeometry(tri, { depth: w, bevelEnabled: false }); gableGeo.rotateY(Math.PI / 2); gableGeo.translate(-w / 2, 0, 0);
        add(gableGeo, wm, 0, h, 0);
        const a = Math.atan2(rh, d / 2), run = d / 2 + over, len = run / Math.cos(a);
        for (const side of [-1, 1]) {
          const slab = add(new THREE.BoxGeometry(w + over * 2, 0.025, len), opts.roof || roof, 0, h + rh - run * Math.tan(a) / 2 + 0.012, side * run / 2);
          slab.rotation.x = side * a;
        }
        add(new THREE.CylinderGeometry(0.012, 0.012, w + over * 2, 6).rotateZ(Math.PI / 2), opts.roof || roof, 0, h + rh + 0.012, 0);   // ridge
        if (opts.chimney !== false) add(new THREE.BoxGeometry(0.06, rh * 0.9, 0.06), stone, w * 0.28, h + rh * 0.7, d * 0.12);
      }
      // windows: rows per floor on both long sides, framed
      const floors = opts.floors ?? 1, n = Math.max(1, Math.floor((w - 0.08) / 0.16));
      for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) for (const side of [-1, 1]) {
        const wx = -w / 2 + (i + 0.5) * (w / n), wy = h * (f + 0.55) / floors, wz = side * (d / 2 + 0.004);
        if (f === 0 && side === 1 && i === Math.floor(n / 2) && opts.door !== false) {
          add(new THREE.BoxGeometry(0.07, Math.min(0.13, h * 0.5), 0.01), wood, wx, Math.min(0.13, h * 0.5) / 2 + 0.05, wz); continue;
        }
        add(new THREE.BoxGeometry(0.075, Math.min(0.09, h * 0.6 / floors), 0.008), frame, wx, wy, wz);
        add(new THREE.BoxGeometry(0.055, Math.min(0.07, h * 0.5 / floors), 0.012), glass, wx, wy, wz);
      }
      if (opts.timber) {   // half-timbering: dark posts and beams on the long walls
        const tm = new THREE.MeshStandardMaterial({ color: 0x4a3426, roughness: 0.9 });
        for (const side of [-1, 1]) {
          for (let k = 0; k <= 4; k++) add(new THREE.BoxGeometry(0.014, h, 0.006), tm, -w / 2 + k * w / 4, h / 2, side * (d / 2 + 0.006));
          for (const yy of [0.02, h * 0.5, h - 0.01]) add(new THREE.BoxGeometry(w, 0.014, 0.006), tm, 0, yy, side * (d / 2 + 0.006));
        }
      }
      g.position.set(x, y, z); g.rotation.y = rot; g.traverse(o => { o.castShadow = o.receiveShadow = true; }); this.scene.add(g); return g;
    };
    this.house = house; this.mats = { wall, roof, wood, glass, frame, stone };
    // the hotel by the harbour, laid out as on the board (see buildHarbour for terrace, parasols and piers)
    house(3.45, 28.15, 2.0, 0.9, 0.5, 0.48, { floors: 2, hip: true, roofH: 0.32 });
    house(3.3, 30.6, 2.2, 0.85, 0.38, -0.94, { flat: true, floors: 2 });
    house(5.8, 27.6, 1.8, 0.45, 0.22, 0.56, { roofH: 0.18, wall: wood, chimney: false, door: false, y: 0.13 }); // boathouse on stilts
    house(21.6, 11.8, 0.55, 0.36, 0.24, 0.3);
    house(12.6, 17.4, 0.6, 0.4, 0.26, 0.1);
    house(6.8, 4.3, 0.3, 0.24, 0.17, 0.2, { chimney: false });
    // pavilion at the tip of the southern peninsula: octagonal roof on posts
    const pav = new THREE.Group(), py = Math.max(0.05, this.heightAt(11.5, 25.5));
    const proof = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.2, 8), roof); proof.position.y = 0.37; pav.add(proof);
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.04, 8), stone); floor.position.y = 0.02; pav.add(floor);
    for (let i = 0; i < 8; i++) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.27, 6), frame); p.position.set(Math.cos(i * Math.PI / 4) * 0.21, 0.15, Math.sin(i * Math.PI / 4) * 0.21); pav.add(p); }
    pav.position.set(11.5, py, 25.5); pav.traverse(o => { o.castShadow = true; }); this.scene.add(pav);
    this.buildHarbour({ wood, frame, stone });
  }

  /**
   * Fields, vineyards, paths, gardens, hedges, reeds and buildings on the islands and the south-east shore,
   * placed after the board. Coordinates are grid units (x east, z south).
   */
  buildCountryside() {
    const tex = (w, h, draw, repeat) => {
      const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 4; t.userData.repeat = repeat; return t;
    };
    let seed = 5; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const rows = (colors, n) => (g, w, h) => { for (let i = 0; i < n; i++) { g.fillStyle = colors[i % colors.length]; g.fillRect(0, i * h / n, w, h / n + 1); } };
    const speckle = (base, dots, k) => (g, w, h) => { g.fillStyle = base; g.fillRect(0, 0, w, h); for (let i = 0; i < k; i++) { g.fillStyle = dots[i % dots.length]; g.fillRect(rnd() * w, rnd() * h, 2, 2); } };
    // Rows run along the field's long side (see drape). Each texture is one world-size tile; low contrast and
    // noise keep it from reading as a pattern from afar.
    const noise = (g, w, h, k, cols) => { for (let n = 0; n < k; n++) { g.fillStyle = cols[n % cols.length]; g.globalAlpha = 0.35 + rnd() * 0.4; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2, 1 + rnd() * 2); } g.globalAlpha = 1; };
    const furrows = (base, ridge, n, k, cols, tile) => tex(128, 128, (g, w, h) => {
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      for (let r = 0; r < n; r++) {   // a dark furrow between rows, then a soft ridge
        g.fillStyle = 'rgba(60,40,20,0.35)'; g.fillRect(0, r * h / n, w, Math.max(1, h / n * 0.18));
        const y = (r + 0.5) * h / n, grd = g.createLinearGradient(0, y - h / n / 2, 0, y + h / n / 2);
        grd.addColorStop(0, 'rgba(0,0,0,0)'); grd.addColorStop(0.5, ridge); grd.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = grd; g.fillRect(0, y - h / n / 2, w, h / n);
      }
      noise(g, w, h, k, cols);
    }, 1 / tile);
    const T = {
      crops: furrows('#a9b84e', 'rgba(205,214,110,0.95)', 14, 900, ['#8f9e3c', '#c8d070', '#c9a95e'], 0.9),
      veg: furrows('#8e6640', 'rgba(96,150,56,1)', 10, 700, ['#704e30', '#5c9436', '#a77d52'], 0.7),
      vines: tex(128, 128, (g, w, h) => {
        g.fillStyle = '#c4b07c'; g.fillRect(0, 0, w, h); noise(g, w, h, 500, ['#b29e6a', '#d3c08e']);
        for (let r = 0; r < 8; r++) for (let c = 0; c < 22; c++) {
          const x = c * w / 22 + 3 + rnd() * 2, y = (r + 0.5) * h / 8 + (rnd() - 0.5) * 2;
          g.fillStyle = 'rgba(40,60,25,0.25)'; g.beginPath(); g.ellipse(x + 1.5, y + 2, 4, 3, 0, 0, 7); g.fill();
          g.fillStyle = ['#557f35', '#4a7230', '#62903c'][c % 3]; g.beginPath(); g.ellipse(x, y, 3.6, 3, 0, 0, 7); g.fill();
        }
      }, 1 / 0.7),
      wheat: furrows('#e9bd5f', 'rgba(246,214,128,0.7)', 18, 1600, ['#d9a44a', '#f5d88c', '#cf9640', '#efc870'], 1.2),
      meadow: tex(128, 128, (g, w, h) => { g.fillStyle = '#c6dc7e'; g.fillRect(0, 0, w, h); noise(g, w, h, 1400, ['#97c060', '#bcdb84', '#8db556', '#f2f2f2', '#e8d35a']); }, 1),
      pale: tex(128, 128, (g, w, h) => { g.fillStyle = '#e8dcae'; g.fillRect(0, 0, w, h); noise(g, w, h, 1400, ['#dccf9c', '#f2e9c6', '#cfc28c']); }, 1),
      path: tex(32, 32, (g, w, h) => { g.fillStyle = '#d6a170'; g.fillRect(0, 0, w, h); noise(g, w, h, 120, ['#c58f60', '#e3b386']); }, 2),
      soil: tex(32, 32, (g, w, h) => { g.fillStyle = '#bd6c45'; g.fillRect(0, 0, w, h); noise(g, w, h, 120, ['#a95c3a', '#cf8058']); }, 2),
    };
    const inside = (x, z, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
    const segDist = (x, z, [ax, az], [bx, bz]) => {
      const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      return Math.hypot(x - ax - t * dx, z - az - t * dz);
    };
    /**
     * A patch draped over the terrain. Texture rows run along the polygon's longest edge, and the outline fades
     * out over a few centimetres instead of following the sampling grid in steps.
     */
    const drape = (poly, t, _angle, lift = 0.02) => {
      this.clearings.push(poly);
      let best = 0, ca = 1, sa = 0;
      poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l > best) { best = l; ca = (q[0] - p[0]) / l; sa = (q[1] - p[1]) / l; } });
      const fade = 0.05, step = 0.04, xs = poly.map(p => p[0]), zs = poly.map(p => p[1]);
      const x0 = Math.min(...xs) - fade, x1 = Math.max(...xs) + fade, z0 = Math.min(...zs) - fade, z1 = Math.max(...zs) + fade;
      const nx = Math.ceil((x1 - x0) / step) + 1, nz = Math.ceil((z1 - z0) / step) + 1, k = t.userData.repeat;
      const pos = [], uv = [], col = [], idx = [], alpha = new Float32Array(nx * nz);
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const x = x0 + i * step, z = z0 + j * step;
        let d = Infinity; for (let e = 0; e < poly.length; e++) d = Math.min(d, segDist(x, z, poly[e], poly[(e + 1) % poly.length]));
        const sd = inside(x, z, poly) ? d : -d, a = Math.max(0, Math.min(1, (sd + fade * 0.5) / fade));
        alpha[j * nx + i] = a * a * (3 - 2 * a);
        pos.push(x, Math.max(0.02, this.heightSmooth(x, z)) + lift, z);
        uv.push((x * ca + z * sa) * k, (-x * sa + z * ca) * k);
        const rim = sd > 0 && sd < 0.06 ? 0.78 : 1;   // a darker rim, like a field edge or ditch
        col.push(rim, rim * 0.97, rim * 0.92, alpha[j * nx + i]);
      }
      for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
        if (alpha[a] + alpha[b] + alpha[c] + alpha[d] > 0) idx.push(a, c, b, b, c, d);
      }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
      geo.setIndex(idx); geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: t, roughness: 0.95, vertexColors: true, transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      m.receiveShadow = true; m.renderOrder = 0; this.scene.add(m); return m;
    };
    /** A band of width w along a polyline, as a polygon. */
    const band = (pts, w) => {
      const L = [], R = [];
      pts.forEach((p, i) => {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], n = Math.hypot(dx, dz) || 1;
        L.push([p[0] - dz / n * w / 2, p[1] + dx / n * w / 2]); R.push([p[0] + dz / n * w / 2, p[1] - dx / n * w / 2]);
      });
      return [...L, ...R.reverse()];
    };
    const rect = (cx, cz, w, d, a) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => [cx + (u * w / 2) * Math.cos(a) + (v * d / 2) * Math.sin(a), cz - (u * w / 2) * Math.sin(a) + (v * d / 2) * Math.cos(a)]);

    // middle-left island: fields in the middle, an orange track down to a red-soiled yard in the south-west
    drape(rect(8.9, 14.95, 1.5, 0.75, 0.45), T.crops, 0.45);
    drape(rect(7.6, 15.6, 0.9, 0.45, 0.45), T.veg, 0.45);
    drape(rect(10.3, 14.1, 0.9, 0.35, 0.45), T.crops, 1.0);
    drape(band([[6.3, 16.9], [7.1, 16.2], [8.0, 15.6], [9.0, 14.6], [9.6, 14.0]], 0.09), T.path);
    drape(rect(6.6, 16.6, 0.45, 0.35, 0.4), T.soil);
    this.house(6.9, 16.75, 0.32, 0.22, 0.16, 0.45, { chimney: false });
    // middle-right island: a long pale meadow strip, vineyard beside it, garden plots further south
    drape(band([[13.1, 15.0], [14.6, 14.25], [16.6, 13.3]], 0.42), T.pale, 0.45);
    drape(band([[14.3, 14.85], [15.6, 14.2], [16.9, 13.75]], 0.38), T.vines, -0.45);
    drape(rect(13.6, 15.7, 0.7, 0.3, 0.45), T.veg, 0.45);
    drape(rect(13.4, 16.2, 0.7, 0.3, 0.45), T.crops, 0.45);
    drape(band([[12.6, 17.1], [13.1, 16.4], [13.6, 15.4]], 0.07), T.path);
    // north-east island: meadow and a winding track below the farm
    drape(rect(21.3, 12.3, 0.6, 0.4, 0.3), T.meadow, 0.3);
    drape(band([[20.4, 13.1], [20.6, 12.5], [20.9, 12.0], [21.2, 11.6]], 0.07), T.path);
    // east island: estate with a long glasshouse range and a jetty
    this.house(22.75, 15.25, 0.8, 0.42, 0.3, 0.38, { hip: true, roofH: 0.22, floors: 2 });
    this.house(23.15, 15.75, 0.5, 0.3, 0.2, 0.38 + Math.PI / 2, { chimney: false });
    drape(rect(23.9, 14.25, 1.6, 0.55, 0.38), T.pale, 0.38);
    const glass = new THREE.MeshStandardMaterial({ color: 0xbfdbe6, roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.55 });
    const gh = new THREE.Group(), gy = Math.max(0.05, this.heightAt(23.9, 14.25));
    const ghBody = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.12, 0.42), glass); ghBody.position.y = 0.06; gh.add(ghBody);
    const ghRoof = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 1.4, 12, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), glass); ghRoof.scale.set(1, 1, 0.4); ghRoof.position.y = 0.12; gh.add(ghRoof);
    for (let k = 0; k <= 7; k++) { const rib = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.2, 0.43), this.mats.frame); rib.position.set(-0.7 + k * 0.2, 0.1, 0); gh.add(rib); }
    gh.position.set(23.9, gy, 14.25); gh.rotation.y = 0.38; this.scene.add(gh);
    // the south-east meadow below the fields is open grass with an orchard, not forest
    this.clearings.push([[19.9, 30.0], [21.3, 30.3], [23.2, 29.6], [25, 28.9], [25, 33], [19.9, 33]]);
    // south-east shore: the inn with its parasol, a wheat field on the slope, hedges, orchard, kitchen garden, reeds, a cart
    drape([[20.4, 28.5], [22.2, 28.0], [25, 27.5], [25, 28.9], [23.2, 29.6], [21.3, 30.3], [20.6, 29.6]], T.wheat, -0.35);
    drape([[21.4, 30.4], [23.3, 29.7], [25, 29.0], [25, 29.8], [23.6, 30.4], [21.8, 30.8]], T.meadow, -0.35);
    drape(rect(22.5, 31.2, 0.9, 0.5, -0.35), T.veg, -0.35);
    drape(band([[20.3, 32.4], [20.9, 31.6], [21.6, 30.9], [23.0, 30.3], [24.9, 29.5]], 0.08), T.path);
    this.house(20.85, 30.95, 0.6, 0.42, 0.3, -0.35, { timber: true, roofH: 0.34, floors: 2 });
    this.house(21.5, 30.55, 0.45, 0.3, 0.2, -0.35, { wall: this.mats.wood, roof: this.mats.wood, chimney: false, door: false });
    const stripes = tex(64, 4, (g) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#ffffff' : '#d8342b'; g.fillRect(i * 8, 0, 8, 4); } }, 1);
    const py = Math.max(0.05, this.heightAt(20.55, 31.45));
    const umb = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.06, 16, 1, true), new THREE.MeshStandardMaterial({ map: stripes, side: THREE.DoubleSide })); umb.position.set(20.55, py + 0.23, 31.45); this.scene.add(umb);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.22, 6), this.mats.frame); pole.position.set(20.55, py + 0.11, 31.45); this.scene.add(pole);
    const cart = new THREE.Group(), cy = Math.max(0.05, this.heightAt(20.2, 32.5));
    const bed = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.13), this.mats.wood); bed.position.y = 0.07; cart.add(bed);
    for (const sd of [-1, 1]) { const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.015, 12).rotateX(Math.PI / 2), this.mats.stone); wh.position.set(0, 0.045, sd * 0.075); cart.add(wh); }
    cart.position.set(20.2, cy, 32.5); cart.rotation.y = 0.3; this.scene.add(cart);
    for (const o of [umb, pole, gh, cart]) o.traverse(m => { m.castShadow = true; });

    // hedges along field edges, orchard trees, reeds: instanced and swaying
    const hedgePts = [], line = (pts, gap) => { for (let i = 1; i < pts.length; i++) { const [ax, az] = pts[i - 1], [bx, bz] = pts[i], n = Math.ceil(Math.hypot(bx - ax, bz - az) / gap); for (let k = 0; k < n; k++) hedgePts.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); } };
    line([[20.6, 29.6], [21.3, 30.3], [23.2, 29.6], [25, 28.9]], 0.07);
    line([[21.8, 30.8], [23.6, 30.4], [25, 29.8]], 0.07);
    line([[8.0, 14.3], [9.7, 13.95]], 0.08); line([[7.4, 15.95], [9.5, 15.3]], 0.08);
    const hedge = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.05, 1).scale(1, 0.8, 1).translate(0, 0.035, 0), sway(new THREE.MeshStandardMaterial({ color: 0x4f8a35, roughness: 0.9 })), hedgePts.length);
    const orch = [[21.35, 29.95], [22.35, 29.75], [21.0, 31.55], [21.9, 31.6], [22.9, 31.65], [23.6, 31.0], [24.2, 30.6], [21.6, 32.2], [22.6, 32.3]];
    const tree = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.11, 2).scale(1, 0.9, 1).translate(0, 0.2, 0), sway(new THREE.MeshStandardMaterial({ color: 0x5e9a3c, roughness: 0.85 })), orch.length);
    const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.012, 0.018, 0.14, 6).translate(0, 0.07, 0), this.mats.wood, orch.length);
    const reedPts = [];
    for (const [cx, cz, w, d] of [[17.7, 28.2, 1.3, 0.5], [19.6, 29.1, 0.8, 0.55], [21.0, 28.4, 0.6, 0.3]]) for (let i = 0; i < 160 * w * d; i++) reedPts.push([cx + (rnd() - 0.5) * w, cz + (rnd() - 0.5) * d]);
    const reed = new THREE.InstancedMesh(new THREE.ConeGeometry(0.012, 0.22, 4).translate(0, 0.11, 0), sway(new THREE.MeshStandardMaterial({ color: 0x8c9a4a, roughness: 0.9 })), reedPts.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), put = (mesh, pts, sc) => pts.forEach(([x, z], i) => {
      const s = sc * (0.8 + rnd() * 0.5); m4.compose(new THREE.Vector3(x, Math.max(0, this.heightAt(x, z)), z), q, new THREE.Vector3(s, s * (0.8 + rnd() * 0.5), s)); mesh.setMatrixAt(i, m4);
    });
    put(hedge, hedgePts, 1); put(tree, orch, 1); put(trunk, orch, 1); put(reed, reedPts, 1);
    for (const m of [hedge, tree, trunk, reed]) { m.castShadow = true; m.receiveShadow = true; this.scene.add(m); }
    this.smallProps = [hedge, reed];
  }

  /** Terrace with parasols and railing, piers, a flagpole and moored rowing boats around the start harbour. */
  buildHarbour({ wood, frame, stone }) {
    const g = new THREE.Group(), add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); g.add(m); return m; };
    // paved terrace in front of the hotel and wing
    const pts = TERRACE, top = 0.12;
    const terrace = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z))), { depth: 0.3, bevelEnabled: false });
    terrace.rotateX(-Math.PI / 2); terrace.translate(0, top - 0.3, 0);
    g.add(new THREE.Mesh(terrace, new THREE.MeshStandardMaterial({ color: 0xead9b8, roughness: 0.95 })));
    // red-and-white parasols with tables and chairs
    const c = document.createElement('canvas'); c.width = 64; c.height = 4; const cx = c.getContext('2d');
    for (let i = 0; i < 8; i++) { cx.fillStyle = i % 2 ? '#ffffff' : '#d8342b'; cx.fillRect(i * 8, 0, 8, 4); }
    const stripes = new THREE.CanvasTexture(c); stripes.colorSpace = THREE.SRGBColorSpace;
    const cloth = new THREE.MeshStandardMaterial({ map: stripes, roughness: 0.7, side: THREE.DoubleSide }), metal = new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 0.5, roughness: 0.4 });
    this.parasols = [];
    for (const [x, z] of [[4.5, 28.8], [4.3, 29.25], [4.15, 29.7], [4.1, 30.1], [4.45, 30.5], [4.9, 30.9]]) {
      add(new THREE.CylinderGeometry(0.006, 0.006, 0.2, 6), metal, x, top + 0.1, z);
      const p = add(new THREE.ConeGeometry(0.13, 0.05, 16, 1, true), cloth, x, top + 0.2, z); this.parasols.push(p);
      add(new THREE.CylinderGeometry(0.045, 0.045, 0.006, 12), frame, x, top + 0.055, z);
      for (const a of [0, 2.1, 4.2]) add(new THREE.BoxGeometry(0.03, 0.035, 0.03), wood, x + Math.cos(a) * 0.075, top + 0.018, z + Math.sin(a) * 0.075);
    }
    // railing along the terrace's water side
    const rail = [[4.9, 28.3], [4.95, 28.9], [4.8, 29.9], [4.9, 30.9], [4.97, 31.4]];
    for (let i = 1; i < rail.length; i++) {
      const [ax, az] = rail[i - 1], [bx, bz] = rail[i], len = Math.hypot(bx - ax, bz - az), n = Math.ceil(len / 0.12);
      for (let k = 0; k <= n; k++) add(new THREE.CylinderGeometry(0.004, 0.004, 0.06, 4), frame, ax + (bx - ax) * k / n, top + 0.03, az + (bz - az) * k / n);
      const bar = add(new THREE.BoxGeometry(len, 0.006, 0.006), frame, (ax + bx) / 2, top + 0.06, (az + bz) / 2); bar.rotation.y = Math.atan2(-(bz - az), bx - ax);
    }
    // piers: planks on posts, with a ladder at the bathing pier
    const pier = ([ax, az], [bx, bz], wdt = 0.16) => {
      const len = Math.hypot(bx - ax, bz - az), rot = Math.atan2(-(bz - az), bx - ax), n = Math.max(2, Math.round(len / 0.06));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, plank = add(new THREE.BoxGeometry(0.05, 0.015, wdt), wood, ax + (bx - ax) * t, 0.13, az + (bz - az) * t); plank.rotation.y = rot;
      }
      for (let k = 0; k <= Math.ceil(len / 0.25); k++) for (const sd of [-1, 1]) {
        const t = k / Math.ceil(len / 0.25), ox = Math.sin(rot) * sd * wdt / 2, oz = Math.cos(rot) * sd * wdt / 2;
        add(new THREE.CylinderGeometry(0.01, 0.012, 0.4, 6), wood, ax + (bx - ax) * t + ox, -0.07, az + (bz - az) * t + oz);
      }
    };
    pier([6.4, 27.1], [6.92, 27.35]); pier([6.92, 27.35], [6.85, 27.9]); pier([5.1, 28.45], [5.85, 28.82]); pier([5.05, 31.45], [5.88, 31.14], 0.18);   // piers stay inside land squares, clear of the course
    for (const sd of [-1, 1]) add(new THREE.CylinderGeometry(0.004, 0.004, 0.18, 4), metal, 5.88 + sd * 0.03 * 0.45, 0.08, 31.16 + sd * 0.03 * 0.9);
    // flagpole on the terrace corner
    add(new THREE.CylinderGeometry(0.007, 0.009, 0.7, 8), frame, 4.85, top + 0.35, 28.45);
    this.flagMesh = add(new THREE.PlaneGeometry(0.16, 0.1, 6, 1).translate(0.08, 0, 0), new THREE.MeshStandardMaterial({ color: 0x1d6fd6, side: THREE.DoubleSide }), 4.85, top + 0.64, 28.45);
    // rowing boats moored at the piers
    const hullMat = new THREE.MeshStandardMaterial({ color: 0xf3efe6, roughness: 0.6 }), inner = new THREE.MeshStandardMaterial({ color: 0x9b6b43, roughness: 0.9 });
    this.rowboats = [];
    for (const [x, z, rot] of [[6.7, 27.75, 1.5], [5.75, 28.8, 0.5], [5.5, 31.45, -0.45]]) {
      const b = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), hullMat); hull.scale.set(0.45, 0.5, 1.2); b.add(hull);
      const seat = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.008, 0.02), inner); seat.position.y = -0.01; b.add(seat);
      b.position.set(x, 0.02, z); b.rotation.y = rot; this.scene.add(b); this.rowboats.push(b);
    }
    g.traverse(o => { o.castShadow = o.receiveShadow = true; }); this.scene.add(g);
  }

  /** Red finish buoys with a pennant on every start/finish square. */
  buildFinish() {
    const red = new THREE.MeshStandardMaterial({ color: 0xe8312f, roughness: 0.4 }), white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
    this.finishBuoys = [];
    this.t.grid.forEach((row, r) => [...row].forEach((ch, c) => {
      if (ch !== 'S') return;
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.16, 16), red); body.position.y = 0.06; g.add(body);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.093, 0.1, 0.04, 16), white); band.position.y = 0.07; g.add(band);
      const top = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.12, 16), red); top.position.y = 0.2; g.add(top);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 6), white); pole.position.y = 0.38; g.add(pole);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.13, 0.08), new THREE.MeshStandardMaterial({ color: 0xe8312f, side: THREE.DoubleSide }));
      flag.geometry.translate(0.065, 0, 0); flag.position.y = 0.48; g.add(flag);
      // sit beside the square's center, so a boat on the square doesn't hide it
      g.scale.setScalar(1.6); g.position.set(c + 0.8, 0, r + 0.2); g.traverse(o => { o.castShadow = true; });
      this.scene.add(g); this.finishBuoys.push({ g, flag, ph: c * 1.7 + r });
    }));
  }

  /** Thin white wind lines drifting downwind over the lake. */
  buildStreaks() {
    const n = 160, geo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(0.9, 0.02, 10, 1));
    geo.instanceCount = n; geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: n }, (_, i) => i / n), 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: shared.time, uWind: shared.wind, uStrength: shared.strength, uSize: { value: new THREE.Vector2(this.C, this.R) } },
      vertexShader: `attribute float aSeed; uniform float uTime; uniform vec2 uWind; uniform float uStrength; uniform vec2 uSize; varying float vA;
        void main() {
          float sp = 0.18 * (0.5 + uStrength * 0.5), ph = uTime * sp + aSeed * 7.13, t = fract(ph), cyc = floor(ph);
          vec2 base = vec2(fract(sin((aSeed + cyc) * 91.7) * 4375.5), fract(sin((aSeed + cyc) * 37.3) * 7531.1)) * (uSize + 6.0) - 3.0;
          vec2 d = normalize(uWind + vec2(1e-4)), pr = vec2(-d.y, d.x), p = base + d * t * 5.0;
          float along = position.x * (0.7 + 0.5 * uStrength), wig = sin(position.x * 7.0 + uTime * 5.0 + aSeed * 40.0) * 0.04;
          vec2 q = p + d * along + pr * (position.y + wig);
          vec3 wp = vec3(q.x, 0.3 + 0.06 * sin(t * 6.283 + aSeed * 9.0), q.y);
          vA = sin(t * 3.1416) * clamp(uStrength, 0.0, 1.0) * 0.6 * (1.0 - abs(position.x) / 0.45 * 0.6);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }`,
      fragmentShader: 'varying float vA; void main() { gl_FragColor = vec4(1.0, 1.0, 1.0, vA); }',
    });
    this.streakGeo = geo; this.streakCount = n;
    const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 3; this.scene.add(mesh);
  }

  buildSpray() {
    const n = 500; this.spray = { n, next: 0, pos: new Float32Array(n * 3), vel: new Float32Array(n * 3), life: new Float32Array(n) };
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.spray.pos, 3)); geo.setAttribute('aLife', new THREE.BufferAttribute(this.spray.life, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: `attribute float aLife; varying float vA; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vA = aLife;
        gl_PointSize = (6.0 + 10.0 * (1.0 - aLife)) * (12.0 / -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vA; void main() { float d = length(gl_PointCoord - 0.5); if (d > 0.5 || vA <= 0.0) discard;
        gl_FragColor = vec4(1.0, 1.0, 1.0, vA * 0.8 * (1.0 - d * 2.0)); }`,
    });
    this.sprayPts = new THREE.Points(geo, mat); this.sprayPts.frustumCulled = false; this.sprayPts.renderOrder = 4; this.scene.add(this.sprayPts);
  }

  /** Emits spray at a point, thrown sideways and up; strength scales the amount. */
  emitSpray(x, y, z, side, strength) {
    const s = this.spray;
    for (let k = 0; k < Math.ceil(strength * 2 * (this.sprayScale ?? 1)); k++) {
      const i = s.next = (s.next + 1) % s.n;
      s.pos.set([x, y, z], i * 3);
      const sx = (Math.random() < 0.5 ? -1 : 1), a = Math.random() * 0.5 + 0.3;
      s.vel.set([side.x * sx * a + (Math.random() - 0.5) * 0.3, 0.5 + Math.random() * 0.9 * strength, side.z * sx * a + (Math.random() - 0.5) * 0.3], i * 3);
      s.life[i] = 1;
    }
  }

  buildGulls() {
    const white = new THREE.MeshStandardMaterial({ color: 0xffffff }), grey = new THREE.MeshStandardMaterial({ color: 0x9aa3ad });
    this.gulls = [];
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group(), body = new THREE.Mesh(new THREE.CapsuleGeometry(0.03, 0.12, 2, 6), white); body.rotation.x = Math.PI / 2; g.add(body);
      const wings = [-1, 1].map(s => { const w = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.01, 0.06), s < 0 ? white : grey); w.geometry.translate(s * 0.11, 0, 0); g.add(w); return w; });
      g.castShadow = true; this.scene.add(g);
      this.gulls.push({ g, wings, cx: 4 + Math.random() * 17, cz: 4 + Math.random() * 25, r: 2 + Math.random() * 3, h: 2 + Math.random() * 1.5, sp: 0.25 + Math.random() * 0.2, ph: Math.random() * 6 });
    }
  }

  /** Grid lines along the edges of water squares; shown while a move is chosen. */
  buildGrid() {
    const v = [], g = this.t.grid, water = (c, r) => r >= 0 && r < this.R && c >= 0 && c < this.C && g[r][c] !== '#';
    for (let r = 0; r <= this.R; r++) for (let c = 0; c < this.C; c++) if (water(c, r) || water(c, r - 1)) v.push(c, 0, r, c + 1, 0, r);
    for (let c = 0; c <= this.C; c++) for (let r = 0; r < this.R; r++) if (water(c, r) || water(c - 1, r)) v.push(c, 0, r, c, 0, r + 1);
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    this.gridMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false });
    this.grid = new THREE.LineSegments(geo, this.gridMat); this.grid.position.y = 0.2; this.grid.renderOrder = 2; this.scene.add(this.grid);
    // board edge, always faintly visible as a line of buoys
    const buoy = new THREE.InstancedMesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshStandardMaterial({ color: 0xff8a1f }), 2 * (this.C + this.R) * 2);
    let k = 0; const m = new THREE.Matrix4();
    const put = (x, z) => { if (this.heightAt(Math.min(this.C - 0.01, Math.max(0, x)), Math.min(this.R - 0.01, Math.max(0, z))) < -0.1) m.makeTranslation(x, 0.04, z), buoy.setMatrixAt(k++, m); };
    for (let x = 0.25; x < this.C; x += 0.5) { put(x, -0.05); put(x, this.R + 0.05); }
    for (let z = 0.25; z < this.R; z += 0.5) { put(-0.05, z); put(this.C + 0.05, z); }
    buoy.count = k; this.buoys = buoy; this.scene.add(buoy);
  }

  /**
   * Detail level 0 (slowest devices) .. 3 (full): terrain and water resolution, share of trees, wind streaks,
   * gulls, spray and the small harbour props.
   */
  setDetail(level) {
    this.detail = level;
    this.islands[0].visible = level <= 1; this.islands[1].visible = level >= 2;
    this.waters[0].visible = level <= 1; this.waters[1].visible = level >= 2;
    const frac = [0.35, 0.6, 1, 1][level];
    // instances are drawn in order and pines/leaves each fill their own list; thin both, trunks follow the larger share
    this.treeMeshes[0].count = Math.floor(this.treeCounts[0] * frac); this.treeMeshes[1].count = Math.floor(this.treeCounts[1] * frac);
    this.treeMeshes[2].count = level >= 2 ? this.treeCounts[2] : 0;
    this.streakGeo.instanceCount = Math.floor(this.streakCount * [0.25, 0.5, 1, 1][level]);
    for (const b of this.gulls) b.g.visible = level >= 1;
    this.sprayScale = [0.3, 0.6, 1, 1][level];
    for (const m of this.smallProps) m.visible = level >= 1;
  }

  update(dt, t) {
    const w = shared.wind.value;
    for (const b of this.finishBuoys) {
      const { x, z } = b.g.position; b.g.position.y = waveHeight(x, z, t);
      b.g.rotation.z = Math.sin(t * 1.6 + b.ph) * 0.08; b.g.rotation.x = Math.cos(t * 1.3 + b.ph) * 0.08;
      b.flag.rotation.y = Math.atan2(-w.y, w.x) - b.g.rotation.y + Math.sin(t * 10 + b.ph) * 0.15;
    }
    if (this.flagMesh) this.flagMesh.rotation.y = Math.atan2(-w.y, w.x) + Math.sin(t * 9) * 0.15;
    for (const b of this.rowboats || []) { b.position.y = waveHeight(b.position.x, b.position.z, t) - 0.01; b.rotation.z = Math.sin(t * 1.4 + b.position.x) * 0.06; }
    const s = this.spray;
    for (let i = 0; i < s.n; i++) {
      if (s.life[i] <= 0) continue;
      s.life[i] -= dt * 1.6; s.vel[i * 3 + 1] -= 3.5 * dt;
      for (let a = 0; a < 3; a++) s.pos[i * 3 + a] += s.vel[i * 3 + a] * dt;
      if (s.pos[i * 3 + 1] < 0) s.life[i] = 0;
    }
    this.sprayPts.geometry.attributes.position.needsUpdate = this.sprayPts.geometry.attributes.aLife.needsUpdate = true;
    for (const b of this.gulls) {
      const a = t * b.sp + b.ph; b.g.position.set(b.cx + Math.cos(a) * b.r, b.h + Math.sin(a * 2.3) * 0.2, b.cz + Math.sin(a) * b.r);
      b.g.rotation.y = -a; const f = Math.sin(t * 7 + b.ph) * 0.5 * (Math.sin(t * 0.7 + b.ph) > 0 ? 1 : 0.2);
      b.wings[0].rotation.z = f; b.wings[1].rotation.z = -f;
    }
  }
}
