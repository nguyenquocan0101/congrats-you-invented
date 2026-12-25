// Building blocks for animals made fully in code: no model files, no external textures.
//
// The method, in the order you use it (lib/crab.js is the worked example):
//   1. MeshBuilder lofts every body part from a table of cross-sections into ONE mesh. A paint function colours
//      each vertex with the brush.
//   2. Every vertex belongs to exactly one bone, so each part moves as a rigid piece. jointBall and jointSocket
//      shape the two ends of a part so that a joint stays closed at any angle.
//   3. createCreatureMesh makes the skinned mesh. A pose function computes each bone matrix directly from its
//      input numbers and writes it with writeBone. There is no Bone tree and nothing is remembered between
//      frames, so the same numbers always give the same picture.
//   4. createSkinMaterial adds mottling, bumps, a wet coat and glossy eyes on top of the vertex colours.
//
// Units: 1 = 100 mm, Y up. Angles are radians unless a name or comment says degrees.
import * as THREE from 'three';
import { clamp, lerp, random } from './ease.js';

export const TAU = Math.PI * 2;
/** Multiply degrees by this to get radians. */
export const DEG = Math.PI / 180;

/** 0 below `from`, 1 above `to`, smooth in between. */
export const smoothstep = (from, to, x) => {
  x = clamp((x - from) / (to - from));
  return x * x * (3 - 2 * x);
};

/** Bell curve: 1 at x = 0, about 0.37 at ±1, almost 0 beyond ±2. Use bell((x - centre) / width). */
export const bell = (x) => Math.exp(-x * x);

/**
 * A curve through the points (xs[i], ys[i]) that is smooth but never overshoots them (monotone cubic), so a
 * body part has no bulge that is not in its table. xs must increase.
 * @returns {(x: number) => number}
 */
export function monotoneCurve(xs, ys) {
  const n = xs.length;
  const slopes = [];
  const tangents = [];
  for (let i = 0; i < n - 1; i++) slopes[i] = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
      continue;
    }
    const before = xs[i] - xs[i - 1];
    const after = xs[i + 1] - xs[i];
    const w1 = 2 * after + before;
    const w2 = after + 2 * before;
    tangents[i] = (w1 + w2) / (w1 / slopes[i - 1] + w2 / slopes[i]);
  }
  return (x) => {
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = clamp((x - xs[i]) / h);
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      ys[i] * (2 * t3 - 3 * t2 + 1) +
      tangents[i] * h * (t3 - 2 * t2 + t) +
      ys[i + 1] * (3 * t2 - 2 * t3) +
      tangents[i + 1] * h * (t3 - t2)
    );
  };
}

// ───────────────────────── Vertex painting

/** '#rrggbb' → [r, g, b] in linear light, the form the brush wants. */
export const linearColor = (hex) => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

/**
 * The colour and surface of the vertex being painted. A paint function calls these in turn, like layers of
 * paint; the builder stores the result with the vertex.
 */
export const brush = {
  color: [0, 0, 0],
  surface: [0, 0, 0, 0],

  /** Start over with one colour. */
  fill(color) {
    this.color[0] = color[0];
    this.color[1] = color[1];
    this.color[2] = color[2];
  },

  /** Cover what is there with another colour, `amount` 0–1. */
  mix(color, amount) {
    const k = clamp(amount);
    const c = this.color;
    c[0] += (color[0] - c[0]) * k;
    c[1] += (color[1] - c[1]) * k;
    c[2] += (color[2] - c[2]) * k;
  },

  /** Darken (factor < 1) or lighten (factor > 1). */
  shade(factor) {
    this.color[0] *= factor;
    this.color[1] *= factor;
    this.color[2] *= factor;
  },

  /** What the skin material does here, each 0–1: mottled pattern, wet gloss, black glossy eye, bumps. */
  finish(mottle, gloss, eye, bump) {
    this.surface[0] = mottle;
    this.surface[1] = gloss;
    this.surface[2] = eye;
    this.surface[3] = bump;
  },
};

// ───────────────────────── Small vector helpers on plain [x, y, z] arrays

/** Scales [x, y, z] to length 1, in place. */
export const normalize = (v) => {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  v[0] /= length;
  v[1] /= length;
  v[2] /= length;
};

/** out = (a1 - a0) × (b1 - b0): the normal of a surface, from two pairs of points on it. */
export const crossOfDifferences = (out, a1, a0, b1, b0) => {
  const ax = a1[0] - a0[0];
  const ay = a1[1] - a0[1];
  const az = a1[2] - a0[2];
  const bx = b1[0] - b0[0];
  const by = b1[1] - b0[1];
  const bz = b1[2] - b0[2];
  out[0] = ay * bz - az * by;
  out[1] = az * bx - ax * bz;
  out[2] = ax * by - ay * bx;
};

/** Multiplies [x, y, z] by a Matrix4 in place; w = 1 for a point, 0 for a direction. */
function applyMatrix(matrix, v, w) {
  const e = matrix.elements;
  const [x, y, z] = v;
  v[0] = e[0] * x + e[4] * y + e[8] * z + e[12] * w;
  v[1] = e[1] * x + e[5] * y + e[9] * z + e[13] * w;
  v[2] = e[2] * x + e[6] * y + e[10] * z + e[14] * w;
}

/**
 * Matrix that puts a tube somewhere on its bone: the tube starts at `origin`, runs along `direction`, and its
 * top faces `up` as far as possible. All three are [x, y, z].
 */
export function placementAt(origin, direction, up = [0, 1, 0]) {
  const x = new THREE.Vector3(...direction).normalize();
  const y = new THREE.Vector3(...up);
  y.addScaledVector(x, -x.dot(y)).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(...origin);
}

// ───────────────────────── Cross-section tables

/**
 * Adds notes to one station (one row of a cross-section table; the columns are explained at MeshBuilder.tube).
 * @param {number[]} row
 * @param {{ zone?: number, fineOnly?: boolean }} notes
 *   zone: passed on to the paint function; 0 = ball inside a joint, 1 = visible part, 2 = inside of a socket.
 *   fineOnly: leave this row out of low-detail meshes.
 */
export const station = (row, { zone = 1, fineOnly = false } = {}) => Object.assign(row, { zone, fineOnly });

/**
 * Stations for the start of a rigid part: half a ball centred exactly on the joint (x = 0). It sits inside
 * the flared socket of the part before it, so the joint stays closed whichever way it turns.
 * Sizes are distances from the axis, in units.
 */
export const jointBall = (radius, top, bottom, front, back = front) => [
  station([-radius, 0, 0, 0, 0, 2], { zone: 0 }),
  station([-radius * 0.82, top * 0.57, -bottom * 0.57, front * 0.57, -back * 0.57, 2], {
    zone: 0,
    fineOnly: true,
  }),
  station([-radius * 0.45, top * 0.893, -bottom * 0.893, front * 0.893, -back * 0.893, 2], { zone: 0 }),
];

/**
 * Stations for the end of a rigid part: the edge flares a little past the joint at x = length, turns inwards
 * and closes as a dark cavity that holds the ball of the next part.
 * @param {object} [options] lip: how far the edge passes the joint; wall: thickness of the edge;
 *   leanBottom, leanFront: cut the opening at a slant, which leaves room for the next part to fold that way.
 */
export function jointSocket(
  length,
  top,
  bottom,
  front,
  back,
  power = 2,
  { lip = 0.01, wall = 0.01, leanBottom = 0, leanFront = 0 } = {},
) {
  const row = (x, inset, scale, lean = 1) => [
    x,
    (top - inset) * scale,
    -(bottom - inset) * scale,
    (front - inset) * scale,
    -(back - inset) * scale,
    power,
    leanBottom * lean,
    leanFront * lean,
  ];
  const depth = Math.min(top, front);
  return [
    station(row(length + lip - 0.012, 0, 1)),
    station(row(length + lip, wall * 0.25, 1), { zone: 1.1, fineOnly: true }),
    station(row(length + lip - 0.001, wall, 1), { zone: 1.7 }),
    station(row(length - depth * 0.35, wall, 0.8, 0.85), { zone: 2, fineOnly: true }),
    station([length - depth * 0.62, 0, 0, 0, 0, 2, leanBottom, leanFront * 0.5], { zone: 2 }),
  ];
}

// ───────────────────────── Mesh builder

/** Turns a station table into one curve per column, over the distance along the tube. */
function profileOf(knots, rows) {
  const column = (index, fallback) =>
    monotoneCurve(
      knots,
      rows.map((row) => row[index] ?? fallback),
    );
  return {
    x: column(0),
    top: column(1),
    bottom: column(2),
    front: column(3),
    back: column(4),
    power: column(5, 2),
    leanBottom: column(6, 0),
    leanFront: column(7, 0),
  };
}

/**
 * Collects all parts of an animal into one mesh. Each vertex has two shapes, the normal one and a swollen one,
 * which become a morph target, so a single number makes the animal fat.
 */
export class MeshBuilder {
  /**
   * @param {number} detail 0.25–1, scales the number of vertices around and along every part.
   * @param {(bone: number) => number} mirrorBone the right-side bone that matches a left-side bone.
   */
  constructor(detail, mirrorBone) {
    this.detail = detail;
    /** True for close-up meshes: build small features only then. */
    this.fine = detail > 0.7;
    this.mirrorBone = mirrorBone;
    this.vertexCount = 0;
    this.positions = [];
    this.normals = [];
    this.colors = [];
    this.surfaces = [];
    this.bones = [];
    this.positionDeltas = [];
    this.normalDeltas = [];
    this.indices = [];
  }

  /** Number of vertices for a ring: `count` at detail 1, always even, never below `min`. */
  ring(count, min = 6) {
    return Math.max(min, Math.round((count * this.detail) / 2) * 2);
  }

  /** Adds a vertex, painted with the current brush, and returns its index. Arguments are [x, y, z] arrays. */
  addVertex(bone, position, normal, swollenPosition, swollenNormal) {
    this.positions.push(position[0], position[1], position[2]);
    this.normals.push(normal[0], normal[1], normal[2]);
    this.colors.push(...brush.color);
    this.surfaces.push(...brush.surface);
    this.bones.push(bone);
    for (let i = 0; i < 3; i++) this.positionDeltas.push(swollenPosition[i] - position[i]);
    for (let i = 0; i < 3; i++) this.normalDeltas.push(swollenNormal[i] - normal[i]);
    return this.vertexCount++;
  }

  addTriangle(a, b, c) {
    this.indices.push(a, b, c);
  }

  /** Remembers this place in the mesh, for mirrorSince. */
  mark() {
    return { vertex: this.vertexCount, index: this.indices.length };
  }

  /** Copies everything built since `mark` to the other side of the animal (x → -x). */
  mirrorSince(mark) {
    const firstCopy = this.vertexCount;
    const lastIndex = this.indices.length;
    for (let v = mark.vertex; v < firstCopy; v++) {
      const a = v * 3;
      for (const list of [this.positions, this.normals, this.positionDeltas, this.normalDeltas]) {
        list.push(-list[a], list[a + 1], list[a + 2]);
      }
      this.colors.push(...this.colors.slice(a, a + 3));
      this.surfaces.push(...this.surfaces.slice(v * 4, v * 4 + 4));
      this.bones.push(this.mirrorBone(this.bones[v]));
      this.vertexCount++;
    }
    const shift = firstCopy - mark.vertex;
    for (let i = mark.index; i < lastIndex; i += 3) {
      // two corners swapped, because mirroring turns a triangle inside out
      this.addTriangle(this.indices[i] + shift, this.indices[i + 2] + shift, this.indices[i + 1] + shift);
    }
  }

  /**
   * Lofts a smooth tube through a table of cross-sections. The tube runs along +x of its bone, its top faces +y
   * and its front +z. Give the first and last station zero size to close the tube with a round tip.
   *
   * One station is a row of numbers, in units:
   *   [x, top, bottom, front, back, power, leanBottom, leanFront]
   *   x                       position along the tube
   *   top, bottom             height of the upper and lower edge (y); bottom is usually negative
   *   front, back             reach towards +z and -z; back is usually negative
   *   power                   2 = ellipse, higher = squarer (superellipse exponent)
   *   leanBottom, leanFront   pull the lower or front edge back along x, for a slanted cut (default 0)
   *
   * @param {object} part
   * @param {number[][]} part.stations
   * @param {(row: number[]) => number[]} [part.swell] the same station on the swollen animal
   * @param {number} part.sides vertices around the tube, usually builder.ring(n)
   * @param {number} [part.spacing] distance between rings at detail 1
   * @param {number} part.bone
   * @param {THREE.Matrix4} [part.placement] where the tube sits on its bone, see placementAt
   * @param {(x, up, front, zone, position) => void} part.paint sets the brush for one vertex. up = 1 on top,
   *   -1 below; front = 1 at the front, -1 behind; both are 0 at a closed tip. zone as in `station`.
   * @param {(point, x, up, front) => void} [part.sculpt] moves the point [x, y, z] further, in place
   * @param {boolean} [part.openStart] leave the first ring open, for a part that starts inside another one
   */
  tube({ stations, swell, sides, spacing = 0.05, bone, placement, paint, sculpt, openStart = false }) {
    const rows = stations.filter((row) => this.fine || !row.fineOnly);
    const swollenRows = swell ? rows.map((row) => swell(row.slice())) : rows;
    const knots = distancesAlong(rows);
    const length = knots[knots.length - 1];
    const normalShape = surfaceOf(profileOf(knots, rows), length, sculpt);
    const swollenShape = surfaceOf(profileOf(knots, swollenRows), length, sculpt);
    const rings = ringsBetween(knots, spacing / this.detail);
    const xAt = monotoneCurve(
      knots,
      rows.map((row) => row[0]),
    );

    const position = [0, 0, 0];
    const normal = [0, 0, 0];
    const swollenPosition = [0, 0, 0];
    const swollenNormal = [0, 0, 0];
    let previous = null;
    rings.forEach(({ distance, row, fraction }, i) => {
      const isTip = (i === 0 && !openStart) || i === rings.length - 1;
      const zone = lerp(rows[row - 1].zone ?? 1, rows[row].zone ?? 1, fraction);
      const current = [];
      for (let j = 0; j < (isTip ? 1 : sides); j++) {
        const angle = (j / sides) * TAU;
        normalShape(distance, angle, position, normal);
        swollenShape(distance, angle, swollenPosition, swollenNormal);
        if (isTip) {
          for (const n of [normal, swollenNormal]) {
            n[0] = i ? 1 : -1;
            n[1] = n[2] = 0;
          }
        }
        paint(xAt(distance), isTip ? 0 : Math.sin(angle), isTip ? 0 : Math.cos(angle), zone, position);
        if (placement) {
          applyMatrix(placement, position, 1);
          applyMatrix(placement, normal, 0);
          applyMatrix(placement, swollenPosition, 1);
          applyMatrix(placement, swollenNormal, 0);
        }
        current.push(this.addVertex(bone, position, normal, swollenPosition, swollenNormal));
      }
      if (previous) this.#joinRings(previous, current, sides);
      previous = current;
    });
  }

  /** Fills the gap between two rings of vertex indices; a ring of one vertex is a closed tip. */
  #joinRings(from, to, sides) {
    for (let j = 0; j < sides; j++) {
      const next = (j + 1) % sides;
      if (from.length === 1) {
        this.addTriangle(from[0], to[j], to[to.length === 1 ? 0 : next]);
      } else if (to.length === 1) {
        this.addTriangle(from[j], to[0], from[next]);
      } else {
        this.addTriangle(from[j], to[j], from[next]);
        this.addTriangle(from[next], to[j], to[next]);
      }
    }
  }

  /** The finished geometry, with one bone per vertex and the swollen shape as morph target 0. */
  toGeometry() {
    const n = this.vertexCount;
    const boneIndices = new Uint8Array(n * 4);
    const boneWeights = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) {
      boneIndices[i * 4] = this.bones[i];
      boneWeights[i * 4] = 255;
    }
    const finish = Uint8Array.from(this.surfaces, (value) => Math.round(clamp(value) * 255));

    const floats = (values) => new THREE.Float32BufferAttribute(values, 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', floats(this.positions));
    geometry.setAttribute('normal', floats(this.normals));
    geometry.setAttribute('color', floats(this.colors));
    geometry.setAttribute('skinIndex', new THREE.BufferAttribute(boneIndices, 4));
    geometry.setAttribute('skinWeight', new THREE.BufferAttribute(boneWeights, 4, true));
    geometry.setAttribute('finish', new THREE.BufferAttribute(finish, 4, true));
    geometry.morphTargetsRelative = true;
    geometry.morphAttributes.position = [floats(this.positionDeltas)];
    geometry.morphAttributes.normal = [floats(this.normalDeltas)];
    const IndexAttribute = n > 65535 ? THREE.Uint32BufferAttribute : THREE.Uint16BufferAttribute;
    geometry.setIndex(new IndexAttribute(this.indices, 1));
    return geometry;
  }
}

/** Distance of every station from the first one, measured along the surface, so steep parts get more rings. */
function distancesAlong(rows) {
  const distances = [0];
  for (let i = 1; i < rows.length; i++) {
    const [a, b] = [rows[i - 1], rows[i]];
    const step = Math.hypot(b[0] - a[0], (b[1] - a[1]) * 0.7, (b[2] - a[2]) * 0.7, (b[3] - a[3]) * 0.7);
    distances.push(distances[i - 1] + Math.max(1e-4, step));
  }
  return distances;
}

/** Places rings on every station and evenly between them. `row` is the station at the end of the stretch. */
function ringsBetween(knots, spacing) {
  const rings = [{ distance: 0, row: 1, fraction: 0 }];
  for (let row = 1; row < knots.length; row++) {
    const stretch = knots[row] - knots[row - 1];
    const count = Math.max(1, Math.round(stretch / spacing));
    for (let j = 1; j <= count; j++) {
      rings.push({ distance: knots[row - 1] + (stretch * j) / count, row, fraction: j / count });
    }
  }
  return rings;
}

/** Function (distance, angle, position, normal) that evaluates the tube surface into the two given arrays. */
function surfaceOf(profile, length, sculpt) {
  const pointAt = (distance, angle, out) => {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const power = profile.power(distance);
    const reach = Math.pow(Math.pow(Math.abs(cos), power) + Math.pow(Math.abs(sin), power), -1 / power);
    const top = profile.top(distance);
    const bottom = profile.bottom(distance);
    const front = profile.front(distance);
    const back = profile.back(distance);
    const x = profile.x(distance);
    out[0] =
      x - profile.leanBottom(distance) * (1 - sin) * 0.5 - profile.leanFront(distance) * (1 + cos) * 0.5;
    out[1] = (top + bottom) * 0.5 + (top - bottom) * 0.5 * sin * reach;
    out[2] = (front + back) * 0.5 + (front - back) * 0.5 * cos * reach;
    if (sculpt) sculpt(out, x, sin, cos);
  };

  // The normal comes from four points close by, so it also follows whatever `sculpt` does.
  const alongStep = length * 1.2e-3;
  const aroundStep = 0.02;
  const [ahead, behind, left, right] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  return (distance, angle, position, normal) => {
    pointAt(distance, angle, position);
    const inside = clamp(distance, alongStep, length - alongStep);
    pointAt(inside + alongStep, angle, ahead);
    pointAt(inside - alongStep, angle, behind);
    pointAt(inside, angle + aroundStep, left);
    pointAt(inside, angle - aroundStep, right);
    crossOfDifferences(normal, ahead, behind, left, right);
    normalize(normal);
  };
}

// ───────────────────────── Bones: matrices go straight into the bone texture

/** The most bones a creature can have: a bone takes 4 texels of the 16 × 16 bone texture. */
export const MAX_BONES = 64;

/** A skeleton without Bone objects. The pose code fills `boneMatrices` itself and then sets needsUpdate. */
class MatrixSkeleton extends THREE.Skeleton {
  constructor() {
    super([], []);
    this.boneMatrices = new Float32Array(MAX_BONES * 16);
    for (let bone = 0; bone < MAX_BONES; bone++) {
      for (const diagonal of [0, 5, 10, 15]) this.boneMatrices[bone * 16 + diagonal] = 1;
    }
    this.boneTexture = new THREE.DataTexture(this.boneMatrices, 16, 16, THREE.RGBAFormat, THREE.FloatType);
    this.boneTexture.needsUpdate = true;
  }

  // three.js calls these to rebuild the matrices from Bone objects; here there is nothing to rebuild.
  init() {}
  update() {}
  calculateInverses() {}
  pose() {}
  computeBoneTexture() {
    return this;
  }
}

class CreatureMesh extends THREE.SkinnedMesh {
  constructor(geometry, material, boundingSphere) {
    super(geometry, material);
    this.bindMode = THREE.DetachedBindMode;
    this.skeleton = new MatrixSkeleton();
    this.castShadow = this.receiveShadow = true;
    this.boundingSphere = boundingSphere;
  }

  /** Used by getVertexPosition: a vertex follows its single bone. */
  applyBoneTransform(index, v) {
    const m = this.skeleton.boneMatrices;
    const o = this.geometry.attributes.skinIndex.getX(index) * 16;
    const { x, y, z } = v;
    return v.set(
      m[o] * x + m[o + 4] * y + m[o + 8] * z + m[o + 12],
      m[o + 1] * x + m[o + 5] * y + m[o + 9] * z + m[o + 13],
      m[o + 2] * x + m[o + 6] * y + m[o + 10] * z + m[o + 14],
    );
  }
}

/**
 * The skinned mesh of one animal. Write its bones with writeBone(mesh.skeleton.boneMatrices, …), then set
 * mesh.skeleton.boneTexture.needsUpdate = true. mesh.morphTargetInfluences[0] is how swollen it is.
 * @param {THREE.BufferGeometry} geometry from MeshBuilder.toGeometry, may be shared by many animals
 * @param {THREE.Material} material from createSkinMaterial, one per animal
 * @param {THREE.Sphere} boundingSphere large enough for every pose, so it is never computed again
 */
export const createCreatureMesh = (geometry, material, boundingSphere) =>
  new CreatureMesh(geometry, material, boundingSphere);

/**
 * A rigid transform as 12 numbers: x axis, y axis, z axis, origin. Pose code reuses these arrays instead of
 * creating Matrix4 objects, because it runs for every animal in every sub-frame.
 */
export const createTransform = () => new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);

/**
 * Writes body × segment into the matrix of one bone.
 * @param {Float32Array} boneMatrices
 * @param {number} bone index of the bone
 * @param {Float64Array} body transform of the body in the animal's group
 * @param {Float64Array} segment transform of the part in the body, always given for the left side
 * @param {boolean} mirror true for the right side: the segment is reflected (x → -x) first
 */
export function writeBone(boneMatrices, bone, body, segment, mirror) {
  const g = mirror ? -1 : 1;
  const x0 = segment[0];
  const x1 = segment[1] * g;
  const x2 = segment[2] * g;
  const y0 = segment[3] * g;
  const y1 = segment[4];
  const y2 = segment[5];
  const z0 = segment[6] * g;
  const z1 = segment[7];
  const z2 = segment[8];
  const o0 = segment[9] * g;
  const o1 = segment[10];
  const o2 = segment[11];
  for (let i = 0, o = bone * 16; i < 3; i++, o++) {
    const a = body[i];
    const b = body[i + 3];
    const c = body[i + 6];
    boneMatrices[o] = a * x0 + b * x1 + c * x2;
    boneMatrices[o + 4] = a * y0 + b * y1 + c * y2;
    boneMatrices[o + 8] = a * z0 + b * z1 + c * z2;
    boneMatrices[o + 12] = a * o0 + b * o1 + c * o2 + body[i + 9];
  }
}

/** Sets the origin of a transform. */
export function setOrigin(transform, x, y, z) {
  transform[9] = x;
  transform[10] = y;
  transform[11] = z;
}

/**
 * Points the x axis of a transform at an azimuth (given as cosine and sine, 0 = +X, 90° = +Z) and an elevation
 * in radians above the horizontal, without roll.
 */
export function aimTransform(transform, cosAzimuth, sinAzimuth, elevation) {
  const cos = Math.cos(elevation);
  const sin = Math.sin(elevation);
  transform[0] = cos * cosAzimuth;
  transform[1] = sin;
  transform[2] = cos * sinAzimuth;
  transform[3] = -sin * cosAzimuth;
  transform[4] = cos;
  transform[5] = -sin * sinAzimuth;
  transform[6] = -sinAzimuth;
  transform[7] = 0;
  transform[8] = cosAzimuth;
}

// ───────────────────────── Key poses

/** Rotation that points a segment along [azimuth, elevation, roll] in degrees; see packKeyPoses. */
function directionToQuaternion([azimuth, elevation, roll]) {
  const [az, el, ro] = [azimuth * DEG, elevation * DEG, roll * DEG];
  const x = new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
  const up = new THREE.Vector3(-Math.sin(el) * Math.cos(az), Math.cos(el), -Math.sin(el) * Math.sin(az));
  const side = new THREE.Vector3().crossVectors(x, up);
  const y = up.clone().multiplyScalar(Math.cos(ro)).addScaledVector(side, Math.sin(ro));
  const z = new THREE.Vector3().crossVectors(x, y);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

/**
 * Prepares the key poses of a limb for blendKeyPoses.
 * @param {number[][][]} poses poses[k][j] = [azimuth, elevation, roll] in degrees of segment j in pose k, for the
 *   left limb and relative to the body. Azimuth 0 = outwards (+X), 90 = forwards (+Z), 180 = inwards.
 * @returns {{ quaternions: Float64Array, poseCount: number, segmentCount: number }}
 */
export function packKeyPoses(poses) {
  const poseCount = poses.length;
  const segmentCount = poses[0].length;
  const rotations = poses.map((pose) => pose.map(directionToQuaternion));
  const quaternions = new Float64Array(poseCount * segmentCount * 4);
  rotations.forEach((pose, k) =>
    pose.forEach((q, j) => {
      // q and -q are the same rotation; blending takes the short way only if all have the same sign
      if (q.dot(rotations[0][j]) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      q.toArray(quaternions, (k * segmentCount + j) * 4);
    }),
  );
  return { quaternions, poseCount, segmentCount };
}

/**
 * Blends the key poses of one segment and writes the rotation into the axes of `out`; its origin is left alone.
 * @param {ReturnType<typeof packKeyPoses>} keys
 * @param {number} segment index of the segment in the limb
 * @param {ArrayLike<number>} weights one weight per pose; they need not add up to 1
 * @param {Float64Array} out a transform
 */
export function blendKeyPoses(keys, segment, weights, out) {
  const { quaternions, poseCount, segmentCount } = keys;
  let x = 0;
  let y = 0;
  let z = 0;
  let w = 0;
  for (let k = 0; k < poseCount; k++) {
    const weight = weights[k];
    if (weight === 0) continue;
    const o = (k * segmentCount + segment) * 4;
    x += quaternions[o] * weight;
    y += quaternions[o + 1] * weight;
    z += quaternions[o + 2] * weight;
    w += quaternions[o + 3] * weight;
  }
  const scale = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
  x *= scale;
  y *= scale;
  z *= scale;
  w *= scale;
  out[0] = 1 - 2 * (y * y + z * z);
  out[1] = 2 * (x * y + z * w);
  out[2] = 2 * (x * z - y * w);
  out[3] = 2 * (x * y - z * w);
  out[4] = 1 - 2 * (x * x + z * z);
  out[5] = 2 * (y * z + x * w);
  out[6] = 2 * (x * z + y * w);
  out[7] = 2 * (y * z - x * w);
  out[8] = 1 - 2 * (x * x + y * y);
}

// ───────────────────────── Noise textures, shared by all animals

const NOISE_SIZE = 64;

/** Adds one octave of Perlin noise to `out`. It repeats at the edges: `cells` whole cells fit in the texture. */
function addPerlin(out, next, cells, height) {
  const S = NOISE_SIZE;
  const nodes = cells * cells * cells;
  const gradientX = new Float32Array(nodes);
  const gradientY = new Float32Array(nodes);
  const gradientZ = new Float32Array(nodes);
  for (let i = 0; i < nodes; i++) {
    const c = next() * 2 - 1;
    const angle = next() * TAU;
    const q = Math.sqrt(1 - c * c);
    gradientX[i] = q * Math.cos(angle);
    gradientY[i] = q * Math.sin(angle);
    gradientZ[i] = c;
  }

  // the same for all three axes: the two nodes around each texel, the position between them, the eased weight
  const node0 = new Int32Array(S);
  const node1 = new Int32Array(S);
  const offset = new Float32Array(S);
  const ease = new Float32Array(S);
  for (let i = 0; i < S; i++) {
    const x = ((i + 0.5) / S) * cells;
    const cell = Math.floor(x);
    offset[i] = x - cell;
    node0[i] = cell % cells;
    node1[i] = (cell + 1) % cells;
    ease[i] = offset[i] ** 3 * (offset[i] * (offset[i] * 6 - 15) + 10);
  }

  const slope = (i, x, y, z) => gradientX[i] * x + gradientY[i] * y + gradientZ[i] * z;
  let o = 0;
  for (let k = 0; k < S; k++) {
    const z0 = node0[k] * cells * cells;
    const z1 = node1[k] * cells * cells;
    const w = offset[k];
    for (let j = 0; j < S; j++) {
      const y0 = node0[j] * cells;
      const y1 = node1[j] * cells;
      const v = offset[j];
      for (let i = 0; i < S; i++, o++) {
        const x0 = node0[i];
        const x1 = node1[i];
        const u = offset[i];
        const near = lerp(
          lerp(slope(x0 + y0 + z0, u, v, w), slope(x1 + y0 + z0, u - 1, v, w), ease[i]),
          lerp(slope(x0 + y1 + z0, u, v - 1, w), slope(x1 + y1 + z0, u - 1, v - 1, w), ease[i]),
          ease[j],
        );
        const far = lerp(
          lerp(slope(x0 + y0 + z1, u, v, w - 1), slope(x1 + y0 + z1, u - 1, v, w - 1), ease[i]),
          lerp(slope(x0 + y1 + z1, u, v - 1, w - 1), slope(x1 + y1 + z1, u - 1, v - 1, w - 1), ease[i]),
          ease[j],
        );
        out[o] += height * lerp(near, far, ease[k]);
      }
    }
  }
}

/** Scatters soft-edged round spots of random size and strength; they wrap around at the edges. */
function addSpots(out, next, count) {
  const S = NOISE_SIZE;
  for (let i = 0; i < count; i++) {
    const cx = next() * S;
    const cy = next() * S;
    const cz = next() * S;
    const radius = 1.6 + next() * next() * 3.2;
    const strength = 0.55 + next() * 0.45;
    const reach = Math.ceil(radius);
    for (let z = -reach; z <= reach; z++) {
      for (let y = -reach; y <= reach; y++) {
        for (let x = -reach; x <= reach; x++) {
          const X = Math.floor(cx) + x;
          const Y = Math.floor(cy) + y;
          const Z = Math.floor(cz) + z;
          const d = Math.hypot(X + 0.5 - cx, Y + 0.5 - cy, Z + 0.5 - cz) / radius;
          if (d >= 1) continue;
          const o = ((X + S) % S) + S * ((Y + S) % S) + S * S * ((Z + S) % S);
          const value = strength * (1 - d * d);
          if (value > out[o]) out[o] = value;
        }
      }
    }
  }
}

/** A repeating 64³ texture; valueAt(texel, channel) gives 0–1. */
function noiseTexture(valueAt) {
  const S = NOISE_SIZE;
  const data = new Uint8Array(S * S * S * 4);
  for (let i = 0; i < S * S * S; i++) {
    for (let c = 0; c < 4; c++) data[i * 4 + c] = Math.round(clamp(valueAt(i, c)) * 255);
  }
  return Object.assign(new THREE.Data3DTexture(data, S, S, S), {
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    wrapR: THREE.RepeatWrapping,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: true,
    unpackAlignment: 1,
    needsUpdate: true,
  });
}

let sharedNoise = null;

/**
 * Two 3D textures for the skin material, made once and shared.
 *   pattern: large patches, medium patches, round spots, hue shift (brown to green)
 *   bump:    slope of the bumps along x, y, z, and their height
 */
function noiseTextures() {
  if (sharedNoise) return sharedNoise;
  const S = NOISE_SIZE;
  const next = random(5);
  const grid = () => new Float32Array(S * S * S);
  const [large, medium, spots, hue, bumps] = [grid(), grid(), grid(), grid(), grid()];
  addPerlin(large, next, 4, 1);
  addPerlin(large, next, 8, 0.5);
  addPerlin(large, next, 16, 0.25);
  addPerlin(medium, next, 6, 1);
  addPerlin(medium, next, 13, 0.6);
  addPerlin(hue, next, 5, 1);
  addPerlin(hue, next, 11, 0.4);
  addPerlin(bumps, next, 12, 1);
  addSpots(spots, next, 520);

  /** Texel next to `i` along an axis whose texels are `stride` apart, wrapping around at the edge. */
  const neighbour = (i, stride, by) => {
    const c = Math.floor(i / stride) % S;
    return i + (((c + by + S) % S) - c) * stride;
  };
  const channels = [large, medium, spots, hue];
  sharedNoise = {
    pattern: noiseTexture((i, c) => (c === 2 ? spots[i] : 0.5 + channels[c][i] * 0.72)),
    bump: noiseTexture((i, c) => {
      if (c === 3) return 0.5 + bumps[i] * 0.7;
      const stride = S ** c;
      return 0.5 + (bumps[neighbour(i, stride, 1)] - bumps[neighbour(i, stride, -1)]) * 0.85;
    }),
  };
  return sharedNoise;
}

// ───────────────────────── Skin material

/**
 * Wet, mottled skin or shell on top of the vertex colours. Patches, spots and bumps are looked up in 3D noise at
 * the unposed position of the vertex, so there are no seams and the pattern stays put when the animal moves.
 * Reading the bump slope from a texture instead of deriving it from the height keeps close-ups free of blocks.
 * It patches the shader chunks of three.js 0.170.0; check it again when you change that version.
 *
 * @param {{ pale: {value: number}, soft: {value: number}, tint: {value: THREE.Vector3} }} state uniforms you keep
 *   and change per animal. pale: 0–1, washed out and dull, like a sick or dead animal. soft: 0–1, light and
 *   matt, like an animal that has just moulted. tint: colour factor, (1, 1, 1) = unchanged.
 */
export function createSkinMaterial(state) {
  const material = new THREE.MeshPhysicalMaterial({
    vertexColors: true,
    roughness: 0.5,
    clearcoat: 1,
    clearcoatRoughness: 0.16,
  });
  const { pattern, bump } = noiseTextures();
  const uniforms = {
    uPale: state.pale,
    uSoft: state.soft,
    uTint: state.tint,
    uPattern: { value: pattern },
    uBump: { value: bump },
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = patchShader(shader.vertexShader, VERTEX_PATCHES);
    shader.fragmentShader = patchShader(shader.fragmentShader, FRAGMENT_PATCHES);
  };
  material.customProgramCacheKey = () => 'creature-skin';
  return material;
}

/** Replaces `#include <chunk>` lines; a missing chunk means that the three.js version does not fit. */
function patchShader(source, patches) {
  for (const [chunk, code] of Object.entries(patches)) {
    const include = `#include <${chunk}>`;
    if (!source.includes(include))
      throw new Error(`three.js has no shader chunk "${chunk}" here; use 0.170.0`);
    source = source.replace(include, code);
  }
  return source;
}

const VERTEX_PATCHES = {
  common: `#include <common>
    attribute vec4 finish;
    varying vec4 vFinish;     // mottle, gloss, eye, bump: see brush.finish
    varying vec3 vNoiseAt;`,
  // each bone looks at another place in the noise, so neighbouring parts do not share a pattern
  begin_vertex: `#include <begin_vertex>
    vFinish = finish;
    vNoiseAt = position + vec3(.37, .71, .53) * skinIndex.x;`,
};

const FRAGMENT_PATCHES = {
  common: `#include <common>
    varying vec4 vFinish;
    varying vec3 vNoiseAt;
    uniform sampler3D uPattern, uBump;
    uniform float uPale, uSoft;
    uniform vec3 uTint;`,

  color_fragment: `#include <color_fragment>
    vec4 noiseA = texture(uPattern, vNoiseAt * .62);
    vec4 noiseB = texture(uPattern, vNoiseAt * 1.55 + .31 + (noiseA.rga - .5) * .22);
    vec4 noiseC = texture(uPattern, vNoiseAt * 2.3 + .13);
    float eye = smoothstep(.4, .6, vFinish.z);
    float cloud = noiseA.r * .50 + noiseB.g * .50;
    float patches = smoothstep(.34, .66, cloud);
    float spots = smoothstep(.12, .55, noiseC.b);
    vec3 skin = diffuseColor.rgb * uTint;
    // dark and light patches, a drift between green and brown, light spots
    skin *= mix(1., mix(.58, 1.30, patches), vFinish.x);
    skin = mix(skin, skin * mix(vec3(.90, 1.06, .86), vec3(1.16, .95, .82), smoothstep(.34, .66, noiseA.a)), vFinish.x);
    skin = mix(skin, skin * 1.40 + vec3(.024, .021, .006), spots * vFinish.x * .42);
    float lightness = dot(skin, vec3(.3, .6, .1));
    vec3 softSkin = mix(vec3(.50, .40, .35), vec3(.80, .70, .60), smoothstep(.02, .42, lightness + (cloud - .5) * .22));
    skin = mix(skin, softSkin, uSoft);
    vec3 paleSkin = mix(vec3(.17, .20, .145), vec3(.56, .57, .45), smoothstep(.0, .5, lightness * 1.15));
    skin = mix(skin, paleSkin, uPale * .88);
    diffuseColor.rgb = mix(skin, diffuseColor.rgb, eye);`,

  roughnessmap_fragment: `#include <roughnessmap_fragment>
    roughnessFactor = mix(clamp(roughnessFactor + (1. - vFinish.y) * .35 + (patches - .5) * .10 * vFinish.x + uSoft * .34 + uPale * .16, .05, 1.), .06, eye);`,

  normal_fragment_maps: `#include <normal_fragment_maps>
    {
      vec3 slope = ((texture(uBump, vNoiseAt * 4.1).xyz - .5) * .24 + (texture(uBump, vNoiseAt * 1.15 + .4).xyz - .5) * .16) * vFinish.w * (1. - eye) * (1. - .5 * uSoft);
      vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
      vec3 r1 = cross(dy, normal), r2 = cross(normal, dx);
      float d = dot(dx, r1);
      normal = normalize(abs(d) * normal - sign(d) * (dot(slope, dFdx(vNoiseAt)) * r1 + dot(slope, dFdy(vNoiseAt)) * r2));
    }`,

  // the wet coat follows the bumps only a little, as a film of water does
  clearcoat_normal_fragment_begin: `#include <clearcoat_normal_fragment_begin>
    clearcoatNormal = normalize(mix(clearcoatNormal, normal, .30));`,

  lights_physical_fragment: `#include <lights_physical_fragment>
    material.clearcoat = mix(material.clearcoat * vFinish.y * (1. - .92 * uSoft) * (1. - .55 * uPale), 1., eye);
    material.clearcoatRoughness = mix(min(1., material.clearcoatRoughness + (noiseB.g - .5) * .10 + uPale * .2), .0525, eye);`,

  lights_fragment_maps: `#include <lights_fragment_maps>
    clearcoatRadiance *= mix(2.6, 1.2, eye);`,

  // two highlights drawn into the eyes, so they look alive under any light
  opaque_fragment: `
    if (eye > 0.) {
      vec3 toCamera = normalize(vViewPosition), mirrored = reflect(-toCamera, normalize(vNormal));
      float keyGlint = smoothstep(.80, .90, dot(mirrored, normalize(vec3(-.42, .62, .66))));
      float fillGlint = smoothstep(.93, .985, dot(mirrored, normalize(vec3(.55, -.35, .76))));
      outgoingLight += eye * (vec3(1.5, 1.55, 1.6) * keyGlint + vec3(.16, .14, .11) * fillGlint) * (1. - .6 * uPale);
    }
    #include <opaque_fragment>`,
};
