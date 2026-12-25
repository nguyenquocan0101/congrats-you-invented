// "You": a friendly toy person made fully in code, who walks, bends, takes things and shows a mood.
//
// Units: 1 = 100 mm, Y up. The person faces +Z, their own left is +X, the origin is on the ground between the
// feet. They are 10 high with the straw hat and 9.1 without it.
//
// Scale: a real adult is 17 high, so `group.scale.setScalar(1.7)` puts them next to things of true size (a fence,
// a tank, a crab). At scale 1 they are a toy: a mug is as big as their hand, which reads well on a phone, and
// they suit the yard with its hens and its coop, which is 7.7 high.
import * as THREE from 'three';
import { clamp, lerp, random } from './ease.js';
import { TAU, bell, smoothstep } from './creature.js';
import { footAt } from './hen.js';

const PI = Math.PI;
const SIDES = [-1, 1]; // right, left
const vectors = (count) => Array.from({ length: count }, () => new THREE.Vector3());

/** Units that a person of scale 1 walks in one cycle (two steps) with `stride` 1. */
export const PERSON_CYCLE = 3.2;

/** Where the left hand hangs while the person stands upright; for the right hand turn the sign of x. */
export const HAND_REST = [1.95, 3.6, 0.35];

/** Longest way from the shoulder to the thing in the hand, in units. The shoulders are at ±1.05, 6.35, 0. */
export const ARM_REACH = 3.4;

// ───────────────────────── Measures
const HIP = 3.15; // height of the hip while standing; the knees are a little bent
const THIGH = 1.375;
const SHANK = 1.375;
const ANKLE = 0.45; // above the sole
const FOOT_X = 0.6;
const SHOULDER = new THREE.Vector3(1.05, 3.2, 0); // the left one, from the hip
const NECK = 3.95; // from the hip
const HEAD = 0.75; // middle of the head, from the neck
const UPPER_ARM = 1.45;
const FOREARM = ARM_REACH - UPPER_ARM; // from the elbow to the thing in the hand
const HEAD_SIZE = [0.92, 1, 0.92];
const TORSO_DEPTH = 0.74; // against its width

function solid(geometry, options, [x, y, z] = [0, 0, 0]) {
  const material = options.isMaterial
    ? options
    : new THREE.MeshPhysicalMaterial({ roughness: 0.75, ...options });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.position.set(x, y, z);
  return mesh;
}
const egg = (x, y, z) => new THREE.SphereGeometry(1, 40, 28).scale(x, y, z);
/** Round bar from the origin along +Y. */
const bar = (length, start, end, open = false) =>
  new THREE.CylinderGeometry(end, start, length, 32, 1, open).translate(0, length / 2, 0);

/** The colour `from`, moved towards `to` by `amount` 0…1. */
const mixed = (from, to, amount) => new THREE.Color(from).lerp(new THREE.Color(to), amount);

// ───────────────────────── Cloth and straw

function canvasTexture(draw, repeat) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d'), size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(...repeat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Plaid: dark bands and thin light lines on `color`. */
const plaidTexture = (color, repeat) =>
  canvasTexture((g, size) => {
    g.fillStyle = color;
    g.fillRect(0, 0, size, size);
    g.fillStyle = 'rgba(30, 12, 28, 0.5)';
    g.fillRect(0, 0, size * 0.42, size);
    g.fillRect(0, 0, size, size * 0.42);
    g.fillStyle = 'rgba(255, 214, 120, 0.75)';
    g.fillRect(size * 0.69, 0, size * 0.035, size);
    g.fillRect(0, size * 0.69, size, size * 0.035);
  }, repeat);

/** Material of the shirt; `repeat` is how often the plaid goes around and along the part. */
function shirtMaterial({ shirt, plaid }, repeat) {
  const look = plaid ? { map: plaidTexture(shirt, repeat) } : { color: shirt };
  return new THREE.MeshStandardMaterial({ ...look, roughness: 0.92, side: THREE.DoubleSide });
}

/** Straw hat with a blue ribbon; the origin is the middle of the brim. */
function createHat() {
  const weave = (g, size) => {
    g.fillStyle = '#e8c268';
    g.fillRect(0, 0, size, size);
    const next = random(9);
    for (let y = 0; y < size; y += 16) {
      for (let x = 0; x < size; x += 16) {
        const straw = next() < 0.5 ? '140, 92, 30' : '255, 238, 176';
        g.fillStyle = `rgba(${straw}, ${0.15 + 0.3 * next()})`;
        g.fillRect(x + ((y / 16) % 2) * 8, y, 13, 12);
      }
    }
  };
  const outline = [
    [2.15, -0.06],
    [1.7, 0.02],
    [1.25, 0],
    [1.12, 0.12],
    [1.08, 0.7],
    [0.98, 1.2],
    [0.72, 1.42],
    [0.36, 1.4],
    [0.01, 1.32],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const geometry = new THREE.LatheGeometry(outline, 72);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    // the brim goes up and down a little
    const [x, z] = [position.getX(i), position.getZ(i)];
    const angle = Math.atan2(z, x);
    const wave = 0.16 * Math.sin(angle * 2 + 0.6) + 0.05 * Math.sin(angle * 7);
    position.setY(i, position.getY(i) + Math.max(0, Math.hypot(x, z) - 1.2) * wave);
  }
  geometry.computeVertexNormals();
  const straw = { map: canvasTexture(weave, [16, 3]), roughness: 0.85, side: THREE.DoubleSide };
  const ribbon = new THREE.CylinderGeometry(1.1, 1.15, 0.36, 48, 1, true);
  const group = new THREE.Group();
  group.add(solid(geometry, straw), solid(ribbon, { color: '#2f5fa8' }, [0, 0.34, 0]));
  return group;
}

// ───────────────────────── Two bars and a joint: arms and legs

const [reach, bulge, across, along, outwards] = vectors(5);

/**
 * Finds the joint in the middle of a limb. Out of reach, `to` is moved to the end of the stretched limb.
 * @param {THREE.Vector3} from shoulder or hip
 * @param {THREE.Vector3} to where hand or ankle should be
 * @param {number} first length of the first bar
 * @param {number} second length of the second bar
 * @param {THREE.Vector3} pole the side to which elbow or knee points
 * @param {THREE.Vector3} joint gets the place of elbow or knee; `bulge` gets its direction, square to the limb
 */
function bendLimb(from, to, first, second, pole, joint) {
  reach.subVectors(to, from);
  const length = clamp(reach.length(), Math.abs(first - second) + 1e-3, first + second);
  reach.normalize();
  to.copy(from).addScaledVector(reach, length);
  const way = (first * first - second * second + length * length) / (2 * length);
  const height = Math.sqrt(Math.max(0, first * first - way * way));
  bulge.copy(pole).addScaledVector(reach, -pole.dot(reach)).normalize();
  joint.copy(from).addScaledVector(reach, way).addScaledVector(bulge, height);
}

const basis = new THREE.Matrix4();
/** Lays an object with its +Y from one point towards another, and its +Z as near as it can be to `front`. */
function layAlong(object, from, to, front) {
  along.subVectors(to, from).normalize();
  outwards.copy(front).addScaledVector(along, -front.dot(along)).normalize();
  across.crossVectors(along, outwards);
  object.position.copy(from);
  object.quaternion.setFromRotationMatrix(basis.makeBasis(across, along, outwards));
}

// ───────────────────────── The parts

/** Trunk with collar and buttons; the origin is the hip. */
function createTorso(colors) {
  const group = new THREE.Group();
  const profile = [
    [1.4, -0.45],
    [1.43, 0],
    [1.36, 1.1],
    [1.36, 2.2],
    [1.24, 3],
    [0.95, 3.5],
    [0.5, 3.8],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const outline = new THREE.SplineCurve(profile).getPoints(32);
  const geometry = new THREE.LatheGeometry(outline, 64, PI); // the seam is behind
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    // soft folds that get deeper towards the hem
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const fold = 1 + 0.03 * clamp((1.6 - y) / 2) * Math.sin(Math.atan2(z, x) * 9);
    position.setXYZ(i, x * fold, y, z * fold * TORSO_DEPTH);
  }
  geometry.computeVertexNormals();
  const collar = new THREE.TorusGeometry(0.56, 0.19, 20, 48).rotateX(PI / 2).scale(1, 1, 0.85);
  group.add(
    solid(geometry, shirtMaterial(colors, [7, 4])),
    solid(collar, { color: mixed(colors.shirt, '#1a0f1c', 0.4) }, [0, 3.72, 0]),
  );
  for (const y of [0.55, 1.35, 2.15, 2.95]) {
    const { x: radius } = outline.reduce((a, b) => (Math.abs(b.y - y) < Math.abs(a.y - y) ? b : a));
    const button = new THREE.CylinderGeometry(0.13, 0.13, 0.09, 20).rotateX(PI / 2);
    const pearl = { color: '#f7efdc', roughness: 0.4, clearcoat: 0.6 };
    group.add(solid(button, pearl, [0, y, radius * TORSO_DEPTH + 0.03]));
  }
  return group;
}

/** Upper arm, and a forearm with a half closed hand around the place of the thing it holds. */
function createArm(side, colors) {
  const upper = new THREE.Group();
  const lower = new THREE.Group();
  const cloth = shirtMaterial(colors, [3, 1.6]);
  const cuff = new THREE.TorusGeometry(0.4, 0.11, 14, 36).rotateX(PI / 2);
  const skin = { color: colors.skin, roughness: 0.6 };
  upper.add(solid(egg(0.56, 0.56, 0.54), cloth), solid(bar(UPPER_ARM, 0.52, 0.42, true), cloth));
  lower.add(
    solid(egg(0.425, 0.425, 0.425), cloth),
    solid(bar(1.12, 0.42, 0.46, true), cloth),
    solid(cuff, { color: mixed(colors.shirt, '#1a0f1c', 0.4) }, [0, 1.12, 0]),
    solid(bar(0.45, 0.36, 0.31), skin, [0, 1, 0]),
  );

  // the hand: +Y is forwards, +Z the side of the thumb, and the palm looks to side * X
  const hand = new THREE.Group();
  hand.position.y = FOREARM;
  hand.add(solid(egg(0.2, 0.42, 0.42), skin, [-side * 0.32, -0.12, 0]));
  hand.add(solid(egg(0.34, 0.24, 0.36), skin, [-side * 0.08, -0.42, 0]));
  for (let i = 0; i < 4; i++) {
    const z = 0.33 - 0.22 * i;
    const size = i === 3 ? 0.31 : 0.35;
    hand.add(solid(new THREE.TorusGeometry(size, 0.12, 12, 24, PI), skin, [0, 0, z]));
    for (const end of [-size, size]) hand.add(solid(egg(0.12, 0.12, 0.12), skin, [end, 0, z]));
  }
  const thumb = solid(new THREE.CapsuleGeometry(0.13, 0.34, 6, 14), skin, [side * 0.26, -0.28, 0.24]);
  thumb.rotation.z = -side * 0.55;
  hand.add(thumb);
  lower.add(hand);
  return { upper, lower };
}

/** Thigh, shank and foot; the origin of the foot is under the ankle, on the sole. */
function createLeg(colors) {
  const cloth = { color: colors.trousers, roughness: 0.9 };
  const leather = { color: colors.shoes, roughness: 0.5, clearcoat: 0.3 };
  const thigh = new THREE.Group();
  thigh.add(solid(egg(0.56, 0.56, 0.56), cloth), solid(bar(THIGH, 0.56, 0.46), cloth));
  const shank = new THREE.Group();
  const hem = new THREE.TorusGeometry(0.4, 0.08, 10, 28).rotateX(PI / 2);
  shank.add(solid(egg(0.46, 0.46, 0.46), cloth), solid(bar(SHANK - 0.12, 0.46, 0.43), cloth));
  shank.add(solid(hem, cloth, [0, SHANK - 0.12, 0]));

  const shoe = egg(0.47, 0.5, 0.82);
  const position = shoe.attributes.position;
  for (let i = 0; i < position.count; i++) {
    // flat below, and lower at the toes than at the ankle
    const flatter = lerp(1, 0.75, clamp(position.getZ(i) + 0.3));
    position.setY(i, Math.max(0, position.getY(i) * flatter + 0.08));
  }
  shoe.computeVertexNormals();
  const sole = new THREE.CylinderGeometry(1, 1, 0.12, 40).scale(0.5, 1, 0.86);
  const foot = new THREE.Group();
  foot.name = 'foot'; // the test page looks for it
  foot.add(
    solid(shoe, leather, [0, 0.06, 0.25]),
    solid(bar(0.4, 0.37, 0.36), leather, [0, 0.2, 0]),
    solid(sole, { color: '#efe6d4' }, [0, 0.06, 0.25]),
  );
  return { thigh, shank, foot };
}

/** Skin of the head with red cheeks. They are painted on, so that they have no edge. */
function headGeometry(skin) {
  const geometry = new THREE.SphereGeometry(1, 64, 48);
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  const [plain, red, color] = [new THREE.Color(skin), mixed(skin, '#f0503c', 0.45), new THREE.Color()];
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const cheek = z > 0 ? bell(Math.hypot(Math.abs(x) - 0.56, y + 0.24) / 0.2) : 0;
    color
      .copy(plain)
      .lerp(red, cheek)
      .toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry.scale(...HEAD_SIZE);
}

/** One thick cap of hair: high over the forehead, down to the ears and into the neck. */
function hairGeometry() {
  const geometry = new THREE.SphereGeometry(1, 128, 72);
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const turn = Math.atan2(x, z); // 0 = front
    const away = Math.abs(turn);
    const forehead = 0.52 + 0.09 * Math.sin(turn * 2.2 + 0.5); // higher on one side, like a parting
    const temples = lerp(forehead, 0, smoothstep(0.85, 1.25, away));
    const line = lerp(temples, -0.6, smoothstep(1.55, 2.2, away));
    const strands =
      Math.sqrt(1 - y * y) * (0.022 * Math.sin(turn * 14 + 7 * y) + 0.018 * Math.sin(turn * 5 - 9 * y));
    const thick = 1.1 + 0.08 * Math.max(0, y) + strands;
    const r = lerp(0.9, thick, smoothstep(-0.03, 0.12, y - line)); // below the line it is inside the head
    position.setXYZ(i, x * r * HEAD_SIZE[0], y * r * HEAD_SIZE[1], z * r * HEAD_SIZE[2]);
  }
  geometry.computeVertexNormals();
  return geometry;
}

const MOUTH_STEPS = 28;
const MOUTH_SIDES = 10;
/** The mouth is a line on the skin; `smile(mood)` lays it again from the mood alone. */
function createMouth() {
  const geometry = new THREE.CylinderGeometry(1, 1, 1, MOUTH_SIDES, MOUTH_STEPS, true);
  const mesh = solid(geometry, { color: '#6a2420', roughness: 0.5 });
  mesh.castShadow = false;
  mesh.frustumCulled = false;
  const [here, before, after, tangent, out, up] = vectors(6);
  function pointAt(u, mood, target) {
    const x = u * lerp(0.27, 0.4, Math.abs(mood));
    const y = -0.44 + mood * 0.24 * (u * u - 0.5);
    const z = HEAD_SIZE[2] * Math.sqrt(1 - (x / HEAD_SIZE[0]) ** 2 - (y / HEAD_SIZE[1]) ** 2);
    return target.set(x, y, z);
  }
  function smile(mood) {
    const position = geometry.attributes.position;
    let vertex = 0;
    for (let ring = 0; ring <= MOUTH_STEPS; ring++) {
      const u = 1 - (2 * ring) / MOUTH_STEPS;
      pointAt(u, mood, here);
      tangent.subVectors(pointAt(u + 0.02, mood, after), pointAt(u - 0.02, mood, before)).normalize();
      out.copy(here).normalize();
      up.crossVectors(tangent, out).normalize();
      const radius = 0.042 * Math.sqrt(Math.max(0, 1 - u ** 8)); // round ends
      for (let j = 0; j <= MOUTH_SIDES; j++) {
        const angle = (j / MOUTH_SIDES) * TAU;
        after.copy(here).addScaledVector(out, radius * Math.cos(angle));
        after.addScaledVector(up, radius * Math.sin(angle));
        position.setXYZ(vertex++, after.x, after.y, after.z);
      }
    }
    position.needsUpdate = true;
    geometry.computeVertexNormals();
  }
  return { mesh, smile };
}

const EYE_TURN = 0.38; // the eyes look a little outwards, like the skin under them

function createEye(side) {
  const eye = new THREE.Group();
  eye.position.set(side * 0.33, 0.14, 0.835);
  eye.rotation.y = side * EYE_TURN;
  eye.add(solid(egg(0.125, 0.19, 0.07), { color: '#1b1210', roughness: 0.12, clearcoat: 1 }));
  const glint = (x, y, radius) => {
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 8), new THREE.MeshBasicMaterial());
    mesh.position.set(x - side * 0.02, y, 0.055);
    eye.add(mesh);
  };
  glint(0.045, 0.075, 0.042);
  glint(-0.04, -0.07, 0.022);
  return eye;
}

/** The head around its middle; `smile(mood)` sets mouth and eyebrows. */
function createHead(colors) {
  const group = new THREE.Group();
  const skin = { color: colors.skin, roughness: 0.6 };
  const hair = { color: colors.hair, roughness: 0.8 };
  const nose = { color: mixed(colors.skin, '#e8604a', 0.22), roughness: 0.55 };
  const mouth = createMouth();
  group.add(
    solid(headGeometry(colors.skin), { color: '#ffffff', vertexColors: true, roughness: 0.6 }),
    solid(hairGeometry(), hair),
    solid(egg(0.19, 0.17, 0.2), nose, [0, -0.1, 0.96]),
    mouth.mesh,
  );
  const brows = SIDES.map((side) => {
    const brow = new THREE.Group();
    brow.rotation.y = side * EYE_TURN;
    brow.add(solid(new THREE.CapsuleGeometry(0.045, 0.24, 6, 12).rotateZ(PI / 2), hair));
    group.add(solid(egg(0.13, 0.23, 0.16), skin, [side * 0.95, -0.06, -0.02]), createEye(side), brow); // ear first
    return { side, brow };
  });
  if (colors.hat) {
    const hat = createHat();
    hat.position.y = 0.65;
    group.add(hat);
  }

  function smile(mood) {
    mouth.smile(mood);
    for (const { side, brow } of brows) {
      brow.position.set(side * 0.34, 0.45 + 0.03 * mood, 0.8);
      brow.rotation.z = side * (mood < 0 ? 0.42 : -0.12) * mood; // unhappy: the inner ends go up
    }
  }
  return { group, smile };
}

// ───────────────────────── The person

/**
 * A person.
 *
 * `pose(p)` sets everything from `p` and remembers nothing. Missing fields are 0.
 * - `walk` in cycles, `stride` 0…1: place in the walk and size of the steps. At 0.3, 0.8, 1.3 … one foot stands under the
 *   body and the other passes it in the air, so start and stop there. The standing foot does not slide when
 *   the group moves PERSON_CYCLE × `stride` × scale per cycle. The arms swing along
 * - `left`, `right` `[x, y, z]`: brings the thing in that hand to this point, in the coordinates of the person
 *   (+Z in front of them, +X on their left, before scale). Out of reach, the arm stretches towards it. Left out,
 *   the arm hangs down; upright, that is at HAND_REST
 * - `bend` 0…1: bends knees and back; at 1 a hand reaches the ground, 2 to 3 in front of the feet
 * - `turn` −1.2…1.2: turns the head, radians, + is to their left
 * - `nod` −0.5…0.5: moves the head, radians, + is down
 * - `mood` −1…1: unhappy … a wide smile
 *
 * `hands.left` and `hands.right` are empty objects at the thing in the hand. They move with the hand but stay
 * upright, so a mug that you add there does not spill; turn the thing itself to tilt it. The hand closes around a
 * handle of up to 0.2 radius.
 * @param {object} [options] colours as '#rrggbb'
 * @param {string} [options.skin]
 * @param {string} [options.hair]
 * @param {string} [options.shirt]
 * @param {boolean} [options.plaid] true draws a plaid on the colour of the shirt
 * @param {string} [options.trousers]
 * @param {string} [options.shoes]
 * @param {boolean} [options.hat] true adds a straw hat
 * @returns {{ group, pose, hands: { left, right } }}
 */
export function createPerson({
  skin = '#e9b48c',
  hair = '#5a3420',
  shirt = '#2f9c8f',
  plaid = false,
  trousers = '#3c5c93',
  shoes = '#5b3a22',
  hat = false,
} = {}) {
  const colors = { skin, hair, shirt, plaid, trousers, shoes, hat };
  const group = new THREE.Group();
  const upper = new THREE.Group(); // everything above the hip; it leans forwards
  const neck = new THREE.Group();
  neck.position.y = NECK;
  neck.rotation.order = 'YXZ';
  const head = createHead(colors);
  head.group.position.y = HEAD;
  neck.add(head.group);
  upper.add(
    createTorso(colors),
    neck,
    solid(bar(0.7, 0.45, 0.4), { color: skin, roughness: 0.6 }, [0, 3.5, 0]),
  );
  const pelvis = solid(egg(1.24, 0.72, 0.95), { color: trousers, roughness: 0.9 });
  group.add(upper, pelvis);

  const hands = { left: new THREE.Object3D(), right: new THREE.Object3D() };
  group.add(hands.left, hands.right);
  const arms = SIDES.map((side) => ({ side, ...createArm(side, colors) }));
  const legs = SIDES.map((side) => ({ side, ...createLeg(colors) }));
  for (const arm of arms) group.add(arm.upper, arm.lower);
  for (const leg of legs) group.add(leg.thigh, leg.shank, leg.foot);

  // everything below is computed in the coordinates of the person
  const [start, joint, end, pole, front] = vectors(5);

  function poseArm(arm, target, walk, stride) {
    const { side } = arm;
    start.set(side * SHOULDER.x, SHOULDER.y, SHOULDER.z).applyMatrix4(upper.matrix);
    if (target) end.set(...target);
    else {
      const swing = -Math.cos(TAU * (walk + (side > 0 ? 0.5 : 0))) * stride; // against the leg on the same side
      const [x, y, z] = HAND_REST;
      end.set(side * (x - SHOULDER.x), y - HIP - SHOULDER.y + 0.25 * Math.abs(swing), z + 0.95 * swing);
      end.add(start);
    }
    pole.set(side * 0.3, -0.4, -0.9);
    bendLimb(start, end, UPPER_ARM, FOREARM, pole, joint);
    front.copy(bulge).negate(); // the thumb is on the side away from the elbow
    layAlong(arm.upper, start, joint, front);
    layAlong(arm.lower, joint, end, front);
    hands[side > 0 ? 'left' : 'right'].position.copy(end);
  }

  function poseLeg({ side, thigh, shank, foot }, walk, stride) {
    const { forward, lift } = footAt(walk, side);
    foot.position.set(side * FOOT_X, 0.45 * lift * stride, forward * PERSON_CYCLE * stride);
    foot.rotation.x = -1.3 * lift * forward * stride; // in the air first the toes hang, then the heel
    start.set(side * FOOT_X, upper.position.y, upper.position.z);
    end.set(0, ANKLE, 0).applyEuler(foot.rotation).add(foot.position);
    pole.set(side * 0.12, 0, 1);
    bendLimb(start, end, THIGH, SHANK, pole, joint);
    front.set(0, 0.2, 1);
    layAlong(thigh, start, joint, front);
    layAlong(shank, joint, end, front);
  }

  function pose({ walk = 0, stride = 0, left, right, bend = 0, turn = 0, nod = 0, mood = 0 } = {}) {
    const dip = 0.2 + 0.05 * Math.cos(2 * TAU * (walk - 0.05)); // deepest while both feet are on the ground
    const lean = 0.07 * stride + 1.05 * bend;
    upper.position.set(0, HIP - stride * dip - 1.15 * bend, -0.55 * bend);
    upper.rotation.x = lean;
    upper.updateMatrix();
    pelvis.position.copy(upper.position);
    pelvis.rotation.x = lean / 2;
    neck.rotation.set(nod - 0.5 * lean, turn, 0);
    head.smile(mood);
    for (const leg of legs) poseLeg(leg, walk, stride);
    for (const arm of arms) poseArm(arm, arm.side > 0 ? left : right, walk, stride);
  }
  pose();
  return { group, pose, hands };
}
