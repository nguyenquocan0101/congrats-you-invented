# Another animal with a hard shell

First the method, then a shrimp in one file, and what it needs to become your animal.

## How segments work

- **Parts are tubes of cross-sections:** `builder.tube({ bone, sides, stations, paint })` on a `MeshBuilder`. The curve
  through the stations never overshoots, so a thin joint next to a thick claw stays thin. Build one side;
  `builder.mark()` before and `builder.mirrorSince(mark)` after it make the other.
- **A wide shell is a height field over an outline** (crab, turtle, beetle). Teeth and eye sockets change the outline near
  the edge only. Put mesh points exactly on every tooth tip and in every gap. See `carapacePoint` and `addBodyShell` in
  `crab.js`.
- **One bone per hard segment.** End a segment with `jointSocket(…)`, a flared mouth, and start the next one with
  `jointBall(…)`, a cap inside that mouth: no gap opens at any angle, and no skin weights are needed.
- **One mesh, up to 64 bones,** from `createCreatureMesh`. Build the geometry once and share it; twenty crabs stay cheap.
- **Colour by position, then noise.** `paint` colours each point from its place (dark back, light belly, dark joints) and
  `brush.finish` adds the noise of the skin material.
- **Setting bones:** `setOrigin`, `aimTransform`, `writeBone` for each segment; `packKeyPoses` and `blendKeyPoses` mix key
  poses without a limb taking the long way round; `solveStandingLeg` finds the joint angles of a planted foot.

## A shrimp in one file

A complete small animal, made with the tools of `starter/lib/creature.js`: a head with eyes, five shell rings and a
tail fan that rolls up. Save it as `lib/shrimp.js` in your copy of the starter and run it before you change it. Then
turn it into your animal one step at a time, and look at the test page after each step.

```js
import * as THREE from 'three';
import { lerp } from './ease.js';
import {
  DEG, MeshBuilder, aimTransform, brush, createCreatureMesh, createSkinMaterial, createTransform, jointBall,
  jointSocket, linearColor, placementAt, setOrigin, smoothstep, writeBone,
} from './creature.js';

const BACK = linearColor('#7a6238');
const BELLY = linearColor('#e3cfa8');
const EDGE = linearColor('#b5622f');
const BLACK = linearColor('#070709');
const RINGS = [0.3, 0.28, 0.26, 0.24, 0.24, 0.42]; // lengths behind the neck; the last one is the tail fan
const HEAD = 0; // bone 0 is the head, bones 1 to 6 are the rings

/** Colour by position: dark back, light belly, a rust-coloured band at the rear edge of every part. */
const paintPart = (length) => (x, up, front, zone) => {
  brush.fill(BELLY);
  brush.mix(BACK, smoothstep(-0.5, 0.4, up));
  brush.mix(EDGE, 0.8 * smoothstep(0.75, 1, x / length));
  if (zone > 1.05) brush.shade(0.3); // the inside of a socket is dark
  brush.finish(0.8, zone > 1.05 ? 0 : 1, 0, 0.4); // pattern, gloss, eye, bumps
};

function buildGeometry() {
  const builder = new MeshBuilder(1, (bone) => bone); // the head and its eyes share one bone
  const sides = builder.ring(28);
  builder.tube({ // head, from the nose back to the neck
    bone: HEAD, sides, paint: paintPart(1.1), placement: placementAt([0, 0, 1.1], [0, 0, -1]),
    stations: [
      [0, 0, 0, 0, 0, 2],
      [0.1, 0.05, -0.03, 0.03, -0.03, 2],
      [0.4, 0.16, -0.15, 0.13, -0.13, 2],
      [0.75, 0.27, -0.24, 0.21, -0.21, 2.2],
      ...jointSocket(1.1, 0.29, 0.25, 0.23, 0.23, 2.2),
    ],
  });
  const left = builder.mark();
  const ball = [-90, -60, -30, 0, 30, 60, 90].map((degrees) => {
    const r = 0.065 * Math.cos(degrees * DEG);
    return [0.065 * Math.sin(degrees * DEG), r, -r, r, -r, 2];
  });
  builder.tube({ // one eye on the left (+X) …
    bone: HEAD, sides: builder.ring(20), spacing: 0.02, stations: ball,
    placement: placementAt([0.12, 0.15, 0.66], [0.8, 0.5, 0.4]),
    paint: () => {
      brush.fill(BLACK);
      brush.finish(0, 1, 1, 0);
    },
  });
  builder.mirrorSince(left); // … and its mirror image on the right
  RINGS.forEach((length, i) => {
    const r = lerp(0.27, 0.13, i / 5);
    const isFan = i === 5;
    const rear = isFan
      ? [[length * 0.6, 0.05, -0.04, 0.3, -0.3, 2], [length, 0, 0, 0, 0, 2]]
      : jointSocket(length, r, r * 0.8, r * 0.85, r * 0.85, 2.2);
    builder.tube({
      bone: i + 1, sides, paint: paintPart(length),
      stations: [
        ...jointBall(r * 0.85, r * 0.9, r * 0.75, r * 0.78),
        [0, r * 0.9, -r * 0.75, r * 0.78, -r * 0.78, 2.1],
        ...rear,
      ],
    });
  });
  return builder.toGeometry();
}

let geometry = null; // shared by all shrimps
const BOUNDS = new THREE.Sphere(new THREE.Vector3(0, 0.4, 0), 2.6);

/** `pose({ curl, height })`: curl 0 = stretched, 1 = rolled up; height of the neck above the ground, in units. */
export function createShrimp() {
  geometry ??= buildGeometry();
  const skin = { pale: { value: 0 }, soft: { value: 0 }, tint: { value: new THREE.Vector3(1, 1, 1) } };
  const mesh = createCreatureMesh(geometry, createSkinMaterial(skin), BOUNDS);
  const group = new THREE.Group();
  group.add(mesh);
  const { boneMatrices, boneTexture } = mesh.skeleton;
  const body = createTransform();
  const part = createTransform();

  function pose({ curl = 0.2, height = 0.6 } = {}) {
    setOrigin(body, 0, height, 0);
    aimTransform(part, 1, 0, 0); // the head keeps the axes of the body
    setOrigin(part, 0, 0, 0);
    writeBone(boneMatrices, HEAD, body, part, false);
    const joint = [0, 0, 0];
    RINGS.forEach((length, i) => {
      aimTransform(part, 0, -1, (8 - curl * 34 * (i + 0.5)) * DEG); // towards −Z, each ring lower than the one before
      setOrigin(part, ...joint);
      writeBone(boneMatrices, i + 1, body, part, false);
      for (let k = 0; k < 3; k++) joint[k] += part[k] * length; // the next joint is at the far end
    });
    boneTexture.needsUpdate = true;
  }
  pose();
  return { group, pose };
}
```

## How to read it

- **A station** is `[x, top, bottom, front, back, power]`: the place along the tube, then how far the section reaches
  up (+), down (−), to the front (+) and to the back (−). `power` 2 is an ellipse, 2.5 a rounded box. The first and the
  last station have size 0, which closes the tube.
- **`jointBall` and `jointSocket`** give the stations for the two ends of a part and take plain sizes, all positive. The
  ball of a part must be a little smaller than the socket before it: here 0.9 of the radius.
- **Tubes run along their own +x.** On the head, which keeps the axes of the body, `placementAt(origin, direction)`
  turns them. A ring has a bone of its own, so `aimTransform` turns the whole bone instead:
  `aimTransform(part, cos(azimuth), sin(azimuth), elevation)` with azimuth 0 = +X, 90° = +Z.
- **`paint`** is called for every point with the place `x`, `up` (1 on the back, −1 on the belly), `front` and `zone`
  (below 1 on the ball, above 1 inside the socket).
- **`mark` and `mirrorSince`** copy what was built in between to the other side. Limbs that move on their own need
  other bones on the right: give `MeshBuilder` a function that turns a left bone number into the right one, and write
  the right bones with `mirror = true`. `mirrorBone` and `poseClaw` in `crab.js` show both.
- A creature can have 64 bones.

## What your animal needs next

| Part | Look at this in `crab.js` |
|---|---|
| legs that stand and walk | `buildWalkingLeg`, `solveStandingLeg`, `FOOTPRINTS`, `GAIT_OFFSET` |
| arms with several key poses | `CLAW_POSES`, `packKeyPoses`, `blendKeyPoses`, `poseClaw` |
| a wide shell with a patterned edge (crab, turtle, beetle) | `carapacePoint`, `traceEdge`, `carapaceRelief`, `addBodyShell` |
| thin feelers, spines, plates | `addFeeler`, `addSpine`, `addMouthPlate` |
| getting fat | the `swell` function of a tube, then `mesh.morphTargetInfluences[0]` |

## Its test page

Save this as `shrimp-test.html`. Every second shows another curl, every four seconds another camera angle.

```html
<!doctype html>
<meta charset="utf-8" />
<script type="importmap">
  {
    "imports": {
      "three": "./node_modules/three/build/three.module.js",
      "three/addons/": "./node_modules/three/examples/jsm/"
    }
  }
</script>
<script type="module">
  import { createShrimp } from './lib/shrimp.js';
  import { createStage } from './lib/stage.js';

  const CURLS = [0, 0.2, 0.5, 1];
  const CAMERAS = [[3.6, 2.2, 5.4], [9, 1, 0], [0.5, 1.2, 5.5], [0, 7, 0.1]]; // three-quarter, side, front, above
  const stage = createStage();
  const shrimp = createShrimp();
  stage.scene.add(shrimp.group);
  stage.light.center.set(0, 0.5, 0);
  stage.light.radius = 2.6;

  function update(t) {
    const view = Math.floor(t + 1e-6);
    shrimp.pose({ curl: CURLS[view % CURLS.length], height: 1 });
    stage.camera.position.set(...CAMERAS[Math.floor(view / CURLS.length)]);
    stage.camera.fov = 34;
    stage.camera.lookAt(0, 0.8, -0.2);
    stage.camera.updateProjectionMatrix();
  }

  window.film = {
    ready: Promise.resolve(),
    canvas: stage.canvas,
    duration: CURLS.length * CAMERAS.length,
    draw: (t, { samples } = {}) => stage.draw(t, update, { samples, shutter: 0 }),
  };
</script>
```

```
node tools/render.mjs sheet shrimp-test.html 0:15:1 cols=4 width=270 samples=4
```

For a check by numbers, start from `check()` in `crab-test.html`. `partOfBone` there names the part that each bone
moves, and `CHECK_POSES` lists the poses; change both for your animal. The check needs `film.ready` first. The render
tool prints warnings of the page, so this line after `window.film` shows the result without opening a browser:

```js
window.film.ready.then(() => window.film.check().forEach((line) => console.warn(line)));
```
