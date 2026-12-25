// Many small things: drops, bubbles, dirt, confetti. One InstancedMesh draws all things of a kind.
//
// Nothing here moves from frame to frame. A pool is emptied and refilled for every sub-frame, and where a
// particle is follows from the second and a seed alone:
//
//   drops.begin();
//   splash(drops, t, { start: 2, x: 0, y: 1, z: 0 });
//   drops.add(x, y, z, size);
//   drops.end();
import * as THREE from 'three';
import { clamp, random } from './ease.js';

const matrix = new THREE.Matrix4();
const position = new THREE.Vector3();
const rotation = new THREE.Quaternion();
const euler = new THREE.Euler();
const scale = new THREE.Vector3();
const tint = new THREE.Color();

/** Up to `capacity` copies of one geometry. */
export class InstancePool {
  /**
   * @param {THREE.Object3D} parent the pool adds its mesh to it
   * @param {THREE.BufferGeometry} geometry
   * @param {THREE.Material} material
   * @param {number} capacity copies beyond this number are not drawn
   * @param {object} [options]
   * @param {boolean} [options.shadow] the copies cast and receive shadows
   * @param {boolean} [options.colored] `add` takes a colour for each copy; it multiplies the material colour
   * @param {number} [options.renderOrder] see the top of water.js; 8 for bubbles in water
   */
  constructor(
    parent,
    geometry,
    material,
    capacity,
    { shadow = false, colored = false, renderOrder = 0 } = {},
  ) {
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = shadow;
    this.mesh.renderOrder = renderOrder;
    if (colored) {
      const white = new Float32Array(capacity * 3).fill(1);
      this.mesh.instanceColor = new THREE.InstancedBufferAttribute(white, 3);
    }
    this.capacity = capacity;
    this.colored = colored;
    this.count = 0;
    parent.add(this.mesh);
  }

  /** Empty the pool. Call it first in every update. */
  begin() {
    this.count = 0;
  }

  /**
   * Add one copy at `x`, `y`, `z`. `size`, `sizeY` and `sizeZ` scale the geometry along its axes, `rx`, `ry` and
   * `rz` turn it (radians). Copies of size 0 are skipped.
   */
  add(x, y, z, size = 1, rx = 0, ry = 0, rz = 0, color = null, sizeY = size, sizeZ = size) {
    if (this.count >= this.capacity || size <= 0.0005) return;
    position.set(x, y, z);
    rotation.setFromEuler(euler.set(rx, ry, rz));
    scale.set(size, sizeY, sizeZ);
    this.mesh.setMatrixAt(this.count, matrix.compose(position, rotation, scale));
    if (this.colored) this.mesh.setColorAt(this.count, tint.set(color ?? '#ffffff'));
    this.count++;
  }

  /** Hand the copies to the graphics card. Call it last in every update. */
  end() {
    this.mesh.count = this.count;
    this.mesh.visible = this.count > 0;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.colored) this.mesh.instanceColor.needsUpdate = true;
  }
}

/**
 * Drops thrown up by something that falls into water. Use a pool of small spheres of radius 1.
 * @param {InstancePool} pool
 * @param {number} t second
 * @param {object} options
 * @param {number} options.start second of the impact
 * @param {number} options.x, options.y, options.z middle of the splash, on the water surface
 * @param {number} [options.radius] radius of the water surface: drops that fly farther go down to the ground
 *   (y = 0), all others end on the water
 * @param {number} [options.height] how high the fastest drop flies, in units
 * @param {number} [options.spread] how fast the fastest drop flies outwards, in units per second
 * @param {number} [options.size] radius of the biggest drop
 * @param {number} [options.count]
 * @param {number} [options.seed]
 */
export function splash(
  pool,
  t,
  { start, x, y, z, radius = Infinity, height = 2.5, spread = 3.7, size = 0.13, count = 150, seed = 1 },
) {
  if (t < start) return;
  const fall = 14; // half of the gravity in units/s²; real gravity (49) looks hasty at this size
  const fastest = Math.sqrt(4 * fall * height);
  const next = random(seed);
  for (let i = 0; i < count; i++) {
    // take the same number of random values for every drop, also for those that are not drawn
    const angle = next() * Math.PI * 2;
    const up = fastest * (0.2 + 0.8 * next());
    const out = spread * (0.15 + 0.85 * next());
    const dropSize = size * (0.2 + 0.8 * next() * next());
    const age = t - start - next() * 0.06;
    if (age < 0) continue;
    const distance = spread * 0.15 + out * age;
    const dropY = y + up * age - fall * age * age;
    if (dropY < (distance < radius ? y - 0.1 : 0.06)) continue;
    const stretched = dropSize * 1.35;
    pool.add(
      x + Math.cos(angle) * distance,
      dropY,
      z + Math.sin(angle) * distance,
      dropSize,
      0,
      0,
      0,
      null,
      stretched,
    );
  }
}

/**
 * Bubbles that rise for ever inside a box, each with its own speed. Use a pool of spheres of radius 1 with
 * `bubbleMaterial()` and `renderOrder: 8`.
 * @param {InstancePool} pool
 * @param {number} t second
 * @param {object} options
 * @param {[number, number, number]} options.min corner of the box; bubbles start at its height
 * @param {[number, number, number]} options.max opposite corner; bubbles end at its height, the water surface
 * @param {number} [options.speed] mean speed in units per second
 * @param {number} [options.size] radius of the biggest bubble
 * @param {number} [options.count]
 * @param {number} [options.seed]
 */
export function risingBubbles(pool, t, { min, max, speed = 1.8, size = 0.08, count = 60, seed = 1 }) {
  const next = random(seed);
  const height = max[1] - min[1];
  if (height <= 0) return;
  for (let i = 0; i < count; i++) {
    const x = min[0] + (max[0] - min[0]) * next();
    const z = min[2] + (max[2] - min[2]) * next();
    const way = ((t * speed * (0.7 + 0.6 * next())) / height + next()) % 1;
    const grown = size * (0.35 + 0.65 * next()) * clamp(way * 8);
    pool.add(clamp(x + 0.08 * Math.sin(t * 6 + i), min[0], max[0]), min[1] + way * height, z, grown);
  }
}

const CONFETTI_COLORS = ['#ff4d4d', '#ffd21f', '#28c76f', '#2ea8ff', '#ff8a1f', '#ffffff'];

/**
 * Paper confetti that rains through a box. Use a `colored` pool of small flat boxes, for example
 * `new THREE.BoxGeometry(0.34, 0.02, 0.2)`.
 * @param {InstancePool} pool
 * @param {number} t second
 * @param {object} options
 * @param {number} options.start second in which the first pieces appear
 * @param {[number, number, number]} options.min corner of the box; pieces vanish at its height
 * @param {[number, number, number]} options.max opposite corner; pieces appear at its height
 * @param {number} [options.duration] for how many seconds new pieces appear
 * @param {number} [options.speed] mean falling speed in units per second
 * @param {number} [options.size] scale of the pieces
 * @param {number} [options.count]
 * @param {number} [options.seed]
 */
export function confetti(
  pool,
  t,
  { start, min, max, duration = 2.6, speed = 5.9, size = 1, count = 200, seed = 1 },
) {
  if (t < start) return;
  const next = random(seed);
  for (let i = 0; i < count; i++) {
    const age = t - start - next() * duration;
    const x = min[0] + (max[0] - min[0]) * next();
    const z = min[2] + (max[2] - min[2]) * next();
    const y = max[1] - age * speed * (0.78 + 0.44 * next());
    const tumble = age * (3 + next() * 4);
    if (age < 0 || y < min[1]) continue;
    const color = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
    const sway = 0.5 * Math.sin(age * 2.6 + i);
    pool.add(x + sway, y, z, size, tumble + i, age * 2 + i, age * 3, color);
  }
}

const segmentStart = new THREE.Vector3();
const segmentEnd = new THREE.Vector3();
const readPoint = (point, target) => (point.isVector3 ? target.copy(point) : target.fromArray(point));

/**
 * The point at `k` (0…1 of the whole length) of the straight lines that join `points`. For drops or dirt that
 * travel through a pipe with sharp bends; for a `createTube` use its `curve.getPointAt(k)`.
 * @param {(THREE.Vector3 | [number, number, number])[]} points
 * @param {number} k
 * @param {THREE.Vector3} [target] receives the result
 */
export function pointOnPath(points, k, target = new THREE.Vector3()) {
  const length = (i) => readPoint(points[i], segmentStart).distanceTo(readPoint(points[i + 1], segmentEnd));
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) total += length(i);

  let left = clamp(k) * total;
  for (let i = 0; i < points.length - 1; i++) {
    const segment = length(i);
    if (left <= segment || i === points.length - 2) {
      return target.lerpVectors(segmentStart, segmentEnd, segment > 0 ? clamp(left / segment) : 0);
    }
    left -= segment;
  }
  return readPoint(points[0], target);
}

/**
 * Soft clouds of dirt, dust or smoke, for an `InstancePool` of `new THREE.PlaneGeometry(2, 2)`. Every puff turns
 * to the camera by itself. Its three sizes mean: radius, radius, and opacity 0…1:
 *
 *   puffs.add(x, y, z, radius, 0, 0, 0, null, radius, opacity);
 *
 * Keep a puff its radius away from glass, because nothing cuts it off there.
 * @param {THREE.ColorRepresentation} color
 */
export const puffMaterial = (color) =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { color: { value: new THREE.Color(color) } },
    vertexShader: `
      varying vec2 vPoint;
      varying float vOpacity, vSeed;
      void main() {
        vec4 middle = instanceMatrix * vec4(0., 0., 0., 1.);
        vPoint = position.xy;
        vOpacity = length(instanceMatrix[2].xyz);
        vSeed = float(gl_InstanceID) * 1.7;
        vec4 viewPosition = modelViewMatrix * middle;
        viewPosition.xy += position.xy * length(instanceMatrix[0].xyz);
        gl_Position = projectionMatrix * viewPosition;
      }`,
    fragmentShader: `
      varying vec2 vPoint;
      varying float vOpacity, vSeed;
      uniform vec3 color;
      void main() {
        // waves that cross each other give the round spot an uneven edge
        vec2 p = vPoint * 3.;
        float waves = sin(p.x + vSeed) * sin(p.y * 1.3 - vSeed) + .5 * sin(p.x * 2.3 - p.y * 1.9 + vSeed * 2.);
        float a = smoothstep(1., .1, length(vPoint) + .16 * waves) * smoothstep(1., .85, length(vPoint));
        gl_FragColor = vec4(color * (1. + .18 * waves), a * vOpacity);
      }`,
  });
