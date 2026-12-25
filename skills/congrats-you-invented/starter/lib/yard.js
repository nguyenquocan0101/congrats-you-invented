// A farm yard: earth with stones and straw, tufts of grass, a fence, a chicken coop, bushes and hills.
//
// One call is enough to be outdoors:
//   const yard = createYard();            // once
//   group.add(yard.group);
//   yard.update(t, stage);                // in update(t)
//
// Units: 1 = 100 mm, Y up, the ground is y = 0. The middle is free: the camera looks from +Z towards −Z, the
// fence stands across at z = −11, the coop behind it on the left. A circle of about 6 units around the origin
// has no grass.
import * as THREE from 'three';
import { lerp, random } from './ease.js';
import { InstancePool } from './particles.js';
import { gritGeometry } from './props.js';

const TURN = Math.PI * 2;
const SKY_TOP = '#3f9be0';
const SKY_BOTTOM = '#cfe9f5'; // also the colour of the fog, so that the hills fade into the sky

const standard = (options) => new THREE.MeshStandardMaterial(options);

function mesh(geometry, options, shadow = true) {
  const result = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial({ roughness: 0.7, ...options }));
  result.castShadow = result.receiveShadow = shadow;
  return result;
}

const box = ([width, height, depth], [x, y, z], options) =>
  mesh(new THREE.BoxGeometry(width, height, depth).translate(x, y, z), options);

/** A random place on a ring around the origin, evenly spread between the two radii. */
function placeOnRing(next, inner, outer) {
  const angle = next() * TURN;
  const distance = inner + (outer - inner) * Math.sqrt(next());
  return [Math.cos(angle) * distance, Math.sin(angle) * distance];
}

/**
 * The whole yard.
 *
 * `update(t, stage)` moves the grass in the wind and gives the stage its outdoor look: no tiled floor, a blue
 * sky and fog of the same colour. The stage takes its first look back before every sub-frame, so call it in
 * every `update(t)` of the scene while the yard is visible. To change the look, set `stage.sky` after it.
 *
 * @returns {{ group, update }}
 */
export function createYard() {
  const group = new THREE.Group();
  const next = random(77);
  group.add(createEarth(next), createMeadow());
  scatterStones(group, next);
  scatterStraw(group, next);
  group.add(createFence(next), createCoop());
  plantBushes(group, next);
  group.add(createHills());
  const moveGrass = plantGrass(group, next);

  function update(t, stage) {
    stage.floor.visible = false;
    stage.sky.top.set(SKY_TOP);
    stage.sky.bottom.set(SKY_BOTTOM);
    stage.scene.fog.color.copy(stage.sky.bottom);
    moveGrass(t);
  }
  return { group, update };
}

// ───────────────────────── The ground

function createEarth(next) {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.fillStyle = '#c79a62';
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 12000; i++) {
    const color = next() < 0.55 ? '122,82,42' : '240,208,150';
    g.fillStyle = `rgba(${color},${0.05 + next() * 0.13})`;
    g.beginPath();
    g.ellipse(next() * size, next() * size, 1 + next() * 7, 1 + next() * 4, next() * 3, 0, 7);
    g.fill();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(26, 26);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const earth = mesh(new THREE.CircleGeometry(150, 64).rotateX(-Math.PI / 2), { map: texture, roughness: 1 });
  earth.castShadow = false;
  return earth;
}

/** Green land from behind the fence to the horizon. */
function createMeadow() {
  const meadow = mesh(new THREE.PlaneGeometry(400, 200).rotateX(-Math.PI / 2), {
    color: '#86b458',
    roughness: 1,
  });
  meadow.position.set(0, 0.03, -112.2);
  meadow.castShadow = false;
  return meadow;
}

function scatterStones(parent, next) {
  const count = 150;
  const pool = new InstancePool(parent, gritGeometry(), standard({ roughness: 0.95 }), count, {
    shadow: true,
    colored: true,
  });
  pool.begin();
  for (let i = 0; i < count; i++) {
    const [x, z] = placeOnRing(next, 2.4, 13.4);
    const color = ['#a98a5e', '#8f7a5c', '#c9ae80'][i % 3];
    const size = 0.03 + 0.09 * next() ** 3; // mostly small ones
    pool.add(x, 0.01, z, size, next() * 3, next() * 3, 0, color);
  }
  pool.end();
}

function scatterStraw(parent, next) {
  const count = 190;
  const stalk = new THREE.CylinderGeometry(0.018, 0.018, 1, 5).rotateZ(Math.PI / 2);
  const pool = new InstancePool(parent, stalk, standard({ roughness: 0.8 }), count, {
    shadow: true,
    colored: true,
  });
  pool.begin();
  for (let i = 0; i < count; i++) {
    const [x, z] = placeOnRing(next, 1.9, 10.9);
    const length = 0.25 + 0.6 * next();
    const color = ['#e8c569', '#d9ae4d', '#f2d98b'][i % 3];
    pool.add(x, 0.03, z, length, 0, next() * 3.1, 0.05 * (next() - 0.5), color, 1, 1);
  }
  pool.end();
}

/** Tufts of ten blades: one half along the fence, the other in a ring around the free middle. */
function plantGrass(parent, next) {
  const BLADES = 860;
  const cone = new THREE.ConeGeometry(0.05, 1, 4).translate(0, 0.5, 0);
  const pool = new InstancePool(parent, cone, standard({ roughness: 0.85 }), BLADES, {
    shadow: true,
    colored: true,
  });
  const blades = Array.from({ length: BLADES }, (_, i) => {
    const tuft = Math.floor(i / 10);
    const nextOfTuft = random(tuft + 300); // the same for its ten blades
    const angle = nextOfTuft() * TURN;
    const distance = 6.5 + 7 * nextOfTuft();
    const atFence = tuft < 40;
    const x = atFence ? lerp(-16, 16, nextOfTuft()) : Math.cos(angle) * distance;
    const z = atFence ? -10.4 + 0.6 * nextOfTuft() : Math.sin(angle) * distance;
    return {
      x: x + 0.5 * (next() - 0.5),
      z: z + 0.5 * (next() - 0.5),
      lean: 0.6 * (next() - 0.5),
      height: 0.45 + 0.75 * next(),
      color: ['#6fa544', '#86ba52', '#578c39'][i % 3],
    };
  });
  return (t) => {
    pool.begin();
    for (const { x, z, lean, height, color } of blades) {
      pool.add(x, 0, z, 1, 0.3 * lean, 0, lean + 0.06 * Math.sin(t * 2 + x), color, height, 1);
    }
    pool.end();
  };
}

// ───────────────────────── What stands around

/** Fifteen posts and three rails, across at z = −11. */
function createFence(next) {
  const fence = new THREE.Group();
  for (let i = -7; i <= 7; i++) {
    const post = box([0.42, 3.5, 0.42], [0, 1.75, 0], {
      color: i % 2 ? '#a06834' : '#b07a42',
      roughness: 0.8,
    });
    post.position.set(i * 3.6, 0, -11);
    post.rotation.y = 0.1 * (next() - 0.5);
    fence.add(post);
  }
  for (const y of [1, 1.95, 2.9]) {
    const rail = box([56, 0.36, 0.16], [0, 0, 0], { color: '#bb8449', roughness: 0.8 });
    rail.position.set(0, y, -10.75);
    rail.rotation.z = 0.004 * (y - 2); // not quite level, as if nailed by hand
    fence.add(rail);
  }
  return fence;
}

/** Red chicken coop on four legs, about 7.7 high. */
function createCoop() {
  const coop = new THREE.Group();
  const red = { color: '#c8543a' };
  const white = { color: '#f6efe0' };
  const [width, depth, eaves] = [6.4, 4.6, 5.4];
  const gable = new THREE.Shape([
    new THREE.Vector2(-width / 2, 0),
    new THREE.Vector2(width / 2, 0),
    new THREE.Vector2(0, 2.3),
  ]);
  const attic = new THREE.ExtrudeGeometry(gable, { depth, bevelEnabled: false }).translate(
    0,
    eaves,
    -depth / 2,
  );
  coop.add(box([width, 4.4, depth], [0, 3.2, 0], red), mesh(attic, red));
  for (const side of [-1, 1]) {
    const roof = box([4.6, 0.24, 5.6], [0, 0, 0], { color: '#6f4630' });
    roof.position.set(side * 1.76, 6.65, 0);
    roof.rotation.z = -side * 0.623;
    coop.add(roof);
    for (const z of [-1.9, 1.9]) coop.add(box([0.4, 1.1, 0.4], [side * 2.8, 0.5, z], { color: '#7d4f2b' }));
    coop.add(box([0.22, 2.6, 0.2], [side * 1.05, 2.45, 2.36], white)); // door frame
  }
  coop.add(box([1.9, 2.3, 0.1], [0, 2.4, 2.32], { color: '#2c1c15' }));
  coop.add(box([2.32, 0.22, 0.2], [0, 3.7, 2.36], white));
  coop.position.set(-6.5, 0, -17);
  coop.rotation.y = 0.32;
  return coop;
}

function plantBushes(parent, next) {
  const count = 84;
  const leaves = standard({ roughness: 0.95, flatShading: true });
  const pool = new InstancePool(parent, gritGeometry(), leaves, count, { shadow: true, colored: true });
  pool.begin();
  for (let i = 0; i < count; i++) {
    const x = lerp(-26, 26, next());
    const size = 0.9 + 1.5 * next();
    const color = ['#5f9440', '#79ad4c', '#4d8038'][i % 3];
    pool.add(x, size * 0.5, -13.4 - 2.2 * next(), size, next() * 3, next() * 3, 0, color);
  }
  pool.end();
}

/** Each hill: [x, z, radius, colour]. Bigger or nearer ones fill the sky, where the titles stand. */
const HILLS = [
  [-46, -110, 36, '#9cc98a'],
  [30, -120, 44, '#8dbd80'],
  [80, -100, 30, '#a3cf92'],
];

function createHills() {
  const hills = new THREE.Group();
  for (const [x, z, radius, color] of HILLS) {
    const dome = new THREE.SphereGeometry(radius, 48, 24).scale(1.5, 0.3, 0.8);
    const hill = mesh(dome, { color, roughness: 1 }, false);
    hill.position.set(x, -2, z);
    hills.add(hill);
  }
  return hills;
}
