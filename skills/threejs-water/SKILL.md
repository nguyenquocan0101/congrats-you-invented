---
name: threejs-water
description: >-
  Water for three.js films drawn frame by frame: tanks and buckets of clear or dirty water, ripples, tubes with
  running water, falling streams, bubbles, splashes, drifting dirt, and bottles that tip over with level water inside, all
  without a simulation. Use it for "water in a glass tank in three.js", "make the water dirty", "water flowing through a
  pipe", "bubbles", "a splash", "pour water into a bucket", "a bottle turned upside down", or in Vietnamese: "làm nước 3D",
  "nước chảy trong ống", "nước đục dần", "bọt khí nổi lên", "nước bắn tung tóe", "úp ngược chai nước".
---

# Water

The code is not in this skill. It is in the `starter/` folder of the `congrats-you-invented` skill, next to this one
(`../congrats-you-invented/starter/`). If you installed only this skill, get it from
<https://github.com/nguyenquocan0101/congrats-you-invented>.

Files: `lib/water.js` (materials, layers, tube, stream), `lib/particles.js` (drops, bubbles, dirt), `lib/props.js` (tank,
bucket and other objects that already contain water). Units: 1 = 100 mm, Y up.

## Which piece for what

| You want | Use | File |
|---|---|---|
| a tank or bucket with water, clear or dirty | `createTank`, `createBucket` | `props.js` |
| a clear bottle that leans or turns over | `createClearBottle` | `props.js` |
| water in a container of your own that stands still | `createWaterLayers` | `water.js` |
| water in a round container of your own that leans | `createVesselWater` | `water.js` |
| glass around it | `glassMaterial()` | `water.js` |
| water that runs through a hose, or stands in a bend | `createTube(points, radius)` | `water.js` |
| a hose that moves | the tube's `bend(points)` | `water.js` |
| a tap at the end of a hose | `createTap(hoseRadius)` | `props.js` |
| water that falls from a tap or a spout | `createStream(radius)` | `water.js` |
| water poured from a mug | a `createStream` that begins where `mugLip(x, y, tilt)` says: the `[x, y]` of the lip | `props.js` |
| bubbles | `risingBubbles` with `bubbleMaterial()` | `particles.js`, `water.js` |
| a splash | `splash` | `particles.js` |
| clouds of dirt that swirl up | `puffMaterial(color)` | `particles.js` |
| dirt that travels through a tube | the tube's `curve.getPointAt(0…1)` | `water.js` |
| dirt that travels through a pipe with sharp corners | `pointOnPath` | `particles.js` |
| a big outdoor surface | `createPond`, or `ripple()` on a flat material | `props.js`, `water.js` |

## Recipes

They are parts of a scene function. The first half of each block runs once, the second half stands in `update(t)`.
`group` is the group of the scene, `cue` gives the second of a word. Import what a block uses from the files above and
`clamp, easeIn, lerp, random, smooth, span` from `lib/ease.js`. `scenes/siphon.js` is a finished film with most of them.

### Water turns dirty

`murk` colours the water from clear (0) to brown (1). Colour alone looks like tea, so add drifting specks.

```js
// once
const tank = createTank(4, 2.6, 2.4);
const speckMaterial = new THREE.MeshStandardMaterial({ roughness: 0.85 });
const specks = new InstancePool(group, gritGeometry(), speckMaterial, 150, { colored: true });
group.add(tank.group);

// in update(t)
const murk = 0.9 * smooth(span(t, cue('dirty') - 0.8, cue('dirty') + 0.6));
const surface = tank.surfaceY(0.85);
tank.update({ level: 0.85, murk, t });
const next = random(3);
specks.begin();
for (let i = 0; i < 150; i++) {
  const angle = next() * 6.28 + t * (0.15 + 0.25 * next());
  const distance = Math.sqrt(next());
  const y = 0.2 + next() * (surface - 0.35) + 0.05 * Math.sin(t * 1.4 + i);
  const size = (0.02 + 0.035 * next()) * span(murk, i / 200, i / 200 + 0.1); // one after the other
  const color = i % 4 ? '#8a5c22' : '#e08a24';
  specks.add(Math.cos(angle) * distance * 1.75, y, Math.sin(angle) * distance, size, i, i + t, 0, color);
}
specks.end();
```

### A hose fills a bucket

Everything follows from one second, `open`: the water needs 0.5 s through the hose and 0.18 s for the fall. Only then
does the bucket rise. Water that rises before the stream arrives is the mistake people notice first.

```js
// once
const bucket = createBucket();
const hose = createTube([[-3, 5.4, 0], [-1.6, 5.9, 0], [-0.3, 5.5, 0], [0, 4.6, 0]], 0.17);
const stream = createStream(0.15);
const drops = new InstancePool(
  group,
  new THREE.SphereGeometry(1, 10, 8),
  new THREE.MeshPhysicalMaterial({ color: '#bfe8fb', roughness: 0.04, transparent: true, opacity: 0.85 }),
  400,
);
group.add(bucket.group, hose.group, stream.group);

// in update(t)
const open = cue('fill');
const arrival = open + 0.68;
hose.update(t, { to: span(t, open, open + 0.5), speed: 3 });
const level = lerp(0.05, 0.7, span(t, arrival, arrival + 4));
const surface = bucket.surfaceY(level);
bucket.update({ level, t, wave: 0.02 + 0.05 * span(t, arrival, arrival + 0.2) });
const bottom = lerp(4.6, surface, span(t, open + 0.5, arrival));
stream.update(t, { x: 0, z: 0, top: 4.6, bottom });
drops.begin();
const radius = bucket.radiusAt(surface) - 0.1;
splash(drops, t, { start: arrival, x: 0, y: surface, z: 0, radius, height: 1.6, spread: 1.6, count: 120 });
for (let i = 1; i < 12; i++) {
  const small = { height: 0.5, spread: 0.9, count: 40, size: 0.07, seed: i + 1 };
  splash(drops, t, { start: arrival + i * 0.33, x: 0, y: surface, z: 0, radius, ...small });
}
drops.end();
```

`to` runs from 0 to 1 while the hose fills. To empty it, let `from` run from 0 to 1. Clear water is the default; for
dirty water give hose and stream the same `color`, for example `'#a57a2c'`.

### More, in [references/recipes.md](references/recipes.md)

A hose that moves and turns dirty, clouds of dirt, something falls into the water, air bubbles, water that stays in the
bend of a pipe, a bottle turned upside down, water in a container of your own.

## Why it is built this way

**The body multiplies what is behind it.** Real water takes away some red and yellow, and that is all the body does, so
an animal in the water stays sharp. Do not use the `transmission` of three.js here: it draws the scene once more for
every pass, and it blurs and washes out the things inside.

**Outdoors that is not enough.** In front of grass the water turns green, over earth brown. Give `createTank`,
`createBucket`, `createWaterLayers` or `createVesselWater` the option `veil: 0.4`, a thin layer of blue.
`createClearBottle` has it already.

**The order of transparent parts is fixed.** Sorting by distance flips while the camera moves, and the viewer sees a
flash. So every part has a `renderOrder`: body 3, veil and murk 4, surface 5, glass 6, tube 7, bubbles 8, smell 9. Tank,
bucket, tube and `createWaterLayers` set theirs. Set it yourself for your own glass (6) and for bubble pools (8). Solid
things keep 0; then they are drawn first and get the colour of the water.

**Everything is refilled from time.** Call `begin()`, fill, `end()` in every `update`, and take each place from `t` and
`random(seed)`. So any second can be drawn alone, without a simulation that has to run from the start. Always draw the
same number of random values per piece, even for pieces that are hidden; otherwise all the others jump.

**The real speed of water looks hasty at this size.** `splash` uses about a third of real gravity. For your own falls,
0.3 to 0.5 s from the top of the picture to the surface reads well.

## Check

Draw a sheet of the second in which water starts, arrives or stops, ten pictures per second:
`node tools/render.mjs sheet film.html 3.5:5:0.1 cols=8`. Look for a level that rises before the stream lands, a splash
on the wrong height after the level has changed, and specks outside the glass.
