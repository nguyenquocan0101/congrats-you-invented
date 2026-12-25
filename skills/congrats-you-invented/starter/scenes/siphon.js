// The siphon in six sentences: a crab in a tank, dirt, a mug that makes it worse, a hose that solves it.
//
// How this file is built, so that you can copy it for your own film:
// - `cue(name)` gives the second of a word. All times below hang on these cues, so the same scene fits every
//   language and, later, a recorded voice.
// - The film is made of parts (tank, crab, dirt, mug, hose, bucket, party). Each `createXPart` builds its things
//   once and returns a function that places them for second t.
// - Nothing remembers the frame before. What several parts need to know, such as the water level, is a function
//   of t in `createWaterStory`.
//
// Units: 1 = 100 mm, Y up. The tank stands on a table, the bucket on the ground, so water can run downhill.
import * as THREE from 'three';
import { clamp, during, easeIn, easeOut, lerp, pop, random, smooth, smoothPath, span } from '../lib/ease.js';
import { createCrab } from '../lib/crab.js';
import { view } from '../lib/film.js';
import { InstancePool, confetti, puffMaterial, risingBubbles, splash } from '../lib/particles.js';
import {
  createBucket,
  createMug,
  createTable,
  createTank,
  createTap,
  gritGeometry,
  mugLip,
  starGeometry,
} from '../lib/props.js';
import { createTitle3D, drawLabel, projectToScreen } from '../lib/text.js';
import { bubbleMaterial, createStream, createTube } from '../lib/water.js';

const TABLE = 3.7; // height of the table top
const TANK = { width: 4.4, height: 3.4, depth: 3.4 };
const BOTTOM = TABLE + 0.08; // the glass under the crab's feet
const RIM = TABLE + TANK.height;
const BUCKET = { x: 3.6, z: 1.3, scale: 0.76 };
const MUG_SCALE = 0.95;
const MUG_LEAD = 0.6; // seconds from the moment the mug appears to its first dip
const HOSE_RADIUS = 0.2;

const CLEAR_WATER = '#46b9f5';
const DIRTY_WATER = '#9a7430';
const DIRT_COLORS = ['#7a4f1e', '#8f6228', '#6a4318', '#c98a35'];

/**
 * Shapes of the hose, from the end that goes into the tank to the end with the tap. All have the same number of
 * points and about the same length, because a hose bends but does not stretch.
 */
const HOSE = {
  coil: Array.from({ length: 10 }, (_, i) => {
    const angle = 1.2 + i * 0.95;
    return [8 + 1.2 * Math.cos(angle), TABLE + 3.4 + 1.2 * Math.sin(angle), 2.8 + i * 0.08];
  }),
  // both ends up, so that it can be filled
  cup: [
    [0.2, TABLE + 5.6, 2.8],
    [0.2, TABLE + 4.4, 2.8],
    [0.2, TABLE + 3.1, 2.8],
    [0.4, TABLE + 2.1, 2.85],
    [0.95, TABLE + 1.65, 2.9],
    [1.6, TABLE + 1.7, 2.9],
    [2.1, TABLE + 2.2, 2.85],
    [2.3, TABLE + 3.2, 2.8],
    [2.3, TABLE + 4.3, 2.8],
    [2.3, TABLE + 5.1, 2.8],
  ],
  overTank: [
    [1.45, TABLE + 4.1, 0.35],
    [1.45, TABLE + 4.9, 0.35],
    [1.6, TABLE + 5.7, 0.4],
    [2.15, TABLE + 6.1, 0.55],
    [2.8, TABLE + 5.5, 0.9],
    [3.0, TABLE + 4.2, 1.2],
    [3.05, TABLE + 3.0, 1.3],
    [3.35, TABLE + 2.2, 1.35],
    [3.75, TABLE + 2.5, 1.3],
    [3.9, TABLE + 3.4, 1.2],
  ],
  inTank: [
    [1.45, TABLE + 0.38, 0.35],
    [1.45, TABLE + 1.6, 0.35],
    [1.47, TABLE + 2.8, 0.35],
    [1.65, TABLE + 3.75, 0.4],
    [2.2, TABLE + 4.15, 0.5],
    [2.78, TABLE + 3.7, 0.7],
    [2.95, TABLE + 2.5, 0.85],
    [3.3, TABLE + 1.65, 1.0],
    [3.75, TABLE + 2.0, 1.1],
    [3.9, TABLE + 2.9, 1.15],
  ],
  running: [
    [1.45, TABLE + 0.38, 0.35],
    [1.45, TABLE + 1.6, 0.35],
    [1.47, TABLE + 2.8, 0.35],
    [1.65, TABLE + 3.75, 0.4],
    [2.2, TABLE + 4.15, 0.5],
    [2.78, TABLE + 3.7, 0.7],
    [2.98, TABLE + 2.5, 0.85],
    [3.02, TABLE + 1.4, 1.0],
    [3.02, TABLE + 0.4, 1.1],
    [3.02, TABLE - 0.4, 1.15],
  ],
};
const INTAKE = new THREE.Vector3(...HOSE.running[0]);
const HOSE_END = new THREE.Vector3(...HOSE.running.at(-1));

export async function siphonScene({ stage, font, timing, cue, string }) {
  const at = createSchedule(cue, timing.duration);
  const group = new THREE.Group();
  stage.scene.add(group);
  const water = createWaterStory(at);
  group.add(createTable(5, 4, TABLE, { inset: 0.5 }).group);

  const world = { group, at, water };
  const parts = [
    createTankPart(world),
    createCrabPart(world),
    createDirtPart(world),
    createMugPart(world),
    createHosePart(world),
    createBucketPart(world),
    createPartyPart(world),
  ];

  const rows = string('title').split('\n');
  const title = createTitle3D(
    font,
    rows.map((row) => [row, 1.1]),
    { y: rows.length > 1 ? 3.1 : 3.3 },
  );
  stage.overlay.add(title.group);

  function update(t, visible) {
    group.visible = visible;
    title.update(t, at.title - 0.05, visible ? at.end + 1 : 0); // it is still there when the film ends
    if (!visible) return;
    setDaylight(stage, nightAt(at, t), sunAt(at, t));
    for (const place of parts) place(t);
  }

  function draw2D(g, t, camera) {
    drawDays(g, t, at, string('day'));
    drawWaterline(g, t, camera, at, water, string);
  }

  return { from: 0, to: at.end, update, draw2D, camera: cameraKeys(at), focus: focusKeys(at) };
}

// ── Times and shared facts

/** Every second that matters. Things start a little early, so that they are there on their word. */
function createSchedule(cue, end) {
  const splashAt = cue('crabIn') + 0.08;
  return {
    end,
    landing: 0.3,
    splash: splashAt,
    glass: cue('glass'),
    nights: [cue('daysPass') - 0.1, cue('bottom') + 0.35],
    bottom: cue('bottom'),
    dirty: cue('dirty'),
    dips: [cue('firstMug') - 0.05, cue('secondMug') + 0.25],
    swirl: cue('swirl'),
    smart: cue('smart'),
    hoseIn: cue('hoseIn'),
    fill: cue('fill'),
    intakeDown: cue('intakeDown'),
    outletDown: cue('outletDown'),
    lower: cue('lower'),
    flow: cue('flow'),
    dirtLeaves: cue('dirtLeaves'),
    noPump: cue('noPump'),
    congrats: cue('congrats'),
    title: cue('title'),
  };
}

/**
 * Where the water is. The tank loses exactly what the mug and the hose carry into the bucket, so the two levels
 * always fit together.
 */
function createWaterStory(at) {
  const mugful = 0.9; // units³ (= litres, because 1 unit is 100 mm)
  const siphoned = 9.5; // units³ until the end of the film
  const tankArea = (TANK.width - 0.16) * (TANK.depth - 0.16);
  const startLevel = 0.8;

  // fast at first, slower as the level in the tank sinks
  const running = (t) => siphoned * (1 - (1 - span(t, at.flow, at.end)) ** 2.4);
  const taken = (t) => mugful * at.dips.reduce((sum, dip) => sum + span(t, dip, dip + 0.12), 0) + running(t);
  const poured = (t) =>
    mugful * at.dips.reduce((sum, dip) => sum + span(t, dip + 0.85, dip + 1.1), 0) + running(t);

  const tankLevel = (t) => startLevel - taken(t) / tankArea / (TANK.height - 0.1);
  const murk = smoothPath([
    [at.nights[0], 0],
    [at.dirty + 0.4, 0.3],
    [at.dips[0], 0.32],
    [at.swirl + 0.5, 1],
    [at.flow + 0.8, 1],
    [at.congrats + 0.4, 0.04],
  ]);
  return {
    tankLevel,
    surface: (t) => BOTTOM + tankLevel(t) * (TANK.height - 0.1),
    murk: (t) => murk(t)[0],
    bucketVolume: poured,
  };
}

const NIGHTS = 2;
/** 0 = day, 1 = midnight. The nights pass while the dirt sinks. */
const nightAt = (at, t) => Math.sin(Math.PI * NIGHTS * span(t, ...at.nights)) ** 2;
/** How far the sun is to the right: it sets there and rises on the left. */
const sunAt = (at, t) => Math.sin(Math.PI * 2 * NIGHTS * span(t, ...at.nights));

const NIGHT_TOP = new THREE.Color('#0b1636');
const NIGHT_BOTTOM = new THREE.Color('#33466f');

/** The stage goes back to its normal light before every sub-frame, so this changes nothing for good. */
function setDaylight(stage, night, sun) {
  const { sky, scene, light, keyLight, skyLight, rimLight } = stage;
  light.direction.x += 9 * sun;
  sky.top.lerp(NIGHT_TOP, night);
  sky.bottom.lerp(NIGHT_BOTTOM, night);
  scene.fog.color.copy(sky.bottom);
  scene.environmentIntensity *= lerp(1, 0.4, night);
  keyLight.intensity *= lerp(1, 0.12, night);
  skyLight.intensity *= lerp(1, 0.5, night);
  rimLight.intensity *= lerp(1, 1.3, night);
}

// ── Tank

/** The tank comes down on the table while the camera looks from above; water jumps over its rim. */
function createTankPart({ group, at, water }) {
  const tank = createTank(TANK.width, TANK.height, TANK.depth);
  const drops = createDrops(group, '#bfe9ff');
  const bubbles = new InstancePool(group, new THREE.SphereGeometry(1, 14, 10), bubbleMaterial(), 160, {
    renderOrder: 8,
  });
  group.add(tank.group);

  return (t) => {
    const fall = 1.6 * (1 - easeIn(span(t, -0.1, at.landing)));
    const bounce = 0.1 * Math.sin(Math.PI * span(t, at.landing, at.landing + 0.18));
    tank.group.position.y = TABLE + fall + bounce;

    const shaken = t < at.splash ? t - at.landing : t - at.splash;
    const wave = 0.025 + (shaken > 0 ? 0.13 * Math.exp(-2.6 * shaken) : 0) + 0.05 * stirring(at, t);
    tank.update({ level: water.tankLevel(t), murk: water.murk(t), t, wave });

    drops.begin();
    const surface = water.surface(t);
    splash(drops, t, {
      start: at.landing,
      x: 0,
      y: surface,
      z: 0,
      height: 1.6,
      spread: 4,
      count: 60,
      seed: 3,
    });
    splash(drops, t, { start: at.splash, x: 0, y: surface, z: 0, radius: 1.5, height: 3.4, count: 190 });
    for (const [i, dip] of at.dips.entries()) {
      splash(drops, t, {
        start: dip,
        x: 0.8,
        y: surface,
        z: 0.5,
        height: 0.9,
        spread: 1.6,
        count: 50,
        seed: i,
      });
    }
    drops.end();

    bubbles.begin();
    const fizz = span(t, at.splash, at.splash + 0.1) * (1 - span(t, at.splash + 0.3, at.splash + 1.5));
    risingBubbles(bubbles, t, {
      min: [-1.3, BOTTOM + 0.4, -1],
      max: [1.3, surface, 1],
      count: 90,
      size: 0.1 * fizz,
      speed: 2.4,
    });
    bubbles.end();
  };
}

/** 0…1: how much the mug moves the water at second t. */
const stirring = (at, t) => Math.max(...at.dips.map((dip) => during(t, dip - 0.05, dip + 0.3, 0.4)));

function createDrops(group, color, capacity = 420) {
  const material = new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.04,
    clearcoat: 1,
    transparent: true,
    opacity: 0.85,
  });
  return new InstancePool(group, new THREE.SphereGeometry(1, 10, 8), material, capacity);
}

// ── Crab

function createCrabPart({ group, at, water }) {
  const crab = createCrab();
  group.add(crab.group);
  const landed = at.splash + 0.85;

  // the hose will come down on the right, so the crab ends up on the left
  const walk = smoothPath([
    [landed, 0],
    [at.nights[0] + 0.1, 0.5],
    [at.bottom, -0.5],
    [at.dips[0], -0.55],
    [at.swirl, -0.45],
    [at.smart, -0.45],
    [at.hoseIn, -0.62],
    [at.flow, -0.55],
    [at.dirtLeaves, -0.62],
    [at.congrats - 0.1, -0.45],
    [at.congrats + 0.3, -0.5],
  ]);
  const limp = smoothPath([
    [at.nights[0] + 0.3, 0],
    [at.dirty + 0.2, 1],
    [at.dips[0], 0.9],
    [at.dips[0] + 0.4, 0.3],
    [at.swirl + 0.7, 0.6],
    [at.smart - 0.1, 0.6],
    [at.smart + 0.25, 0.05],
    [at.outletDown, 0.3],
    [at.flow, 0.3],
    [at.noPump, 0],
  ]);

  const xAt = (t) => walk(t)[0];

  return (t) => {
    const x = xAt(t);
    const speed = (xAt(t + 0.04) - xAt(t - 0.04)) / 0.08;
    const tired = limp(t)[0];
    const { y, dangle } = fallAndSink(t, at, water, landed);
    const cheer = smooth(span(t, at.congrats - 0.1, at.congrats + 0.35));
    const idea = during(t, at.smart - 0.12, at.smart + 0.8);
    const startled = during(t, at.swirl - 0.1, at.swirl + 0.5);
    const breath = 0.5 + 0.5 * Math.sin(t * 2.4);
    const hop = 0.1 * cheer * Math.abs(Math.sin((t - at.congrats) * 7));

    // at limp 1 the body lies 0.09 below the feet
    crab.group.position.set(x, y + 0.09 * tired + hop, -0.27 - 0.05 * dangle);
    crab.group.rotation.y = 0.12 + 0.12 * smooth(span(t, at.hoseIn, at.lower));
    crab.pose({
      // one cycle of the legs moves a crab by 0.67 units, so the feet do not slip
      step: x / 0.67 + (dangle > 0 ? t : 0),
      stride: clamp(Math.abs(speed) * 2.5),
      limp: tired,
      pale: 0.6 * tired,
      dangle,
      swing: t * 2.2,
      clawL: Math.max(
        0.12 * breath * (1 - tired),
        0.8 * dangle,
        0.95 * idea,
        0.5 * startled,
        cheer * (0.88 + 0.12 * Math.sin(t * 9)),
      ),
      clawR: Math.max(
        0.08 * (1 - breath) * (1 - tired),
        0.9 * dangle,
        0.4 * startled,
        cheer * (0.88 + 0.12 * Math.sin(t * 9 + 2.4)),
      ),
      pinchL: 0.15 + 0.35 * breath * (1 - tired) + (cheer + idea) * (0.4 + 0.4 * Math.sin(t * 15)),
      pinchR: 0.15 + 0.3 * (1 - breath) * (1 - tired) + cheer * (0.4 + 0.4 * Math.sin(t * 15 + 2)),
      spread: 0.35 * dangle + 0.2 * cheer,
      look: lookAt(t, at),
    });
  };
}

/** Before the splash the crab falls through the air, after it it sinks; `landed` is when it stands. */
function fallAndSink(t, at, water, landed) {
  const start = water.surface(at.splash) + 0.2;
  if (t < at.splash) {
    // slower than in real air: the crab is already in the very first frame, 3.7 units above the water
    return { y: start + 3.7 * (1 - t / at.splash) ** 2, dangle: 1 };
  }
  const dangle = 1 - smooth(span(t, landed - 0.35, landed));
  // the toes of a hanging crab reach 0.81 below its origin; keep them above the glass while the legs fold
  const lowest = BOTTOM + 0.85 * Math.sqrt(dangle);
  return { y: Math.max(lerp(start, BOTTOM, easeOut(span(t, at.splash, landed))), lowest), dangle };
}

/** The eyes follow what happens: the mug goes up to the right twice, then the hose comes from the right. */
function lookAt(t, at) {
  const calm = 0.45 * Math.sin(t * 1.7);
  const mug = Math.max(...at.dips.map((dip) => during(t, dip, dip + 0.75)));
  const hose = 0.85 * during(t, at.hoseIn - 0.3, at.congrats - 0.6, 0.45);
  return lerp(calm, 1, Math.max(mug, hose));
}

// ── Dirt

const GRAINS = 640;

/** Height of the dirt on the bottom, in units, when it has settled. */
const pileHeight = (x, z) =>
  0.1 +
  0.2 * Math.exp(-((x + 1.5) ** 2 + (z - 0.9) ** 2) * 1.6) +
  0.24 * Math.exp(-((x - 1.1) ** 2 + (z + 0.7) ** 2) * 0.9) +
  0.16 * Math.exp(-((x - 0.5) ** 2 + (z - 1.2) ** 2) * 2.4) +
  0.035 * Math.sin(x * 5.1 + z * 3.3) * Math.sin(z * 6.7 - x * 2.1);

/** Dirt sinks and piles up, the mug whirls it up, the hose takes it away grain by grain. */
function createDirtPart({ group, at, water }) {
  const hosePath = createTube(HOSE.running, HOSE_RADIUS, { shell: false }).curve;
  const bucket = createBucketShape();
  const mud = createMud();
  const grains = new InstancePool(
    group,
    gritGeometry(),
    new THREE.MeshStandardMaterial({ roughness: 0.9 }),
    GRAINS,
    {
      colored: true,
      shadow: true,
    },
  );
  const puffs = createPuffs(group, 70);
  group.add(mud);

  const mudAmount = smoothPath([
    [at.nights[0] + 0.2, 0],
    [at.dirty + 0.3, 1],
    [at.dips[0], 1],
    [at.swirl + 0.5, 0.3],
    [at.flow + 0.6, 0.3],
    [at.congrats - 0.3, 0],
  ]);
  const seeds = createGrainSeeds(at);
  const point = new THREE.Vector3();

  return (t) => {
    const mudNow = mudAmount(t)[0];
    mud.scale.y = Math.max(mudNow, 0.001);
    mud.visible = mudNow > 0.02;

    grains.begin();
    for (const [i, seed] of seeds.entries()) {
      if (t < seed.sinkStart) continue;
      placeInTank(point, seed, t, water.surface(t));
      const trip = t - seed.leaves;
      if (trip > 0) placeOnTrip(point, seed, trip, hosePath, () => bucket.surface(water.bucketVolume(t)));
      const roll = seed.turn + (1 - seed.rest) * t;
      grains.add(point.x, point.y, point.z, seed.size, roll, roll * 1.3, 0, DIRT_COLORS[i % 4]);
    }
    grains.end();

    puffs.begin();
    placePuffs(puffs, t, at, water.surface(t));
    puffs.end();
  };
}

/** The random numbers of every grain are drawn once; the same seed gives the same film in every process. */
function createGrainSeeds(at) {
  const next = random(12);
  const [firstDip] = at.dips;
  return Array.from({ length: GRAINS }, (_, i) => {
    const x = (next() - 0.5) * (TANK.width - 0.4);
    const z = (next() - 0.5) * (TANK.depth - 0.4);
    return {
      x,
      z,
      size: 0.022 + 0.045 * next() ** 2,
      turn: next() * 6,
      rest: 0.4 * next(),
      sinkStart: lerp(at.nights[0] - 0.2, at.dirty - 0.5, next()),
      // the first mug lifts what lies near it, the second one the rest
      rises: next() < 0.35 ? firstDip + 0.05 + 0.4 * next() : lerp(at.dips[1], at.swirl + 0.25, next()),
      angle: next() * 6.28,
      orbit: Math.sqrt(next()),
      height: next(),
      spin: 0.25 + 0.5 * next(),
      leaves: lerp(at.flow + 0.05, at.congrats - 1.3, (i + next()) / GRAINS),
      side: next() * 6.28,
      inBucket: [next(), next(), next()],
    };
  });
}

/** On the bottom, or floating in the whirl after the mug. */
function placeInTank(point, seed, t, surface) {
  const sink = span(t, seed.sinkStart, seed.sinkStart + 1.1);
  const floor = BOTTOM + pileHeight(seed.x, seed.z) + seed.size * 0.3;
  point.set(
    seed.x + 0.08 * Math.sin(t * 3 + seed.turn) * (1 - sink),
    lerp(surface - 0.05, floor, smooth(sink) * 0.5 + sink * 0.5),
    seed.z,
  );
  const up = easeOut(span(t, seed.rises, seed.rises + 0.7));
  if (up <= 0) return;
  const angle = seed.angle + (t - seed.rises) * seed.spin * 1.6;
  const floatY =
    BOTTOM + 0.25 + seed.height * (surface - BOTTOM - 0.4) + 0.06 * Math.sin(t * 1.5 + seed.turn);
  point.x = lerp(point.x, Math.cos(angle) * seed.orbit * (TANK.width / 2 - 0.25), up);
  point.y = lerp(point.y, floatY, up);
  point.z = lerp(point.z, Math.sin(angle) * seed.orbit * (TANK.depth / 2 - 0.25), up);
}

const TO_INTAKE = 0.6; // seconds from the tank to the end of the hose
const IN_HOSE = 1.3;
const along = new THREE.Vector3();
const across = new THREE.Vector3();
const DEPTH = new THREE.Vector3(0, 0, 1);

/** `trip` seconds after the hose has caught a grain: to the intake, through the hose, down into the bucket. */
function placeOnTrip(point, seed, trip, hosePath, bucketSurface) {
  if (trip < TO_INTAKE) {
    const k = easeIn(trip / TO_INTAKE);
    point.lerp(INTAKE, k);
    return;
  }
  const k = (trip - TO_INTAKE) / IN_HOSE;
  if (k < 1) {
    // near the wall of the hose, where it can be seen, not in the middle of the water
    hosePath.getPointAt(k, point);
    hosePath.getTangentAt(k, along);
    across.crossVectors(DEPTH, along).normalize();
    const r = HOSE_RADIUS * 0.76;
    point.addScaledVector(across, r * Math.cos(seed.side)).z += r * Math.sin(seed.side);
    return;
  }
  const [a, b, c] = seed.inBucket;
  const surface = bucketSurface();
  const fallen = easeIn((trip - TO_INTAKE - IN_HOSE) / 0.3);
  const radius = 1.1 * Math.sqrt(b);
  const drift = clamp((trip - TO_INTAKE - IN_HOSE - 0.25) / 0.8);
  point.set(
    lerp(HOSE_END.x, BUCKET.x + Math.cos(a * 6.28 + trip * 0.4) * radius, drift),
    fallen < 1
      ? lerp(HOSE_END.y - 0.6, surface, fallen)
      : lerp(surface, 0.2 + c * (surface - 0.3), smooth(drift)),
    lerp(HOSE_END.z, BUCKET.z + Math.sin(a * 6.28 + trip * 0.4) * radius, drift),
  );
}

const createPuffs = (group, capacity) =>
  new InstancePool(group, new THREE.PlaneGeometry(2, 2), puffMaterial('#6f5420'), capacity, {
    renderOrder: 4,
  });

/** Clouds that shoot up where the mug dips in, then all over the bottom. */
function placePuffs(pool, t, at, surface) {
  const next = random(5);
  for (let i = 0; i < 64; i++) {
    const [a, b, c, d, e] = [next(), next(), next(), next(), next()];
    const early = i < 22;
    const dip = at.dips[i % 2];
    const born = early ? dip + 0.05 + 0.25 * a : lerp(at.dips[1] + 0.2, at.swirl + 0.35, a);
    const age = t - born;
    if (age < 0) continue;
    const radius = lerp(0.2, 0.5 + 0.35 * b, easeOut(age / 1.1));
    const reachX = TANK.width / 2 - 0.15 - radius;
    const reachZ = TANK.depth / 2 - 0.15 - radius;
    const x = early ? 0.8 + (c - 0.5) * 2.4 * easeOut(age) : (c - 0.5) * 2 * reachX;
    const y = lerp(BOTTOM + 0.15, BOTTOM + 0.5 + e * (surface - BOTTOM - 1), easeOut(age / 1.3));
    const z = early ? 0.4 + (d - 0.5) * 2 * easeOut(age) : lerp(-reachZ, reachZ, d * d); // most behind the crab
    const fresh = span(age, 0, 0.2) * lerp(0.75, z < 0 ? 0.5 : 0.18, span(age, 0.6, 1.8));
    const cleared = 1 - smooth(span(t, at.flow + 0.3, at.noPump));
    pool.add(
      clamp(x + 0.2 * Math.sin(t * 0.8 + i), -reachX, reachX),
      Math.min(y, surface - radius),
      clamp(z, -reachZ, reachZ),
      radius,
      0,
      0,
      0,
      null,
      radius,
      fresh * cleared,
    );
  }
}

/** The layer of mud under the grains: a flat sheet, raised to `pileHeight`. */
function createMud() {
  const margin = 0.18;
  const geometry = new THREE.PlaneGeometry(TANK.width - margin, TANK.depth - margin, 60, 48).rotateX(
    -Math.PI / 2,
  );
  const position = geometry.attributes.position;
  for (let i = 0; i < position.count; i++) position.setY(i, pileHeight(position.getX(i), position.getZ(i)));
  geometry.computeVertexNormals();
  const mud = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: '#7d5a26', roughness: 1 }));
  mud.position.y = BOTTOM;
  mud.receiveShadow = true;
  return mud;
}

// ── Mug

/** Two scoops into the bucket, then it comes back with clean water and fills the hose. */
function createMugPart({ group, at, water }) {
  const mug = createMug();
  mug.group.scale.setScalar(MUG_SCALE);
  const stream = createStream(0.24);
  const spill = createDrops(group, '#d8b878', 160);
  const bucket = createBucketShape();
  group.add(mug.group, stream.group);

  const path = mugPath(at);
  const pours = [
    ...at.dips.map((dip) => ({ start: dip + 0.62, end: dip + 0.86, color: DIRTY_WATER, amount: 1 })),
    { start: at.fill - 0.1, end: at.fill + 0.42, color: CLEAR_WATER, amount: 0.6 },
  ];
  const [leaves, returns] = [at.dips[1] + 1.4, at.fill - 0.85];

  return (t) => {
    const [x, y, z, tilt] = path(t);
    mug.group.visible = t > at.dips[0] - MUG_LEAD && t < at.fill + 1.1 && (t < leaves || t > returns);
    mug.group.position.set(x, y, z);
    mug.group.rotation.set(0, Math.PI, tilt); // turned round: it pours towards +X, away from its handle
    const clean = t > returns;
    const full = clean ? t < at.fill + 0.4 : at.dips.some((dip) => t > dip && t < dip + 0.7);
    mug.water.visible = full && tilt < 1.1;
    mug.water.rotation.z = -tilt; // the surface stays level when the mug leans
    mug.water.scale.x = 1 / Math.cos(Math.min(tilt, 0.8));
    mug.water.material.color.set(clean ? CLEAR_WATER : DIRTY_WATER);

    const bucketSurface = bucket.surface(water.bucketVolume(t));
    const target = clean ? HOSE.cup[0][1] - 0.05 : bucketSurface;
    placePour(
      stream,
      t,
      pours.find(({ start, end }) => t > start && t < end + 0.25),
      path,
      target,
    );

    spill.begin();
    const impact = { x: 3.5, y: bucketSurface, z: 0.9, radius: 0.9, height: 1.5, spread: 1.6, count: 70 };
    for (const i of [0, 1]) splash(spill, t, { ...impact, start: pours[i].start + 0.25, seed: i + 5 });
    spill.end();
  };
}

/** Keys [second, x, y, z, tilt in radians] of the bottom of the mug. */
function mugPath(at) {
  const [first, second] = at.dips;
  const scoop = (dip) => [
    [dip + 0.08, 0.75, TABLE + 1.3, 0.5, 0.35],
    [dip + 0.36, 1.0, RIM + 0.5, 0.5, 0],
    [dip + 0.56, 2.45, RIM + 0.75, 0.8, 0.3],
    [dip + 0.7, 2.62, RIM + 0.7, 0.9, 1.85],
    [dip + 0.86, 2.62, RIM + 0.75, 0.9, 1.75],
  ];
  // to the left of the open end of the hose, so that the lip of the tilted mug is right above it
  const [x, y, z] = [HOSE.cup[0][0] - 0.97, HOSE.cup[0][1] + 1.3, HOSE.cup[0][2]];
  return smoothPath([
    [first - MUG_LEAD, 1.4, RIM + 5, 0.5, 0],
    ...scoop(first),
    [second - 0.13, 1.4, RIM + 0.9, 0.5, 0],
    ...scoop(second),
    [second + 1.4, 1.5, RIM + 6, 0.5, 0],
    [at.fill - 0.85, -4.5, RIM + 6, z, 0],
    [at.fill - 0.3, x, y, z, 0.4],
    [at.fill - 0.08, x, y, z, 1.8],
    [at.fill + 0.45, x, y, z, 1.8],
    [at.fill + 1.1, -5, RIM + 6, z, 0.3],
  ]);
}

/** Water from the lip of the mug down to `target`. When the mug swings back, the last water still falls. */
function placePour(stream, t, pour, path, target) {
  stream.group.visible = Boolean(pour);
  if (!pour) return;
  const { start, end, color, amount } = pour;
  const [x, y, z, tilt] = path(Math.min(t, end));
  const [lipX, lipY] = mugLip(x, y, tilt, { scale: MUG_SCALE });
  const top = lerp(lipY, target, easeIn(span(t, end, end + 0.25)));
  const bottom = lerp(lipY, target, easeIn(span(t, start, start + 0.25)));
  stream.update(t, { x: lipX, z, top, bottom, color, amount, speed: 4 });
}

// ── Hose

/** The hose is filled, one end goes into the tank, the other one down to the bucket; then the tap opens. */
function createHosePart({ group, at }) {
  const hose = createTube(HOSE.cup, HOSE_RADIUS, { wallOpacity: 0.55 });
  // dirty water follows the clean water; a second, slightly thicker thread of water covers the first
  const dirty = createTube(HOSE.running, HOSE_RADIUS * 1.05, { shell: false });
  const tap = createTap(HOSE_RADIUS);
  const stream = createStream(0.2);
  group.add(hose.group, dirty.group, tap.group, stream.group);

  const shapes = smoothPath(
    [
      [at.hoseIn - 0.6, HOSE.coil],
      [at.hoseIn + 0.15, HOSE.cup],
      [at.fill + 0.62, HOSE.cup],
      [at.intakeDown - 0.4, HOSE.overTank],
      [at.intakeDown + 0.12, HOSE.inTank],
      [at.outletDown - 0.05, HOSE.inTank],
      [at.lower, HOSE.running],
    ].map(([t, shape]) => [t, ...shape.flat()]),
  );
  const points = HOSE.cup.map(() => new THREE.Vector3());
  const down = new THREE.Vector3(0, -1, 0);
  const waterColor = new THREE.Color();

  return (t) => {
    const visible = t > at.hoseIn - 0.6;
    for (const part of [hose, tap]) part.group.visible = visible;
    dirty.group.visible = t > at.flow;
    stream.group.visible = false;
    if (!visible) return;

    const shape = shapes(t);
    points.forEach((point, i) => point.fromArray(shape, i * 3));
    hose.bend(points);
    // `t * speed` would jump when the speed changes, so the distance goes in as time, at speed 1
    const distance = 6 * Math.max(0, t - at.flow);
    hose.update(distance, {
      to: smooth(span(t, at.fill - 0.05, at.fill + 0.6)),
      color: CLEAR_WATER,
      speed: 1,
    });
    const front = span(t, at.flow + 0.05, at.flow + 1.5);
    dirty.update(distance, { to: front, color: DIRTY_WATER, speed: 1 });

    tap.group.position.copy(points.at(-1));
    tap.group.quaternion.setFromUnitVectors(down, hose.curve.getTangentAt(1, along));
    const open = smooth(span(t, at.flow - 0.14, at.flow + 0.06));
    tap.update({ open });

    const outlet = HOSE_END.y - tap.length;
    waterColor.set(CLEAR_WATER).lerp(new THREE.Color(DIRTY_WATER), span(front, 0.9, 1));
    stream.update(distance, {
      x: HOSE_END.x,
      z: HOSE_END.z,
      top: outlet + 0.05,
      bottom: lerp(outlet, 0.7, easeIn(span(t, at.flow, at.flow + 0.25))),
      color: waterColor,
      amount: open,
      speed: 1,
    });
  };
}

// ── Bucket

/** The scaled bucket as a shape: `surface(volume)` is the height of `volume` units³ of water in it. */
function createBucketShape() {
  const inner = (1.62 - 0.07) * BUCKET.scale; // radius at the bottom, see createBucket
  const slope = (2.05 - 1.62) / 3.3;
  // a cone: volume = π / (3 · slope) · (radius³ − inner³)
  const surface = (volume) =>
    0.1 * BUCKET.scale + (Math.cbrt(inner ** 3 + (3 * slope * volume) / Math.PI) - inner) / slope;
  return { surface };
}

function createBucketPart({ group, at, water }) {
  const bucket = createBucket();
  const shape = createBucketShape();
  const drops = createDrops(group, '#c9a565', 300);
  const clouds = createPuffs(group, 16);
  bucket.group.position.set(BUCKET.x, 0, BUCKET.z);
  bucket.group.scale.setScalar(BUCKET.scale);
  bucket.group.rotation.y = 0.5;
  group.add(bucket.group);

  return (t) => {
    const surface = shape.surface(water.bucketVolume(t));
    const level = (surface / BUCKET.scale - 0.1) / (bucket.height - 0.25);
    const running = span(t, at.flow + 0.2, at.flow + 0.4);
    bucket.update({ level, murk: 1, t, wave: 0.03 + 0.06 * running });

    clouds.begin();
    for (let i = 0; i < 16; i++) {
      const angle = i * 2.4 + t * (0.5 + 0.1 * (i % 4));
      const [x, z] = [Math.cos(angle) * 0.45, Math.sin(angle) * 0.45];
      const y = 0.55 + ((i * 0.37) % 1) * Math.max(0, surface - 1.05);
      clouds.add(BUCKET.x + x, y, BUCKET.z + z, 0.55, 0, 0, 0, null, 0.55, 0.45 * span(surface, 0.9, 1.3));
    }
    clouds.end();

    drops.begin();
    const impact = { x: HOSE_END.x, y: surface, z: HOSE_END.z, radius: 0.9 };
    const arrival = at.flow + 0.25;
    splash(drops, t, { ...impact, start: arrival, height: 1.7, spread: 1.5, count: 90, size: 0.1 });
    for (let start = arrival + 0.3, seed = 2; start < at.end; start += 0.3, seed++) {
      splash(drops, t, { ...impact, start, height: 0.5, spread: 0.8, count: 26, size: 0.06, seed });
    }
    drops.end();
  };
}

// ── The bright moment and the party

function createPartyPart({ group, at }) {
  const stars = new InstancePool(
    group,
    starGeometry(),
    new THREE.MeshStandardMaterial({
      color: '#ffc21a',
      emissive: '#ff9d00',
      emissiveIntensity: 0.9,
      roughness: 0.4,
    }),
    20,
  );
  const paper = new InstancePool(
    group,
    new THREE.BoxGeometry(0.34, 0.02, 0.2),
    new THREE.MeshStandardMaterial({ roughness: 0.5 }),
    420,
    { colored: true, shadow: true },
  );

  return (t) => {
    stars.begin();
    placeStars(stars, t - at.smart + 0.05);
    stars.end();
    paper.begin();
    const rain = { start: at.congrats - 0.6, duration: 3.6, count: 200, speed: 5 };
    // in front of the tank and behind it, so that no paper falls through the glass
    confetti(paper, t, { ...rain, min: [-5, 0.03, 2.4], max: [6.5, 13, 6], seed: 1 });
    confetti(paper, t, { ...rain, min: [-7, 0.03, -7], max: [7, 13, -2.4], seed: 2 });
    paper.end();
  };
}

/** A ring of stars that bursts out in front of the tank and is gone after a second. */
function placeStars(pool, age) {
  if (age < 0 || age > 1) return;
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2 + 0.26;
    const reach = (i % 2 ? 2.5 : 1.9) * easeOut(age / 0.6);
    const size = (i % 2 ? 0.2 : 0.3) * pop(age / 0.3) * (1 - easeIn(span(age, 0.5, 1)));
    pool.add(
      -0.4 + Math.cos(angle) * reach,
      TABLE + 1.7 + Math.sin(angle) * reach,
      2.1,
      size,
      0,
      age * 2,
      angle + age * 3,
    );
  }
}

// ── Flat signs on the finished picture

function drawDays(g, t, at, word) {
  const [start, end] = at.nights;
  const day = 1 + Math.floor(4.99 * span(t, start, end));
  const leaves = Math.min(end + 0.5, at.dips[0] - MUG_LEAD); // the mug comes in where the sign was
  const alpha = span(t, start - 0.1, start + 0.1) * (1 - span(t, leaves, leaves + 0.2));
  drawLabel(g, `${word} ${day}`, 510, 310, { size: 110, color: '#ffd21f', alpha });
}

const mark = new THREE.Vector3();

/** A dashed line at the height of the water in the tank, and an arrow down to the lower outlet. */
function drawWaterline(g, t, camera, at, water, string) {
  const alpha = span(t, at.lower - 0.3, at.lower - 0.1) * (1 - span(t, at.flow + 0.15, at.flow + 0.4));
  if (alpha <= 0) return;
  const z = HOSE_END.z; // in the plane of the outlet, so that perspective does not change the comparison
  const toScreen = (x, y) => projectToScreen(camera, mark.set(x, y, z));
  const surface = water.surface(t);
  const right = lerp(-TANK.width / 2, 5.2, easeOut(span(t, at.lower - 0.3, at.lower + 0.15)));
  const arrow = easeOut(span(t, at.lower + 0.1, at.lower + 0.4));
  const outlet = HOSE_END.y - 0.65;

  g.save();
  g.globalAlpha = alpha;
  g.lineCap = 'round';
  strokeLine(g, toScreen(-TANK.width / 2, surface), toScreen(right, surface), '#ffffff', [26, 20]);
  if (arrow > 0.02) {
    const from = toScreen(4.5, surface - 0.1);
    const to = toScreen(4.5, lerp(surface - 0.1, outlet, arrow));
    strokeLine(g, from, to, '#ffd21f');
    strokeLine(g, [to[0] - 24, to[1] - 26], to, '#ffd21f');
    strokeLine(g, [to[0] + 24, to[1] - 26], to, '#ffd21f');
  }
  g.restore();
  const [labelX, labelY] = toScreen(4.2, surface);
  drawLabel(g, string('waterline'), labelX, labelY - 50, { size: 46, alpha });
  const [lowX, lowY] = toScreen(4.7, outlet);
  drawLabel(g, string('outlet'), lowX, lowY + 50, { size: 58, color: '#ffd21f', alpha: alpha * arrow });
}

function strokeLine(g, from, to, color, dash = []) {
  g.setLineDash(dash);
  for (const [style, width] of [
    ['#0b0d10', 18],
    [color, 9],
  ]) {
    g.strokeStyle = style;
    g.lineWidth = width;
    g.beginPath();
    g.moveTo(from[0], from[1]);
    g.lineTo(to[0], to[1]);
    g.stroke();
  }
}

// ── Camera

function cameraKeys(at) {
  const [firstDip] = at.dips;
  return [
    view(0, -12, 60, 17, [0, TABLE + 1.4, 0]),
    view(at.splash - 0.1, -10, 38, 16.5, [0, TABLE + 1.8, 0]),
    view(at.glass + 0.1, -16, 14, 15, [0, TABLE + 1.2, 0]),
    view(at.bottom, 6, 9, 13, [-0.2, TABLE + 0.9, 0]),
    view(at.dirty + 0.35, 14, 9, 11, [-0.35, TABLE + 0.6, 0]),
    view(firstDip + 0.05, 8, 18, 17, [0.6, TABLE + 1.8, 0]),
    view(firstDip + 0.7, 5, 18, 19.5, [1.2, TABLE + 1.7, 0]),
    view(at.dips[1] + 0.6, -3, 17, 18.5, [1.1, TABLE + 1.7, 0]),
    view(at.swirl + 0.4, -14, 12, 14, [0, TABLE + 1.3, 0]),
    view(at.smart + 0.1, -4, 9, 13.5, [0, TABLE + 1.4, 0]),
    view(at.fill - 0.05, 12, 11, 22, [0.4, TABLE + 3.1, 0]),
    view(at.fill + 0.5, 17, 12, 21.5, [0.5, TABLE + 3.1, 0]),
    view(at.intakeDown + 0.1, 26, 12, 17, [0.8, TABLE + 1.6, 0]),
    view(at.lower, 36, 8, 23, [1.1, 3.6, 0]),
    view(at.flow + 0.35, 39, 7, 22, [1.2, 3.5, 0]),
    view(at.dirtLeaves + 0.35, 30, 13, 15.5, [1.4, TABLE + 1.3, 0]),
    view(at.noPump + 0.2, 37, 14, 17.5, [2.0, 3.0, 0]),
    view(at.congrats + 0.6, -5, 9, 13, [-0.25, TABLE + 1.0, 0]),
    view(at.title - 0.35, 15, 10, 15, [0, TABLE + 1.2, 0]),
    view(at.title + 0.25, 30, 9, 25, [0.9, 5.4, 0]),
    view(at.end, 38, 8, 24, [1.0, 5.3, 0]),
  ];
}

/** Shadows are sharp where the light looks: first the tank alone, later tank and bucket. */
function focusKeys(at) {
  return [
    [0, 0, TABLE + 0.5, 0, 6],
    [at.smart, 0, TABLE + 0.5, 0, 6],
    [at.fill, 0.8, TABLE, 0.5, 8],
  ];
}
