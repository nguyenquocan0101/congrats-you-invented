// A crow that stands, pecks and flies, built from the parts of hen.js, and the flight of any bird from place to
// place.
//
// Units: 1 = 100 mm, Y up. It faces +Z, its own left is +X, the origin is on the ground between the feet. It is
// 3.4 high and 5 long, its open wings are 9 wide.
import * as THREE from 'three';
import { clamp, lerp, random, smooth, span } from './ease.js';
import { TAU } from './creature.js';
import { Plumage, coverBody, createBodySurface, createNeck } from './hen.js';

const SIDES = [-1, 1];
const HIP = new THREE.Vector3(0, 1.75, 0);
const HORN = { color: '#2b2a30', roughness: 0.32, clearcoat: 0.7 };
const LEG = { color: '#26242a', roughness: 0.55 };
const BLUE = '#434a68'; // light on the back: a plain black bird is only a hole in the picture
const BLACK = '#2c2f40';

const BODY = createBodySurface([
  [-1.35, 1.6, 0.02, 0.02],
  [-1.1, 1.62, 0.24, 0.2],
  [-0.6, 1.68, 0.5, 0.46],
  [0, 1.78, 0.66, 0.64],
  [0.5, 1.94, 0.64, 0.66],
  [0.9, 2.12, 0.46, 0.5],
  [1.14, 2.24, 0.02, 0.02],
]);

/**
 * Tip of the beak at `peck: 1`: units in front of the origin and above the ground. The crow takes things from a
 * fence, a shoulder or a cob; it does not reach the ground that it stands on.
 */
export const CROW_BEAK = { forward: 2.95, height: 1.47 };

/** Below this value of `open` the folded wings are drawn, from here on the open ones. */
const WINGS_OPEN = 0.35;

// Places of the head, in units of the body: standing, pecking, flying with a stretched neck.
const STAND = { y: 2.92, z: 1 };
const PECK = { y: 2.35, z: 1.72 };
const FLY = { y: 2.42, z: 1.62 };

function solid(geometry, options, [x, y, z] = [0, 0, 0]) {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial(options));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.position.set(x, y, z);
  return mesh;
}
const egg = (x, y, z) => new THREE.SphereGeometry(1, 28, 20).scale(x, y, z);

/**
 * A crow.
 *
 * `pose(p)` sets everything from `p` and remembers nothing. Missing fields are 0, except where it says so.
 * - `peck` 0…1: bows until the beak is at CROW_BEAK
 * - `yaw` −1…1: turns the head, radians, + is to its left
 * - `roll` −0.6…0.6: tilts the head, radians
 * - `caw` 0…1: opens the beak
 * - `open` 0…1: 0 the wings are folded, 1 they are spread. The two pairs of wings change places at 0.35, so go
 *   through that in one or two frames and hold nothing between 0.1 and 0.9
 * - `flap` −1…1: the wings are down or up; `lag` −1…1: the same for the outer half, which follows a moment later
 *   (default: like `flap`)
 * - `pitch` −0.6…0.4: tips the body around the hip, radians, − is nose up
 * - `tuck` 0…1: 0 the legs stand on the ground, 1 they are pulled up (default: like `open`)
 *
 * `flightPath` gives `open`, `flap`, `lag`, `pitch` and `tuck` for a flight.
 * @param {object} [options]
 * @param {number} [options.seed] how the feathers lie, any whole number
 * @returns {{ group, pose, beak }} `beak` is an empty object at the tip of the beak
 */
export function createCrow({ seed = 1 } = {}) {
  const next = random(90 + seed);
  const tint = new THREE.Color();
  const other = new THREE.Color();
  const dye = (k) =>
    tint
      .set(BLACK)
      .lerp(other.set(BLUE), k)
      .multiplyScalar(0.82 + 0.36 * next());
  const vectors = (n) => Array.from({ length: n }, () => new THREE.Vector3());
  const [point, normal, flow] = vectors(3);

  const group = new THREE.Group();
  const bird = new THREE.Group(); // pitches around the hip
  bird.position.copy(HIP);
  group.add(bird);
  const trunk = new THREE.Group(); // body coordinates as in the table
  trunk.position.copy(HIP).negate();
  bird.add(trunk);

  trunk.add(solid(BODY.skinGeometry(), { color: BLACK, roughness: 0.8 }));
  const plumage = new Plumage(trunk, 1500);
  coverBody(plumage, BODY, next, (z, up) => dye(0.2 + 0.8 * up));
  for (const side of SIDES) {
    for (let i = 0; i < 6; i++) {
      // tail: a narrow wedge
      point.set(side * 0.05 * i, 1.68 - 0.012 * i, -0.95);
      normal.set(side * 0.15, 1, 0.1).normalize();
      flow.set(side * 0.055 * (i + 0.4), -0.1, -1);
      plumage.place(point, normal, flow, 1.75 - 0.07 * i, 0.36, 0, dye(0.25));
    }
  }
  plumage.end();

  // folded wings lie on the body, the tips cross over the tail
  const folded = new Plumage(trunk, 260);
  for (const side of SIDES) {
    for (let row = 0; row < 7; row++) {
      for (let i = 0; i < 9; i++) {
        const back = (i + (row % 2) / 2) / 8.5;
        const down = row / 6;
        const z = lerp(0.78, -0.85, back);
        const angle = lerp(1.05, -0.35, down) + 0.3 * back;
        BODY.pointAt(z, side > 0 ? angle : Math.PI - angle, point);
        BODY.normalAt(z, side > 0 ? angle : Math.PI - angle, normal);
        point.addScaledVector(normal, 0.08);
        flow.set(0, 0.02 - 0.1 * down, -1);
        folded.place(
          point,
          normal,
          flow,
          lerp(0.42, 0.95, back),
          0.3,
          0.05 + 0.08 * next(),
          dye(0.85 - 0.5 * down),
        );
      }
    }
    for (let i = 0; i < 7; i++) {
      point.set(side * (0.62 - 0.02 * i), 1.98 - i * 0.07, -0.35 - 0.04 * i);
      normal.set(side, 0.35, 0).normalize();
      flow.set(-side * 0.26, -0.04 + 0.02 * i, -1);
      folded.place(point, normal, flow, 1.9 - i * 0.1, 0.26, 0, dye(0.15));
    }
  }
  folded.end();

  const wings = SIDES.map((side) => createOpenWing(side, dye));
  SIDES.forEach((side, i) => {
    wings[i].group.position.set(side * 0.42, 2.2, 0.5); // the shoulder
    trunk.add(wings[i].group);
  });

  // head
  const head = new THREE.Group();
  head.add(solid(egg(0.4, 0.38, 0.46), { color: '#33374b', roughness: 0.7 }));
  const cap = new Plumage(head, 420);
  for (let i = 0; i < 400; i++) {
    const y = 1 - (2 * (i + 0.5)) / 400;
    const angle = i * 2.39996;
    const ring = Math.sqrt(1 - y * y);
    normal.set(ring * Math.cos(angle), y, ring * Math.sin(angle));
    if (normal.z > 0.8) continue; // the beak
    if (Math.abs(normal.x) > 0.7 && Math.abs(normal.z - 0.42) < 0.3 && Math.abs(normal.y - 0.2) < 0.32)
      continue; // eye
    point.set(0.4 * normal.x, 0.38 * normal.y, 0.46 * normal.z);
    cap.place(
      point,
      normal,
      flow.set(0, -0.2, -1),
      0.24,
      0.13,
      0.08 + 0.1 * next(),
      dye(0.35 + 0.5 * Math.max(0, y)),
    );
  }
  cap.end();
  const spike = (radius, length) => new THREE.ConeGeometry(radius, length, 20).rotateX(Math.PI / 2);
  const upper = solid(bent(spike(0.27, 0.95).scale(0.75, 1, 1), 0.13), HORN, [0, 0.02, 0.78]);
  const jaw = new THREE.Group();
  jaw.position.set(0, -0.06, 0.32);
  jaw.add(solid(spike(0.19, 0.8).scale(0.85, 0.6, 1), HORN, [0, -0.03, 0.38]));
  const beak = new THREE.Object3D();
  beak.position.set(0, -0.11, 1.255);
  head.add(upper, jaw, beak);
  for (const side of SIDES) {
    const eye = solid(egg(0.055, 0.15, 0.15), { color: '#c98f3a', roughness: 0.2, clearcoat: 1 }, [
      side * 0.355,
      0.09,
      0.2,
    ]);
    const pupil = solid(egg(0.045, 0.1, 0.1), { color: '#050507', roughness: 0.05, clearcoat: 1 }, [
      side * 0.385,
      0.09,
      0.212,
    ]);
    const glint = new THREE.Mesh(
      new THREE.SphereGeometry(0.032, 8, 6),
      new THREE.MeshBasicMaterial({ color: '#fff' }),
    );
    glint.position.set(side * 0.42, 0.13, 0.245);
    eye.rotation.y = pupil.rotation.y = -side * 0.3;
    head.add(eye, pupil, glint);
  }
  trunk.add(head);
  const neck = createNeck(trunk, {
    radius: (k) => lerp(0.52, 0.32, clamp(k * 1.35)),
    color: BLACK,
    next,
    colorAt: (k) => dye(0.45 + 0.2 * k),
  });

  // legs: they hang from the hip of the group, so that the feet stay when the body bows
  const legs = SIDES.map((side) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.3, 1.35, 0.05);
    leg.add(solid(egg(0.2, 0.42, 0.26), { color: BLACK, roughness: 0.9 }, [0, -0.1, 0]));
    leg.add(solid(new THREE.CylinderGeometry(0.06, 0.055, 1.25, 10), LEG, [0, -0.7, 0]));
    const foot = new THREE.Group();
    foot.name = 'foot'; // the test page looks for it
    leg.add(foot);
    for (const angle of [0, 0.5, -0.5, Math.PI]) {
      const length = angle === Math.PI ? 0.3 : 0.42;
      const toe = solid(
        new THREE.CapsuleGeometry(0.05, length, 4, 8).rotateX(Math.PI / 2).translate(0, 0, length / 2),
        LEG,
        [0, -1.29, 0],
      );
      toe.rotation.y = angle;
      foot.add(toe);
    }
    group.add(leg);
    return leg;
  });

  const [p0, p1, p2, p3] = vectors(4);
  function pose({
    peck = 0,
    yaw = 0,
    roll = 0,
    caw = 0,
    open = 0,
    flap = 0,
    lag = flap,
    pitch = 0,
    tuck = open,
  } = {}) {
    bird.rotation.x = pitch + 0.2 * peck;
    const y = lerp(lerp(STAND.y, PECK.y, peck), FLY.y, open);
    const z = lerp(lerp(STAND.z, PECK.z, peck), FLY.z, open);
    head.position.set(0.15 * Math.sin(yaw), y, z);
    head.rotation.set(0.12 + 0.02 * peck - 0.2 * caw, yaw, roll, 'YXZ');
    jaw.rotation.x = 0.55 * caw;
    head.updateMatrix();
    p0.set(0, 2.05, 0.55);
    p1.set(0, 2.45, 0.95);
    p2.set(0, -0.3, -0.3).applyMatrix4(head.matrix);
    p3.set(0, -0.04, -0.06).applyMatrix4(head.matrix);
    neck.bend(p0, p1, p2, p3);

    folded.mesh.visible = open < WINGS_OPEN;
    for (const wing of wings) {
      wing.group.visible = !folded.mesh.visible;
      wing.pose({ spread: lerp(0.4, 1, clamp((open - 0.3) / 0.7)), flap, lag });
    }
    for (const leg of legs) {
      leg.position.y = 1.35 + 0.25 * tuck;
      leg.position.z = 0.05 - 0.45 * tuck;
      leg.rotation.x = 1.25 * tuck;
      leg.scale.setScalar(lerp(1, 0.8, tuck));
    }
  }
  pose();
  return { group, pose, beak };
}

/** Bend a beak along +Z down towards its tip. */
function bent(geometry, amount) {
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) {
    const along = clamp(position.getZ(i) / 0.95 + 0.5);
    position.setY(i, position.getY(i) - amount * along * along);
  }
  geometry.computeVertexNormals();
  return geometry;
}

const ARM = 1.55; // shoulder to wrist

/**
 * One open wing on two bones: the arm with its short feathers, and the hand with the long ones. It lies flat, is
 * 3.9 long and 1.8 deep, and starts at the shoulder. Put `group` where the shoulder is and scale it for a bigger
 * or smaller bird.
 *
 * `pose({ spread, flap, lag })`: `spread` 0.4…1 is pulled in or stretched, `flap` −1…1 is down or up, `lag` −1…1
 * is the same for the hand, which follows a moment later.
 * @param {1 | -1} side 1 is the left wing (+X)
 * @param {(k: number) => THREE.Color} dye called for each feather: `k` is about 0.1 for the long feathers and goes
 *   up to 0.9 for the small ones at the front edge
 * @param {THREE.ColorRepresentation} [bone] colour of the arm under the feathers
 * @returns {{ group, pose }}
 */
export function createOpenWing(side, dye, bone = BLACK) {
  const arm = new THREE.Group();
  const hand = new THREE.Group();
  hand.position.x = side * ARM;
  arm.add(hand);
  const point = new THREE.Vector3();
  const normal = new THREE.Vector3(0, 1, 0);
  const flow = new THREE.Vector3();

  const inner = new Plumage(arm, 80);
  for (let i = 0; i < 10; i++) {
    // long feathers of the arm
    const k = i / 9;
    point.set(side * lerp(-0.1, ARM + 0.1, k), 0, 0.05);
    inner.place(
      point,
      normal,
      flow.set(side * lerp(-0.1, 0.22, k), 0, -1),
      lerp(1.45, 1.75, k),
      0.42,
      0,
      dye(0.12),
    );
  }
  for (let row = 0; row < 3; row++) {
    // covers, above
    for (let i = 0; i < 11; i++) {
      point.set(side * lerp(-0.1, ARM + 0.1, i / 10), 0.05 + 0.03 * row, 0.12 + 0.12 * row);
      inner.place(
        point,
        normal,
        flow.set(side * 0.05, 0, -1),
        0.85 - 0.2 * row,
        0.3,
        0.02,
        dye(0.55 + 0.15 * row),
      );
    }
  }
  inner.end();
  const flesh = { color: bone, roughness: 0.8 };
  arm.add(
    solid(new THREE.CapsuleGeometry(0.11, ARM, 6, 12).rotateZ(Math.PI / 2), flesh, [
      (side * ARM) / 2,
      0,
      0.25,
    ]),
  );

  const outer = new Plumage(hand, 60);
  for (let i = 0; i < 9; i++) {
    // the fingers: a fan from backwards to outwards
    const k = i / 8;
    const angle = lerp(0.2, 1.5, k);
    point.set(side * lerp(0, 0.75, k), -0.01 * i, lerp(0.05, 0.2, k));
    outer.place(
      point,
      normal,
      flow.set(side * Math.sin(angle), 0, -Math.cos(angle)),
      lerp(1.8, 1.95, Math.sin(k * Math.PI)),
      0.36,
      0,
      dye(0.1),
    );
  }
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < 8; i++) {
      const k = i / 7;
      const angle = lerp(0.15, 1.25, k);
      point.set(side * lerp(0, 0.7, k), 0.05 + 0.03 * row, 0.12 + 0.1 * row);
      outer.place(
        point,
        normal,
        flow.set(side * Math.sin(angle), 0, -Math.cos(angle)),
        0.85 - 0.25 * row,
        0.3,
        0.02,
        dye(0.5 + 0.2 * row),
      );
    }
  }
  outer.end();
  hand.add(
    solid(new THREE.CapsuleGeometry(0.08, 0.6, 6, 12).rotateZ(Math.PI / 2), flesh, [side * 0.35, 0, 0.25]),
  );

  function pose({ spread = 1, flap = 0, lag = flap } = {}) {
    arm.scale.set(spread, 1, 1);
    arm.rotation.set(0, side * 0.9 * (1 - spread), side * (0.12 + 0.75 * flap));
    hand.rotation.z = side * (0.05 + 0.55 * lag);
  }
  pose();
  return { group: arm, pose };
}

// ───────────────────────── Flight

const WINGBEATS = 5.2; // per second
const RUN_UP = 0.6; // seconds until the bird has its full speed, and again to lose it

/** Share of the way after `s` of `duration` seconds: gathers speed, keeps it, slows down. */
function wayAt(s, duration) {
  const ramp = Math.min(RUN_UP, duration * 0.45);
  const speed = 1 / (duration - ramp);
  if (s < ramp) return (speed * s * s) / (2 * ramp);
  if (s > duration - ramp) return 1 - (speed * (duration - s) ** 2) / (2 * ramp);
  return speed * (s - ramp / 2);
}

/** From heading `a` to heading `b` the short way round, radians. */
function turnTowards(a, b, k) {
  const turn = ((((b - a + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
  return a + turn * k;
}

/**
 * The flights of a bird between the places where it stays. Between two stays it takes off, turns into the
 * direction of the flight, climbs, comes down with its body upright and its legs stretched out, and folds its wings.
 *
 * A place outside the picture is a stay like any other: start or end there. Put it well outside, because the bird
 * slows down before it. A flight over 10 units takes 1.2 to 1.6 seconds; a stay takes at least 0.3.
 *
 *     const flight = flightPath([
 *       [0, 0.4, [-16, 9, -3], 1.6], // from second, to second, place of the feet, heading
 *       [1.8, 4, [2, 0, 0], 0], //      heading in radians: 0 looks to +Z, π/2 to +X
 *     ]);
 *     const { position, heading, pose } = flight(t);
 *     crow.group.position.set(...position);
 *     crow.group.rotation.y = heading;
 *     crow.pose({ ...pose, yaw: 0.4 });
 *
 * @param {[number, number, [number, number, number], number][]} stays in the order of time
 * @returns {(t: number) => { position, heading, flying, pose }} for every second `t`. `pose` holds `open`, `flap`,
 *   `lag`, `pitch` and `tuck`; add the fields of the head yourself. `flying` is false while the feet stand
 */
export function flightPath(stays) {
  /** Place after `s` seconds of the flight from stay n: a straight line on the map, with a bow above it. */
  function placeAt(n, s) {
    const [, leaves, from] = stays[n];
    const [arrives, , to] = stays[n + 1];
    const duration = arrives - leaves;
    const way = wayAt(clamp(s, 0, duration), duration);
    const bow = clamp(0.25 * Math.hypot(to[0] - from[0], to[2] - from[2]), 1, 3);
    const up = 0.5 - 0.5 * Math.cos(TAU * clamp(s / duration));
    return [lerp(from[0], to[0], way), lerp(from[1], to[1], way) + bow * up, lerp(from[2], to[2], way)];
  }

  /** Angle of the path against the ground at that moment, radians. */
  function climbAt(n, s, duration) {
    const middle = clamp(s, 0.05, duration - 0.05);
    const [a, b] = [placeAt(n, middle - 0.02), placeAt(n, middle + 0.02)];
    return Math.atan2(b[1] - a[1], Math.hypot(b[0] - a[0], b[2] - a[2]));
  }

  return (t) => {
    let n = 0;
    while (n < stays.length - 1 && t >= stays[n + 1][0]) n++;
    const [arrived, leaves, place, heading] = stays[n];
    if (t < leaves || n === stays.length - 1) {
      // it stands; for a moment after it has landed, it still folds the wings and straightens up
      const settled = n === 0 ? 1 : span(t, arrived, arrived + 0.2);
      const pose = { open: 0.5 * (1 - span(settled, 0, 0.4)), flap: 0, lag: 0, tuck: 0 };
      return {
        position: [...place],
        heading,
        flying: false,
        pose: { ...pose, pitch: -0.3 * (1 - smooth(settled)) },
      };
    }

    const [arrives, , goal, goalHeading] = stays[n + 1];
    const [since, left, duration] = [t - leaves, arrives - t, arrives - leaves];
    const [across, along] = [goal[0] - place[0], goal[2] - place[2]];
    const direction = Math.hypot(across, along) > 0.01 ? Math.atan2(across, along) : heading;
    const free = smooth(since / 0.25) * smooth(left / 0.4); // of the headings at both ends
    const brake = 1 - smooth((left - 0.1) / 0.3);
    const climb = -0.55 * clamp(climbAt(n, since, duration), -0.4, 1.2);
    const beat = TAU * (0.25 + since * WINGBEATS); // the first stroke is a stroke down
    const room = lerp(0.3, 1, smooth(since / 0.35) * smooth(left / 0.35)); // near the ground they do not go so low
    const stroke = (x) => (x < 0 ? x * room : x);
    return {
      position: placeAt(n, since),
      heading: turnTowards(2 * since < duration ? heading : goalHeading, direction, free),
      flying: true,
      pose: {
        open: clamp(since / 0.1) * lerp(0.5, 1, clamp(left / 0.12)),
        flap: 0.95 * stroke(Math.sin(beat)) + 0.15,
        lag: 0.8 * stroke(Math.sin(beat - 1.1)),
        pitch: lerp(climb * smooth(since / 0.2), lerp(-0.3, -0.6, clamp(left / 0.12)), brake),
        tuck: smooth(since / 0.25) * smooth((left - 0.05) / 0.3),
      },
    };
  };
}
