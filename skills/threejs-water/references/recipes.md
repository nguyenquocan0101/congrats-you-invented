# More water recipes

Parts of a scene function, like the two in [SKILL.md](../SKILL.md): the first half of each block runs once, the second
half stands in `update(t)`. `group` is the group of the scene, `cue` gives the second of a word. The table in `SKILL.md`
says which file has which function, and `smoothPath` comes from `lib/ease.js`.

## A hose that moves, then runs dirty

`bend` gives the tube a new shape with the same number of points; `smoothPath` moves all of them at once. A tube has one
colour, so dirty water that follows clean water needs a second tube, a little thicker and without a wall, that covers
the first. `createHosePart` in `scenes/siphon.js` is the full version.

```js
// once
const HELD = [[-2, 4.6, 0], [-1.2, 5.6, 0], [0.4, 5.8, 0], [1.6, 5.4, 0], [2, 4.6, 0]];
const LOWERED = [[-2, 4.6, 0], [-1.2, 5.6, 0], [0.4, 5.2, 0], [1.8, 3.8, 0], [2, 2.6, 0]];
const hose = createTube(HELD, 0.2, { wallOpacity: 0.55 });
const dirty = createTube(LOWERED, 0.21, { shell: false });
const tap = createTap(0.2);
const stream = createStream(0.2);
group.add(hose.group, dirty.group, tap.group, stream.group);
const shape = smoothPath([[cue('lower') - 0.6, ...HELD.flat()], [cue('lower'), ...LOWERED.flat()]]);
const points = HELD.map(() => new THREE.Vector3());
const down = new THREE.Vector3(0, -1, 0);

// in update(t)
const values = shape(t);
points.forEach((point, i) => point.fromArray(values, i * 3));
hose.bend(points);
const open = cue('open');
const distance = 4 * Math.max(0, t - open); // the water stands still until the tap opens
hose.update(distance, { speed: 1 });
dirty.group.visible = t > open;
dirty.update(distance, { to: span(t, open, open + 1), color: '#9a7430', speed: 1 });
tap.group.position.copy(points.at(-1));
tap.group.quaternion.setFromUnitVectors(down, hose.curve.getTangentAt(1)); // it points along the end of the hose
tap.update({ open: smooth(span(t, open - 0.15, open + 0.05)) });
const top = 2.6 - tap.length;
const color = t < open + 1 ? '#46b9f5' : '#9a7430';
stream.update(distance, { x: 2, z: 0, top, bottom: lerp(top, 0, span(t, open, open + 0.2)), color, speed: 1 });
```

When water changes its speed, pass the distance as the time and `speed: 1`, as here. `t` times a new speed makes the
streaks jump.

## Clouds of dirt

A puff has no edge at the glass, so keep it its own radius away from every wall. Its three sizes mean radius, radius and
opacity.

```js
// once
const tank = createTank(4, 2.6, 2.4);
const puffs = new InstancePool(group, new THREE.PlaneGeometry(2, 2), puffMaterial('#6f5420'), 40, { renderOrder: 4 });
group.add(tank.group);

// in update(t)
const age = t - cue('swirl');
const next = random(5);
tank.update({ level: 0.85, murk: 0.5 * smooth(span(age, 0, 1.5)), t });
puffs.begin();
for (let i = 0; i < 40; i++) {
  const [a, b, c, d] = [next(), next(), next(), next()];
  const grown = span(age - 0.4 * a, 0, 1.2);
  if (grown === 0) continue;
  const radius = lerp(0.2, 0.4 + 0.25 * b, smooth(grown));
  const y = radius + 0.1 + d * 0.7 * smooth(grown);
  const x = (b - 0.5) * 2.4 + 0.1 * Math.sin(t * 0.8 + i); // a slow drift, so that it never freezes
  puffs.add(x, y, c - 0.5, radius, 0, 0, 0, null, radius, 0.6 * span(grown, 0, 0.2));
}
puffs.end();
```

## Something falls into the water

The splash starts in the moment of contact, and the waves calm down over about a second.

```js
// once
const tank = createTank(4, 2.6, 2.4);
const stone = new THREE.Mesh(gritGeometry(), new THREE.MeshStandardMaterial({ color: '#8d9592' }));
stone.scale.setScalar(0.35);
stone.castShadow = true;
const clear = { color: '#bfe8fb', roughness: 0.04, transparent: true, opacity: 0.85 };
const drops = new InstancePool(group, new THREE.SphereGeometry(1, 10, 8), new THREE.MeshPhysicalMaterial(clear), 200);
group.add(tank.group, stone);

// in update(t)
const hit = cue('drop');
const surface = tank.surfaceY(0.8);
const above = lerp(surface + 5, surface, easeIn(span(t, hit - 0.4, hit)));
stone.position.set(0, t < hit ? above : lerp(surface, 0.35, easeIn(span(t, hit, hit + 0.7))), 0);
const spin = 3 * Math.min(t, hit + 0.7); // it lies still on the bottom
stone.rotation.set(spin, 0, spin / 2);
tank.update({ level: 0.8, t, wave: 0.02 + (t < hit ? 0 : 0.09 * Math.exp(-3 * (t - hit))) });
drops.begin();
splash(drops, t, { start: hit, x: 0, y: surface, z: 0, height: 2.2, spread: 2 });
drops.end();
```

Leave `radius` out when no drop should land on the ground outside; give it for a bucket, where some should.

## Air bubbles

Bubbles rise for ever inside a box, so make the box as narrow as the thing they come from.

```js
// once
const tank = createTank(4, 2.6, 2.4);
const bubbles = new InstancePool(group, new THREE.SphereGeometry(1, 14, 10), bubbleMaterial(), 80, { renderOrder: 8 });
group.add(tank.group);

// in update(t)
const top = tank.surfaceY(0.85);
tank.update({ level: 0.85, t, wave: 0.05 });
bubbles.begin();
const count = Math.round(70 * span(t, cue('air'), cue('air') + 0.5));
risingBubbles(bubbles, t, { min: [-1.3, 0.15, -0.3], max: [-0.8, top, 0.3], count, size: 0.07 });
bubbles.end();
```

## Water that stays in a bend

Water stands at one height on both sides. Look up which part of the pipe lies below that height and fill only that. The
water ends square to the pipe, so choose a height at which both arms are nearly upright.

```js
// once
const pipe = createTube(
  [[0, 5, 0], [0, 3, 0], [0.25, 1.9, 0], [0.8, 1.5, 0], [1.35, 1.9, 0], [1.6, 2.7, 0], [2.1, 3.1, 0], [3.4, 3.1, 0]],
  0.34,
);
const steps = Array.from({ length: 201 }, (_, i) => i / 200);
const below = steps.filter((k) => pipe.curve.getPointAt(k).y < 2.6);
const [from, to] = [below[0], below.at(-1)];
group.add(pipe.group);

// in update(t)
pipe.update(t, { from, to, speed: 0 });
```

## A bottle turned upside down

`createClearBottle` keeps the water level and its amount the same, whatever way the bottle leans, so a turn needs no
numbers for the water. `update` returns the height of the water in the world. Call it after you have placed the bottle.

```js
// once
const bottle = createClearBottle();
const pivot = new THREE.Group(); // its origin is the middle of the bottle
bottle.group.position.y = -bottle.height / 2;
pivot.add(bottle.group);
const bubbles = new InstancePool(group, new THREE.SphereGeometry(1, 14, 10), bubbleMaterial(), 20, { renderOrder: 8 });
group.add(pivot);

// in update(t)
const turned = smooth(span(t, cue('flip'), cue('flip') + 0.7));
const empty = cue('empty');
pivot.position.set(0, 1.6 + 1.2 * turned, 0);
pivot.rotation.z = -Math.PI * turned;
const litres = 0.8 * bottle.volume - span(t, empty, empty + 3); // it loses a litre in three seconds
const surface = bottle.update({ fill: litres / bottle.volume, t, wave: 0.01 + 0.05 * turned * (1 - turned) });
const mouth = pivot.position.y - bottle.height / 2;
bubbles.begin();
for (let i = 0; i < 10; i++) {
  const age = t - empty - i * 0.3; // one bubble of air for each gulp of water
  const y = mouth + 2.5 * age;
  if (age < 0 || y > surface - 0.15) continue;
  const free = bottle.radiusAt(bottle.height - (y - mouth)) - 0.15; // upside down, so measured from the top
  bubbles.add(Math.sin(i * 2.4) * 0.5 * free, y, Math.cos(i * 2.4) * 0.5 * free, 0.15);
}
bubbles.end();
```

One cubic unit is one litre, so the same number can leave the bottle and arrive in a dish: a litre raises the water in a
dish by 1 / (π · radius²) units.

For another shape, give `createVesselWater` the inside of the vessel as `[radius, height]` points from the lowest to the
highest, and add its `group` to the vessel. It has to be round, and closed as far as the water is concerned: nothing runs
out by itself, that is what `fill` and a `createStream` are for.

## Water in a container of your own

`createWaterLayers` makes the body, the murk and the surface. The body has to be closed and convex (box, cylinder,
cone), because every face that the camera sees colours the background once. Keep it 0.05 to 0.1 smaller than the
container. The surface needs enough vertices to bend. Outdoors, add `veil: 0.4` to the options.

Use `glassMaterial` for the wall only. From a low angle a glass floor turns white, and an empty dish seems to hold milk.
A floor that must be there can be a flat disc with an opacity of 0.2 and `depthWrite: false`.

```js
// once
const wall = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 3, 56, 1, true), glassMaterial({ opacity: 0.2 }));
wall.position.y = 1.5;
wall.renderOrder = 6;
const water = createWaterLayers(
  new THREE.CylinderGeometry(1.13, 1.13, 1, 56).translate(0, 0.5, 0), // 1 high, standing on y = 0
  new THREE.RingGeometry(0.001, 1.13, 56, 12).rotateX(-Math.PI / 2),
  { frequency: 2.4, murkOpacity: 0.6, surfaceOpacity: [0.4, 0.9] },
);
group.add(wall, water.body, water.murk, water.surface);

// in update(t)
const height = lerp(0.3, 2.6, smooth(span(t, cue('fill'), cue('fill') + 1.5)));
for (const layer of [water.body, water.murk]) layer.scale.y = height;
water.surface.position.y = height;
water.update({ murk: 0, t, wave: 0.03 }); // murk: 0 is clear, 1 is brown
```
