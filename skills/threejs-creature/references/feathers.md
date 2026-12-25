# Hen, chick, crow and other birds

`starter/lib/hen.js` has the hen, the chick and the parts for another bird; `starter/lib/crow.js` has the crow, open
wings and the flight. Birds face +Z, their own left is +X, and the origin is on the ground between the feet. 1 unit =
100 mm. `pose(p)` remembers nothing: call it in every `update`.

## Hen and chick

`createHen({ palette, seed })` and `createChick({ seed })` return `{ group, pose, beak }`. Palettes are `'red'`,
`'white'` and `'black'`; `seed` changes how the feathers lie. `beak` is an empty object at the tip of the beak: use
`beak.getWorldPosition(v)` for splashes. The hen is 4.3 high and 4 long, the chick 1 high; scale the group for others.

| Field | Range | Meaning |
|---|---|---|
| `drink` | 0–1 | bends down to drink or peck |
| `swallow` | 0–1 | hen only: beak to the sky. `drink` + `swallow` must not be more than 1 |
| `yaw` | −1–1 | turns the head, radians, + is to its left |
| `roll` | −0.6–0.6 | hen only: tilts the head, radians |
| `bob` | −2–2 | hen only: head up and forward or down and back |
| `hop` | units | chick only: height of a jump |
| `walk`, `stride` | cycles, 0–1 | place in the walk, size of the steps |

Tested:

- puzzled: `{ yaw: 0.75, roll: 0.5 }`
- alive while she stands: `{ yaw: 0.1 * Math.sin(t * 1.9), bob: 0.5 * Math.sin(t * 2.6) }`
- happy: `{ bob: 0.8 * Math.sin(t * 13) }`
- times: 0.3 s to bend down, 0.25 s for `swallow`, 0.17 s for a quick peck

## She walks to a dish and drinks

At `drink: 1` the tip of the hen's beak is at `HEN_BEAK`: 2.28 in front of the feet, 0.16 high. So the water stands 0.2
to 0.4 high, and the feet stand 2.28 behind the point where she drinks. At 0.9 the beak is 0.48 high, at 0.8 it is 0.82.
The beak of the chick is 0.73 in front of its feet, 0.37 high at `drink: 0.5` and 0.22 at 0.7. At 1 it touches the ground
at `CHICK_BEAK`, 0.66 in front. It cannot reach over a high rim.

```js
// once
const hen = createHen({ palette: 'white', seed: 2 });
group.add(hen.group);
const angle = Math.PI / 4; // place around the dish at the origin: 0 = right, π/2 = behind
const place = HEN_BEAK.forward + 1.25; // the beak lands 1.25 from the middle; the rim is at 1.5

// in update(t)
const stop = cue('hen');
const cycles = lerp(-4, 0, easeOut(span(t, stop - 2, stop)));
const stride = 1 - smooth(span(t, stop - 0.2, stop));
const distance = place - cycles * HEN_CYCLE;
const [x, z] = [Math.cos(angle) * distance, -Math.sin(angle) * distance];
hen.group.position.set(x, 0, z);
hen.group.rotation.y = Math.atan2(-x, -z); // she looks at the origin
const drink = smooth(span(t, stop + 0.2, stop + 0.5)) * (1 - smooth(span(t, stop + 1, stop + 1.3)));
const swallow = smooth(span(t, stop + 1.3, stop + 1.55)) * (1 - smooth(span(t, stop + 1.8, stop + 2.05)));
hen.pose({ walk: cycles, stride, bob: stride * Math.sin(cycles * 12.57), drink, swallow });
```

Feet stand still when the group moves `HEN_CYCLE` × `stride` × scale per cycle (chick: `CHICK_CYCLE`). So slow down with
`cycles` and keep `stride` at 1 until the last 0.2 s.

## Another bird, step by step

This duck runs as printed. Save it as `lib/duck.js`, look at it, then change one step at a time.

```js
import * as THREE from 'three';
import { clamp, lerp, random } from './ease.js';
import { Plumage, coverBody, createBodySurface, createNeck, footAt } from './hen.js';

const ORANGE = { color: '#ee8a1d', roughness: 0.45 };
const WHITE = { color: '#f6f2e6', roughness: 0.8 };
const BODY = createBodySurface([ // 1. from the rump: [place along z, height of the middle, half width, half height]
  [-1.75, 1.75, 0.02, 0.02], [-1.5, 1.62, 0.3, 0.2], [-0.9, 1.36, 0.66, 0.5], [-0.1, 1.22, 0.86, 0.66],
  [0.6, 1.28, 0.82, 0.68], [1, 1.4, 0.66, 0.6], [1.25, 1.5, 0.38, 0.36], [1.36, 1.54, 0.02, 0.02],
]);
function solid(geometry, options, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial(options));
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.position.set(x, y, z);
  return mesh;
}
const egg = (x, y, z) => new THREE.SphereGeometry(1, 28, 20).scale(x, y, z);

export function createDuck({ seed = 1 } = {}) {
  const next = random(seed);
  const tint = new THREE.Color();
  const shade = () => tint.set(WHITE.color).multiplyScalar(0.95 + 0.14 * next()); // 2. no two feathers alike
  const [point, normal, flow, p0, p1, p2, p3] = Array.from({ length: 7 }, () => new THREE.Vector3());
  const group = new THREE.Group();
  const plumage = new Plumage(group, 1300);
  coverBody(plumage, BODY, next, shade);
  for (let i = 0; i < 96; i++) { // 3. wings: feathers a little above the body, longer towards the rear
    const [row, back] = [i % 6, Math.floor((i % 48) / 6) / 7];
    const up = lerp(1.05, -0.05, row / 5) + 0.25 * back;
    const [z, angle] = [lerp(0.75, -0.95, back), i < 48 ? up : Math.PI - up];
    BODY.pointAt(z, angle, point).addScaledVector(BODY.normalAt(z, angle, normal), 0.07);
    plumage.place(point, normal, flow.set(0, 0.12, -1), lerp(0.42, 0.85, back), 0.27, 0.06, shade());
  }
  plumage.end();
  const head = new THREE.Group(); // 4. head, and a neck between the two
  head.add(solid(egg(0.31, 0.3, 0.36), WHITE), solid(egg(0.17, 0.07, 0.34), ORANGE, 0, -0.05, 0.56));
  for (const x of [-0.28, 0.28]) head.add(solid(egg(0.03, 0.05, 0.05), { color: '#0a0908' }, x, 0.07, 0.15));
  const radius = (k) => lerp(0.46, 0.23, clamp(k * 1.6));
  const neck = createNeck(group, { radius, color: WHITE.color, next, colorAt: shade });
  const feet = [-1, 1].map(() => new THREE.Group()); // 5. legs
  for (const foot of feet) foot.add(solid(new THREE.CylinderGeometry(0.07, 0.06, 0.8), ORANGE, 0, 0.44, -0.05),
    solid(new THREE.CylinderGeometry(0.34, 0.34, 0.05, 3).rotateY(Math.PI), ORANGE, 0, 0.03, 0.17));
  group.add(solid(BODY.skinGeometry(), WHITE), head, ...feet);

  function pose({ dip = 0, yaw = 0, walk = 0, stride = 0 } = {}) {
    head.position.set(0, lerp(2.65, 0.5, dip), lerp(1.2, 2, dip));
    head.rotation.set(0.9 * dip, yaw, 0, 'YXZ');
    head.updateMatrix();
    p2.set(0, -0.5, -0.3).applyMatrix4(head.matrix); // the neck comes from below and behind the head
    p3.set(0, -0.04, -0.05).applyMatrix4(head.matrix);
    neck.bend(p0.set(0, 1.45, 0.75), p1.set(0, 2, 1.35), p2, p3);
    feet.forEach((foot, i) => {
      const { forward, lift } = footAt(walk, i * 2 - 1);
      foot.position.set(i * 0.8 - 0.4, 0.15 * lift * stride, -0.1 + 0.7 * forward * stride); // 0.7 per cycle
    });
  }
  pose();
  return { group, pose };
}
```
For its test page, copy `hen-test.html` and change `CREATE`, `CAMERAS` and `VIEWS`.

## The crow, and how a bird flies

`createCrow({ seed })` returns `{ group, pose, beak }`. It is 3.4 high and 5 long, with open wings 9 wide.

| Field | Range | Meaning |
|---|---|---|
| `peck` | 0–1 | bows; at 1 the beak is at `CROW_BEAK`, 2.95 in front and 1.47 high. It does not reach its own ground |
| `yaw`, `roll` | −1–1, −0.6–0.6 | turns and tilts the head, radians |
| `caw` | 0–1 | opens the beak |
| `open`, `flap`, `lag`, `pitch`, `tuck` | see `crow.js` | wings, body and legs in flight; `flightPath` gives them |

`flightPath(stays)` turns a list of places into the flights between them. A stay is `[from second, to second, [x, y, z]
of the feet, heading]`; heading 0 looks to +Z, π/2 to +X. In between, the bird takes off, turns, climbs, brakes with
its body upright and folds its wings. This one comes from outside the picture, sits on a table, caws, and leaves:

```js
// once
const crow = createCrow();
const perch = createTable(5, 3, 3);
group.add(crow.group, perch.group);
const lands = cue('crow');
const flight = flightPath([
  [0, lands - 1.5, [-15, 9, -4], 1.6], // outside the picture; it waits there unseen
  [lands, lands + 1.6, [0, 3, 0], 0.5], // on the table
  [lands + 3.2, 99, [17, 12, -6], 1.6], // far outside again
]);

// in update(t)
const { position, heading, pose } = flight(t);
crow.group.position.set(...position);
crow.group.rotation.y = heading;
const look = smooth(span(t, lands + 0.3, lands + 0.5)) * (1 - smooth(span(t, lands + 1.4, lands + 1.6)));
const caw = Math.max(0, Math.sin(span(t, lands + 0.6, lands + 1.2) * Math.PI * 2)); // once, with the sound
crow.pose({ ...pose, yaw: 0.5 * look, caw });
```

- **Speed:** 1.2 to 1.6 s for 10 units. In 1.4 s that is 13 units per second in the middle of the way.
- **Outside is far outside.** The bird slows down before every place, also before one that nobody sees. The picture is
  narrow: at 25 units from the camera, 12 to the side is enough.
- **Give the flock different seconds.** The wings start to beat at take-off, so birds that leave at 1.0, 1.15 and 1.4 do
  not beat together. Give each its own landing place 5 apart: the wings need the room.
- **Leave the picture free.** A bird with open wings covers a caption or a face. Look at a sheet with 30 pictures per
  second of each take-off and landing.
- **Sound of the wings:** in `flightPath`, stroke n = 0, 1, 2 … goes down at `leaves + n / 5.2` seconds and takes 0.1.
  Use the same formula in `sounds.py`, or picture and sound drift apart.
- **More samples:** beating wings are the fastest thing in the film. If you see stripes in them, use `samples=40`.
- **Folded and open wings are two sets of feathers.** `pose` shows one of them, and they change places at `open` 0.35.
  Never hold `open` between 0.1 and 0.9.

## Another flying bird

For a rook or a raven, scale the crow. For another shape, take its wings: `createOpenWing(side, dye)` gives one wing on
two bones, and `dye(k)` picks the colour of each feather. This gull runs as printed; save it as `lib/gull.js`. It is
only for the air, so it has neither legs nor folded wings.

```js
import * as THREE from 'three';
import { createOpenWing } from './crow.js';
import { lerp, random } from './ease.js';
import { Plumage, coverBody, createBodySurface } from './hen.js';

const BODY = createBodySurface([ // 1. body, neck and head in one, around the origin: [along z, height, half width, half height]
  [-1.5, 0.02, 0.02, 0.02], [-1.2, 0.02, 0.22, 0.17], [-0.6, 0, 0.48, 0.42], [0, 0, 0.6, 0.54], [0.6, 0.08, 0.52, 0.48],
  [1.05, 0.2, 0.36, 0.36], [1.45, 0.28, 0.36, 0.35], [1.75, 0.28, 0.26, 0.25], [1.9, 0.27, 0.02, 0.02],
]);

export function createGull({ seed = 1 } = {}) {
  const next = random(seed);
  const [tint, grey] = [new THREE.Color(), new THREE.Color('#8b98a6')];
  const dye = (k) => tint.set('#ffffff').lerp(grey, k).multiplyScalar(0.9 + 0.1 * next()); // 2. white to grey
  const group = new THREE.Group();
  function add(geometry, color, x, y, z) {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial({ color, roughness: 0.4 }));
    mesh.castShadow = true;
    mesh.position.set(x, y, z);
    group.add(mesh);
  }
  add(BODY.skinGeometry(), '#f2f2ee', 0, 0, 0);
  add(new THREE.ConeGeometry(0.12, 0.6, 16).rotateX(Math.PI / 2), '#f0b429', 0, 0.22, 2.1);
  for (const side of [-1, 1]) add(new THREE.SphereGeometry(0.11, 16, 12), '#0d0c0c', side * 0.36, 0.4, 1.58);

  const plumage = new Plumage(group, 1400);
  coverBody(plumage, BODY, next, () => dye(0));
  const [point, normal, flow] = Array.from({ length: 3 }, () => new THREE.Vector3());
  for (let i = -4; i <= 4; i++) { // 3. the tail: a fan
    point.set(0.05 * i, 0.06 - 0.01 * Math.abs(i), -0.95);
    plumage.place(point, normal.set(0, 1, 0), flow.set(0.1 * i, 0, -1), 1.25, 0.36, 0, dye(0));
  }
  plumage.end();

  const wings = [-1, 1].map((side) => { // 4. the wings of the crow, longer and narrower; long feathers are darker
    const wing = createOpenWing(side, (k) => dye(lerp(1.1, 0.6, k)), '#e8e8e4');
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.35, 0.28, 0.5);
    shoulder.scale.set(1.2, 1, 0.75);
    shoulder.add(wing.group);
    group.add(shoulder);
    return wing;
  });

  function pose({ flap = 0, lag = flap, pitch = 0 } = {}) {
    group.rotation.x = pitch;
    for (const wing of wings) wing.pose({ flap, lag });
  }
  pose();
  return { group, pose };
}
```

With the crow it shares `flightPath`: `gull.pose(flight(t).pose)`, and `group.rotation.order = 'YXZ'` if you also set the
heading on the same group. For a glide, hold `{ flap: 0.25, lag: -0.1 }`.

To let it land, it needs legs and a second set of feathers for the folded wings: see `folded` and `legs` in `crow.js`.

## Mistakes we made, and what fixed them

- **Feathers float over the back or stand off like ears:** take every root from `pointAt`, plus at most 0.1.
- **Feathers look like roof tiles:** equal sizes and too much hump. Spread length and lift by about 15 % each way.
- **Down looks like an artichoke:** the petals are too few and too wide. The chick has 3,500 of 0.085 × 0.022.
- **Fluff hides the eyes:** make them bigger and move them out until half of the ball shows.
- **The neck shows an edge:** start it inside the body and end it inside the head.
- **The comb cuts the dish or the beak its rim:** look at `drink: 1` from the side, then move the feet back.
