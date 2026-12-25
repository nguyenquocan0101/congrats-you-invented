# The crab

A mud crab made fully in code, in `starter/lib/crab.js`. The crab faces +Z, its own left is +X, and its origin is on
the ground under the middle of the body. 1 unit = 100 mm.

## Make one

`createCrab({ shell, detail, seed })` returns `{ group, pose(p) }`. Move and turn `crab.group` freely, and call `pose` in
every `update` with values computed from the time. Below, `group` is the group of your scene.

```js
// once
const crab = createCrab({ seed: 3 });
group.add(crab.group);

// in update(t)
crab.pose({ look: 0.5 * Math.sin(t * 0.8) });
```

| Option | Default | Meaning |
|---|---|---|
| `shell` | `'hard'` | `'soft'` is a crab that has just moulted: pale and matte |
| `detail` | `1` | 1 for close-ups, 0.4 for crabs in the background; below 0.7 there are no spines, feelers and mouth parts |
| `seed` | `1` | whole number; changes size, colour, posture and rhythm a little, so a group does not look copied |

`createMoltShell({ detail })` returns `{ group }`: the empty, half-transparent shell that a crab leaves behind.

Size at rest: 2.71 wide with its legs, 2.33 deep, 0.73 high. The shell alone is 1.54 wide. With raised claws the crab
is 1.8 high. Other seeds are up to 9 % smaller or 1 % larger.

## Pose fields

Left and right are the crab's own. A field that you leave out takes its default, not its last value. Values outside the
range are cut off.

| Field | Range | Default | Meaning |
|---|---|---|---|
| `step` | cycles | 0 | phase of the gait; +1 is one full cycle of all legs |
| `stride` | 0–1.5 | 0 | size of the steps; 0 stands still |
| `heading` | radians | 0 | walking direction: 0 = sideways to its left (+X), π/2 = forwards (+Z), π = to its right |
| `limp` | 0–1 | 0 | exhausted: body on the ground, limbs slack |
| `pale` | 0–1 | 0 | colour drains away |
| `clawL`, `clawR` | 0–1 | 0 | 0 folded in front of the face, 0.5 reaching forward, 1 raised high |
| `spread` | 0–1 | 0 | both claws wide to the sides |
| `pinchL`, `pinchR` | 0–1 | 0.15 | 0 shut, 1 wide open |
| `dangle` | 0–1 | 0 | legs hang: carried or sinking |
| `swing` | cycles | 0 | phase of the hanging legs, only seen while `dangle` is above 0 |
| `swell` | 0–1.2 | 0 | well fed; 1 = body 17 % wider and rounder |
| `look` | −1–1 | 0 | eyes to one side; 1 = to its left |
| `eyesShut` | 0–1 | 0 | eyes folded into their sockets |

`limp` and `dangle` stop the walk.

## Walking without sliding feet

The feet stand still on the ground when the group moves 0.67 × `stride` units along `heading` for each cycle. So take
both from the same number:

```js
const cycles = 1.5 * t; // 1.5 cycles per second is a brisk walk
const stride = 1;
crab.pose({ step: cycles, stride, heading: 0, look: 0.6 });
crab.group.position.x = -2 + 0.67 * stride * cycles; // heading 0 is +X
```

If the crab slows down, ease `cycles` and let the position follow. If you turned the group with `rotation.y`, turn the
direction of travel by the same angle. Crabs walk sideways; forwards looks wrong except for a step or two.

## Moods

Tested values, with `t` in seconds. Use them as a start. A small steady movement of the claws and eyes keeps a crab
alive; one that holds perfectly still looks like plastic.

| Mood | `pose` |
|---|---|
| resting | `{ look: 0.5 * Math.sin(t * 0.8), pinchL: 0.15 + 0.1 * Math.sin(t * 1.3), pinchR: 0.15 + 0.1 * Math.sin(t * 1.7) }` |
| walking | `{ step: t * 1.5, stride: 1, look: 0.6, clawL: 0.1, clawR: 0.1 }`, and move the group as above |
| curious | `{ clawL: 0.5, pinchL: 0.5, look: 0.7 }` |
| angry | `{ clawL: 1, clawR: 0.94 + 0.06 * Math.sin(t * 8), spread: 0.8, pinchL: 0.7 + 0.3 * Math.sin(t * 15), pinchR: 0.7 + 0.3 * Math.sin(t * 15 + 2) }` |
| happy | `{ clawL: 0.75 + 0.25 * Math.sin(t * 9), clawR: 0.75 - 0.25 * Math.sin(t * 9), spread: 0.35, pinchL: 0.5, pinchR: 0.5, step: t * 2, stride: 0.25 }` |
| scared | `{ limp: 0.35, eyesShut: 0.5, pinchL: 0, pinchR: 0, look: 0.1 * Math.sin(t * 40) }` |
| tired | `{ limp: 0.5, pale: 0.3, eyesShut: 0.3, pinchL: 0.1, pinchR: 0.1 }` |
| exhausted | `{ limp: 1, pale: 0.6, eyesShut: 0.6, pinchL: 0.05, pinchR: 0.05 }` |
| carried | `{ dangle: 1, swing: 0.8 * t, pinchL: 0.3, pinchR: 0.3 }` |
| struggling | `{ dangle: 0.3, swing: 2.4 * t, clawL: 0.95, clawR: 0.85 + 0.1 * Math.sin(t * 6), spread: 0.45 + 0.15 * Math.sin(t * 4), pinchL: 0.5 + 0.5 * Math.sin(t * 17), pinchR: 0.5 + 0.5 * Math.sin(t * 17 + 1.5) }` |
| well fed | `{ swell: 1, clawL: 0.1, clawR: 0.1 }` |
| just moulted | `{ limp: 0.8, eyesShut: 0.5 }` with `createCrab({ shell: 'soft' })` |

What we saw when we drew them:

- **Carried and struggling: raise the group.** The toes hang up to 0.81 units below the origin.
- **Happy and angry differ by the rhythm.** Claws that go up in turn read as joy, both up and wide as a threat. With
  both claws moving together, the two moods look the same.
- **Curious from the front:** the reaching claw covers one eye when the camera is low. Film it from the side or above.
- **Exhausted sinks up to 0.09 units into flat ground.** On a hard floor in a close-up, raise the group by that much.
- **Walking with `stride` 1,** a claw cuts up to 0.1 units into the front leg for a part of the cycle. A wide shot hides
  it. In a close-up, use `stride` 0.6 (no contact at all) or `clawL` and `clawR` 0.3 (0.02 units).

To go from one mood to another, mix the two numbers of every field with `lerp(a, b, k)` and ease `k` over 0.3 to 0.6
seconds.
