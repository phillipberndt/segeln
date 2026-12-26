// A small sailing dinghy: colored hull and sail, the boom swings to the lee side and the boat heels with the wind.
import * as THREE from 'three';

export class Boat {
  /** @param {number} color hull and sail color, e.g. 0xe63946 */
  constructor(color) {
    const g = this.group = new THREE.Group();
    this.body = new THREE.Group(); g.add(this.body);
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.38); shape.quadraticCurveTo(0.15, 0.16, 0.13, -0.3); shape.lineTo(0.1, -0.34); shape.lineTo(-0.1, -0.34);
    shape.lineTo(-0.13, -0.3); shape.quadraticCurveTo(-0.15, 0.16, 0, 0.38);
    const hullGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.022, bevelSegments: 5, curveSegments: 24 });
    hullGeo.rotateX(-Math.PI / 2); hullGeo.translate(0, -0.06, 0);
    const hull = new THREE.Mesh(hullGeo, [new THREE.MeshStandardMaterial({ color: 0xc89a62, roughness: 0.7 }), new THREE.MeshStandardMaterial({ color, roughness: 0.35, metalness: 0.05 })]);
    this.body.add(hull);
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(1, 0.012, 4, 24), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    stripe.scale.set(0.135, 0.36, 1); stripe.rotation.x = Math.PI / 2; stripe.position.y = 0.02; this.body.add(stripe);
    const deckWood = new THREE.MeshStandardMaterial({ color: 0xa8774a, roughness: 0.8 });
    const cockpit = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.22), new THREE.MeshStandardMaterial({ color: 0xf3efe6, roughness: 0.6 }));
    cockpit.position.set(0, 0.075, 0.12); this.body.add(cockpit);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.012, 0.04), deckWood); seat.position.set(0, 0.095, 0.05); this.body.add(seat);
    const rudder = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.16, 0.07), deckWood); rudder.position.set(0, 0.0, 0.37); this.body.add(rudder);
    const tiller = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.16, 6).rotateX(Math.PI / 2), deckWood); tiller.position.set(0, 0.1, 0.3); this.body.add(tiller);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.013, 0.9, 10), new THREE.MeshStandardMaterial({ color: 0xeeeeee, metalness: 0.4, roughness: 0.4 }));
    mast.position.set(0, 0.5, -0.08); this.body.add(mast);
    const sailColor = new THREE.Color(color).lerp(new THREE.Color(0xffffff), 0.35);
    const sailMat = new THREE.MeshStandardMaterial({ color: sailColor, side: THREE.DoubleSide, roughness: 0.6 });
    // mainsail: a billowed triangle on a pivot at the mast
    this.boom = new THREE.Group(); this.boom.position.set(0, 0, -0.08); this.body.add(this.boom);
    // a curved triangle: rows up the mast, columns from luff to leech; trim() bends it
    this.sailRows = 10; this.sailCols = 6;
    const idx = [], verts = new Float32Array((this.sailRows + 1) * (this.sailCols + 1) * 3);
    for (let i = 0; i < this.sailRows; i++) for (let j = 0; j < this.sailCols; j++) {
      const a = i * (this.sailCols + 1) + j, b = a + 1, c = a + this.sailCols + 1, d = c + 1; idx.push(a, c, b, b, c, d);
    }
    this.sailGeo = new THREE.BufferGeometry(); this.sailGeo.setAttribute('position', new THREE.BufferAttribute(verts, 3)); this.sailGeo.setIndex(idx);
    this.shapeSail(0.05);
    this.sail = new THREE.Mesh(this.sailGeo, sailMat); this.boom.add(this.sail);
    const boomBar = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.44, 8).rotateX(Math.PI / 2), mast.material); boomBar.position.set(0, 0.15, 0.21); this.boom.add(boomBar);
    // jib
    this.jib = new THREE.Group(); this.jib.position.set(0, 0, -0.34); this.body.add(this.jib);
    const jg = new THREE.BufferGeometry(); jg.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.12, 0, 0, 0.75, 0.26, 0, 0.13, 0.24], 3)); jg.computeVertexNormals();
    this.jib.add(new THREE.Mesh(jg, new THREE.MeshStandardMaterial({ color: 0xffffff, side: THREE.DoubleSide, roughness: 0.6 })));
    // pennant on top, in player color, so the boat can be identified from above
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 0.06), new THREE.MeshStandardMaterial({ color, side: THREE.DoubleSide }));
    flag.geometry.translate(0.07, 0, 0); this.flag = new THREE.Group(); this.flag.position.set(0, 0.95, -0.08); this.flag.add(flag); this.body.add(this.flag);
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.heading = 0; this.heel = 0; this.sink = 0;
  }

  /**
   * Trims sails and heels the boat for the wind.
   * @param {THREE.Vector2} wind direction the wind blows toward, in world xz
   * @param {number} strength 0 lull, 1 normal, 2 strong
   */
  trim(wind, strength, t, dt) {
    const fwd = new THREE.Vector2(-Math.sin(this.heading), -Math.cos(this.heading)), w = wind.clone().normalize();
    const a = Math.acos(THREE.MathUtils.clamp(fwd.dot(w), -1, 1));            // 0 = wind from behind
    const side = Math.sign(fwd.x * w.y - fwd.y * w.x) || 1;                   // lee side
    const boom = THREE.MathUtils.degToRad(Math.max(12, 80 - a / (0.75 * Math.PI) * 68)) * side;
    const flutter = strength < 0.3 ? Math.sin(t * 3) * 0.15 : Math.sin(t * 9) * 0.02;
    this.boom.rotation.y = THREE.MathUtils.lerp(this.boom.rotation.y, -boom + flutter, Math.min(1, dt * 3));
    this.jib.rotation.y = this.boom.rotation.y * 0.6;
    this.shapeSail((0.025 + 0.045 * Math.min(strength, 2)) * side + Math.sin(t * 7) * (strength < 0.3 ? 0.015 : 0.003));
    this.heel = THREE.MathUtils.lerp(this.heel, side * Math.sin(a) * 0.12 * strength, Math.min(1, dt * 2));
    // the pennant streams downwind, in boat-local space
    this.flag.rotation.y = Math.atan2(-w.y, w.x) - this.heading + Math.sin(t * 12) * 0.1 * strength;
  }

  /** Bends the mainsail into a curve; billow is the depth at the middle, signed toward the lee side. */
  shapeSail(billow) {
    const p = this.sailGeo.attributes.position, R = this.sailRows, C = this.sailCols;
    for (let i = 0; i <= R; i++) for (let j = 0; j <= C; j++) {
      const t = i / R, u = j / C, y = 0.17 + 0.76 * t, chord = 0.42 * (1 - t) + 0.01;
      p.setXYZ(i * (C + 1) + j, billow * Math.sin(Math.PI * u) * (1 - 0.6 * t), y + 0.02 * u * (1 - t), chord * u);
    }
    p.needsUpdate = true; this.sailGeo.computeVertexNormals();
  }

  /** Places the boat on the water surface at (x, z). */
  place(x, z, y, t) {
    this.group.position.set(x, y - this.sink, z);
    this.group.rotation.y = this.heading;
    this.body.rotation.z = -this.heel + Math.sin(t * 1.7 + x) * 0.03;
    this.body.rotation.x = Math.sin(t * 1.3 + z) * 0.04;
  }
}
