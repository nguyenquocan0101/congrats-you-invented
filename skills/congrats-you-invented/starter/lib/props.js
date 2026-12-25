// Things built from code: bucket, net, bottle, tank, filter, molecules, light bulb, mug, pond…
//
// `createX()` returns `{ group, update }`; `update` takes the look for one moment and keeps nothing for the next.
// `xGeometry()` returns a geometry for a Mesh, or for an `InstancePool` when many copies are needed.
// Units: 1 = 100 mm, Y up. Unless noted, a thing stands on y = 0 with its origin in the middle of its base.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp, random } from './ease.js';
import { InstancePool } from './particles.js';
import { createVesselWater, createWaterLayers, glassMaterial, ripple } from './water.js';

const TURN = Math.PI * 2;
const standard = (options) => new THREE.MeshStandardMaterial(options);
const physical = (options) => new THREE.MeshPhysicalMaterial(options);

/** A shape turned around the Y axis from a list of [radius, height]. */
const lathe = (outline, segments = 56) =>
  new THREE.LatheGeometry(
    outline.map(([radius, height]) => new THREE.Vector2(radius, height)),
    segments,
  );

function mesh(geometry, material, shadow = true) {
  const result = new THREE.Mesh(geometry, material);
  result.castShadow = result.receiveShadow = shadow;
  return result;
}

/** Boxes from a list of [width, height, depth, x, y, z], joined into one geometry. */
const boxes = (list) =>
  mergeGeometries(list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z)));

/** Bring a geometry into the form in which different kinds can be merged: no index, no texture coordinates. */
function plain(geometry) {
  const result = geometry.index ? geometry.toNonIndexed() : geometry;
  result.deleteAttribute('uv');
  return result;
}

/** Give all vertices one colour, for materials with `vertexColors`. */
function paint(geometry, color) {
  const count = geometry.attributes.position.count;
  const colors = new Float32Array(count * 3);
  const value = new THREE.Color(color);
  for (let i = 0; i < count; i++) value.toArray(colors, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return [canvas, canvas.getContext('2d')];
}

// ── Vessels

/**
 * Clear plastic bucket with a blue rim and a handle, 3.3 high, 4.1 wide at the top.
 *
 * `update({ level, murk, t, wave })`: `level` 0…1 is how full it is, `murk` 0…1 how dirty the water is, `t` the
 * second (for the waves), `wave` the height of the waves in units.
 *
 * @param {object} [options]
 * @param {number} [options.veil] blue for water outdoors, see `createWaterLayers`
 * @returns {{ group, height, radiusAt, surfaceY, update }} `radiusAt(y)` is the outer radius at height y,
 *   `surfaceY(level)` the height of the water at that level
 */
export function createBucket({ veil = 0 } = {}) {
  const bottomRadius = 1.62;
  const topRadius = 2.05;
  const height = 3.3;
  const wallGap = 0.07; // the water ends this far inside the outer radius
  const radiusAt = (y) => lerp(bottomRadius, topRadius, y / height);
  const surfaceY = (level) => 0.1 + level * (height - 0.25);
  const group = new THREE.Group();

  const outline = [
    [0, 0],
    [bottomRadius - 0.16, 0], // a second ring near the edge keeps the floor flat, without a star of highlights
    [bottomRadius - 0.1, 0],
    [bottomRadius, 0.08],
    [topRadius, height],
    [topRadius - 0.06, height],
    [bottomRadius - 0.06, 0.12],
    [bottomRadius - 0.16, 0.08],
    [0, 0.08],
  ];
  const wall = mesh(lathe(outline), glassMaterial({ color: '#bfe6fb', opacity: 0.2 }), false);
  wall.renderOrder = 6;
  const plastic = physical({ color: '#1f7fe0', roughness: 0.35, clearcoat: 0.5 });
  const rim = mesh(new THREE.TorusGeometry(topRadius, 0.085, 14, 72), plastic);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = height;
  const foot = mesh(new THREE.TorusGeometry(bottomRadius - 0.03, 0.07, 12, 72), plastic);
  foot.rotation.x = Math.PI / 2;
  foot.position.y = 0.07;
  const handle = mesh(
    new THREE.TorusGeometry(topRadius + 0.02, 0.045, 10, 48, Math.PI),
    standard({ color: '#c9d0d6', metalness: 0.8, roughness: 0.3 }),
  );
  handle.position.y = height - 0.05;
  handle.rotation.x = -1.95;

  const bodySides = 56;
  const { geometry: bodyGeometry, setRing } = createOpenCone(bodySides);
  const surfaceGeometry = new THREE.RingGeometry(0.001, 1, 56, 18).rotateX(-Math.PI / 2);
  const water = createWaterLayers(bodyGeometry, surfaceGeometry, {
    frequency: 2.4,
    murkOpacity: 0.62,
    surfaceOpacity: [veil > 0 ? 0.66 : 0.42, 0.9], // seen from above, the veil on the side does not show
    veil,
  });
  const waterGroup = new THREE.Group();
  waterGroup.add(water.body, water.murk, water.surface);
  group.add(wall, rim, foot, handle, waterGroup);

  function update({ level = 0.72, murk = 0, t = 0, wave = 0.03 }) {
    waterGroup.visible = level > 0.02;
    if (!waterGroup.visible) return;
    const y = surfaceY(level);
    const radius = radiusAt(y) - wallGap;
    setRing({ radius: bottomRadius - wallGap, y: 0.1 }, { radius, y });
    water.surface.position.y = y;
    water.surface.scale.set(radius, 1, radius);
    water.update({ murk, t, wave });
  }

  return { group, height, radiusAt, surfaceY, update };
}

/** The side of a cone without its ends, seen from outside. `setRing(bottom, top)` gives it its size. */
function createOpenCone(sides) {
  const positions = new Float32Array((sides + 1) * 2 * 3);
  const normals = new Float32Array((sides + 1) * 2 * 3);
  const index = [];
  for (let i = 0; i <= sides; i++) {
    const angle = (i / sides) * TURN;
    const normal = [Math.cos(angle), 0, Math.sin(angle)];
    normals.set([...normal, ...normal], i * 6);
    const k = i * 2;
    if (i < sides) index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setIndex(index);

  function setRing(bottom, top) {
    for (let i = 0; i <= sides; i++) {
      const angle = (i / sides) * TURN;
      const x = Math.cos(angle);
      const z = Math.sin(angle);
      positions.set(
        [x * bottom.radius, bottom.y, z * bottom.radius, x * top.radius, top.y, z * top.radius],
        i * 6,
      );
    }
    geometry.attributes.position.needsUpdate = true;
  }
  return { geometry, setRing };
}

/**
 * Glass tank with light edges.
 *
 * `update({ level, murk, t, wave, opacity })`: `level` 0…1 is how full it is, `murk` 0…1 how dirty the water is,
 * `t` the second (for the waves), `wave` the height of the waves in units, `opacity` 0…1 fades the water in.
 *
 * @param {number} width along X, in units
 * @param {number} height
 * @param {number} depth along Z, in units
 * @param {object} [options]
 * @param {boolean} [options.water] false leaves the water out
 * @param {number} [options.segments] steps of the water surface along each side; more for a big tank
 * @param {number} [options.veil] blue for water outdoors, see `createWaterLayers`
 * @returns {{ group, surfaceY, update }} `surfaceY(level)` is the height of the water at that level
 */
export function createTank(
  width,
  height,
  depth,
  { water: hasWater = true, segments = 28, veil = 0 } = {},
) {
  const group = new THREE.Group();
  const halfX = width / 2;
  const halfZ = depth / 2;

  const glass = 0.07;
  const walls = boxes([
    [width, glass, depth, 0, glass / 2, 0],
    [width, height, glass, 0, height / 2, halfZ - glass / 2],
    [width, height, glass, 0, height / 2, -halfZ + glass / 2],
    [glass, height, depth - 2 * glass, halfX - glass / 2, height / 2, 0],
    [glass, height, depth - 2 * glass, -halfX + glass / 2, height / 2, 0],
  ]);
  const wall = mesh(walls, glassMaterial({ opacity: 0.15 }), false);
  wall.renderOrder = 6;

  const bar = 0.075;
  const bars = [];
  for (const y of [0, height]) {
    for (const z of [-halfZ, halfZ]) bars.push([width + bar, bar, bar, 0, y, z]);
    for (const x of [-halfX, halfX]) bars.push([bar, bar, depth + bar, x, y, 0]);
  }
  for (const x of [-halfX, halfX]) {
    for (const z of [-halfZ, halfZ]) bars.push([bar, height, bar, x, height / 2, z]);
  }
  const edgeMaterial = physical({
    color: '#eaf8ff',
    roughness: 0.12,
    transparent: true,
    opacity: 0.62,
    clearcoat: 1,
  });
  group.add(wall, mesh(boxes(bars), edgeMaterial, false));

  const bottom = 0.08;
  const waterHeight = (level) => Math.max(0.001, level * (height - 0.1));
  const surfaceY = (level) => bottom + waterHeight(level);

  const margin = 0.16; // the water stays clear of the glass on both sides together
  const bodyGeometry = new THREE.BoxGeometry(width - margin, 1, depth - margin).translate(0, 0.5, 0);
  const surfaceGeometry = new THREE.PlaneGeometry(width - margin, depth - margin, segments, segments);
  const water = createWaterLayers(bodyGeometry, surfaceGeometry.rotateX(-Math.PI / 2), {
    frequency: 1.8,
    murkOpacity: 0.42,
    surfaceOpacity: [0.36, 0.88],
    veil,
  });
  const waterGroup = new THREE.Group();
  waterGroup.add(water.body, water.murk, water.surface);
  if (hasWater) group.add(waterGroup);

  function update({ level = 0.8, murk = 0, t = 0, wave = 0.025, opacity = 1 }) {
    waterGroup.visible = level > 0.01;
    for (const layer of [water.body, water.murk]) {
      layer.position.y = bottom;
      layer.scale.y = waterHeight(level);
    }
    water.surface.position.y = surfaceY(level);
    water.update({ murk, t, wave, opacity });
  }

  return { group, surfaceY, update };
}

/** Red mug, 1.2 high, filled with water. `water` is the mesh of the surface, to move or hide it. */
export function createMug() {
  const group = new THREE.Group();
  const enamel = physical({ color: '#ff5a3c', roughness: 0.35, clearcoat: 0.5, side: THREE.DoubleSide });
  const outline = [
    [0, 0],
    [0.55, 0],
    [0.6, 0.06],
    [0.68, 1.2],
    [0.62, 1.2],
    [0.55, 0.1],
    [0, 0.08],
  ];
  const handle = mesh(new THREE.TorusGeometry(0.36, 0.07, 10, 24, Math.PI), enamel);
  handle.rotation.z = -Math.PI / 2;
  handle.position.set(0.64, 0.62, 0);
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(0.62, 32).rotateX(-Math.PI / 2),
    physical({ color: '#6ecbf5', roughness: 0.05 }),
  );
  water.position.y = 1;
  group.add(mesh(lathe(outline, 40), enamel), handle, water);
  return { group, water };
}

/**
 * Where water leaves a tilted mug, to start a `createStream` there. It depends on nothing but its arguments, so
 * you can also ask for another second than the current one, for example while the last water still falls.
 * @param {number} x of the mug, which is the middle of its bottom; the lip has the same z as the mug
 * @param {number} y
 * @param {number} tilt radians
 * @param {object} [options]
 * @param {number} [options.scale] of the mug
 * @param {1 | -1} [options.towards] 1: it pours to the right, with `rotation.set(0, Math.PI, tilt)`;
 *   -1: to the left, with `rotation.set(0, 0, tilt)`. Both times away from its handle.
 * @returns {[number, number]} x and y
 */
export function mugLip(x, y, tilt, { scale = 1, towards = 1 } = {}) {
  const [radius, height] = [0.6, 1.2]; // a little inside the rim, where the water runs over
  return [
    x + towards * scale * (height * Math.sin(tilt) + radius * Math.cos(tilt)),
    y + scale * (height * Math.cos(tilt) - radius * Math.sin(tilt)),
  ];
}

/** Five-litre water bottle without its cap, 2.56 high, 1.6 wide. */
export const bottleGeometry = () =>
  lathe(
    [
      [0, 0],
      [0.72, 0],
      [0.8, 0.1],
      [0.8, 0.62],
      [0.74, 0.7],
      [0.8, 0.78],
      [0.8, 1.32],
      [0.74, 1.4],
      [0.8, 1.48],
      [0.8, 1.86],
      [0.62, 2.16],
      [0.3, 2.38],
      [0.26, 2.56],
      [0, 2.56],
    ],
    36,
  );

/** Cap for `bottleGeometry`; it already sits at the right height, so give both the same position. */
export const bottleCapGeometry = () =>
  lathe(
    [
      [0, 2.54],
      [0.33, 2.54],
      [0.34, 2.82],
      [0, 2.84],
    ],
    28,
  );

/** Outside of the clear bottle, [radius, height]: base, grips, shoulder, neck, mouth. */
const CLEAR_BOTTLE = [
  [0, 0.06],
  [0.62, 0],
  [0.74, 0.08],
  [0.78, 0.22],
  [0.78, 0.84],
  [0.745, 0.89],
  [0.745, 0.95],
  [0.78, 1],
  [0.78, 1.44],
  [0.745, 1.49],
  [0.745, 1.55],
  [0.78, 1.6],
  [0.78, 1.98],
  [0.72, 2.2],
  [0.56, 2.44],
  [0.34, 2.7],
  [0.29, 2.82],
  [0.29, 3.03],
  [0.33, 3.05],
  [0.33, 3.11],
  [0.3, 3.12],
];

/**
 * Clear bottle with an open mouth and water inside, 3.12 high, 1.56 wide. The water stays level when the
 * bottle leans or stands on its head.
 *
 * `update({ fill, t, wave, murk })`: `fill` 0…1 is the share of the bottle that holds water; the rest is like
 * in `createVesselWater`. It returns the height of the water level in the world. Call it after the bottle has
 * its place.
 *
 * To turn it around its middle, put it into a group of your own with
 * `bottle.group.position.y = -bottle.height / 2` and turn that group.
 *
 * @returns {{ group, height, volume, radiusAt, update }} `volume` in litres (1 litre is 1 unit³);
 *   `radiusAt(y)` is the free radius inside at height y above the base, for bubbles
 */
export function createClearBottle() {
  const wallGap = 0.045; // between the outside of the wall and the water
  const height = CLEAR_BOTTLE.at(-1)[1];
  const inside = [
    [0, wallGap],
    ...CLEAR_BOTTLE.slice(1).map(([radius, y]) => [radius - wallGap, Math.max(y, wallGap)]),
  ];
  const group = new THREE.Group();
  const wall = mesh(
    lathe(CLEAR_BOTTLE, 64),
    glassMaterial({ color: '#d5effc', opacity: 0.2, clearcoat: 1 }),
    false,
  );
  wall.renderOrder = 6;
  const water = createVesselWater(inside, { veil: 0.34 });
  group.add(wall, water.group);

  function radiusAt(y) {
    const i = Math.max(
      1,
      inside.findIndex(([, top]) => top >= y),
    );
    const [[r0, y0], [r1, y1]] = [inside[i - 1], inside[i]];
    return lerp(r0, r1, clamp((y - y0) / (y1 - y0 || 1)));
  }

  return { group, height, volume: water.volume, radiusAt, update: water.update };
}

// ── Tools

/**
 * Landing net: metal ring, wooden handle towards −X and up, green net. The origin is the middle of the ring; the
 * net hangs 1.25 below it.
 * @param {number} radius radius of the ring in units
 */
export function createNet(radius = 1.75) {
  const group = new THREE.Group();
  const ring = mesh(
    new THREE.TorusGeometry(radius, 0.07, 12, 72),
    standard({ color: '#cdd5da', metalness: 0.85, roughness: 0.28 }),
  );
  ring.rotation.x = Math.PI / 2;
  const handle = mesh(
    new THREE.CylinderGeometry(0.1, 0.12, 9, 16),
    standard({ color: '#b98244', roughness: 0.6 }),
  );
  handle.rotation.z = Math.PI / 2 - 0.5;
  handle.position.set(-radius - 3.9, 2.12, 0);

  const [canvas, g] = createCanvas(128, 128);
  g.strokeStyle = '#fff';
  g.lineWidth = 11;
  g.beginPath();
  g.moveTo(0, 0);
  g.lineTo(128, 128);
  g.moveTo(128, 0);
  g.lineTo(0, 128);
  g.stroke();
  const mask = new THREE.CanvasTexture(canvas);
  mask.wrapS = mask.wrapT = THREE.RepeatWrapping;
  mask.repeat.set(26, 9);
  mask.anisotropy = 8;
  const outline = Array.from({ length: 17 }, (_, i) => {
    const angle = ((i / 16) * Math.PI) / 2;
    return [Math.sin(angle) * radius, -Math.cos(angle) * 1.25];
  });
  const bag = mesh(
    lathe(outline, 64),
    standard({ color: '#2f8f6b', roughness: 0.8, alphaMap: mask, alphaTest: 0.42, side: THREE.DoubleSide }),
  );
  group.add(ring, handle, bag);
  return { group };
}

/**
 * Light bulb with a screw base, about 3.1 high; the bottom of the glass is near y = 0.
 *
 * `update({ glow })`: 0 is off, 1 is bright enough to bloom.
 */
export function createLightBulb() {
  const group = new THREE.Group();
  const glass = physical({
    color: '#fff3c4',
    roughness: 0.05,
    transparent: true,
    opacity: 0.32,
    emissive: '#ffd34d',
    emissiveIntensity: 0,
    depthWrite: false,
  });
  const outline = Array.from({ length: 23 }, (_, i) => {
    const angle = (i / 22) * 2.45;
    return [Math.sin(angle), 1.35 + Math.cos(angle)];
  });
  const bulb = new THREE.Mesh(lathe([...outline, [0.46, 0.32], [0.44, 0.1]], 48), glass);
  bulb.renderOrder = 8;

  const thread = Array.from({ length: 13 }, (_, i) => [i % 2 ? 0.44 : 0.39, -0.6 + i * 0.055]);
  const base = mesh(
    lathe([[0, -0.78], [0.2, -0.76], [0.3, -0.62], ...thread, [0.44, 0.12], [0, 0.12]], 40),
    standard({ color: '#c3c9ce', metalness: 0.85, roughness: 0.3 }),
  );

  const wirePoints = [
    [-0.2, 0.15, 0],
    [-0.3, 1.1, 0],
    [-0.12, 1.5, 0.1],
    [0, 1.2, 0],
    [0.12, 1.5, -0.1],
    [0.3, 1.1, 0],
    [0.2, 0.15, 0],
  ];
  const wireCurve = new THREE.CatmullRomCurve3(wirePoints.map((p) => new THREE.Vector3(...p)));
  const wireMaterial = new THREE.MeshBasicMaterial({ color: '#fff' });
  const wire = new THREE.Mesh(new THREE.TubeGeometry(wireCurve, 50, 0.035, 8), wireMaterial);
  group.add(bulb, base, wire);

  function update({ glow }) {
    glass.emissiveIntensity = glow * 0.9;
    glass.opacity = 0.3 + glow * 0.45;
    wireMaterial.color.setRGB(0.25 + glow * 5, 0.22 + glow * 3.6, 0.15 + glow * 1.2);
  }

  return { group, update };
}

/**
 * Small brass tap with a red lever, for the end of a hose. The origin is where the hose goes in; the tap points
 * down, and the water leaves it `length` below the origin.
 *
 * `update({ open })`: 0 is shut (lever across), 1 is open (lever along the tap).
 *
 * @param {number} hoseRadius outer radius of the hose in units
 * @returns {{ group, length, update }}
 */
export function createTap(hoseRadius = 0.17) {
  const r = hoseRadius;
  const length = r * 3.4;
  const group = new THREE.Group();
  const outline = [
    [r * 0.7, r * 0.5],
    [r * 1.3, r * 0.5],
    [r * 1.3, -r * 0.5],
    [r * 1.05, -r * 0.6],
    [r * 1.45, -r * 1.1],
    [r * 1.45, -r * 2.1],
    [r * 1.0, -r * 2.5],
    [r * 1.0, -length],
    [r * 0.75, -length],
    [r * 0.7, -r * 2.4],
  ];
  const brass = standard({ color: '#d9a441', metalness: 0.75, roughness: 0.3, side: THREE.DoubleSide });
  const body = mesh(lathe(outline, 32), brass);

  const lever = new THREE.Group();
  lever.position.set(0, -r * 1.6, r * 1.45);
  const pin = mesh(new THREE.CylinderGeometry(r * 0.35, r * 0.35, r * 0.7, 16).rotateX(Math.PI / 2), brass);
  const red = physical({ color: '#e5322d', roughness: 0.35, clearcoat: 0.6 });
  const grip = mesh(new THREE.CapsuleGeometry(r * 0.32, r * 2.6, 6, 14).translate(0, r * 1.1, 0), red);
  grip.position.z = r * 0.45;
  lever.add(pin, grip);
  group.add(body, lever);

  function update({ open }) {
    lever.rotation.z = (-Math.PI / 2) * (1 - open);
  }

  return { group, length, update };
}

// ── Filter

/**
 * White fibre pad that stands on edge; its −X side meets the dirty water.
 *
 * `update({ dirt })`: 0 is new, 1 is brown all over.
 *
 * @param {number} width thickness along X, in units
 * @param {number} height
 * @param {number} depth along Z, in units
 */
export function createFilterPad(width = 0.55, height = 2.2, depth = 2.2) {
  const size = 256;
  const next = random(9);

  const [fibreCanvas, fibre] = createCanvas(size, size);
  fibre.fillStyle = '#eef3ee';
  fibre.fillRect(0, 0, size, size);
  fibre.lineWidth = 1;
  for (let i = 0; i < 2600; i++) {
    fibre.strokeStyle = next() < 0.5 ? 'rgba(255,255,255,.7)' : 'rgba(150,170,155,.35)';
    const x = next() * size;
    const y = next() * size;
    const angle = next() * 6.3;
    const length = 8 + next() * 22;
    fibre.beginPath();
    fibre.moveTo(x, y);
    fibre.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length);
    fibre.stroke();
  }

  const [stainCanvas, stain] = createCanvas(size, size);
  for (let i = 0; i < 420; i++) {
    const radius = 4 + next() * 20;
    const spot = stain.createRadialGradient(0, 0, 0, 0, 0, radius);
    spot.addColorStop(0, `rgba(88,58,22,${0.35 + next() * 0.4})`);
    spot.addColorStop(1, 'rgba(88,58,22,0)');
    stain.save();
    stain.translate(next() * size, next() * size);
    stain.fillStyle = spot;
    stain.fillRect(-radius, -radius, radius * 2, radius * 2);
    stain.restore();
  }

  const fibreTexture = new THREE.CanvasTexture(fibreCanvas);
  fibreTexture.colorSpace = THREE.SRGBColorSpace;
  const stainTexture = new THREE.CanvasTexture(stainCanvas);
  stainTexture.colorSpace = THREE.SRGBColorSpace;

  const padMaterial = standard({ map: fibreTexture, bumpMap: fibreTexture, bumpScale: 2, roughness: 1 });
  const pad = mesh(new THREE.BoxGeometry(width, height, depth), padMaterial);
  const stains = new THREE.Mesh(
    new THREE.PlaneGeometry(depth, height),
    standard({
      map: stainTexture,
      transparent: true,
      roughness: 1,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  stains.rotation.y = -Math.PI / 2;
  stains.position.x = -width / 2 - 0.012;
  pad.position.y = stains.position.y = height / 2;
  const group = new THREE.Group();
  group.add(pad, stains);

  const clean = new THREE.Color('#ffffff');
  const dirty = new THREE.Color('#b79a6b');
  function update({ dirt }) {
    stains.material.opacity = clamp(dirt);
    stains.visible = dirt > 0.01;
    padMaterial.color.copy(clean).lerp(dirty, clamp(dirt) * 0.55);
  }

  return { group, update };
}

/**
 * Plastic filter medium: a ring with teeth and a cross inside, on which bacteria grow. Radius 1, length 1.1
 * along Z, origin in its middle.
 * @param {object} [options]
 * @param {boolean} [options.detailed] true for a close-up; false (no teeth, few faces) for a pool of many
 */
export function filterMediaGeometry({ detailed = true } = {}) {
  const shape = new THREE.Shape();
  if (detailed) {
    const teeth = 18;
    for (let i = 0; i <= teeth * 4; i++) {
      const angle = (i / (teeth * 4)) * TURN;
      const radius = i % 4 === 1 || i % 4 === 2 ? 1.17 : 1;
      shape[i ? 'lineTo' : 'moveTo'](Math.cos(angle) * radius, Math.sin(angle) * radius);
    }
  } else {
    shape.absarc(0, 0, 1, 0, TURN);
  }

  // four quarter-circle holes leave the ring and the cross
  const inner = 0.86;
  const halfBar = 0.075;
  const gap = Math.asin(halfBar / inner);
  for (let quarter = 0; quarter < 4; quarter++) {
    const start = (quarter * Math.PI) / 2;
    const corner = start + Math.PI / 4;
    const hole = new THREE.Path();
    hole.moveTo(Math.cos(corner) * halfBar * 1.414, Math.sin(corner) * halfBar * 1.414);
    hole.lineTo(Math.cos(start + gap) * inner, Math.sin(start + gap) * inner);
    hole.absarc(0, 0, inner, start + gap, start + Math.PI / 2 - gap, false);
    hole.closePath();
    shape.holes.push(hole);
  }

  return new THREE.ExtrudeGeometry(shape, {
    depth: 1.1,
    curveSegments: detailed ? 12 : 5,
    bevelEnabled: detailed,
    bevelSize: 0.025,
    bevelThickness: 0.025,
    bevelSegments: 1,
  }).translate(0, 0, -0.55);
}

// ── Very small things, shown big

/**
 * A molecule: a core with `count` satellites, about 1.5 wide. Use it with `moleculeMaterial()`.
 * @param {THREE.ColorRepresentation} coreColor
 * @param {THREE.ColorRepresentation} satelliteColor
 * @param {number} count 3 satellites sit a little lower than the core, like in ammonia
 */
export function moleculeGeometry(coreColor, satelliteColor, count) {
  const y = count === 3 ? -0.18 : 0;
  const parts = [paint(plain(new THREE.SphereGeometry(0.42, 20, 14)), coreColor)];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * TURN;
    const ball = new THREE.SphereGeometry(0.24, 16, 12);
    ball.translate(Math.cos(angle) * 0.5, y, Math.sin(angle) * 0.5);
    parts.push(paint(plain(ball), satelliteColor));
  }
  return mergeGeometries(parts);
}

/** Shiny material that shows the colours of `moleculeGeometry`. */
export const moleculeMaterial = () =>
  physical({
    vertexColors: true,
    roughness: 0.28,
    clearcoat: 0.7,
    emissive: '#ffffff',
    emissiveIntensity: 0.05,
  });

/** A germ: ball with 20 spikes, radius about 0.55, origin in its middle. */
export function germGeometry() {
  const up = new THREE.Vector3(0, 1, 0);
  const parts = [plain(new THREE.SphereGeometry(0.34, 18, 14))];
  for (let i = 0; i < 20; i++) {
    const y = 1 - (i + 0.5) / 10;
    const ringRadius = Math.sqrt(1 - y * y);
    const angle = i * 2.39996;
    const direction = new THREE.Vector3(Math.cos(angle) * ringRadius, y, Math.sin(angle) * ringRadius);
    const spike = new THREE.ConeGeometry(0.06, 0.26, 6).translate(0, 0.42, 0);
    spike.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, direction));
    parts.push(plain(spike));
  }
  return mergeGeometries(parts);
}

/** A bacterium: small rod along Y, 0.4 long, origin in its middle. */
export const bacteriumGeometry = () => new THREE.CapsuleGeometry(0.1, 0.2, 5, 12);

/** A piece of grit, dirt or a stone: uneven lump of radius about 1, origin in its middle. */
export function gritGeometry() {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const position = geometry.attributes.position;
  const next = random(17);
  const point = new THREE.Vector3();
  const factors = new Map(); // faces do not share vertices, so equal corners must get the same factor
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    const corner = point
      .toArray()
      .map((value) => value.toFixed(2))
      .join();
    if (!factors.has(corner)) factors.set(corner, 0.72 + next() * 0.5);
    const factor = factors.get(corner);
    position.setXYZ(i, point.x * factor, point.y * factor * 0.8, point.z * factor);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** Five-pointed star of radius 1, 0.3 thick, facing +Z. */
export function starGeometry() {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * TURN + Math.PI / 2;
    const radius = i % 2 ? 0.45 : 1;
    shape[i ? 'lineTo' : 'moveTo'](Math.cos(angle) * radius, Math.sin(angle) * radius);
  }
  return new THREE.ExtrudeGeometry(shape, {
    depth: 0.3,
    bevelEnabled: true,
    bevelSize: 0.06,
    bevelThickness: 0.06,
    bevelSegments: 1,
  });
}

// ── Surroundings

/**
 * Sturdy wooden table; things stand on it at y = `height`.
 * @param {number} width along X, in units
 * @param {number} depth along Z, in units
 * @param {number} height
 * @param {object} [options]
 * @param {number} [options.inset] how far the legs stand in from the edge of the top
 */
export function createTable(width, depth, height, { inset = 0.25 } = {}) {
  const top = 0.26;
  const leg = 0.36;
  const rail = 0.34; // height of the boards under the top
  const group = new THREE.Group();
  const board = mesh(
    new THREE.BoxGeometry(width, top, depth),
    physical({ map: createWoodTexture(), roughness: 0.55, clearcoat: 0.25, clearcoatRoughness: 0.4 }),
  );
  board.position.y = height - top / 2;

  const x = width / 2 - inset - leg / 2;
  const z = depth / 2 - inset - leg / 2;
  const legHeight = height - top;
  const railY = legHeight - rail / 2;
  const parts = [];
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) parts.push([leg, legHeight, leg, side * x, legHeight / 2, end * z]);
    parts.push([leg * 0.4, rail, 2 * z - leg, side * x, railY, 0]);
    parts.push([2 * x - leg, rail, leg * 0.4, 0, railY, side * z]);
  }
  group.add(board, mesh(boxes(parts), standard({ color: '#9a6231', roughness: 0.65 })));
  return { group };
}

/** Five planks with a fine grain along X. */
function createWoodTexture() {
  const size = 512;
  const [canvas, g] = createCanvas(size, size);
  const next = random(31);
  const planks = 5;
  for (let i = 0; i < planks; i++) {
    const top = (i / planks) * size;
    const height = size / planks;
    g.fillStyle = `hsl(${28 + next() * 4}, ${46 + next() * 8}%, ${47 + next() * 7}%)`;
    g.fillRect(0, top, size, height);
    for (let j = 0; j < 46; j++) {
      const y = top + next() * height;
      const bow = (next() - 0.5) * 14;
      g.strokeStyle = `rgba(${next() < 0.6 ? '92,52,18' : '255,214,150'},${0.06 + next() * 0.16})`;
      g.lineWidth = 0.6 + next() * 1.8;
      g.beginPath();
      g.moveTo(0, y);
      g.quadraticCurveTo(size / 2, y + bow, size, y);
      g.stroke();
    }
    g.fillStyle = 'rgba(60,32,10,.75)';
    g.fillRect(0, top, size, 2.5);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/**
 * Bad smell: ribbons that wind upwards and fade at both ends, about 3.6 high.
 *
 * `update({ t, amount })`: `t` is the second, `amount` 0…1 fades it in, 0 hides it.
 *
 * @param {number} count number of ribbons
 * @param {THREE.ColorRepresentation} color
 */
export function createSmell(count = 5, color = '#8fae2b') {
  const group = new THREE.Group();
  const shared = { time: { value: 0 }, amount: { value: 0 }, color: { value: new THREE.Color(color) } };
  for (let i = 0; i < count; i++) {
    const material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { ...shared, phase: { value: i * 1.7 } },
      vertexShader: `
        uniform float time, phase;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vec3 q = position;
          q.x *= .5 + .8 * sin(uv.y * 3.1416);
          q.x += sin(uv.y * 7. - time * 3.2 + phase) * .32 * (.3 + uv.y);
          q.z += cos(uv.y * 5. - time * 2.3 + phase) * .2;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.);
        }`,
      fragmentShader: `
        uniform float time, amount, phase;
        uniform vec3 color;
        varying vec2 vUv;
        void main() {
          float a = smoothstep(0., .3, vUv.y) * smoothstep(1., .45, vUv.y);
          a *= smoothstep(0., .4, vUv.x) * smoothstep(1., .6, vUv.x);
          a *= .6 + .4 * sin(vUv.y * 14. - time * 6. + phase);
          gl_FragColor = vec4(color, a * .8 * amount);
        }`,
    });
    const ribbon = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 3.6, 4, 36).translate(0, 1.8, 0), material);
    const angle = (i / count) * TURN + 0.5;
    ribbon.position.set(Math.cos(angle) * 1.05, 0, Math.sin(angle) * 0.8);
    ribbon.scale.setScalar(0.8 + (i % 3) * 0.2);
    ribbon.renderOrder = 9;
    group.add(ribbon);
  }

  function update({ t, amount }) {
    shared.time.value = t;
    shared.amount.value = amount;
    group.visible = amount > 0.01;
  }

  return { group, update };
}

/**
 * Pond on flat land: dark water with a sandy bank, stones and grass. No grass grows in the quarter towards +X
 * and +Z, so the camera can look in from there.
 *
 * `update({ t })`: `t` is the second, for the waves.
 *
 * @param {number} radius radius of the water in units; the bank adds about 1.5
 */
export function createPond(radius = 8) {
  const group = new THREE.Group();
  const next = random(21);

  const water = new THREE.Mesh(
    new THREE.RingGeometry(0.01, radius, 80, 40).rotateX(-Math.PI / 2),
    physical({ color: '#2d7f8c', roughness: 0.3, clearcoat: 0.6, clearcoatRoughness: 0.28 }),
  );
  const waves = ripple(water.material, 0.05, 1.15);
  water.position.y = 0.3;
  water.receiveShadow = true;
  group.add(createSandBank(radius), water);

  const stones = new InstancePool(group, gritGeometry(), standard({ color: '#8d9592', roughness: 0.9 }), 40, {
    shadow: true,
    colored: true,
  });
  stones.begin();
  for (let i = 0; i < 30; i++) {
    const angle = next() * 6.28;
    const distance = radius + 0.4 + next() * 1.2;
    const size = 0.25 + next() * 0.65;
    const color = ['#8d9592', '#a7a89c', '#74807d'][i % 3];
    stones.add(
      Math.cos(angle) * distance,
      0.2,
      Math.sin(angle) * distance,
      size,
      next() * 3,
      next() * 3,
      0,
      color,
    );
  }
  stones.end();

  const blade = new THREE.ConeGeometry(0.07, 1, 5).translate(0, 0.5, 0);
  const grass = new InstancePool(group, blade, standard({ color: '#fff', roughness: 0.8 }), 320, {
    shadow: true,
    colored: true,
  });
  grass.begin();
  for (let i = 0; i < 26; i++) {
    const angle = 1.9 + next() * 4.3;
    const distance = radius + 0.2 + next() * 1.1;
    for (let j = 0; j < 9; j++) {
      const x = Math.cos(angle) * distance + (next() - 0.5) * 0.7;
      const z = Math.sin(angle) * distance + (next() - 0.5) * 0.7;
      const leanX = (next() - 0.5) * 0.5;
      const leanZ = (next() - 0.5) * 0.5;
      const color = ['#4f8a3a', '#6aa347', '#3f7436'][j % 3];
      grass.add(x, 0.15, z, 1, leanX, 0, leanZ, color, 1.3 + next() * 1.9, 1);
    }
  }
  grass.end();

  function update({ t }) {
    waves.time.value = t;
  }

  return { group, update };
}

/** A flat ring of sand with an uneven outline. */
function createSandBank(radius) {
  const geometry = new THREE.TorusGeometry(radius + 0.55, 1, 14, 90).scale(1, 1, 0.5).rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const angle = Math.atan2(z, x);
    const out = 1 + 0.05 * Math.sin(angle * 5) + 0.035 * Math.sin(angle * 11 + 1);
    position.setXYZ(i, x * out, position.getY(i) * (0.75 + 0.25 * Math.sin(angle * 7)), z * out);
  }
  geometry.computeVertexNormals();
  return mesh(geometry, standard({ color: '#cdb283', roughness: 1 }));
}
