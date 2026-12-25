// A hen and a chick made fully in code, and the parts to build another bird: body surface, plumage, soft
// neck.
//
// Units: 1 = 100 mm, Y up. Both animals face +Z; the origin is on the ground between the feet. Left is +X.
// The body is a smooth closed surface that is never seen: one petal shape, copied many times, covers it like
// shingles, from the breast to the tail. The neck is a tube along a curve from the body to the head. `pose`
// computes it and its feathers again from the given numbers alone, so any second can be drawn on its own.
import * as THREE from 'three';
import { clamp, lerp, random } from './ease.js';
import { TAU, monotoneCurve } from './creature.js';

const PI = Math.PI;
const SIDES = [-1, 1]; // right, left
const vectors = (count) => Array.from({ length: count }, () => new THREE.Vector3());

// ───────────────────────── Plumage: many feathers on a surface

/** Fine barbs from the shaft to the rim, in greys that shade the colour of the feather. */
function barbTexture() {
  const [width, height] = [128, 256];
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, width, height);
  const next = random(3);
  g.lineWidth = 2;
  for (let y = -20; y < height + 90; y += 3.2) {
    for (const side of [-1, 1]) {
      const light = Math.round(lerp(175, 255, next()));
      g.strokeStyle = `rgba(${light},${light},${light},0.75)`;
      g.beginPath();
      g.moveTo(width / 2, y);
      g.quadraticCurveTo(width / 2 + side * 30, y - 30, width / 2 + side * 66, y - 78 - 10 * next());
      g.stroke();
    }
  }
  g.strokeStyle = 'rgba(255,255,255,0.8)'; // the shaft
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(width / 2, 0);
  g.lineTo(width / 2, height);
  g.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** One feather: from the origin along +Y, 1 long, 1 wide, its outside towards +Z. Its colours only shade. */
function featherGeometry() {
  const geometry = new THREE.PlaneGeometry(1, 1, 4, 6).translate(0, 0.5, 0);
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const across = position.getX(i) * 2; // −1 … 1
    const along = position.getY(i); // 0 root … 1 tip
    const roundTip = Math.sqrt(Math.max(0, 1 - (Math.max(0, along - 0.55) / 0.45) ** 2));
    const halfWidth = 0.5 * Math.min(1, 0.45 + 1.4 * along) * roundTip;
    position.setX(i, across * halfWidth);
    // Hollow below, tip bent down. Not more than this: the hump of the next row would cut the tip off
    // straight, and the feathers would look like roof tiles.
    position.setZ(i, 0.08 * (1 - across * across) - 0.04 * along * along);
    // A dark root and a darker rim: without them the feathers melt into one smooth surface.
    const rim = Math.max(Math.abs(across) ** 3, clamp((along - 0.72) / 0.28) ** 2);
    const light = lerp(0.6, 1, clamp(along * 2)) * lerp(1, 0.55, rim);
    colors.set([light, light, light], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

// Shared by all birds.
let petal = null;
let petalMaterial = null;

const [acrossAxis, alongAxis, outAxis] = vectors(3);
const petalMatrix = new THREE.Matrix4();

/**
 * Many feathers in one mesh. Fill it once for a part that does not bend. For a part that bends, empty it with
 * `begin()` in every `pose` and fill it again.
 */
export class Plumage {
  /**
   * @param {THREE.Object3D} parent the plumage adds its mesh to it; all places are in the space of the parent
   * @param {number} capacity largest number of feathers
   */
  constructor(parent, capacity) {
    petal ??= featherGeometry();
    petalMaterial ??= new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: barbTexture(),
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    this.capacity = capacity;
    this.count = 0;
    this.mesh = new THREE.InstancedMesh(petal, petalMaterial, capacity);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
    this.mesh.frustumCulled = false; // three.js would measure it once and miss the feathers that move
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    parent.add(this.mesh);
  }

  /** Empty it. */
  begin() {
    this.count = 0;
  }

  /**
   * Lay one feather on a surface.
   * @param {THREE.Vector3} point where its root is
   * @param {THREE.Vector3} normal away from the surface, length 1
   * @param {THREE.Vector3} flow the way it points; only the part along the surface counts
   * @param {number} length in units
   * @param {number} width in units
   * @param {number} lift angle between feather and surface in radians; 0.1 lies flat, 0.4 is fluffy
   * @param {THREE.Color} [color] left out, the feather keeps the colour that it had before
   */
  place(point, normal, flow, length, width, lift, color) {
    if (this.count >= this.capacity) throw new Error(`Plumage: more than ${this.capacity} feathers`);
    alongAxis.copy(flow).addScaledVector(normal, -flow.dot(normal)).normalize();
    alongAxis.multiplyScalar(Math.cos(lift)).addScaledVector(normal, Math.sin(lift)).normalize();
    acrossAxis.crossVectors(alongAxis, normal).normalize();
    outAxis.crossVectors(acrossAxis, alongAxis);
    petalMatrix.makeBasis(
      acrossAxis.multiplyScalar(width),
      alongAxis.multiplyScalar(length),
      outAxis.multiplyScalar(length),
    );
    this.mesh.setMatrixAt(this.count, petalMatrix.setPosition(point));
    if (color) this.mesh.setColorAt(this.count, color);
    this.count++;
  }

  /** Hand the feathers to the graphics card. Call it last. */
  end() {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}

/** Mixes feather colours, each one a little lighter or darker than the one before. */
function createDye(next) {
  const color = new THREE.Color();
  const second = new THREE.Color();
  /** `amount` 0…1 of colour `b` in colour `a`; `spread` lies between the lightest and the darkest feather. */
  return (a, spread = 0.16, b = a, amount = 0) =>
    color
      .set(a)
      .multiplyScalar(1 - spread / 2 + spread * next())
      .lerp(second.set(b), amount);
}

// ───────────────────────── Body surface

/**
 * Smooth closed body along Z, made from cross-sections. Each one is an ellipse.
 * @param {number[][]} table from the rump to the breast, one row per section:
 *   [place along z, height of its middle, half of its width, half of its height]; the ends are about 0 wide
 * @returns {{ from, to, middle, halfWidth, halfHeight, pointAt, normalAt, skinGeometry }} `from` and `to` are
 *   the ends along z. `middle(z)`, `halfWidth(z)`, `halfHeight(z)` read the smoothed table. `pointAt(z,
 *   angle, target)` and `normalAt(z, angle, target)`: angle 0 = left, π/2 = back, π = right, −π/2 = belly
 */
export function createBodySurface(table) {
  const places = table.map((row) => row[0]);
  const [middle, halfWidth, halfHeight] = [1, 2, 3].map((k) =>
    monotoneCurve(
      places,
      table.map((row) => row[k]),
    ),
  );
  const [from, to] = [places[0], places.at(-1)];

  const pointAt = (z, angle, target) =>
    target.set(halfWidth(z) * Math.cos(angle), middle(z) + halfHeight(z) * Math.sin(angle), z);

  const [here, around, behind] = vectors(3);
  function normalAt(z, angle, target) {
    pointAt(z, angle, here);
    pointAt(z, angle + 0.02, around).sub(here);
    pointAt(Math.max(z - 0.02, from + 0.01), angle, behind).sub(here);
    target.crossVectors(behind, around).normalize();
    if (target.x * here.x + target.y * (here.y - middle(z)) < 0) target.negate();
    return target;
  }

  /** The bare skin under the feathers, a little smaller than the surface, so that no root shows. */
  function skinGeometry() {
    const geometry = new THREE.SphereGeometry(1, 40, 28);
    const position = geometry.attributes.position;
    for (let i = 0; i < position.count; i++) {
      here.fromBufferAttribute(position, i);
      const z = lerp(from, to, (here.z + 1) / 2);
      pointAt(z, Math.atan2(here.y, here.x), here);
      position.setXYZ(i, here.x * 0.96, middle(z) + (here.y - middle(z)) * 0.96, z);
    }
    geometry.computeVertexNormals();
    return geometry;
  }

  return { from, to, middle, halfWidth, halfHeight, pointAt, normalAt, skinGeometry };
}

const BODY_ROWS = 24;
const FEATHERS_AROUND = 21; // in a row, per unit of half width + half height; each covers half of the next

/**
 * Cover a whole body with feathers of about 0.36 × 0.27 units, in rows from the breast to the rump.
 * @param {Plumage} plumage
 * @param {ReturnType<typeof createBodySurface>} surface
 * @param {() => number} next from `random(seed)`
 * @param {(z: number, up: number) => THREE.Color} colorAt called for each feather; `up` is 1 on the back, 0
 *   below
 */
export function coverBody(plumage, surface, next, colorAt) {
  const { from, to, halfWidth, halfHeight, pointAt, normalAt } = surface;
  const [point, normal, flow] = vectors(3);
  for (let row = 0; row < BODY_ROWS; row++) {
    const z = lerp(to - 0.08, from + 0.14, row / (BODY_ROWS - 1));
    const count = Math.max(7, Math.round((halfWidth(z) + halfHeight(z)) * FEATHERS_AROUND));
    for (let i = 0; i < count; i++) {
      // every second row is shifted by half a feather, like shingles
      const angle = ((i + (row % 2) / 2 + 0.3 * (next() - 0.5)) / count) * TAU;
      pointAt(z, angle, point);
      normalAt(z, angle, normal);
      flow.set(0, z > 0.5 ? -0.5 : -0.12, -1); // backwards, on the breast also down
      const color = colorAt(z, clamp(0.5 + 0.8 * Math.sin(angle)));
      const size = 0.85 + 0.35 * next(); // uneven feathers; equal ones look like tiles
      plumage.place(
        point,
        normal,
        flow,
        0.36 * size,
        0.27 * (0.85 + 0.3 * next()),
        0.14 + 0.26 * next(),
        color,
      );
    }
  }
}

// ───────────────────────── Soft neck

const NECK_RINGS = 18;
const NECK_SIDES = 18;
const HACKLE_ROWS = 17;

/**
 * A neck that bends: a skin tube along a curve, with long feathers that hang from the head to the shoulders.
 * @param {THREE.Object3D} parent
 * @param {object} options
 * @param {(k: number) => number} options.radius radius in units at `k`: 0 = shoulders, 1 = head
 * @param {THREE.ColorRepresentation} options.color of the skin under the feathers
 * @param {() => number} options.next from `random(seed)`
 * @param {(k: number) => THREE.Color} options.colorAt called for each feather
 * @returns {{ bend }} `bend(p0, p1, p2, p3)` lays the neck along a Bézier curve: from p0 in the body to p3 in
 *   the head. It leaves the body towards p1 and reaches the head coming from p2. Call it in every `pose`.
 */
export function createNeck(parent, { radius, color, next, colorAt }) {
  const geometry = new THREE.CylinderGeometry(1, 1, 1, NECK_SIDES, NECK_RINGS, true);
  const skin = solid(geometry, { color, roughness: 0.9, side: THREE.DoubleSide });
  skin.frustumCulled = false;
  parent.add(skin);

  const hackle = new Plumage(parent, 520);
  const feathers = []; // what stays the same in every pose; the places follow from the curve
  for (let row = 0; row < HACKLE_ROWS; row++) {
    const k = lerp(0.98, 0.04, row / (HACKLE_ROWS - 1));
    const count = Math.round(lerp(15, 30, 1 - k));
    for (let i = 0; i < count; i++) {
      const angle = ((i + (row % 2) / 2 + 0.4 * (next() - 0.5)) / count) * TAU;
      const lift = 0.1 + 0.14 * next();
      hackle.mesh.setColorAt(feathers.length, colorAt(k));
      feathers.push({ k, angle, lift, length: lerp(0.5, 0.26, k) * (0.85 + 0.3 * next()) });
    }
  }

  const curve = new THREE.CubicBezierCurve3();
  const [centre, before, tangent, side, up, point, normal, flow] = vectors(8);
  /** Set centre, tangent, side and up at `k`. `side` stays level, so the neck never twists. */
  function frameAt(k) {
    curve.getPoint(Math.min(k + 0.01, 1), tangent).sub(curve.getPoint(Math.max(k - 0.01, 0), before));
    tangent.normalize();
    curve.getPoint(k, centre);
    side.set(1, 0, 0).addScaledVector(tangent, -tangent.x).normalize();
    up.crossVectors(tangent, side);
  }

  function bendSkin() {
    const position = geometry.attributes.position;
    let vertex = 0;
    for (let ring = 0; ring <= NECK_RINGS; ring++) {
      const k = 1 - ring / NECK_RINGS;
      frameAt(k);
      const r = radius(k) * 0.95;
      for (let j = 0; j <= NECK_SIDES; j++) {
        const angle = (j / NECK_SIDES) * TAU;
        point.copy(centre).addScaledVector(side, r * Math.sin(angle));
        point.addScaledVector(up, r * Math.cos(angle));
        position.setXYZ(vertex++, point.x, point.y, point.z);
      }
    }
    position.needsUpdate = true;
    geometry.computeVertexNormals();
  }

  function layFeathers() {
    hackle.begin();
    for (const { k, angle, lift, length } of feathers) {
      frameAt(k);
      normal.copy(side).multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle));
      point.copy(centre).addScaledVector(normal, radius(k));
      hackle.place(point, normal, flow.copy(tangent).negate(), length, 0.19, lift);
    }
    hackle.end();
  }

  function bend(p0, p1, p2, p3) {
    curve.v0.copy(p0);
    curve.v1.copy(p1);
    curve.v2.copy(p2);
    curve.v3.copy(p3);
    bendSkin();
    layFeathers();
  }
  return { bend };
}

// ───────────────────────── Small parts of both animals

function solid(geometry, options) {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial({ roughness: 0.6, ...options }));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** An egg shape from its three radii in units. */
const ball = ([x, y, z], options, segments = 24) =>
  solid(new THREE.SphereGeometry(1, segments, Math.round(segments * 0.7)).scale(x, y, z), options);

/** A cone that points along +Z; its middle is the origin. */
const spike = (radius, length, sides) => new THREE.ConeGeometry(radius, length, sides).rotateX(PI / 2);

function glint(radius) {
  return new THREE.Mesh(
    new THREE.SphereGeometry(radius, 8, 6),
    new THREE.MeshBasicMaterial({ color: '#fff' }),
  );
}

const at = (object, x, y, z) => {
  object.position.set(x, y, z);
  return object;
};

const STANCE = 0.6; // a foot is on the ground for this part of a cycle; two feet always overlap

/**
 * Where a foot is in the walking cycle.
 * @param {number} walk cycles
 * @param {number} side −1 or 1; the feet are half a cycle apart
 * @returns {{ forward, lift }} `forward` in cycle lengths: while the foot stands, it moves back by exactly
 *   the way that the body moves on. `lift` is 0 … 1.
 */
export function footAt(walk, side) {
  const cycles = walk + (side > 0 ? 0.5 : 0);
  const phase = cycles - Math.floor(cycles);
  const swing = clamp((phase - STANCE) / (1 - STANCE));
  const forward = phase < STANCE ? STANCE / 2 - phase : lerp(-STANCE / 2, STANCE / 2, swing);
  return { forward, lift: Math.sin(PI * swing) };
}

// ───────────────────────── The hen

/** Feather colours of the hen. The neck runs from `neck` at the head to `back` at the shoulders. */
export const PALETTES = {
  red: {
    back: '#b4581f',
    breast: '#c9762f',
    neck: '#e39a3a',
    wing: '#8d3d14',
    tail: '#2c1a16',
    legs: '#e0a32e',
  },
  white: {
    back: '#f1ece0',
    breast: '#fbf8f0',
    neck: '#fffdf6',
    wing: '#e6dfce',
    tail: '#d8d0bf',
    legs: '#e8b03a',
  },
  black: {
    back: '#4a4148',
    breast: '#54464a',
    neck: '#c26a24',
    wing: '#3a3340',
    tail: '#1f2a30',
    legs: '#b9a05a',
  },
};

/** Units that a hen of scale 1 walks in one cycle with `stride` 1. */
export const HEN_CYCLE = 1;

/** Tip of the beak at `drink: 1` for a hen of scale 1: units in front of the origin and above the ground. */
export const HEN_BEAK = { forward: 2.28, height: 0.16 };

/** See `createBodySurface`: [place along z, height of the middle, half width, half height]. */
const HEN_BODY = createBodySurface([
  [-1.5, 2.72, 0.02, 0.02], // root of the tail
  [-1.35, 2.66, 0.24, 0.26],
  [-1.0, 2.42, 0.5, 0.52],
  [-0.45, 2.13, 0.74, 0.76],
  [0.1, 2.02, 0.8, 0.84], // widest and deepest, over the legs
  [0.6, 2.08, 0.72, 0.84],
  [0.95, 2.24, 0.54, 0.7],
  [1.2, 2.4, 0.3, 0.42],
  [1.32, 2.48, 0.02, 0.02], // breast
]);

const HIP = new THREE.Vector3(0, 1.55, -0.1); // the body tips around this point
const NECK_BASE = new THREE.Vector3(0, 2.42, 0.72); // inside the body, so that no edge shows
const HALF_STANCE_WIDTH = 0.36; // from the middle to each foot
const FOOT_FORWARD = 0.12; // the feet stand under the centre of gravity, not under the hip

/** Radius of the neck from the shoulders (0) to the head (1). */
const henNeckRadius = monotoneCurve([0, 0.25, 0.6, 0.85, 1], [0.62, 0.5, 0.31, 0.25, 0.24]);

/** Key poses of the head: height and place along z of its middle, and how far it nods down (radians). */
const STAND = { y: 3.72, z: 1.2, nod: 0.05 };
const DRINK = { y: 0.74, z: 2.02, nod: 1.08 };
const SWALLOW = { y: 3.72, z: 1.34, nod: -0.75 };

const COMB_RED = { color: '#d8231f', roughness: 0.5, clearcoat: 0.35 };
const HORN = { color: '#e2b04a', roughness: 0.4, clearcoat: 0.4 };

/**
 * A hen, 4.3 high with her comb, 4 long and 2.4 wide.
 *
 * `pose(p)` sets the whole animal from `p` and remembers nothing. A field that is left out is 0:
 * - `drink` 0…1: bends down until the tip of the beak is at `HEN_BEAK`
 * - `swallow` 0…1: lifts the beak to the sky. `drink` and `swallow` together must not be more than 1
 * - `yaw` −1…1, radians: turns the head, + is to her left
 * - `roll` −0.6…0.6, radians: tilts the head, as if she were puzzled
 * - `bob` −2…2: head up and forward (+) or down and back (−); 1 is 0.07 units
 * - `walk`, cycles: place in the walk. Move the group by `HEN_CYCLE` × `stride` per cycle, or the feet slide
 * - `stride` 0…1: size of the steps; 0 stands still
 *
 * @param {object} [options]
 * @param {keyof PALETTES} [options.palette]
 * @param {number} [options.seed] whole number; how the feathers lie and which are darker
 * @returns {{ group, pose, beak }} `beak` is an empty object at the tip of the beak, for `getWorldPosition`
 */
export function createHen({ palette = 'red', seed = 1 } = {}) {
  const colors = PALETTES[palette];
  if (!colors) throw new Error(`No hen palette "${palette}". There are: ${Object.keys(PALETTES).join(', ')}`);
  const next = random(40 + seed);
  const dye = createDye(next);
  const group = new THREE.Group();

  const body = new THREE.Group(); // its origin is the hip
  body.position.copy(HIP);
  body.add(createHenTrunk(colors, next, dye));
  const legs = SIDES.map((side) => createHenLeg(side, colors, dye));
  const neck = createNeck(group, {
    radius: henNeckRadius,
    color: colors.neck,
    next,
    colorAt: (k) => dye(colors.neck, 0.24, colors.back, 0.5 * (1 - k)),
  });
  const { head, beak } = createHenHead(colors);
  group.add(body, head, ...legs.map((leg) => leg.group));

  const [p0, p1, p2, p3] = vectors(4);
  function bendNeck(drink) {
    body.updateMatrix();
    head.updateMatrix();
    p0.copy(NECK_BASE).sub(HIP).applyMatrix4(body.matrix);
    p1.set(0, 0.62, 0.5).applyQuaternion(body.quaternion).add(p0); // up and forward out of the body
    p2.set(0, -0.62, -0.42 - 0.2 * drink).applyMatrix4(head.matrix); // from below the back of the head
    p3.set(0, -0.04, -0.05).applyMatrix4(head.matrix);
    neck.bend(p0, p1, p2, p3);
  }

  function pose({ drink = 0, swallow = 0, yaw = 0, roll = 0, bob = 0, walk = 0, stride = 0 } = {}) {
    const stand = Math.max(0, 1 - drink - swallow);
    const mix = (key) => STAND[key] * stand + DRINK[key] * drink + SWALLOW[key] * swallow;
    body.rotation.x = 0.56 * drink - 0.1 * swallow;
    body.position.y = HIP.y + 0.05 * bob - 0.12 * drink;
    head.position.set(0.12 * Math.sin(yaw), mix('y') + 0.07 * bob, mix('z') + 0.08 * bob);
    head.rotation.set(mix('nod'), yaw, roll, 'YXZ');
    bendNeck(drink);
    for (const leg of legs) leg.step(walk, stride);
  }

  pose();
  return { group, pose, beak };
}

/** Everything that keeps its shape: skin, body feathers, wings, tail and saddle. The hip is its origin. */
function createHenTrunk(colors, next, dye) {
  const trunk = new THREE.Group();
  trunk.position.copy(HIP).negate();
  trunk.add(solid(HEN_BODY.skinGeometry(), { color: colors.breast, roughness: 0.9 }));
  const plumage = new Plumage(trunk, 1500);
  coverBody(plumage, HEN_BODY, next, (z, up) => dye(colors.breast, 0.16, colors.back, up));
  for (const side of SIDES) {
    addWing(plumage, side, colors, next, dye);
    addTail(plumage, side, colors, dye);
    addSaddle(plumage, side, colors, next, dye);
  }
  plumage.end();
  return trunk;
}

/** A folded wing: seven rows that get longer towards the rear, and six long flight feathers under them. */
function addWing(plumage, side, colors, next, dye) {
  const [point, normal, flow] = vectors(3);
  for (let row = 0; row < 7; row++) {
    for (let i = 0; i < 9; i++) {
      const back = (i + (row % 2) / 2) / 8.5; // 0 at the shoulder … 1 at the rear
      const down = row / 6;
      const z = lerp(0.62, -0.72, back);
      const y = lerp(2.62, 1.86, down) + 0.12 * back + 0.12 * Math.sin(back * 3);
      // The wing lies on the body: take the width of the body at this height and add a small bulge.
      const height = clamp((y - HEN_BODY.middle(z)) / HEN_BODY.halfHeight(z), -0.95, 0.95);
      const bodyWidth = HEN_BODY.halfWidth(z) * Math.sqrt(1 - height * height);
      const bulge = Math.sqrt(Math.max(0, 1 - ((back - 0.45) / 0.75) ** 2 - ((down - 0.5) / 0.95) ** 2));
      point.set(side * (bodyWidth + 0.04 + 0.12 * bulge), y, z);
      normal.set(side, 0.45 - 0.7 * down, 0.5 - back).normalize();
      flow.set(0, 0.02 - 0.1 * down, -1);
      const color = dye(colors.wing, 0.22, colors.back, 0.55 * (1 - down));
      const size = 0.88 + 0.26 * next();
      plumage.place(
        point,
        normal,
        flow,
        size * lerp(0.4, 0.78, back),
        size * lerp(0.26, 0.23, back),
        0.05 + 0.12 * next(),
        color,
      );
    }
  }
  for (let i = 0; i < 6; i++) {
    point.set(side * (0.8 - 0.02 * i), 2.36 - i * 0.09, -0.35 - 0.03 * i);
    normal.set(side, 0.1, 0);
    flow.set(-side * 0.18, 0.1 + 0.02 * i, -1);
    plumage.place(point, normal, flow, 1.12 - i * 0.07, 0.2, 0, dye(colors.tail, 0.3));
  }
}

/** One half of the tail: nine long feathers that open like a fan, from upright to nearly level. */
function addTail(plumage, side, colors, dye) {
  const [point, normal, flow] = vectors(3);
  for (let i = 0; i < 9; i++) {
    point.set(side * 0.05 * i, 2.66 - 0.02 * i, -1.15 + 0.02 * i);
    normal.set(side, 0.12, 0.1).normalize();
    flow.set(side * 0.03 * i, 1.05 - i * 0.13, -0.95);
    plumage.place(point, normal, flow, 1.35 - 0.05 * i, 0.32, 0.02 * i, dye(colors.tail, 0.35));
  }
}

/** Soft narrow feathers on the lower back that cover the root of the tail. */
function addSaddle(plumage, side, colors, next, dye) {
  const [point, normal, flow] = vectors(3);
  for (let i = 0; i < 26; i++) {
    const angle = PI / 2 - side * lerp(0.1, 1.1, next());
    HEN_BODY.pointAt(lerp(-0.5, -1.1, i / 25), angle, point);
    normal.set(Math.cos(angle), Math.sin(angle), -0.2).normalize();
    flow.set(side * 0.3, -0.1, -1);
    plumage.place(point, normal, flow, 0.5, 0.17, 0.16, dye(colors.neck, 0.16, colors.back, 0.45));
  }
}

/** A leg: the thigh stays at the body, the foot walks, and the shank joins the two. */
function createHenLeg(side, colors, dye) {
  const group = new THREE.Group();
  const scaly = { color: colors.legs, roughness: 0.5, clearcoat: 0.3 };
  const shank = solid(new THREE.CylinderGeometry(0.085, 0.075, 1, 12).translate(0, 0.5, 0), scaly);
  const foot = createHenFoot(scaly);
  group.add(createThigh(side, colors, dye), shank, foot);

  const knee = new THREE.Vector3(side * HALF_STANCE_WIDTH, 1.05, -0.2);
  const [ankle, direction] = vectors(2);
  const up = new THREE.Vector3(0, 1, 0);
  function step(walk, stride) {
    const { forward, lift } = footAt(walk, side);
    const height = 0.3 * lift * stride;
    foot.position.set(side * HALF_STANCE_WIDTH, height, FOOT_FORWARD + forward * HEN_CYCLE * stride);
    foot.rotation.x = 0.5 * height; // the toes hang a little while the foot is in the air
    ankle.copy(foot.position).setY(height + 0.08);
    direction.copy(knee).sub(ankle);
    shank.position.copy(ankle);
    shank.scale.y = direction.length();
    shank.quaternion.setFromUnitVectors(up, direction.normalize());
  }
  return { group, step };
}

const THIGH = [0.3, 0.5, 0.38]; // radii of the egg under the feathers

function createThigh(side, colors, dye) {
  const thigh = at(new THREE.Group(), side * HALF_STANCE_WIDTH, 1.38, -0.08);
  thigh.add(ball(THIGH, { color: colors.breast, roughness: 0.9 }));
  const plumage = new Plumage(thigh, 120);
  const [point, normal, flow] = vectors(3);
  for (let row = 0; row < 8; row++) {
    const polar = lerp(0.75, 2.75, row / 7); // from near the top (0) to near the bottom (π)
    const count = Math.max(5, Math.round(14 * Math.sin(polar)));
    for (let i = 0; i < count; i++) {
      normal.setFromSphericalCoords(1, polar, PI / 2 - ((i + (row % 2) / 2) / count) * TAU);
      point.fromArray(THIGH).multiply(normal);
      plumage.place(point, normal, flow.set(0, -1, -0.25), 0.3, 0.25, 0.14, dye(colors.breast));
    }
  }
  plumage.end();
  return thigh;
}

/** Four toes, each [direction in radians (0 = forward), length]. */
const HEN_TOES = [
  [0, 0.42],
  [0.55, 0.36],
  [-0.55, 0.36],
  [PI, 0.17],
];

function createHenFoot(scaly) {
  const foot = new THREE.Group();
  foot.name = 'foot'; // the test page looks for it
  foot.add(at(ball([0.09, 0.09, 0.09], scaly, 14), 0, 0.09, 0));
  for (const [angle, length] of HEN_TOES) {
    const toe = new THREE.Group();
    const flesh = solid(new THREE.CapsuleGeometry(0.055, length, 5, 10).rotateX(PI / 2), scaly);
    const claw = solid(spike(0.04, 0.16, 8).rotateX(0.35), { color: '#5b4a35' });
    toe.add(at(flesh, 0, 0.06, length / 2), at(claw, 0, 0.045, length + 0.1));
    toe.rotation.y = angle;
    foot.add(toe);
  }
  return foot;
}

/** The head; its origin is the middle of the skull. */
function createHenHead(colors) {
  const head = new THREE.Group();
  const upperBeak = solid(spike(0.115, 0.4, 16).scale(0.85, 0.95, 1), HORN);
  upperBeak.rotation.x = 0.13;
  const lowerBeak = solid(spike(0.085, 0.28, 14).scale(0.85, 0.6, 1), HORN);
  const beak = at(new THREE.Object3D(), 0, 0, 0.2); // the tip of the upper half
  upperBeak.add(beak);
  head.add(
    ball([0.27, 0.27, 0.31], { color: colors.neck, roughness: 0.85 }),
    at(ball([0.255, 0.18, 0.2], COMB_RED), 0, -0.01, 0.14), // red face
    at(upperBeak, 0, -0.02, 0.44),
    at(lowerBeak, 0, -0.095, 0.38),
    at(solid(combGeometry(), COMB_RED), 0, 0.22, 0.05),
  );
  for (const side of SIDES) {
    const eye = at(
      ball([0.03, 0.068, 0.068], { color: '#f08a1c', roughness: 0.15, clearcoat: 1 }, 20),
      side * 0.246,
      0.055,
      0.15,
    );
    const pupil = at(
      ball([0.02, 0.04, 0.04], { color: '#050506', roughness: 0.05, clearcoat: 1 }, 16),
      side * 0.27,
      0.055,
      0.155,
    );
    eye.rotation.y = pupil.rotation.y = -side * 0.35;
    const wattle = at(ball([0.045, 0.155, 0.09], COMB_RED), side * 0.085, -0.24, 0.24);
    const earLobe = at(ball([0.03, 0.075, 0.055], { color: '#f3dcc8' }, 14), side * 0.235, -0.09, 0);
    head.add(eye, pupil, at(glint(0.012), side * 0.288, 0.078, 0.172), wattle, earLobe);
  }
  return { head, beak };
}

/** Outline of the comb from the back to the beak: [place along z, height], points and gaps in turn. */
const COMB = [
  [-0.3, -0.02],
  [-0.36, 0.13],
  [-0.25, 0.1],
  [-0.22, 0.27],
  [-0.12, 0.13],
  [-0.04, 0.33],
  [0.04, 0.14],
  [0.13, 0.28],
  [0.17, 0.1],
  [0.27, 0.16],
  [0.27, -0.04],
];

function combGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(...COMB[0]);
  for (let i = 1; i < COMB.length; i++) {
    const [[z0, y0], [z, y]] = [COMB[i - 1], COMB[i]];
    shape.quadraticCurveTo(lerp(z0, z, 0.35), Math.max(y0, y) * 0.9, z, y);
  }
  const bevel = { bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 3 };
  return new THREE.ExtrudeGeometry(shape, { depth: 0.05, curveSegments: 5, ...bevel })
    .translate(0, 0, -0.025)
    .rotateY(-PI / 2);
}

// ───────────────────────── The chick

/** Units that a chick of scale 1 walks in one cycle with `stride` 1. */
export const CHICK_CYCLE = 0.4;

/** The same as `HEN_BEAK` for a chick of scale 1. */
export const CHICK_BEAK = { forward: 0.66, height: 0 };

const CHICK_HIP = 0.42; // height of the middle of the body
const DOWN_YELLOW = '#ffd34a';
const CHICK_LEG = { color: '#ee9a3a', roughness: 0.5 };

/**
 * A yellow chick, 1 high.
 *
 * `pose(p)` sets the whole animal from `p` and remembers nothing. A field that is left out is 0:
 * - `drink` 0…1: bends down until the tip of the beak is at `CHICK_BEAK`, on the ground
 * - `yaw` −1…1, radians: turns the head, + is to its left
 * - `hop`, units: height above the ground
 * - `walk`, cycles, and `stride` 0…1: like the hen, with `CHICK_CYCLE`
 *
 * @param {object} [options]
 * @param {number} [options.seed] whole number; how the down lies
 * @returns {{ group, pose, beak }} `beak` is an empty object at the tip of the beak, for `getWorldPosition`
 */
export function createChick({ seed = 1 } = {}) {
  const next = random(70 + seed);
  const group = new THREE.Group();
  const jumper = new THREE.Group(); // lifts the animal, so that the group stays free for the scene
  const body = new THREE.Group();
  const { head, beak } = createChickHead();
  addDown(body, [0.31, 0.31, 0.39], 2200, DOWN_YELLOW, next);
  addDown(head, [0.22, 0.22, 0.23], 1300, '#ffdb5e', next);
  for (const side of SIDES) {
    const wing = at(ball([0.05, 0.13, 0.2], { color: '#f6bf35', roughness: 1 }), side * 0.3, 0.02, -0.05);
    wing.rotation.x = 0.25;
    body.add(wing);
  }
  body.add(head);
  const feet = SIDES.map((side) => ({ side, foot: createChickFoot() }));
  jumper.add(body, ...feet.map(({ foot }) => foot));
  group.add(jumper);

  function pose({ drink = 0, yaw = 0, hop = 0, walk = 0, stride = 0 } = {}) {
    jumper.position.y = hop;
    body.rotation.x = 0.62 * drink;
    body.position.y = CHICK_HIP + 0.03 * stride * Math.abs(Math.sin(walk * TAU)); // up and down once per step
    head.position.set(0, lerp(0.36, 0.2, drink), lerp(0.2, 0.42, drink));
    head.rotation.set(0.35 * drink, yaw, 0, 'YXZ');
    for (const { side, foot } of feet) {
      const { forward, lift } = footAt(walk, side);
      foot.position.set(side * 0.13, 0.1 * lift * stride, forward * CHICK_CYCLE * stride);
    }
  }
  pose();
  return { group, pose, beak };
}

/** An egg covered with down: very many short, thin petals, spread evenly by the golden angle. */
function addDown(parent, radii, count, color, next) {
  parent.add(
    ball(
      radii.map((r) => r * 0.97),
      { color, roughness: 1 },
    ),
  );
  const down = new Plumage(parent, count);
  const [point, normal, flow] = vectors(3);
  const tint = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * (i + 0.5)) / count;
    const angle = i * 2.39996;
    const ring = Math.sqrt(1 - y * y);
    normal.set(ring * Math.cos(angle), y, ring * Math.sin(angle));
    point.fromArray(radii).multiply(normal);
    flow.set(0.5 * (next() - 0.5), -0.55, -1);
    tint.set(color).multiplyScalar(0.94 + 0.16 * next());
    down.place(point, normal, flow, 0.085, 0.022, 0.16 + 0.3 * next(), tint);
  }
  down.end();
}

function createChickHead() {
  const head = new THREE.Group();
  const bill = at(solid(spike(0.065, 0.2, 12), { color: '#f0912b', roughness: 0.4 }), 0, -0.03, 0.31);
  const beak = at(new THREE.Object3D(), 0, 0, 0.1);
  bill.add(beak);
  head.add(bill);
  for (const side of SIDES) {
    const black = { color: '#0a0908', roughness: 0.05, clearcoat: 1 };
    const eye = at(ball([0.03, 0.05, 0.05], black, 16), side * 0.19, 0.045, 0.14);
    eye.rotation.y = -side * 0.4;
    head.add(eye, at(glint(0.009), side * 0.212, 0.066, 0.168));
  }
  return { head, beak };
}

function createChickFoot() {
  const foot = new THREE.Group();
  foot.name = 'foot';
  foot.add(solid(new THREE.CylinderGeometry(0.026, 0.024, 0.24, 8).translate(0, 0.14, -0.02), CHICK_LEG));
  for (const angle of [-0.5, 0, 0.5, PI]) {
    const length = angle === PI ? 0.05 : 0.12;
    const toe = solid(new THREE.CapsuleGeometry(0.02, length, 4, 8).rotateX(PI / 2), CHICK_LEG);
    toe.geometry.translate(0, 0.022, 0.07);
    toe.rotation.y = angle;
    foot.add(toe);
  }
  return foot;
}
