---
name: threejs-motion
description: >-
  Motion for three.js films that follow a spoken script: every movement hangs on a word, the camera flies in one
  unbroken path, 3D titles pop in, labels follow objects, captions run along. Use it for "continuous camera move",
  "sync the animation to the voice-over", "camera path in three.js", "pop-in animation", "3D title", "label that follows
  an object", "captions", "the camera is too jumpy", or in Vietnamese: "cho camera bay liên tục", "hình khớp với lời
  đọc", "vật bật ra đúng chữ", "chữ 3D màu vàng", "phụ đề chạy theo giọng".
---

# Motion that follows the words

The code is not in this skill. It is in the `starter/` folder of the `congrats-you-invented` skill, next to this one
(`../congrats-you-invented/starter/`). If you installed only this skill, get it from
<https://github.com/nguyenquocan0101/congrats-you-invented>.

Files: `lib/ease.js` (curves), `lib/film.js` (scenes, camera), `lib/text.js` (titles, labels), `lib/stage.js` (light).

In the blocks below, the first half runs once in the scene function and the second half stands in `update(t)`.
`cue`, `line`, `string`, `font` and `stage` come from `ctx`, the argument of the scene function.

## 1. Hang everything on a word

`cue('tubeIn')` is the second in which that word starts, `line('drain')` gives `{ start, end }` of a sentence. Write
every time as one of these plus or minus a little, never as a number you typed.

- An object is there on its word: start a pop 0.05 s before the cue (it then has its full size 0.08 s after it), and let
  a fall or a slide **end** on the cue.
- A failure shows on the verb that fails ("leaks", "stinks"), not at the end of the sentence.
- Every verb that shows has a cue of its own. "You *wave*, and they *fly* off" needs two, or the birds leave too early.
- Several things on one word come 0.05 to 0.1 s apart: `at + i * 0.07`.

## 2. Which curve for what

| Helper | Shape | Use it for |
|---|---|---|
| `span(t, from, to)` | 0 to 1, straight, held at both ends | the base of every movement |
| `smooth(x)` | slow, fast, slow | things that move from place to place, colour, water level |
| `easeOut(x)` | fast, then slow | arrivals: something slides in or lands softly |
| `easeIn(x)` | slow, then fast | falling, being pulled away, shrinking out |
| `pop(x)` | goes 10 % past the end and settles | things that appear on a word |
| `during(t, start, end, fade)` | 0, 1, 0; rises after `start`, falls after `end` | a glow, an arrow, a look to the side |
| `smoothPath(keys)` | one curve through many keys, never past a key | a walk, a water level, a hose with several stops |

`lerp(a, b, k)` turns the 0…1 into a position, a size or a level. For a movement with several stops, build the path once
and ask it in `update`: `const walk = smoothPath([[t0, -2], [t1, 1], [t2, 1], [t3, 3]])`, then `walk(t)[0]`. A key can
hold many values, `[t, x, y, z]`; the result has them in the same order, and the next call overwrites it.

## 3. Entrances, exits, weight

```js
// once
const material = new THREE.MeshStandardMaterial({ color: '#d2552d', roughness: 0.5 });
const [small, heavy, slider, hammer] = [0.8, 1.4, 1, 0.6].map((size) => {
  const box = new THREE.Mesh(new THREE.BoxGeometry(size, size, size).translate(0, size / 2, 0), material);
  box.castShadow = box.receiveShadow = true;
  group.add(box);
  return box;
});

// in update(t)
// small thing: pops up on its word and shrinks away
const at = cue('small') - 0.05;
const leave = cue('gone');
const size = pop(span(t, at, at + 0.35)) * (1 - easeIn(span(t, leave - 0.2, leave)));
small.visible = size > 0.001;
small.scale.setScalar(Math.max(size, 0.001));
small.position.x = -2;

// heavy thing: falls, lands exactly on the word, squashes and wobbles for a moment
const land = cue('heavy');
const after = Math.max(0, t - land);
const squash = t < land ? 0 : 0.16 * Math.exp(-9 * after) * Math.cos(28 * after);
heavy.visible = t > land - 0.35;
heavy.position.y = 7 * (1 - easeIn(span(t, land - 0.35, land)));
heavy.scale.set(1 + squash / 2, 1 - squash, 1 + squash / 2);

// from the side: slides in and tilts back a little while it brakes
const arrive = smooth(span(t, cue('slide') - 0.5, cue('slide')));
slider.position.x = lerp(8, 2, arrive);
slider.rotation.z = 0.25 * Math.sin(Math.PI * arrive);

// again and again: five knocks, the first on the word, then one every 0.32 s
const knocks = (t - cue('knock')) / 0.32;
const down = knocks > -0.5 && knocks < 4.5 ? smooth(1 - 2 * Math.abs(knocks - Math.round(knocks))) : 0;
hammer.position.set(0, 1.2 * (1 - down), 2);
```

- Small things take 0.25 to 0.35 s, big ones 0.5 to 0.7. A shelf that pops like a cork looks like paper.
- Move the origin of a thing to its base (`translate` on the geometry), so that it grows and squashes from the ground.
- Hide a thing with `visible` when its size is 0; a scale of exactly 0 breaks its normals.
- Things that wait still live: a sway of 0.02 to 0.05 with `Math.sin(t * 1.4 + i)`.
- When a big thing lands, small things near it hop: 0.1 units for 0.15 s, starting 0.03 s later.
- What repeats and makes a noise (knocks, steps, pecks) counts from a cue, as above. Then `sounds.py` can hit the same
  moments: `timing.cue("knock") + 0.32 * n`. A free `Math.sin(t * 6)` is only for silent swaying.

## 4. The camera is one path

`film.js` runs one smooth curve through the camera keys of all scenes, so there is no cut between scenes unless you
build one. `view` from `lib/film.js` makes a key from angles: the second, degrees around the subject (0 = front, 90 =
from the right), degrees up, the distance, the point to look at, and the field of view (32 if left out).

```js
camera: [
  view(0, -21, 10, 12.6, [0, 5.8, 0]),
  view(cue('leaks') - 0.2, 12, 8, 10, [0.4, 4.8, 0]), // arrives just before the word
  view(cue('leaks') + 0.8, 14, 8, 9.7, [0.4, 4.7, 0]), // one second of calm: almost the same view
  view(cue('bucket'), 6, 13, 9.5, [0.2, 2, 0.2], 34),
],
```

- **The curve never goes past a key.** Where a value turns round, or stays equal to its neighbour, it comes to rest in
  that key. Otherwise the camera flies through without stopping.
- **Calm is a pair of keys** about 1 s apart with nearly the same view. Do not make them equal: a creep of 2 to 5 % of
  the distance keeps the picture alive.
- **One key for each row of the beat sheet**, on its cue. More keys make the path nervous. Move the position and the
  point it looks at in the same keys: if only one jumps, the picture swings.
- **Keep the subject above the caption:** its lowest point at most 0.11 · distance below the point you look at. Why, and
  what to do with wide things: [Leave room for text](../congrats-you-invented/references/story-and-style.md#the-picture).
- **A fast move needs a reason and a rest.** From about 1800 pixels per second, `film.js` opens the shutter longer (up to
  twice) and adds sub-frames (up to 40), so the blur joins. Without that, a whip looks like flicker. It works from 8
  samples up; a quick preview with fewer shows a whip harder than it will be. It looks at the camera only: for a fast
  object close to the camera, render with `samples=40`.
- Keys must go forward in time over all scenes, or the film stops with a message. A deliberate cut is two keys
  0.001 s apart. Use at most one or two in a film.

## 5. Light follows the subject

`focus` keys `[t, x, y, z, radius]` say which ball of the world has shadows. The shadow picture has a fixed size, so a
small radius gives sharp shadows and a large one covers more. Use about 2.5 for a close-up of the crab, 5 for a table
with a tank, 8 for a wide view. What is outside has no shadow and seems to float, so the ball must hold all you see.

A change of light belongs in `update`: [references/night.md](references/night.md) turns day into evening or night on a
word.

## 6. Titles, labels, captions

```js
// once
const title = createTitle3D(font, [[string('lead'), 0.42, 'white'], [string('name'), 0.95]], { y: 3.2 });
stage.overlay.add(title.group);

// in update(t), before "if (!visible) return;"
title.update(t, cue('name') - 0.06, visible ? line('drain').end : 0);

// in draw2D(g, t, camera)
const [x, y, inFront] = projectToScreen(camera, new THREE.Vector3(0.8, 3.5, 0.7));
const alpha = during(t, cue('tube'), cue('tube') + 1.2, 0.15);
if (inFront) drawLabel(g, string('tube'), x, y - 130, { size: 60, alpha });
```

- **3D titles** have their own camera: 1 unit is 179 pixels and `y: 3.2` is pixel row 390. Rows are
  `[text, height, colour]`; gold is the default. One gold row of 0.8 to 1.05, with a white row of 0.4 above it if needed.
  A title that is too wide is made smaller, so a long name ends up small: use two rows. They keep clear of accents.
- **Labels** are for names of things and for sources. Hang them on a point of the object, 100 to 150 pixels above it, and
  take them away after about 1.5 s. Never put one between y 1300 and 1500, where the captions run.
- **Captions** come from the timing file; you draw nothing. All other words come from `string(name)`, never from the
  code, so a second language needs no second scene.
- `[safe-zone]` warnings name the text, the second and the pixels it covers. Move that text; the app puts its buttons there.

## 7. Check the rhythm on a contact sheet

```
node tools/render.mjs sheet film.html 0:60:1                      # story: one picture per second
node tools/render.mjs sheet film.html 4.6:5.6:0.1 cols=11 out=out/move.jpg   # one movement: 10 per second
```

In the first sheet, look for three neighbours that are nearly the same (add a change), a subject that leaves the middle,
and a picture that you cannot explain in one word. In the second, the object must be complete in the first picture after
its cue. The seconds of all cues are in `timing.<lang>.json`.
