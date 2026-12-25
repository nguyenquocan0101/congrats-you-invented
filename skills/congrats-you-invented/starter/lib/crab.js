// A mud crab (Scylla paramamosain) made fully in code with the tools of lib/creature.js.
//
// Units: 1 = 100 mm, Y up. The crab faces +Z; its origin is on the ground, right under the middle of the body.
// L is the crab's own left (+X), R its right (-X). Only the left side is built and posed by hand, the right side
// is its mirror image.
// One crab is one mesh. All crabs of the same detail share geometry, noise textures and shader program; a crab
// of its own has only its bone matrices and a few colour numbers, so a crowd is cheap.
import * as THREE from 'three';
import { clamp, lerp, random } from './ease.js';
import {
  DEG,
  MeshBuilder,
  TAU,
  aimTransform,
  bell,
  blendKeyPoses,
  brush,
  createCreatureMesh,
  createSkinMaterial,
  createTransform,
  crossOfDifferences,
  jointBall,
  jointSocket,
  linearColor,
  monotoneCurve,
  normalize,
  packKeyPoses,
  placementAt,
  setOrigin,
  smoothstep,
  station,
  writeBone,
} from './creature.js';

const PI = Math.PI;

// ───────────────────────── Bones
// A limb takes four bones in a row. The numbers below are for the left side, the right side follows after it.
const BONE_BODY = 0;
const BONE_CARAPACE = 1;
const BONE_EYE = 2; //         2 left, 3 right
const BONE_CLAW = 4; //        4–7 left (arm, wrist, palm, finger), 8–11 right
const BONE_LEG = 12; //        12–23 left (3 walking legs × 4 segments), 24–35 right
const BONE_SWIM_LEG = 36; //   36–39 left, 40–43 right

/** Right-side bone for a left-side bone. */
function mirrorBone(bone) {
  if (bone < BONE_EYE) return bone;
  if (bone < BONE_CLAW) return bone + 1;
  if (bone < BONE_LEG) return bone + 4;
  if (bone < BONE_SWIM_LEG) return bone + 12;
  return bone + 4;
}

// ───────────────────────── Colours
const COLORS = {
  shell: linearColor('#535326'),
  shellDark: linearColor('#2b3118'),
  shellLight: linearColor('#87793a'),
  rim: linearColor('#9c7a38'),
  toothTip: linearColor('#d3a45c'),
  limbTop: linearColor('#5a5727'),
  limbTopLight: linearColor('#8a7a3c'),
  limbBelow: linearColor('#cba766'),
  orange: linearColor('#c98a38'),
  orangeDark: linearColor('#a86a28'),
  orangeLight: linearColor('#e2b472'),
  cream: linearColor('#f1e4c8'),
  creamDark: linearColor('#d9c296'),
  membrane: linearColor('#d2a271'),
  tipBrown: linearColor('#3d2413'),
  ivory: linearColor('#e6c88f'),
  eyeBlack: linearColor('#070709'),
  eyeStalk: linearColor('#a48246'),
  cavity: linearColor('#1d120a'),
};

/** Folded skin on a joint ball (zone < 1): shows as a pale membrane where the joint opens. */
function paintMembrane(zone, facing, amount) {
  if (zone >= 1) return;
  brush.mix(COLORS.membrane, (1 - zone) * facing * amount);
  brush.shade(lerp(1, 0.82, 1 - zone));
}

/** Dark inside of a socket (zone > 1). */
function paintCavity(zone) {
  if (zone > 1.05) brush.mix(COLORS.cavity, smoothstep(1.05, 1.6, zone) * 0.9);
}

/** A socket has no wet gloss, the rest of the part has `gloss`. */
const glossOutside = (zone, gloss) => (zone > 1.05 ? 0 : gloss);

// ───────────────────────── Body: carapace and belly
// Both are drawn in polar coordinates (r, s). r runs from the middle (0) to the edge (1). s runs along the edge of
// the left half, from the middle of the forehead (0) past the side to the middle of the tail (1).
const FOREHEAD_END = 0.13;
const SOCKET_END = 0.22; //   the notch that holds the eye
const TEETH_END = 0.66;
const TEETH = 9;
const CENTER_Z = 0.02;

/** Curve through [x, z] points in the ground plane. */
function planCurve(points) {
  const curve = new THREE.CatmullRomCurve3(
    points.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    false,
    'centripetal',
  );
  curve.arcLengthDivisions = 400;
  return curve;
}

const FOREHEAD = planCurve([
  [-0.09, 0.456],
  [0, 0.458],
  [0.09, 0.456],
  [0.17, 0.449],
  [0.245, 0.434],
]);
const EYE_SOCKET = planCurve([
  [0.245, 0.434],
  [0.264, 0.398],
  [0.301, 0.37],
  [0.342, 0.361],
  [0.383, 0.371],
  [0.426, 0.401],
]);
const TOOTHED_SIDE = planCurve([
  [0.426, 0.401],
  [0.497, 0.363],
  [0.563, 0.302],
  [0.619, 0.226],
  [0.657, 0.144],
  [0.677, 0.062],
  [0.68, -0.018],
]);
const REAR_POINTS = [
  [0.68, -0.018],
  [0.668, -0.08],
  [0.628, -0.165],
  [0.565, -0.258],
  [0.488, -0.345],
  [0.41, -0.415],
  [0.335, -0.46],
  [0.24, -0.487],
  [0.12, -0.499],
  [0, -0.502],
];
const REAR = planCurve([...REAR_POINTS, [-0.12, -0.499]]);

const curvePoint = new THREE.Vector3();

/** Where a curve crosses the middle plane x = 0, by bisection between the parameters a and b. */
function middleCrossing(curve, a, b, leftSideIsAfter) {
  for (let i = 0; i < 40; i++) {
    const m = (a + b) / 2;
    if (curve.getPointAt(m, curvePoint).x > 0 === leftSideIsAfter) b = m;
    else a = m;
  }
  return a;
}
// Forehead and rear continue a little past the middle, so that the two halves meet without a kink.
const FOREHEAD_MIDDLE = middleCrossing(FOREHEAD, 0, 1, true);
const REAR_MIDDLE = middleCrossing(REAR, 0.5, 1, false);

/** Direction of (x, z) seen from the middle of the body; grows from the front to the rear of the left side. */
const planAngle = (x, z) => -Math.atan2(z, x);

/**
 * Distance of the edge at a given angle, without eye sockets and teeth. The inner part of the carapace follows
 * this smooth outline, otherwise folds would run from every notch to the middle.
 */
const smoothOutline = (() => {
  const points = [
    [0, 0.44],
    [0.1, 0.438],
    [0.2, 0.428],
    [0.29, 0.408],
    [0.375, 0.378],
    [0.455, 0.338],
    [0.53, 0.284],
    [0.592, 0.214],
    [0.636, 0.136],
    [0.66, 0.06],
    ...REAR_POINTS.slice(0, -1).map(([x, z]) => [x - 0.008, z]),
    [0, -0.5],
  ];
  return monotoneCurve(
    points.map(([x, z]) => planAngle(x, z - CENTER_Z)),
    points.map(([x, z]) => Math.hypot(x, z - CENTER_Z)),
  );
})();

/** Height of the edge along s, relative to the middle of the body. */
const edgeHeight = monotoneCurve(
  [0, 0.13, 0.22, 0.45, 0.66, 0.8, 0.92, 1],
  [0.06, 0.056, 0.046, 0.014, -0.018, -0.04, -0.058, -0.06],
);
/** How flat the top of the carapace is along s: a higher power is flatter and drops more steeply at the edge. */
const domePower = monotoneCurve([0, 0.13, 0.3, 0.6, 0.8, 1], [2.0, 2.0, 2.15, 2.35, 2.5, 2.6]);

/** Result of traceEdge: the base point of the edge, how far a tooth sticks out (0–1), and the tooth's vector. */
const edge = { x: 0, z: 0, tooth: 0, toothX: 0, toothZ: 0 };

/** Fills `edge` for the place s on the edge. */
function traceEdge(s) {
  edge.tooth = edge.toothX = edge.toothZ = 0;
  if (s < FOREHEAD_END) {
    // forehead: two blunt teeth on each side
    const t = s / FOREHEAD_END;
    FOREHEAD.getPointAt(lerp(FOREHEAD_MIDDLE, 1, t), curvePoint);
    const position = t / 0.46;
    const i = Math.floor(position);
    if (i < 2) {
      edge.tooth = Math.pow(Math.sin(PI * (position - i)), 1.1);
      edge.toothZ = 0.044 - i * 0.004;
      edge.toothX = i * 0.006;
    }
  } else if (s < SOCKET_END) {
    EYE_SOCKET.getPointAt((s - FOREHEAD_END) / (SOCKET_END - FOREHEAD_END), curvePoint);
  } else if (s < TEETH_END) {
    // front side: nine sharp teeth that point forwards; each rises fast and falls off slowly
    const t = (s - SOCKET_END) / (TEETH_END - SOCKET_END);
    TOOTHED_SIDE.getPointAt(t, curvePoint);
    const position = t * TEETH;
    const i = Math.min(TEETH - 1, Math.floor(position));
    const f = position - i;
    const peak = 0.34;
    edge.tooth = f < peak ? Math.pow(f / peak, 1.2) : 1 - Math.pow((f - peak) / (1 - peak), 1.45);
    const direction = lerp(62, 12, i / 8) * DEG;
    const length = lerp(0.05, 0.06, i / 8);
    edge.toothX = Math.cos(direction) * length;
    edge.toothZ = Math.sin(direction) * length;
  } else {
    REAR.getPointAt(((s - TEETH_END) / (1 - TEETH_END)) * REAR_MIDDLE, curvePoint);
  }
  edge.x = curvePoint.x;
  edge.z = curvePoint.z;
}

/**
 * Ground plan of the polar coordinates: writes x and z of (r, s) into out[0] and out[2].
 * From r = followEdge outwards the lines bend from the smooth outline to the real edge; from r = growTeeth
 * outwards the teeth stick out.
 */
function planPoint(r, s, followEdge, growTeeth, out) {
  traceEdge(s);
  const z = edge.z - CENTER_Z;
  const distance = Math.hypot(edge.x, z);
  const k = r * lerp(smoothOutline(planAngle(edge.x, z)) / distance, 1, smoothstep(followEdge, 1, r));
  const w = smoothstep(growTeeth, 1, r);
  out[0] = edge.x * k + edge.toothX * edge.tooth * w * w;
  out[2] = CENTER_Z + z * k + edge.toothZ * edge.tooth * w * w;
}

/** Low relief of the carapace: the H-shaped groove, the stomach region, two gill lobes, the ridge from tooth nine. */
function carapaceRelief(x, z) {
  const a = Math.abs(x);
  const grooveX = 0.128 + 0.085 * ((z + 0.03) / 0.17) ** 2;
  const ridgeZ = 0.055 + 0.1 * bell((a - 0.4) / 0.2);
  return (
    -0.014 * bell((a - grooveX) / 0.024) * smoothstep(-0.24, -0.14, z) * (1 - smoothstep(0.08, 0.17, z)) -
    0.012 * bell((z + 0.04 - a * 0.15) / 0.022) * (1 - smoothstep(0.09, 0.15, a)) +
    0.015 * bell((a - 0.41) / 0.15) * bell((z + 0.09) / 0.19) +
    0.012 * bell(a / 0.15) * bell((z - 0.19) / 0.11) +
    0.009 * bell(a / 0.09) * bell((z + 0.17) / 0.09) +
    0.006 * bell((z - ridgeZ) / 0.016) * smoothstep(0.24, 0.34, a) * (1 - smoothstep(0.58, 0.68, a))
  );
}

/** Thickness of the edge between carapace and belly; thinner at the tip of a tooth. */
const edgeThickness = (tooth, s) =>
  lerp(
    lerp(0.03, 0.024, smoothstep(FOREHEAD_END, SOCKET_END, s)),
    0.01,
    tooth * smoothstep(FOREHEAD_END, SOCKET_END, s),
  );

/** s slightly outside 0–1 lies on the other half of the body; this folds it back. */
const foldToLeft = (s) => (s < 0 ? -s : s > 1 ? 2 - s : s);

/** Body grows by these factors when swollen. */
const SWOLLEN_BODY = { width: 1.17, depth: 1.12 };

function finishBodyPoint(out, x, y, z, isLeft, swell) {
  out[0] = (isLeft ? x : -x) * lerp(1, SWOLLEN_BODY.width, swell);
  out[1] = y;
  out[2] = z * lerp(1, SWOLLEN_BODY.depth, swell);
}

/** Point of the carapace at (r, s); swell is 0 or 1. */
function carapacePoint(r, sideS, swell, out) {
  const s = foldToLeft(sideS);
  planPoint(r, s, 0.78, 0.8, out);
  const x = out[0];
  const z = out[2];
  const dome = Math.pow(Math.max(0, 1 - Math.pow(r, domePower(s) + swell * 0.3)), lerp(1.0, 0.82, swell));
  let y = edgeHeight(s) * r * r + lerp(0.285, 0.49, swell) * dome;
  y += carapaceRelief(x, z) * (1 - 0.55 * swell) * (1 - smoothstep(0.72, 0.95, r));
  if (s > SOCKET_END && s < TEETH_END) {
    y += (edge.tooth - 0.45) * 0.013 * bell((r - 0.955) / 0.04);
  } else if (s >= TEETH_END) {
    y += 0.007 * bell((r - 0.968) / 0.016) * smoothstep(TEETH_END, TEETH_END + 0.08, s);
  } else if (s > FOREHEAD_END) {
    y += 0.01 * bell((r - 0.97) / 0.04) * Math.sin((PI * (s - FOREHEAD_END)) / (SOCKET_END - FOREHEAD_END));
  }
  y += edgeThickness(edge.tooth, s) * 0.5 * smoothstep(0.9, 1, r);
  finishBodyPoint(out, x, y, z, s === sideS, swell);
}

/**
 * Depth of the belly from the middle (r = 0) to the edge (r = 1), at the front, the side and the rear: a flat
 * floor, an upright wall, and the carapace edge overhanging it like a roof.
 */
const [BELLY_FRONT, BELLY_SIDE, BELLY_REAR] = [
  [
    [0, 1],
    [0.5, 0.985],
    [0.7, 0.93],
    [0.8, 0.82],
    [0.855, 0.64],
    [0.885, 0.4],
    [0.905, 0.17],
    [0.935, 0.06],
    [0.975, 0.02],
    [1, 0],
  ],
  [
    [0, 1],
    [0.4, 0.98],
    [0.6, 0.93],
    [0.74, 0.8],
    [0.82, 0.63],
    [0.88, 0.42],
    [0.92, 0.22],
    [0.95, 0.09],
    [0.98, 0.03],
    [1, 0],
  ],
  [
    [0, 1],
    [0.4, 0.97],
    [0.6, 0.88],
    [0.75, 0.72],
    [0.85, 0.53],
    [0.92, 0.33],
    [0.96, 0.17],
    [0.985, 0.06],
    [0.995, 0.02],
    [1, 0],
  ],
].map((points) =>
  monotoneCurve(
    points.map(([r]) => r),
    points.map(([, depth]) => depth),
  ),
);

/** Point of the belly at (r, s); swell is 0 or 1. */
function bellyPoint(r, sideS, swell, out) {
  const s = foldToLeft(sideS);
  planPoint(r, s, 0.93, 0.955, out);
  const x = out[0];
  const z = out[2];
  const q = clamp(r);
  const toSide = smoothstep(0.16, 0.34, s);
  const toRear = smoothstep(0.6, 0.84, s);
  const depth = lerp(lerp(BELLY_FRONT(q), BELLY_SIDE(q), toSide), BELLY_REAR(q), toRear);
  let y = edgeHeight(s) * r * r - lerp(0.23, 0.355, swell) * depth;
  y -= edgeThickness(edge.tooth, s) * 0.5 * smoothstep(0.94, 1, r);
  finishBodyPoint(out, x, y, z, s === sideS, swell);
}

function paintCarapace(r, s, tooth, p) {
  const a = Math.abs(p[0]);
  const z = p[2];
  brush.fill(COLORS.shell);
  brush.mix(COLORS.shellDark, 0.6 * bell(a / 0.36) * bell((z + 0.04) / 0.3));
  brush.mix(COLORS.shellLight, 0.5 * smoothstep(0.55, 0.98, r) * (s < TEETH_END ? 1 : 0.5));
  brush.mix(COLORS.shellDark, clamp(-carapaceRelief(p[0], z) / 0.014) * 0.65); // dirt in the grooves
  if (s < TEETH_END) {
    brush.mix(COLORS.rim, 0.5 * smoothstep(0.9, 1, r));
    brush.mix(COLORS.toothTip, (s > SOCKET_END ? 0.8 : 0.45) * tooth * smoothstep(0.92, 1, r));
    if (s > SOCKET_END) brush.shade(1 - 0.35 * (1 - tooth) * bell((r - 0.985) / 0.03));
  } else {
    brush.mix(COLORS.rim, 0.5 * smoothstep(0.94, 0.985, r));
  }
  brush.finish(1, 0.9, 0, 0.75 + 0.25 * smoothstep(0.6, 0.95, r));
}

function paintBelly(r, s) {
  const atFace = 1 - smoothstep(0.18, 0.5, s);
  brush.fill(COLORS.cream);
  brush.mix(COLORS.creamDark, 0.6 * smoothstep(0.45, 0.8, r));
  brush.mix(COLORS.limbBelow, 0.5 * smoothstep(0.8, 0.93, r));
  brush.mix(COLORS.limbTopLight, 0.55 * smoothstep(0.86, 0.94, r) * (1 - 0.4 * atFace));
  brush.mix(COLORS.rim, 0.6 * smoothstep(0.96, 1, r));
  brush.shade(1 - 0.42 * bell((r - 0.925) / 0.045)); // shadow under the overhanging edge
  brush.finish(0.55 * smoothstep(0.6, 0.9, r), 0.75, 0, 0.45);
}

/** All values of s that get a vertex on the edge. Every tooth tip and every gap is one of them. */
function edgeSteps(builder) {
  const steps = [];
  const addBetween = (a, b, fractions) => {
    for (const f of fractions) steps.push(lerp(a, b, f));
  };
  const { fine } = builder;

  const foreheadTooth = fine ? [0, 0.12, 0.26, 0.4, 0.5, 0.6, 0.74, 0.88] : [0, 0.5];
  for (let i = 0; i < 2; i++) {
    addBetween(FOREHEAD_END * 0.46 * i, FOREHEAD_END * 0.46 * (i + 1), foreheadTooth);
  }
  addBetween(FOREHEAD_END * 0.92, FOREHEAD_END, fine ? [0, 0.5] : [0]);
  addBetween(
    FOREHEAD_END,
    SOCKET_END,
    fine ? [0, 0.1, 0.22, 0.34, 0.46, 0.58, 0.7, 0.82, 0.92] : [0, 0.35, 0.7],
  );

  const sideTooth = fine ? [0, 0.12, 0.24, 0.34, 0.45, 0.6, 0.8] : [0, 0.34];
  for (let i = 0; i < TEETH; i++) {
    addBetween(
      lerp(SOCKET_END, TEETH_END, i / TEETH),
      lerp(SOCKET_END, TEETH_END, (i + 1) / TEETH),
      sideTooth,
    );
  }

  const rear = builder.ring(32, 9);
  for (let i = 0; i <= rear; i++) steps.push(lerp(TEETH_END, 1, i / rear));
  return steps;
}

/**
 * Builds the carapace or the belly as rings of constant r and mirrors it.
 * @param {(r, s, swell, out) => void} pointAt carapacePoint or bellyPoint
 * @param {number} side 1 = outside is up, -1 = outside is down
 * @param {number[][]} rings [r, segments]; no segment count = use the steps of the edge. Rings may have different
 *   numbers of vertices, so the mesh is dense at the edge and coarse in the middle.
 */
function addBodyShell(builder, { pointAt, side, rings, edgeS, bone, paint }) {
  const ahead = [0, 0, 0];
  const behind = [0, 0, 0];
  const left = [0, 0, 0];
  const right = [0, 0, 0];
  const surface = (r, s, swell, position, normal) => {
    pointAt(r, s, swell, position);
    if (r < 1e-6) {
      // in the middle all s meet: take the slope from front to rear, and no sideways tilt
      pointAt(0.03, 0, swell, ahead);
      pointAt(0.03, 1, swell, behind);
      normal[0] = 0;
      normal[1] = (ahead[2] - behind[2]) * side;
      normal[2] = -(ahead[1] - behind[1]) * side;
    } else {
      const h = 2e-3;
      const inside = clamp(r, h, 1 - h);
      pointAt(inside + h, s, swell, ahead);
      pointAt(inside - h, s, swell, behind);
      pointAt(inside, s + h, swell, left);
      pointAt(inside, s - h, swell, right);
      crossOfDifferences(normal, ahead, behind, left, right);
      if (side < 0) for (let i = 0; i < 3; i++) normal[i] = -normal[i];
    }
    normalize(normal);
  };

  const position = [0, 0, 0];
  const normal = [0, 0, 0];
  const swollenPosition = [0, 0, 0];
  const swollenNormal = [0, 0, 0];
  const start = builder.mark();
  let previous = null;
  for (const [r, segments] of rings) {
    const steps = segments ? Array.from({ length: segments + 1 }, (_, i) => i / segments) : edgeS;
    const current = (r === 0 ? [0] : steps).map((s) => {
      surface(r, s, 0, position, normal);
      surface(r, s, 1, swollenPosition, swollenNormal);
      traceEdge(s);
      paint(r, s, edge.tooth, position);
      return { s, vertex: builder.addVertex(bone, position, normal, swollenPosition, swollenNormal) };
    });
    if (previous) joinOpenRings(builder, previous, current);
    previous = current;
  }
  builder.mirrorSince(start);
}

/** Triangles between two rows of { s, vertex } that may have different lengths: always step on the row behind. */
function joinOpenRings(builder, from, to) {
  let i = 0;
  let j = 0;
  while (i < from.length - 1 || j < to.length - 1) {
    const stepFrom = j === to.length - 1 || (i < from.length - 1 && from[i + 1].s <= to[j + 1].s);
    if (stepFrom) {
      builder.addTriangle(from[i].vertex, to[j].vertex, from[i + 1].vertex);
      i++;
    } else {
      builder.addTriangle(from[i].vertex, to[j].vertex, to[j + 1].vertex);
      j++;
    }
  }
}

/** The rounded strip that joins carapace and belly along the edge. */
function addBodyEdge(builder, edgeS) {
  const start = builder.mark();
  const rows = [[], [], []]; // upper, middle, lower
  const upper = [0, 0, 0];
  const lower = [0, 0, 0];
  const swollenUpper = [0, 0, 0];
  const swollenLower = [0, 0, 0];
  for (const s of edgeS) {
    traceEdge(s);
    const { tooth } = edge;
    const x = edge.x + edge.toothX * tooth;
    const z = edge.z + edge.toothZ * tooth - CENTER_Z;
    const distance = Math.hypot(x, z);
    const outX = x / distance;
    const outZ = z / distance;
    const bulge = edgeThickness(tooth, s) * 0.34;
    const paint = (light) => {
      brush.fill(COLORS.rim);
      brush.mix(COLORS.toothTip, tooth * (s > SOCKET_END ? 1 : 0.55));
      if (s > TEETH_END) brush.mix(COLORS.shellLight, 0.6);
      brush.shade(light);
      brush.finish(0.3, 1, 0, 0.1);
    };
    const add = (row, position, swollenPosition, normalY) => {
      const flat = normalY ? 0.55 : 1;
      const normal = [outX * flat, normalY, outZ * flat];
      normalize(normal);
      row.push(builder.addVertex(BONE_CARAPACE, position, normal, swollenPosition, normal));
    };
    const between = (a, b) => [a[0] + outX * bulge, (a[1] + b[1]) / 2, a[2] + outZ * bulge];

    carapacePoint(1, s, 0, upper);
    carapacePoint(1, s, 1, swollenUpper);
    bellyPoint(1, s, 0, lower);
    bellyPoint(1, s, 1, swollenLower);
    paint(1);
    add(rows[0], upper, swollenUpper, 0.75);
    add(rows[1], between(upper, lower), between(swollenUpper, swollenLower), 0);
    paint(0.8);
    add(rows[2], lower, swollenLower, -0.75);
  }
  for (let i = 0; i < edgeS.length - 1; i++) {
    for (const [a, b] of [
      [rows[0], rows[1]],
      [rows[1], rows[2]],
    ]) {
      builder.addTriangle(a[i], b[i], b[i + 1]);
      builder.addTriangle(a[i], b[i + 1], a[i + 1]);
    }
  }
  builder.mirrorSince(start);
}

// prettier-ignore
const CARAPACE_RINGS = {
  fine: [[0], [.05, 8], [.10, 14], [.15, 20], [.20, 26], [.25, 30], [.30, 34], [.35, 38], [.40, 40], [.46, 44], [.52, 48],
    [.58, 52], [.64, 58], [.70, 66], [.76, 76], [.815, 88], [.86], [.90], [.935], [.97], [1]],
  coarse: [[0], [.2, 6], [.42, 9], [.64, 13], [.82, 20], [.93], [1]],
};
// prettier-ignore
const BELLY_RINGS = {
  fine: [[1], [.975], [.95], [.93, 70], [.912, 66], [.895, 62], [.875, 58], [.85, 54], [.81, 48], [.75, 42], [.66, 34],
    [.54, 26], [.4, 18], [.2, 10], [0]],
  coarse: [[1], [.94, 24], [.87, 20], [.74, 14], [.5, 8], [0]],
};

function buildBody(builder) {
  const level = builder.fine ? 'fine' : 'coarse';
  const edgeS = edgeSteps(builder);
  addBodyShell(builder, {
    pointAt: carapacePoint,
    side: 1,
    rings: CARAPACE_RINGS[level],
    edgeS,
    bone: BONE_CARAPACE,
    paint: paintCarapace,
  });
  addBodyEdge(builder, edgeS);
  addBodyShell(builder, {
    pointAt: bellyPoint,
    side: -1,
    rings: BELLY_RINGS[level],
    edgeS,
    bone: BONE_BODY,
    paint: paintBelly,
  });
}

// ───────────────────────── Legs
/** Lengths of the four segments of a walking leg, before the scale of that leg. The last one is the pointed toe. */
const LEG_SEGMENTS = [0.47, 0.19, 0.28, 0.33];
/** Size of the first, second and third walking leg. */
const LEG_SCALE = [0.95, 1.04, 0.95];
const SWIM_LEG_SEGMENTS = [0.3, 0.14, 0.2, 0.35];

// Where the limbs start, relative to the middle of the body.
const HIPS = [
  [0.575, -0.158, 0.095],
  [0.598, -0.16, -0.06],
  [0.525, -0.155, -0.218],
];
const SWIM_HIP = [0.405, -0.12, -0.345];
const SHOULDER = [0.48, -0.16, 0.238];

/** Paint for a leg segment: olive on top, creamy yellow below, orange at both ends (`orange` = how strong). */
const paintSegment =
  (length, orange = 1) =>
  (x, up, front, zone) => {
    const u = x / length;
    brush.fill(COLORS.limbBelow);
    brush.mix(COLORS.limbTop, smoothstep(-0.65, 0.35, up));
    brush.mix(COLORS.limbTopLight, 0.3 * smoothstep(0.55, 1, up));
    brush.mix(COLORS.orange, 0.72 * orange * smoothstep(0.84, 0.985, u));
    brush.mix(COLORS.orange, 0.5 * orange * (1 - smoothstep(0.02, 0.22, u)));
    paintMembrane(zone, smoothstep(-0.2, 0.7, -up), 0.9);
    paintCavity(zone);
    brush.shade(1 - 0.28 * bell((u - 0.045) / 0.05) * (zone >= 1 ? 1 : 0));
    brush.finish(
      0.8 * (1 - smoothstep(0.8, 0.98, u)) * smoothstep(0, 0.15, u),
      glossOutside(zone, 0.95),
      0,
      0.35,
    );
  };

/** Sculpt function that narrows a segment towards its top, so the back becomes a ridge. */
const ridge = (amount) => (point, x, up) => {
  point[2] *= 1 - amount * smoothstep(0.35, 1, up);
};

// The section tables below stay one station per line: [x, top, bottom, front, back, power], see MeshBuilder.tube.
// prettier-ignore
function buildWalkingLeg(builder, leg) {
  const sides = builder.ring(16, 6);
  const bone = BONE_LEG + leg * 4;
  const [L1, L2, L3, L4] = LEG_SEGMENTS.map((length) => length * LEG_SCALE[leg]);
  const spacing = .055;
  builder.tube({
    bone, sides, spacing, sculpt: ridge(.28), paint: paintSegment(L1),
    stations: [
      ...jointBall(.050, .050, .050, .042),
      [0, .050, -.050, .042, -.042, 2],
      [.09 * L1, .060, -.053, .046, -.046, 2.1],
      [.27 * L1, .083, -.066, .052, -.052, 2.3],
      [.5 * L1, .091, -.073, .054, -.054, 2.35],
      [.76 * L1, .085, -.074, .054, -.054, 2.3],
      ...jointSocket(L1, .078, .072, .058, .058, 2.2, { leanBottom: .050 }),
    ],
  });
  builder.tube({
    bone: bone + 1, sides, spacing, sculpt: ridge(.24), paint: paintSegment(L2, .8),
    stations: [
      ...jointBall(.062, .062, .058, .046),
      [0, .062, -.055, .046, -.046, 2],
      [.28 * L2, .069, -.053, .050, -.050, 2.2],
      [.62 * L2, .078, -.058, .055, -.055, 2.3],
      ...jointSocket(L2, .073, .062, .056, .056, 2.2, { leanBottom: .046 }),
    ],
  });
  builder.tube({
    bone: bone + 2, sides, spacing, sculpt: ridge(.2), paint: paintSegment(L3, .9),
    stations: [
      ...jointBall(.057, .057, .052, .044),
      [0, .057, -.050, .044, -.044, 2],
      [.20 * L3, .063, -.050, .046, -.046, 2.2],
      [.48 * L3, .066, -.055, .046, -.046, 2.3],
      [.76 * L3, .058, -.051, .043, -.043, 2.3],
      ...jointSocket(L3, .051, .047, .041, .041, 2.1, { leanBottom: .034 }),
    ],
  });
  // pointed toe, bent down a little, with a shallow groove along both sides
  builder.tube({
    bone: bone + 3, sides: builder.ring(14, 6), spacing: .06,
    stations: [
      ...jointBall(.040, .040, .037, .031),
      [0, .040, -.036, .031, -.031, 2],
      [.08 * L4, .043, -.037, .032, -.032, 2.1],
      [.25 * L4, .042, -.034, .030, -.030, 2.2],
      [.5 * L4, .033, -.026, .024, -.024, 2.2],
      [.74 * L4, .021, -.017, .016, -.016, 2.1],
      [.91 * L4, .010, -.008, .008, -.008, 2],
      [L4, 0, 0, 0, 0, 2],
    ],
    sculpt: (point, x, up) => {
      const u = clamp(x / L4);
      point[1] -= .045 * u * u;
      point[2] *= 1 - .22 * bell(up / .3) * smoothstep(.08, .3, u) * (1 - smoothstep(.6, .95, u));
    },
    paint: (x, up, front, zone) => {
      const u = x / L4;
      brush.fill(COLORS.orangeLight);
      brush.mix(COLORS.limbTop, smoothstep(-.4, .6, up) * .7);
      brush.mix(COLORS.orange, .55 * (1 - smoothstep(.05, .32, u)));
      brush.mix(COLORS.tipBrown, smoothstep(.55, .95, u));
      if (zone < 1) brush.shade(.8);
      brush.finish(.5 * (1 - u), .95, 0, .3);
    },
  });
}

/** The last pair of legs is for swimming: its two outer segments are flat, like a paddle. */
// prettier-ignore
function buildSwimLeg(builder) {
  const sides = builder.ring(16, 6);
  const bone = BONE_SWIM_LEG;
  const [L1, L2, L3, L4] = SWIM_LEG_SEGMENTS;
  const spacing = .055;
  builder.tube({
    bone, sides, spacing, sculpt: ridge(.2), paint: paintSegment(L1),
    stations: [
      ...jointBall(.048, .048, .046, .040),
      [0, .048, -.046, .040, -.040, 2],
      [.12 * L1, .058, -.052, .045, -.045, 2.1],
      [.45 * L1, .082, -.070, .052, -.052, 2.3],
      [.78 * L1, .078, -.070, .052, -.052, 2.3],
      ...jointSocket(L1, .072, .068, .055, .055, 2.2, { leanBottom: .040 }),
    ],
  });
  builder.tube({
    bone: bone + 1, sides, spacing, paint: paintSegment(L2, .8),
    stations: [
      ...jointBall(.056, .056, .054, .044),
      [0, .056, -.052, .044, -.044, 2],
      [.45 * L2, .068, -.058, .046, -.046, 2.2],
      ...jointSocket(L2, .067, .062, .046, .046, 2.2, { leanBottom: .032 }),
    ],
  });
  builder.tube({
    bone: bone + 2, sides, spacing, paint: paintSegment(L3, .8),
    stations: [
      ...jointBall(.050, .050, .050, .034),
      [0, .050, -.050, .034, -.034, 2],
      [.25 * L3, .070, -.066, .032, -.032, 2.1],
      [.58 * L3, .084, -.080, .028, -.028, 2.1],
      ...jointSocket(L3, .072, .070, .029, .029, 2, { leanBottom: .010, wall: .007 }),
    ],
  });
  /** Section of the paddle at u (0–1): half-width and half-thickness as factors. */
  const paddle = (u, width, thickness) =>
    [u * L4, width * .100, -width * .100, thickness * .015, -thickness * .015, 2];
  builder.tube({
    bone: bone + 3, sides, spacing: .05,
    stations: [
      station([-.050, 0, 0, 0, 0, 2], { zone: 0 }),
      station([-.024, .040, -.040, .017, -.017, 2], { zone: 0 }),
      paddle(0, .50, 1.35),
      paddle(.08, .60, 1.4),
      paddle(.24, .86, 1.3),
      paddle(.46, 1, 1.05),
      paddle(.68, .93, .85),
      paddle(.85, .66, .65),
      paddle(.95, .36, .5),
      paddle(1, 0, 0),
    ],
    sculpt: (point, x, up) => {
      const u = clamp(x / L4);
      point[2] += .012 * Math.sin(PI * u) * (1 - Math.abs(up)) - .010 * u * u;
    },
    paint: (x, up) => {
      const u = x / L4;
      brush.fill(COLORS.limbTop);
      brush.mix(COLORS.limbTopLight, .5 * bell(up / .25));
      brush.mix(COLORS.orangeLight, .6 * smoothstep(.45, .98, Math.abs(up)) * smoothstep(.05, .3, u));
      brush.mix(COLORS.orange, .55 * (1 - smoothstep(.03, .25, u)));
      brush.finish(1, .95, 0, .3);
    },
  });
}

/** Short fixed tube that grows out of the body; its mouth holds the first joint ball of a limb. */
// prettier-ignore
function buildLimbBase(builder, { at, direction, height, width, length }) {
  const h = height;
  const w = width;
  builder.tube({
    bone: BONE_BODY, sides: builder.ring(14, 6), spacing: .09, placement: placementAt(at, direction),
    stations: [
      [-length - h * .5, 0, 0, 0, 0, 2],
      [-length - h * .3, h * .62, -h * .62, w * .62, -w * .62, 2],
      [-length, h * .92, -h * .92, w * .95, -w * .95, 2],
      station([-length * .56, h * 1.02, -h * 1.0, w * 1.05, -w * 1.05, 2], { fineOnly: true }),
      station([-length * .50, h * .93, -h * .92, w * .97, -w * .97, 2], { fineOnly: true }), // a ring-shaped seam
      [-length * .42, h * 1.02, -h * 1.0, w * 1.05, -w * 1.05, 2],
      ...jointSocket(0, h, h, w, w, 2, { lip: .012, leanBottom: h * .25 }),
    ],
    paint: (x, up, front, zone) => {
      brush.fill(COLORS.creamDark);
      brush.mix(COLORS.orange, .5 * smoothstep(-.06, .0, x));
      brush.mix(COLORS.limbTopLight, .5 * smoothstep(-.1, .8, up));
      paintCavity(zone);
      brush.shade(.9);
      brush.finish(.4, glossOutside(zone, .8), 0, .3);
    },
  });
}

function buildLegs(builder) {
  for (let leg = 0; leg < 3; leg++) {
    const start = builder.mark();
    buildWalkingLeg(builder, leg);
    builder.mirrorSince(start);
  }
  const swimLeg = builder.mark();
  buildSwimLeg(builder);
  builder.mirrorSince(swimLeg);

  const bases = builder.mark();
  HIPS.forEach((at, leg) => {
    const azimuth = [16, -6, -36][leg] * DEG;
    const direction = [Math.cos(azimuth), 0.16, Math.sin(azimuth)];
    buildLimbBase(builder, { at, direction, height: 0.062, width: 0.054, length: 0.2 });
  });
  buildLimbBase(builder, {
    at: SWIM_HIP,
    direction: [0.75, 0.2, -0.65],
    height: 0.06,
    width: 0.052,
    length: 0.16,
  });
  buildLimbBase(builder, {
    at: SHOULDER,
    direction: [0.97, 0.05, 0.24],
    height: 0.112,
    width: 0.104,
    length: 0.28,
  });
  builder.mirrorSince(bases);
}

// ───────────────────────── Claws
/** Lengths of arm and wrist, and the hinge of the movable finger on the palm [x, y]. */
const CLAW = { arm: 0.42, wrist: 0.24, hinge: [0.572, 0.11] };

/** Swell function that makes a part thicker, and longer by `lengthFactor`. */
const thicker =
  (factor, lengthFactor = 1) =>
  ([x, top, bottom, front, back, ...shape]) => [
    x * lengthFactor,
    top * factor,
    bottom * factor,
    front * factor,
    back * factor,
    ...shape,
  ];

/**
 * A spine or a tooth.
 * @param {object} spine
 *   at, direction, up: see placementAt; length and radius in units; radiusZ if it is wider across;
 *   blunt: 0 = sharp spine, 1 = rounded tooth.
 */
// prettier-ignore
function addSpine(builder, { bone, at, direction, up, length, radius, radiusZ = radius, blunt = 0,
  color = COLORS.orangeLight, tipColor = COLORS.tipBrown }) {
  const middle = lerp(.60, .88, blunt);
  const nearTip = lerp(.24, .56, blunt);
  const row = (x, k) => [x, radius * k, -radius * k, radiusZ * k, -radiusZ * k, 2];
  builder.tube({
    bone, sides: 8, spacing: .2, openStart: true, placement: placementAt(at, direction, up),
    stations: [
      row(-radius * .7, 1.12),
      row(length * .16, .94),
      row(length * .52, middle),
      row(length * .84, nearTip),
      [length, 0, 0, 0, 0, 2],
    ],
    paint: (x) => {
      brush.fill(color);
      // a sharp spine is dark at the tip, a blunt tooth at its root
      brush.mix(tipColor, blunt ? .5 * smoothstep(.1, 1, 1 - x / length) : .8 * smoothstep(.45, 1, x / length));
      brush.finish(.1, 1, 0, 0);
    },
  });
}

/** Paint for arm and wrist. */
const paintArm = (length) => (x, up, front, zone) => {
  const u = x / length;
  brush.fill(COLORS.orange);
  brush.mix(COLORS.orangeLight, 0.5 * smoothstep(0.1, 0.9, front));
  brush.mix(COLORS.limbTop, 0.88 * smoothstep(-0.35, 0.45, up));
  brush.mix(COLORS.limbTopLight, 0.25 * smoothstep(0.6, 1, up));
  brush.mix(COLORS.orange, 0.65 * smoothstep(0.82, 0.98, u));
  brush.mix(COLORS.orange, 0.4 * (1 - smoothstep(0, 0.2, u)));
  paintMembrane(zone, smoothstep(0, 0.8, front), 0.85);
  paintCavity(zone);
  brush.finish(0.75 * (1 - smoothstep(0.8, 1, u)), glossOutside(zone, 1), 0, 0.4);
};

/** Arm: a prism with round edges and three spines on its front edge. */
// prettier-ignore
function buildClawArm(builder, bone, sides) {
  const length = CLAW.arm;
  builder.tube({
    bone, sides, spacing: .06, swell: thicker(1.2), paint: paintArm(length),
    stations: [
      ...jointBall(.092, .098, .095, .092),
      [0, .098, -.095, .092, -.090, 2.1],
      [.045, .103, -.098, .092, -.092, 2.2],
      [.15, .118, -.108, .104, -.098, 2.5],
      [.28, .131, -.118, .117, -.106, 2.6],
      ...jointSocket(length, .132, .121, .121, .112, 2.4, { leanFront: .062, wall: .012 }),
    ],
  });
  if (!builder.fine) return;
  for (const [x, spine] of [[.13, .036], [.225, .044], [.315, .050]]) {
    addSpine(builder, { bone, at: [x, .015, .098 + (x - .13) * .08], direction: [.6, .05, 1], length: spine, radius: .018 });
  }
  addSpine(builder, { bone, at: [.335, .108, -.070], direction: [.45, 1, -.5], length: .034, radius: .015 });
}

/** Wrist: a short block with a long spine at its inner corner. */
// prettier-ignore
function buildClawWrist(builder, bone, sides) {
  const length = CLAW.wrist;
  builder.tube({
    bone, sides, spacing: .05, swell: thicker(1.24), paint: paintArm(length),
    stations: [
      ...jointBall(.106, .114, .108, .106, .100),
      [0, .114, -.106, .104, -.100, 2.1],
      [.05, .134, -.115, .112, -.114, 2.3],
      [.115, .153, -.127, .128, -.130, 2.4],
      ...jointSocket(length, .144, .126, .127, .122, 2.3, { leanFront: .070, wall: .012 }),
    ],
  });
  if (!builder.fine) return;
  addSpine(builder, { bone, at: [.085, .035, .112], direction: [.45, .16, 1], length: .080, radius: .028 });
  addSpine(builder, { bone, at: [.175, .118, -.075], direction: [.7, .8, -.35], length: .036, radius: .016 });
  addSpine(builder, { bone, at: [.170, -.02, -.124], direction: [.75, -.05, -.8], length: .034, radius: .016 });
}

// Palm and fixed finger in one piece: upper edge, lower edge, inner face (+z), outer face (-z).
// prettier-ignore
const PALM_STATIONS = [
  ...jointBall(.110, .124, .115, .104, .110),
  [0, .126, -.116, .100, -.112, 2.05],
  [.05, .160, -.134, .096, -.126, 2.1],
  [.11, .200, -.160, .102, -.142, 2.2],
  [.18, .230, -.184, .112, -.155, 2.25],
  [.27, .250, -.204, .121, -.164, 2.25],
  [.37, .254, -.215, .124, -.165, 2.25],
  [.46, .244, -.217, .119, -.156, 2.2],
  [.53, .218, -.212, .110, -.143, 2.2],
  [.58, .170, -.204, .101, -.127, 2.2],
  [.62, .104, -.195, .092, -.112, 2.2],
  [.655, .044, -.185, .084, -.100, 2.2],
  [.69, .012, -.175, .077, -.091, 2.2],
  [.75, -.006, -.161, .068, -.079, 2.2],
  [.83, -.012, -.141, .055, -.064, 2.2],
  [.91, -.008, -.112, .040, -.047, 2.1],
  [.97, .006, -.078, .026, -.030, 2],
  [1.005, .016, -.046, .015, -.017, 2],
  [1.022, .008, .008, 0, 0, 2],
];

function buildClawPalm(builder, bone) {
  const [hingeX, hingeY] = CLAW.hinge;
  builder.tube({
    bone,
    sides: builder.ring(32, 8),
    spacing: 0.042,
    stations: PALM_STATIONS,
    swell: ([x, top, bottom, front, back, power]) => {
      const w = lerp(1.36, 1.2, smoothstep(0.55, 0.9, x)) * lerp(0.86, 1, smoothstep(-0.05, 0.12, x));
      return [x * 1.05, top * w, bottom * w, front * w * 1.06, back * w * 1.06, power];
    },
    // a groove along the fixed finger, and a palm that is narrower at the top
    sculpt: (point, x, up, front) => {
      const onFinger = smoothstep(0.6, 0.74, x) * (1 - smoothstep(0.9, 1, x));
      const depth = front < 0 ? 1 : 0.7;
      point[2] -= Math.sign(point[2]) * 0.01 * depth * onFinger * bell((up + 0.05) / 0.3);
      point[2] *= 1 - 0.16 * smoothstep(0.45, 1, up) * (1 - smoothstep(0.5, 0.62, x));
    },
    paint: (x, up, front, zone, p) => {
      const high = smoothstep(-0.2, 0.11, p[1]);
      brush.fill(COLORS.orange);
      brush.mix(COLORS.orangeLight, 0.55 * smoothstep(-0.1, 0.9, front));
      brush.mix(
        COLORS.limbTop,
        0.94 * high * (1 - smoothstep(0.4, 0.7, x)) * (1 - 0.35 * smoothstep(0, 1, front)),
      );
      brush.mix(COLORS.cream, 0.6 * smoothstep(0.25, 1, -up) * (1 - smoothstep(0.55, 0.85, x)));
      brush.mix(COLORS.orangeDark, 0.55 * smoothstep(0.62, 0.92, x));
      brush.mix(COLORS.tipBrown, 0.75 * smoothstep(0.9, 1.03, x));
      paintMembrane(zone, smoothstep(0, 0.8, front), 0.8);
      // a dark ring around the hinge of the finger
      const toHinge = Math.hypot(x - hingeX, p[1] - hingeY);
      brush.shade(1 - 0.45 * bell((toHinge - 0.098) / 0.03) * smoothstep(0.47, 0.56, x));
      brush.finish(0.8 * (1 - smoothstep(0.5, 0.8, x)), 1, 0, 0.4);
    },
  });
}

// Movable finger: a round knob on the hinge (z axis); its lower edge fits the fixed finger when closed.
// prettier-ignore
const FINGER_STATIONS = [
  [-.096, .004, .004, 0, 0, 2],
  [-.088, .040, -.034, .044, -.048, 2],
  [-.064, .073, -.068, .068, -.076, 2],
  [-.030, .094, -.090, .080, -.090, 2.1],
  [.010, .103, -.094, .083, -.093, 2.2],
  [.06, .110, -.087, .079, -.088, 2.2],
  [.11, .113, -.071, .073, -.081, 2.2],
  [.16, .112, -.059, .067, -.074, 2.2],
  [.24, .101, -.054, .055, -.061, 2.2],
  [.32, .078, -.042, .042, -.047, 2.2],
  [.39, .046, -.028, .029, -.032, 2.1],
  [.435, .018, -.023, .018, -.020, 2],
  [.462, -.008, -.026, .009, -.010, 2],
  [.474, -.021, -.021, 0, 0, 2],
];

function buildClawFinger(builder, bone) {
  builder.tube({
    bone,
    sides: builder.ring(24, 8),
    spacing: 0.042,
    stations: FINGER_STATIONS,
    swell: thicker(1.22, 1.04),
    sculpt: (point, x, up) => {
      const along = smoothstep(0.05, 0.14, x) * (1 - smoothstep(0.36, 0.45, x));
      point[2] -=
        Math.sign(point[2]) * 0.0065 * along * (bell((up - 0.1) / 0.22) - 0.3 * bell((up - 0.62) / 0.2));
    },
    paint: (x, up) => {
      brush.fill(COLORS.orange);
      brush.mix(COLORS.limbTop, 0.5 * smoothstep(0, 0.9, up) * (1 - smoothstep(0.05, 0.3, x)));
      brush.mix(COLORS.orangeDark, 0.6 * smoothstep(0.08, 0.35, x));
      brush.mix(COLORS.tipBrown, 0.8 * smoothstep(0.35, 0.474, x));
      brush.shade(lerp(0.62, 1, smoothstep(-0.05, 0.05, x)));
      brush.finish(0.35, 1, 0, 0.3);
    },
  });
}

/** Rounded teeth on both cutting edges, and three spines on the palm. */
// prettier-ignore
function addClawTeeth(builder, palm, finger) {
  // the tiny addition keeps x increasing where two stations of the joint ball share the same x
  const fixedEdge = monotoneCurve(PALM_STATIONS.map((row, i) => i * 1e-6 + row[0]), PALM_STATIONS.map((row) => row[1]));
  const movingEdge = monotoneCurve(FINGER_STATIONS.map((row) => row[0]), FINGER_STATIONS.map((row) => row[2]));
  const tooth = { up: [1, 0, 0], blunt: 1, color: COLORS.ivory, tipColor: COLORS.orangeDark };
  for (const [x, r] of [[.712, .015], [.750, .020], [.796, .019], [.840, .016], [.880, .013], [.915, .010]]) {
    addSpine(builder, { ...tooth, bone: palm, at: [x, fixedEdge(x) - .004, -.004], direction: [.10, 1, 0],
      length: r * .95, radius: r, radiusZ: r * 1.25 });
  }
  for (const [x, r] of [[.128, .017], [.182, .020], [.228, .018], [.270, .015], [.308, .012], [.342, .010]]) {
    addSpine(builder, { ...tooth, bone: finger, at: [x, movingEdge(x) + .004, -.004], direction: [.10, -1, 0],
      length: r * .92, radius: r, radiusZ: r * 1.25 });
  }
  addSpine(builder, { bone: palm, at: [.488, .226, .050], direction: [.8, .62, .12], length: .044, radius: .019 });
  addSpine(builder, { bone: palm, at: [.482, .218, -.072], direction: [.8, .62, -.18], length: .044, radius: .019 });
  addSpine(builder, { bone: palm, at: [.07, .135, -.112], direction: [-.1, .7, -1], length: .032, radius: .017 });
}

function buildClaw(builder) {
  const start = builder.mark();
  const sides = builder.ring(24, 8);
  buildClawArm(builder, BONE_CLAW, sides);
  buildClawWrist(builder, BONE_CLAW + 1, sides);
  buildClawPalm(builder, BONE_CLAW + 2);
  buildClawFinger(builder, BONE_CLAW + 3);
  if (builder.fine) addClawTeeth(builder, BONE_CLAW + 2, BONE_CLAW + 3);
  builder.mirrorSince(start);
}

// ───────────────────────── Eyes, feelers and mouth
/** Foot of the left eye stalk, relative to the middle of the body. */
const EYE_FOOT = [0.3, 0.012, 0.385];

/** Eye stalk with the black eye at its end. */
// prettier-ignore
function buildEye(builder) {
  const round = (x, radius) => [x, radius, -radius, radius, -radius, 2];
  builder.tube({
    bone: BONE_EYE, sides: builder.ring(22, 8), spacing: .02, openStart: true,
    stations: [
      round(-.05, .028), round(0, .038), round(.03, .034), round(.060, .036), round(.080, .045),
      station(round(.088, .048), { fineOnly: true }),
      station(round(.092, .0475)), // the eye starts here
      round(.112, .0565), round(.134, .060), round(.158, .054), round(.177, .040), round(.189, .022),
      [.194, 0, 0, 0, 0, 2],
    ],
    paint: (x, up) => {
      if (x > .090) {
        brush.fill(COLORS.eyeBlack);
        brush.finish(0, 1, 1, 0);
        return;
      }
      brush.fill(COLORS.eyeStalk);
      brush.mix(COLORS.shellDark, .45 * smoothstep(-.4, .8, up));
      brush.mix(COLORS.ivory, .5 * smoothstep(.055, .085, x));
      brush.finish(.4, .9, 0, .3);
    },
  });
}

/** One bead of a feeler's base. */
// prettier-ignore
function addBead(builder, at, direction, radius, length) {
  const r = radius;
  builder.tube({
    bone: BONE_BODY, sides: 8, spacing: .05, placement: placementAt(at, direction),
    stations: [
      [0, 0, 0, 0, 0, 2],
      [length * .08, r * .8, -r * .8, r * .8, -r * .8, 2],
      [length * .5, r, -r, r, -r, 2.2],
      [length * .9, r * .86, -r * .86, r * .86, -r * .86, 2],
      [length, 0, 0, 0, 0, 2],
    ],
    paint: () => {
      brush.fill(COLORS.rim);
      brush.mix(COLORS.limbTop, .35);
      brush.finish(.6, .9, 0, .3);
    },
  });
}

/** Thin feeler; `bend` is how far its tip curves up (+) or down (-). */
// prettier-ignore
function addFeeler(builder, { at, direction, length, radius, bend }) {
  const r = radius;
  builder.tube({
    bone: BONE_BODY, sides: 6, spacing: .035, openStart: true, placement: placementAt(at, direction),
    stations: [
      [0, r, -r, r, -r, 2],
      [length * .3, r * .8, -r * .8, r * .8, -r * .8, 2],
      [length * .7, r * .5, -r * .5, r * .5, -r * .5, 2],
      [length, 0, 0, 0, 0, 2],
    ],
    sculpt: (point, x) => {
      const u = clamp(x / length);
      point[1] += bend * u * u;
      point[0] -= Math.abs(bend) * .35 * u * u;
    },
    paint: (x) => {
      brush.fill(COLORS.rim);
      brush.mix(COLORS.tipBrown, .7 * smoothstep(.1, 1, x / length));
      brush.finish(0, .8, 0, 0);
    },
  });
}

/**
 * Flat plate of the mouth cover, hanging down from `at`. startWidth and endWidth are half-widths; `follow` bends
 * its lower end back along the wall of the body; `olive` is the amount of green.
 */
// prettier-ignore
function addMouthPlate(builder, { at, direction, length, startWidth, endWidth, thickness, follow, olive = .5 }) {
  const w1 = startWidth;
  const w2 = endWidth;
  const d = thickness;
  builder.tube({
    bone: BONE_BODY, sides: 16, spacing: .05, placement: placementAt(at, direction, [1, 0, 0]),
    stations: [
      [0, 0, 0, 0, 0, 2],
      [.005, w1 * .80, -w1 * .80, d * .45, -d, 2.8],
      [length * .16, w1, -w1, d * .9, -d, 3],
      [length * .6, w2, -w2, d, -d, 3],
      [length - .010, w2 * .82, -w2 * .82, d * .6, -d, 2.8],
      [length, 0, 0, 0, 0, 2],
    ],
    sculpt: (point, x) => {
      const u = clamp(x / length);
      point[2] -= follow * u * u;
    },
    paint: (x, up) => {
      brush.fill(COLORS.creamDark);
      brush.mix(COLORS.limbBelow, .4);
      brush.mix(COLORS.limbTop, olive);
      // dark along the outline, so that the plates read as separate pieces
      brush.shade(1 - .42 * smoothstep(.72, 1, Math.abs(up)) - .30 * (1 - smoothstep(0, .10, x / length)) - .25 * smoothstep(.9, 1, x / length));
      brush.finish(1, .9, 0, .5);
    },
  });
}

// prettier-ignore
function buildFace(builder) {
  const start = builder.mark();
  buildEye(builder);
  if (builder.fine) {
    // long feeler on two beads; of the short feelers only two folded beads under the forehead are visible
    addBead(builder, [.222, -.012, .395], [.10, .05, 1], .020, .062);
    addBead(builder, [.228, -.010, .450], [.35, .20, .9], .0145, .040);
    addFeeler(builder, { at: [.241, -.003, .482], direction: [.62, .38, .78], length: .36, radius: .0058, bend: -.15 });
    addBead(builder, [.075, .000, .400], [.35, -.05, 1], .021, .060);
    addBead(builder, [.098, -.006, .448], [.9, -.25, .35], .012, .046);
    // the doors over the mouth: lower plate, upper plate, outer rod, and a small piece in the middle
    addMouthPlate(builder, { at: [.0515, -.066, .404], direction: [0, -.96, -.27], length: .150,
      startWidth: .049, endWidth: .043, thickness: .022, follow: .045 });
    addMouthPlate(builder, { at: [.0525, .000, .417], direction: [.02, -1, -.16], length: .068,
      startWidth: .042, endWidth: .048, thickness: .021, follow: 0 });
    addMouthPlate(builder, { at: [.1185, -.004, .404], direction: [-.04, -.97, -.24], length: .190,
      startWidth: .017, endWidth: .013, thickness: .016, follow: .05, olive: .65 });
    addMouthPlate(builder, { at: [.024, -.002, .435], direction: [.10, -1, -.08], length: .058,
      startWidth: .012, endWidth: .009, thickness: .010, follow: 0, olive: .3 });
  }
  builder.mirrorSince(start);
}

// ───────────────────────── Geometry, shared by all crabs with the same detail
const geometryCache = new Map();

function crabGeometry(detail) {
  const level = clamp(Math.round(detail * 20) / 20, 0.25, 1);
  if (!geometryCache.has(level)) {
    const builder = new MeshBuilder(level, mirrorBone);
    buildBody(builder);
    buildClaw(builder);
    buildLegs(builder);
    buildFace(builder);
    geometryCache.set(level, builder.toGeometry());
  }
  return geometryCache.get(level);
}

// ───────────────────────── Key poses: [azimuth, elevation, roll] in degrees per segment, see packKeyPoses
// Claw: arm, wrist, palm. `pose` picks between them with nine weights, in this order.
// prettier-ignore
const CLAW_POSES = packKeyPoses([
  [[16, 12, 0], [84, 5, 0], [152, -15, 10]],    // 0 folded in front of the face
  [[42, 4, 0], [76, 12, 0], [103, 10, 0]],      // 1 reaching forwards
  [[40, 16, 0], [58, 50, 0], [78, 62, 8]],      // 2 raised high
  [[10, -2, 0], [40, 4, 0], [82, 1, 4]],        // 3 folded, spread
  [[12, 9, 0], [32, 25, 0], [52, 24, 6]],       // 4 reaching, spread
  [[8, 17, 0], [12, 50, 6], [26, 58, 16]],      // 5 raised high, spread wide
  [[34, 0, 0], [66, -2, 30], [108, -1, 78]],    // 6 limp on the ground
  [[50, -26, 0], [74, -50, 0], [92, -66, 0]],   // 7 dangling, swung forwards
  [[34, -14, 0], [52, -36, 0], [66, -54, 0]],   // 8 dangling, swung back
]);
// Swimming leg: four segments.
// prettier-ignore
const SWIM_LEG_POSES = packKeyPoses([
  [[-36, 20, 8], [-50, 34, 30], [-76, 12, 62], [-98, -8, 80]],         // 0 standing
  [[-30, -6, 10], [-46, -8, 40], [-66, -6, 74], [-82, 2, 88]],         // 1 limp
  [[-44, -26, 0], [-62, -44, 20], [-88, -58, 40], [-108, -66, 52]],    // 2 dangling
  [[-30, 12, 10], [-40, 8, 40], [-52, -4, 66], [-64, -14, 84]],        // 3 fanning water
]);

/** Where the toes of the left walking legs stand, [x, z] on the ground. */
const FOOTPRINTS = {
  standing: [
    [1.175, 0.37],
    [1.285, -0.1],
    [1.095, -0.62],
  ],
  limp: [
    [1.36, 0.54],
    [1.5, -0.14],
    [1.29, -0.82],
  ],
};
/** Dangling walking legs, in degrees: [azimuth, elevation of the four segments]. */
const DANGLING_LEGS = [
  [34, -12, -46, -82, -104],
  [0, -8, -40, -76, -100],
  [-34, -14, -48, -84, -106],
];
/** Offset of each leg in the gait, in cycles: neighbours and opposite legs never lift together. */
const GAIT_OFFSET = { left: [0, 0.5, 0.06], right: [0.5, 0, 0.56] };
/** Part of a gait cycle in which the foot is on the ground. */
const STANCE = 0.6;
const STEP_LENGTH = 0.4;
const STEP_HEIGHT = 0.13;

/** How far the places where limbs start move out, per unit of `swell`, along x, y, z. */
const SWELL_HIP = [0.15, 0.28, 0.12];

// ───────────────────────── Posing
// Scratch values. They are filled and used within one call of pose and never carry anything over to the next.
const body = createTransform();
const segment = createTransform();
const weights = new Float64Array(9);
const joint = [0, 0, 0];
/** Walking leg: azimuth and the elevation of the four segments, in radians. */
const legAngles = { azimuth: 0, elevation: [0, 0, 0, 0] };

const setJoint = (x, y, z) => {
  joint[0] = x;
  joint[1] = y;
  joint[2] = z;
};

/** Writes the current segment, starting at the current joint, and moves the joint to its far end. */
function writeLink(bones, bone, mirror, length) {
  setOrigin(segment, joint[0], joint[1], joint[2]);
  writeBone(bones, bone, body, segment, mirror);
  joint[0] += segment[0] * length;
  joint[1] += segment[1] * length;
  joint[2] += segment[2] * length;
}

/** Body height, pitch, roll and yaw. */
function poseBody(bones, s, yawOffset) {
  const threat = ((s.clawL + s.clawR) * 0.5) ** 2 * (0.55 + 0.45 * s.spread) * (1 - s.limp);
  const gait = s.step * TAU;
  const height =
    lerp(0.4, 0.275, s.limp) + 0.045 * threat + s.walk * 0.014 * Math.sin(gait * 2) + s.swell * 0.1;
  const pitch =
    -(lerp(6, -1, s.limp) + 13 * threat + s.dangle * 6 + s.walk * 1.2 * Math.sin(gait * 2 + 1)) * DEG;
  const roll =
    (s.walk * 2.2 * Math.sin(gait) +
      (s.clawL - s.clawR) * 3.5 * (1 - s.limp) +
      s.dangle * 3 * Math.sin(s.swing * TAU) +
      s.limp * 2.5) *
    DEG;
  const yaw = (s.walk * 1.8 * Math.cos(gait) + yawOffset * 3) * DEG;

  const cx = Math.cos(pitch);
  const sx = Math.sin(pitch);
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cz = Math.cos(roll);
  const sz = Math.sin(roll);
  body[0] = cy * cz + sy * sx * sz;
  body[1] = cx * sz;
  body[2] = -sy * cz + cy * sx * sz;
  body[3] = -cy * sz + sy * sx * cz;
  body[4] = cx * cz;
  body[5] = sy * sz + cy * sx * cz;
  body[6] = sy * cx;
  body[7] = -sx;
  body[8] = cy * cx;
  setOrigin(body, 0, height, 0);

  aimTransform(segment, 1, 0, 0);
  setOrigin(segment, 0, 0, 0);
  writeBone(bones, BONE_BODY, body, segment, false);
  writeBone(bones, BONE_CARAPACE, body, segment, false);
}

/** Eye: upright, looking sideways, or folded into its socket. side: 0 = left, 1 = right. */
function poseEye(bones, s, side, offset) {
  const folded = clamp(s.eyesShut + s.limp * 0.62);
  const sign = side ? -1 : 1;
  const azimuth = (lerp(58, 8, folded) - s.look * sign * 34 * (1 - 0.6 * folded) + offset * 8) * DEG;
  const elevation = (lerp(56, 2, folded) - Math.abs(s.look) * 5 + offset * 5) * DEG;
  aimTransform(segment, Math.cos(azimuth), Math.sin(azimuth), elevation);
  setOrigin(
    segment,
    EYE_FOOT[0] * (1 + 0.15 * s.swell),
    EYE_FOOT[1] + 0.02 * s.swell - 0.012 * folded,
    EYE_FOOT[2] * (1 + 0.11 * s.swell),
  );
  writeBone(bones, BONE_EYE + side, body, segment, side === 1);
}

function poseClaw(bones, s, side) {
  const raised = side ? s.clawR : s.clawL;
  const open = side ? s.pinchR : s.pinchL;
  const { spread, limp, dangle, swell } = s;

  // a parabola through "folded" (raised 0), "reaching" (0.5) and "raised high" (1)
  const folded = 2 * (raised - 0.5) * (raised - 1);
  const reaching = -4 * raised * (raised - 1);
  const high = 2 * raised * (raised - 0.5);
  const active = (1 - limp) * (1 - dangle);
  const forwards = 0.5 + 0.5 * Math.sin((s.swing + side * 0.5) * TAU);
  weights[0] = folded * (1 - spread) * active;
  weights[1] = reaching * (1 - spread) * active;
  weights[2] = high * (1 - spread) * active;
  weights[3] = folded * spread * active;
  weights[4] = reaching * spread * active;
  weights[5] = high * spread * active;
  weights[6] = limp * (1 - dangle);
  weights[7] = dangle * forwards;
  weights[8] = dangle * (1 - forwards);

  const bone = BONE_CLAW + side * 4;
  const mirror = side === 1;
  setJoint(
    lerp(SHOULDER[0], SHOULDER[0] * 1.15, swell),
    lerp(SHOULDER[1], SHOULDER[1] * 1.28, swell),
    lerp(SHOULDER[2], SHOULDER[2] * 1.12, swell),
  );
  blendKeyPoses(CLAW_POSES, 0, weights, segment);
  writeLink(bones, bone, mirror, CLAW.arm);
  blendKeyPoses(CLAW_POSES, 1, weights, segment);
  writeLink(bones, bone + 1, mirror, CLAW.wrist);
  blendKeyPoses(CLAW_POSES, 2, weights, segment);
  writeLink(bones, bone + 2, mirror, 0);
  poseFinger(bones, bone + 3, mirror, open, swell);
}

/** Movable finger: the palm (current segment and joint) turned around the hinge. open: 0–1. */
function poseFinger(bones, bone, mirror, open, swell) {
  const angle = (-12.6 + 54 * open * Math.sqrt(open)) * DEG;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const hingeX = CLAW.hinge[0] * (1 + 0.05 * swell);
  const hingeY = CLAW.hinge[1] * (1 + 0.36 * swell);
  for (let i = 0; i < 3; i++) {
    const x = segment[i];
    const y = segment[i + 3];
    segment[i + 9] = joint[i] + x * hingeX + y * hingeY;
    segment[i] = x * cos + y * sin;
    segment[i + 3] = y * cos - x * sin;
  }
  writeBone(bones, bone, body, segment, mirror);
}

/**
 * Walking leg on the ground: finds where the toe stands, then the joint angles that reach it.
 * Fills legAngles; the current joint must be the hip.
 */
function solveStandingLeg(s, side, leg, gaitPhase, offset) {
  const sign = side ? -1 : 1;
  const { limp, walk, swell } = s;

  // the foot stays on the ground and slides back during the stance, then lifts and swings forwards
  const phase = gaitPhase - Math.floor(gaitPhase);
  let slide;
  let lift = 0;
  if (phase < STANCE) {
    slide = 0.5 - phase / STANCE;
  } else {
    const q = (phase - STANCE) / (1 - STANCE);
    slide = -0.5 + q * q * (3 - 2 * q);
    lift = Math.sin(q * PI);
  }
  const standing = FOOTPRINTS.standing[leg];
  const limpFoot = FOOTPRINTS.limp[leg];
  const footX =
    sign * (lerp(standing[0], limpFoot[0], limp) + offset * 0.05 + swell * 0.06) +
    Math.cos(s.heading) * slide * STEP_LENGTH * walk;
  const footY = lift * STEP_HEIGHT * walk - body[10];
  const footZ =
    lerp(standing[1], limpFoot[1], limp) + offset * 0.05 + Math.sin(s.heading) * slide * STEP_LENGTH * walk;

  // the foot in body coordinates (left side), then in the upright plane through hip and foot
  const dx = sign * (body[0] * footX + body[1] * footY + body[2] * footZ) - joint[0];
  const dy = body[3] * footX + body[4] * footY + body[5] * footZ - joint[1];
  const dz = body[6] * footX + body[7] * footY + body[8] * footZ - joint[2];
  const reach = Math.sqrt(dx * dx + dz * dz);
  const scale = LEG_SCALE[leg];
  const l1 = LEG_SEGMENTS[0] * scale;
  const l2 = LEG_SEGMENTS[1] * scale;
  const l3 = LEG_SEGMENTS[2] * scale;
  const l4 = LEG_SEGMENTS[3] * scale;

  // The toe keeps a fixed slope and the bend between segments 2 and 3 is fixed too, which leaves a triangle:
  // segment 1, segments 2 + 3 as one bar, and the line from the hip to the ankle.
  const toe = lerp(-72, -14, limp) * DEG;
  const bend = lerp(48, 10, limp) * DEG;
  const ankleX = reach - l4 * Math.cos(toe);
  const ankleY = dy - l4 * Math.sin(toe);
  const bar = Math.sqrt(l2 * l2 + l3 * l3 + 2 * l2 * l3 * Math.cos(bend));
  const barTilt = Math.atan2(l3 * Math.sin(bend), l2 + l3 * Math.cos(bend));
  const line = clamp(
    Math.sqrt(ankleX * ankleX + ankleY * ankleY),
    Math.abs(l1 - bar) + 0.01,
    l1 + bar - 0.002,
  );
  const first =
    Math.atan2(ankleY, ankleX) +
    Math.acos(clamp((l1 * l1 + line * line - bar * bar) / (2 * l1 * line), -1, 1));
  const second = Math.atan2(ankleY - l1 * Math.sin(first), ankleX - l1 * Math.cos(first)) + barTilt;

  legAngles.azimuth = Math.atan2(dz, dx);
  legAngles.elevation[0] = first;
  legAngles.elevation[1] = second;
  legAngles.elevation[2] = second - bend;
  legAngles.elevation[3] = toe;
}

/** Blends legAngles towards a leg that hangs and swings freely. */
function blendDanglingLeg(dangle, leg, swingPhase) {
  const hanging = DANGLING_LEGS[leg];
  const upper = Math.sin(swingPhase * TAU);
  const lower = Math.sin(swingPhase * TAU - 1.1); // the outer segments follow a little later
  const { elevation } = legAngles;
  legAngles.azimuth = lerp(legAngles.azimuth, (hanging[0] + 7 * lower) * DEG, dangle);
  elevation[0] = lerp(elevation[0], (hanging[1] + 17 * upper) * DEG, dangle);
  elevation[1] = lerp(elevation[1], (hanging[2] + 22 * upper) * DEG, dangle);
  elevation[2] = lerp(elevation[2], (hanging[3] + 24 * lower) * DEG, dangle);
  elevation[3] = lerp(elevation[3], (hanging[4] + 24 * lower) * DEG, dangle);
}

/** The toe is modelled with a bend; turning it up by this many radians puts its point where the IK expects it. */
const TOE_CORRECTION = 0.135;

const setHip = (hip, swell) =>
  setJoint(
    hip[0] * (1 + SWELL_HIP[0] * swell),
    hip[1] * (1 + SWELL_HIP[1] * swell),
    hip[2] * (1 + SWELL_HIP[2] * swell),
  );

function poseWalkingLeg(bones, s, side, leg, offset) {
  const gaitOffset = (side ? GAIT_OFFSET.right : GAIT_OFFSET.left)[leg];
  setHip(HIPS[leg], s.swell);
  solveStandingLeg(s, side, leg, s.step + gaitOffset, offset);
  if (s.dangle > 0) blendDanglingLeg(s.dangle, leg, s.swing + gaitOffset + leg * 0.17);

  const cos = Math.cos(legAngles.azimuth);
  const sin = Math.sin(legAngles.azimuth);
  const bone = BONE_LEG + side * 12 + leg * 4;
  for (let j = 0; j < 4; j++) {
    aimTransform(segment, cos, sin, legAngles.elevation[j] + (j === 3 ? TOE_CORRECTION : 0));
    writeLink(bones, bone + j, side === 1, LEG_SEGMENTS[j] * LEG_SCALE[leg]);
  }
}

function poseSwimLeg(bones, s, side) {
  const { limp, dangle, walk } = s;
  const swinging = 0.5 + 0.5 * Math.sin((s.swing + side * 0.5) * TAU);
  weights[0] = (1 - limp) * (1 - dangle);
  weights[1] = limp * (1 - dangle);
  weights[2] = dangle * (0.35 + 0.65 * swinging);
  weights[3] = dangle * 0.65 * (1 - swinging);
  if (walk > 0) {
    // while walking it fans a little
    const fan = walk * 0.22 * (0.5 + 0.5 * Math.sin(s.step * TAU + side * PI)) * weights[0];
    weights[0] -= fan;
    weights[3] += fan;
  }
  setHip(SWIM_HIP, s.swell);
  for (let j = 0; j < 4; j++) {
    blendKeyPoses(SWIM_LEG_POSES, j, weights, segment);
    writeLink(bones, BONE_SWIM_LEG + side * 4 + j, side === 1, SWIM_LEG_SEGMENTS[j]);
  }
}

/** Contains the crab in every pose, so three.js never has to measure it again. In units, around the origin. */
const BOUNDS = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0.1), 2.6);

/**
 * Pose of a crab. Every field is optional; a field that is left out has its default, not its last value.
 * Values outside a range are clamped. "Raised", "open" and so on mean 1, the opposite means 0.
 *
 * @typedef {object} CrabPose
 * @property {number} [step=0] gait phase in cycles, any number. +1 is one full cycle of all legs. The feet do not
 *   slip if the group moves 0.67 × stride units along `heading` per cycle.
 * @property {number} [stride=0] size of the steps, 0–1.5; 0 = standing still. The step is up to 0.4 × stride units.
 * @property {number} [heading=0] walking direction in radians, seen from the crab: 0 = sideways to its left (+X),
 *   π/2 = forwards (+Z), π = sideways to its right. The body does not turn; crabs walk sideways.
 * @property {number} [limp=0] 0–1. 1 = exhausted: body on the ground, limbs slack, eyes half folded.
 * @property {number} [pale=0] 0–1. 1 = colours washed out.
 * @property {number} [clawL=0] left claw, 0–1: 0 = folded in front of the face, 0.5 = reaching out, 1 = raised high.
 * @property {number} [clawR=0] right claw, the same.
 * @property {number} [spread=0] 0–1. 1 = both claws spread wide to the sides. With raised claws: a threat.
 * @property {number} [pinchL=0.15] left pincer, 0–1: 0 = shut, 1 = wide open.
 * @property {number} [pinchR=0.15] right pincer, the same.
 * @property {number} [dangle=0] 0–1. 1 = legs hanging: the crab is carried or sinks. Raise the group yourself:
 *   the toes hang up to 0.81 units below its origin.
 * @property {number} [swing=0] phase in cycles of the dangling limbs; only visible while `dangle` > 0.
 * @property {number} [swell=0] 0–1.2. How fat it is; 1 = body 17 % wider and much rounder.
 * @property {number} [look=0] -1–1, eyes turn: 1 = to the crab's left (+X), -1 = to its right.
 * @property {number} [eyesShut=0] 0–1. 1 = eye stalks folded into their sockets.
 */

/**
 * Creates a crab. Size of seed 1 at rest, in units (1 = 100 mm): 2.71 wide with its legs, 2.33 deep with folded
 * claws, 0.73 high. The carapace alone is 1.54 wide and 1.06 deep; with claws raised the crab is 1.8 high. Other
 * seeds are up to 9 % smaller or 1 % larger.
 *
 * @param {object} [options]
 * @param {'hard' | 'soft'} [options.shell] 'soft' = just moulted: light, matt colours
 * @param {number} [options.detail] 0.25–1. Use 1 for close-ups and 0.4 for crabs in the background; spines,
 *   feelers and mouth parts exist only above 0.7.
 * @param {number} [options.seed] whole number ≥ 0; varies size, colour, posture and timing a little
 * @returns {{ group: THREE.Group, pose: (p?: CrabPose) => void }} Move and turn `group` freely. `pose` sets the
 *   whole pose from the numbers alone, so call it for every second t with values computed from t.
 */
export function createCrab({ shell = 'hard', detail = 1, seed = 1 } = {}) {
  const next = random(seed);
  next(); // the first number follows the seed too closely
  const size = 1 + (next() - 0.5) * 0.1;
  const brightness = 1 + (next() - 0.5) * 0.16;
  const warmth = (next() - 0.5) * 0.14;
  const timing = next();
  // small lasting offsets, so that no crab is perfectly symmetric: yaw, two eyes, six legs
  const offsets = Array.from({ length: 9 }, () => next() - 0.5);

  const skin = {
    pale: { value: 0 },
    soft: { value: shell === 'soft' ? 1 : 0 },
    tint: {
      value: new THREE.Vector3(brightness * (1 + warmth), brightness, brightness * (1 - warmth)),
    },
  };
  const mesh = createCreatureMesh(crabGeometry(detail), createSkinMaterial(skin), BOUNDS);
  mesh.scale.setScalar(size);
  const group = new THREE.Group();
  group.add(mesh);
  const { boneMatrices, boneTexture } = mesh.skeleton;

  /** @param {CrabPose} [p] */
  function pose({
    step = 0,
    stride = 0,
    heading = 0,
    limp = 0,
    pale = 0,
    clawL = 0,
    clawR = 0,
    spread = 0,
    pinchL = 0.15,
    pinchR = 0.15,
    dangle = 0,
    swing = 0,
    swell = 0,
    look = 0,
    eyesShut = 0,
  } = {}) {
    const s = {
      step: step + timing * 0.13,
      heading,
      limp: clamp(limp),
      clawL: clamp(clawL),
      clawR: clamp(clawR),
      spread: clamp(spread),
      pinchL: clamp(pinchL),
      pinchR: clamp(pinchR),
      dangle: clamp(dangle),
      swing: swing + timing * 0.17,
      swell: clamp(swell, 0, 1.2),
      look: clamp(look, -1, 1),
      eyesShut: clamp(eyesShut),
      walk: 0,
    };
    // a carried or exhausted crab does not walk
    s.walk = clamp(stride, 0, 1.5) * (1 - s.dangle) * (1 - s.limp);

    skin.pale.value = clamp(pale);
    mesh.morphTargetInfluences[0] = s.swell;
    mesh.boundingBox = null; // three.js measures it again if somebody asks for it
    poseBody(boneMatrices, s, offsets[0]);
    for (let side = 0; side < 2; side++) {
      poseEye(boneMatrices, s, side, offsets[1 + side]);
      poseClaw(boneMatrices, s, side);
      for (let leg = 0; leg < 3; leg++) {
        poseWalkingLeg(boneMatrices, s, side, leg, offsets[3 + leg + side * 3]);
      }
      poseSwimLeg(boneMatrices, s, side);
    }
    boneTexture.needsUpdate = true;
  }

  pose();
  return { group, pose };
}

/**
 * The empty shell that a crab leaves behind when it moults: pale, half transparent, slack on the ground with
 * folded eyes. It does not move, so there is no `pose`; place its `group` with position and rotation.
 * It has the size of a crab.
 * @param {object} [options]
 * @param {number} [options.detail] as in createCrab
 * @returns {{ group: THREE.Group }}
 */
export function createMoltShell({ detail = 1 } = {}) {
  const { group, pose } = createCrab({ detail, seed: 9 });
  const { material } = group.children[0];
  material.transparent = true;
  material.opacity = 0.5;
  pose({ limp: 0.8, pale: 1, eyesShut: 1, clawL: 0.1, clawR: 0.1, pinchL: 0.2, pinchR: 0.2 });
  return { group };
}
