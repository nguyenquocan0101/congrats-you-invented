# Render and check

All commands run in your copy of `starter/`. Paths are relative to that folder and results go to `out/`.

## Contents

1. [Commands](#commands)
2. [The script file and the timing file](#the-script-file-and-the-timing-file)
3. [Scenes](#scenes)
4. [Final render](#final-render)
5. [Checks](#checks)
6. [When something looks wrong](#when-something-looks-wrong)

## Commands

```
node tools/timing.mjs script.en.json                              # script -> timing.en.json
node tools/render.mjs frame film.html 1.2,3.4                     # single pictures at these seconds
node tools/render.mjs sheet film.html 0:60:1                      # contact sheet, from:to:step
python sounds.py                                                  # sound -> out/sound.en.wav
node tools/render.mjs film film.html out/film.mp4 sound=out/sound.en.wav
python tools/check_video.py out/film.mp4
```

On Windows, use `py` when `python` is not found or only prints a hint about the Microsoft Store. For another language,
open the page with `"film.html?lang=vi"`, in quotes: it reads `timing.vi.json`. The film in the starter has two
languages, and its `sounds.py` makes both sounds, or one with `python sounds.py vi`.

| Command | Options and defaults | Result |
|---|---|---|
| `frame` | `samples=20`, `width=` (full size) | `out/film-1.20.jpg`, one per second you name |
| `sheet` | `samples=8 cols=8 width=200 out=` | `out/film-sheet.jpg` with the second on each picture; `out=out/start.jpg` keeps this one beside the next |
| `film` | `sound= samples=20 fps=30 from=0 to=<end> jobs=4` | the mp4 |

`samples` is how many sub-frames are averaged into one frame. That gives soft shadows, smooth edges and motion blur.
Use 4 to look at staging, 8 for a preview, 20 for the final film: with 8, soft shadows show grain; with 20 they are clean.
When something fast passes close to the camera, a wing or a thrown ball, take `samples=40` for the final film. It takes
twice as long, but at 20 the blur of such a thing shows stripes.

The first line that `render.mjs` prints is the graphics card. If a warning about a **software renderer** follows, the
pictures are right but slow.

What to expect on a laptop with an RTX 3050: one frame or a sheet of 24 small pictures takes 2 to 5 seconds, a film of
20 seconds at 20 samples about a minute and a half. `jobs` is the number of browser pages that draw at the same time;
four need about 2.2 GB of graphics memory.

## The script file and the timing file

You write `script.<lang>.json`. This one holds the first three lines of [long-script.md](long-script.md):

```json
{
  "lang": "en",
  "rate": 5,
  "strings": { "title1": "DRAIN" },
  "lines": [
    { "id": "sink", "text": "You put a *sink* in your kitchen and run a pipe *straight down* to the sewer.",
      "gap": 0.1, "cues": { "sinkIn": "sink", "pipeDown": "straight" } },
    { "id": "gone", "text": "The dirty water is gone in *seconds*.",
      "gap": 0.1, "cues": { "waterGone": "gone" } },
    { "id": "drain", "text": "You just invented the *drain*.",
      "gap": 0.3, "cues": { "drainTitle": "drain" } }
  ]
}
```

| Field | Default | Meaning |
|---|---|---|
| `lang` | | `en`, `vi`, …; the name of the timing file and the caption rules follow from it |
| `rate` | 5 | syllables per second while there is no voice |
| `syllables` | | how many syllables a word has when the tool cannot know: `{ "UV": 2, "1990": 4 }`. Numbers need it. |
| `tail` | 1.5 | seconds of film after the last word |
| `strings` | | text for titles and labels, so that no text stands in the code |
| `lines[].id` | | name of the line; scenes ask for it with `line('sink')` |
| `lines[].text` | | the sentence. `*…*` is yellow in the captions, `\|` is a caption break. |
| `lines[].gap` | 0.25 | silence after the line, in seconds |
| `lines[].rate` | `rate` | speed of this line alone. Give the congratulation about 3.8, so that it comes slower. |
| `lines[].cues` | | names for words: `{ "sinkIn": "sink" }`. `"a#2"` is the second "a" of the line. |

- Pauses inside a line come from its punctuation: 0.2 s after a comma, colon or dash, 0.35 s after a full stop.
- Captions are divided by the tool, 2 to 3 words each (Vietnamese up to 4). A line with a `|` is divided only where you
  put one, so then set all breaks of that line.
- Two languages: `node tools/timing.mjs script.en.json script.vi.json`. The tool stops when the cues or the strings do
  not have the same names, because one set of scenes must serve both.
- With a voice, the times come from the recording: [voice.md](voice.md).

**The result**, `timing.<lang>.json`, is made for you. Do not edit it; change the script and run the tool again. It has
`duration`, `voice` (true when the times come from a voice), `strings`, `cues` (name → second), `lines` with the start
and end of each word, and `captions`.

## Scenes

A film is a list of scenes in `film.js`. Each scene is a function that builds its objects once and returns what to do
at every second. This is a complete one for the script above. Save it as `scenes/sink.js`:

```js
import * as THREE from 'three';
import { easeIn, easeOut, lerp, smooth, span } from '../lib/ease.js';
import { view } from '../lib/film.js';
import { createTitle3D } from '../lib/text.js';
import { createStream, createTube } from '../lib/water.js';

const COUNTER = 4.4; // height of the counter in units; 1 unit = 100 mm
const PIPE = 3.3; // length
const DIRTY = '#8a6a35';

export async function sinkScene({ stage, font, timing, cue, line, string }) {
  // ── once: build everything
  const group = new THREE.Group();
  stage.scene.add(group);

  const addBox = (color, [width, height, depth], [x, y, z]) => {
    const material = new THREE.MeshPhysicalMaterial({ color, roughness: 0.55, clearcoat: 0.25 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), material);
    box.position.set(x, y, z);
    box.castShadow = box.receiveShadow = true;
    group.add(box);
  };
  addBox('#3f7f86', [9, 11, 0.2], [0, 5.5, -1.6]); // the wall; dark, so that the clear pipe stands out
  addBox('#c78d50', [5, 0.2, 2.8], [0, COUNTER - 0.1, 0]);
  for (const x of [-2.4, 2.4]) addBox('#c78d50', [0.2, COUNTER - 0.2, 2.8], [x, COUNTER / 2 - 0.1, 0]);

  const outline = [[0, 0], [0.8, 0.02], [1.3, 0.35], [1.5, 1], [1.4, 1], [1.2, 0.4], [0.75, 0.12], [0, 0.1]];
  const sink = new THREE.Mesh(
    new THREE.LatheGeometry(outline.map(([radius, y]) => new THREE.Vector2(radius, y)), 64),
    new THREE.MeshPhysicalMaterial({ color: '#f3f1ea', roughness: 0.25, clearcoat: 1 }),
  );
  sink.castShadow = sink.receiveShadow = true;
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(1, 64).rotateX(-Math.PI / 2),
    new THREE.MeshPhysicalMaterial({ color: DIRTY, roughness: 0.1, clearcoat: 1 }),
  );
  group.add(sink, water);

  const pipe = createTube([[0, 0, 0], [0, -2, 0], [0, -PIPE, 0]], 0.3); // its origin is at the top, so it grows down
  pipe.group.position.y = COUNTER;
  const stream = createStream(0.24);
  group.add(pipe.group, stream.group);

  const title = createTitle3D(font, [[string('title1'), 1]], { y: 3.2 });
  stage.overlay.add(title.group);

  // ── every second: place everything from t alone
  function update(t, visible) {
    group.visible = visible;
    title.update(t, cue('drainTitle') - 0.06, visible ? timing.duration + 1 : 0);
    if (!visible) return;

    // the sink is in the first picture already; it lands on its word, with a short squash
    const land = cue('sinkIn');
    const after = Math.max(0, t - land);
    const squash = t < land ? 0 : 0.14 * Math.exp(-9 * after) * Math.cos(28 * after);
    sink.position.y = COUNTER + 1.8 * (1 - easeIn(span(t, 0, land)));
    sink.scale.set(1 + squash / 2, 1 - squash, 1 + squash / 2);

    // the pipe grows down while "straight down" is said
    const grown = easeOut(span(t, cue('pipeDown') - 0.05, cue('pipeDown') + 0.5));
    pipe.group.visible = grown > 0;
    pipe.group.scale.y = Math.max(grown, 0.001);

    // the dirty water rises in the sink, then runs away and is gone on "gone"
    const start = line('gone').start;
    const arrives = start + 0.3; // when the water has come through the pipe
    const level = smooth(span(t, land + 0.4, land + 1)) * (1 - smooth(span(t, start, cue('waterGone') + 0.2)));
    water.visible = level > 0.01;
    water.position.y = COUNTER + lerp(0.13, 0.8, level);
    water.scale.setScalar(lerp(0.75, 1.32, Math.sqrt(level)));
    pipe.update(t, {
      from: easeIn(span(t, cue('waterGone') + 0.2, cue('waterGone') + 0.6)),
      to: easeOut(span(t, start, arrives)),
      color: DIRTY,
      speed: 3,
    });
    stream.update(t, {
      x: 0,
      z: 0,
      top: lerp(COUNTER - PIPE, 0, span(t, cue('waterGone') + 0.6, cue('waterGone') + 0.75)),
      bottom: lerp(COUNTER - PIPE, 0, span(t, arrives, arrives + 0.15)),
      color: DIRTY,
    });
  }

  return {
    from: 0,
    to: timing.duration, // with more scenes: the start of the next one
    update,
    camera: [ // view(second, degrees to the right, degrees up, distance, point it looks at)
      view(0, -15, 19, 10.5, [0, 4.7, 0]),
      view(cue('pipeDown'), -4, 20, 10, [0, 4.4, 0]),
      view(cue('pipeDown') + 0.6, 9, 14, 15.1, [0, 2.7, 0]), // the pipe ends 1.6 below this point: 0.11 · distance
      view(cue('waterGone'), 11, 14, 14.7, [0, 2.7, 0]), // calm: the water runs away
      view(cue('drainTitle'), 4, 8, 20, [0, 3.3, 0]), // lower and further back: room for the title
      view(timing.duration, 1, 8, 19.4, [0, 3.2, 0]),
    ],
    focus: [[0, 0, 3, 0, 5]], // [t, x, y, z, radius]: the part of the world that has shadows
  };
}
```

Then list it in `film.js`:

```js
import { createFilm } from './lib/film.js';
import { sinkScene } from './scenes/sink.js';

const lang = new URLSearchParams(location.search).get('lang') ?? 'en';
await createFilm({ scenes: [sinkScene], lang });
```

Look at it: `node tools/render.mjs sheet film.html 0:8:0.5 samples=4 width=270`.

A longer scene is divided into parts. `scenes/siphon.js`, the film of the starter, is 950 lines, so do not read it from
end to end. Search it for the function that does what you need:

| Function | How to |
|---|---|
| `createSchedule`, `createWaterStory` | keep all times in one place; let several parts share one water level |
| `createMugPart`, `createHosePart` | scoop and pour; bend a hose through several shapes, fill it, let it run |
| `createDirtPart` | let hundreds of grains settle, swirl up and travel through a hose |
| `setDaylight`, `drawDays` | make days and nights pass, with a counter |
| `drawWaterline` | draw a line and a label on the finished picture |
| `createPartyPart` | stars for the idea, confetti for the end |

What the scene function gets and gives:

| In `ctx` | |
|---|---|
| `stage` | `scene` for the world, `overlay` for 3D titles, `renderer`, and the look: `sky`, `floor`, `keyLight`, `skyLight`, `rimLight`, `light`. The look goes back to its first values before every sub-frame, so set it in `update`. |
| `font` | for `createTitle3D` |
| `timing` | the whole timing file; mostly `timing.duration` |
| `cue(name)`, `line(id)`, `string(name)` | a second, `{ start, end }`, a text. A wrong name stops the film and lists the right ones. |

| It returns | |
|---|---|
| `from`, `to` | the seconds in which the scene is on. The first begins at 0 and the last ends at `timing.duration`. |
| `update(t, visible)` | places everything for second `t`, or hides it all when `visible` is false |
| `draw2D(g, t, camera)` | optional: labels, drawn on the finished picture |
| `camera`, `focus` | keys, with rising seconds over all scenes. A camera key is `[t, x, y, z, lookX, lookY, lookZ, fov]`; `view` makes one from angles. |

- `update` is called many times for one frame, for scenes that are off too, and in any order. It must give the same
  picture for the same `t`, whatever came before.
- The end of one scene should be a cue or the start of a line, and the next scene begins at the same value.
- Objects that stay for the whole film (ground, a room, the main character) go into one scene of their own that is on
  all the time. It returns `camera: []` and `focus: []`.

### What is ready in `lib/`

The comment above each function says what its `update` or `pose` takes.

| File | What it has |
|---|---|
| `crab.js`, `hen.js`, `crow.js` | a crab and its empty shell; a hen and a chick, with parts for other birds; a crow that flies |
| `person.js` | a person as a toy: walks, bends, reaches for things and holds them |
| `props.js` | bucket, glass tank, clear bottle, mug, hand net, tap, light bulb, table, pond, filter pad, a cloud of smell; shapes for grit, stars, germs and molecules |
| `water.js` | water for a container of your own, a hose that bends, a falling stream, glass |
| `particles.js` | splash, bubbles, confetti, puffs of dirt; `InstancePool` for hundreds of copies of anything |
| `yard.js` | a farm yard: earth, grass, fence, chicken coop, hills |

An `InstancePool` is filled again in every `update`: `pool.begin()`, one `pool.add(x, y, z, size, rx, ry, rz, color)` for
each copy, `pool.end()`. All after `z` may be left out; `color` needs `{ colored: true }` when you make the pool.

**Outdoors.** The stage begins with a tiled floor and a pale sky. For the farm yard, write once
`const yard = createYard(); group.add(yard.group);`, and call `yard.update(t, stage)` in every `update` while the scene
is on. It hides the floor and sets sky and fog; for another sky, set `stage.sky` and `stage.scene.fog.color` after that
call. Look from the front (+Z): the fence stands at z = −11, and about 6 units around the origin are free of grass. The
yard is built to the scale of a hen: its fence is 3.5 units high, so a person of true size, 17 units, looks like a giant.
`createPerson` is 10 units high for that reason, so leave it at scale 1 there.

**The sun and the time of day.** `stage.light.direction` points from the subject to the sun; lower means longer shadows.
[night.md](../../threejs-motion/references/night.md) has an evening and a night that come on a word.

## Final render

1. Draw three or four frames in full size and quality, and look at them:
   `node tools/render.mjs frame film.html 0.5,4,12.3`
2. Make the sound: `python sounds.py`.
3. Render: `node tools/render.mjs film film.html out/film.mp4 sound=out/sound.en.wav`

The result is H.264, 1080×1920, 30 fps, with AAC sound at 48 kHz. If you changed only one place, look at it with
`from=12 to=15` and another file name first, then render the whole film once more. Pieces cut together by hand easily
end up a frame off.

## Checks

**`check_video.py out/film.mp4`** looks for: wrong size or codec, missing frames, decoder errors, a black frame, a
single flash, four or more equal frames in a row, sound and picture of different length, silent sound. It says where,
and ends with exit code 1. Run it after **every** final render: a single broken pixel can turn one frame of 1800 black,
and nobody finds that by looking at a sheet. A `NOTE … no sound for 1.00 s` is not a fault, but fill that gap: it feels
like the end of the video.

**Your own eyes**, on the finished mp4 and not on the page:

```
ffmpeg -y -i out/film.mp4 -vf "fps=1,scale=200:-1,tile=8x10" -frames:v 1 out/film-look.jpg
ffmpeg -y -ss 12.3 -i out/film.mp4 -frames:v 1 out/film-12.3.png
```

The first makes a sheet with one picture per second, up to 80. The second takes one frame in full size; do that for the
first second, every title, the fastest camera move and the last line.

## When something looks wrong

| You see | Reason | Do |
|---|---|---|
| the run stops with an error of the page | a mistake in a scene, or a `console.error` | read the message: it names the file, or lists the known cues |
| `Unknown cue "…"` | the name is not in the timing file | fix the name, or run `timing.mjs` again after a change of the script |
| "software renderer" | the browser does not use the graphics card | look for the reason: an old driver, hardware acceleration switched off, a remote desktop session. Without a card, draw with `samples=4` while you build, and plan a long final render. |
| lost graphics context | too little graphics memory | `jobs=2`, then `jobs=1` |
| things jump at regular places in the film | `update` remembers something, or uses `Math.random()` or a clock; each part of the film is drawn by another page | compute it from `t`; use `random(seed)` |
| grain in soft shadows | too few samples | `samples=20` |
| stripes like a comb in the blur of a wing or a thrown thing | too few sub-frames; only a fast camera gets more by itself | `samples=40` |
| an object has no shadow and seems to float | it is outside the `focus` ball | a larger radius, or move the ball |
| stripes or blocky shadows | the `focus` ball is much larger than the subject | a smaller radius for this shot |
| the light of one scene shows in another | light changed while the scene is off | change light after `if (!visible) return;` |
| a movement begins too late | it starts on the cue instead of ending there | see the `threejs-motion` skill, part 1 |
| the camera swings or flies backwards | keys too close together, or only the target moves | fewer keys; move position and target together |
| the caption lies on the subject | the camera looks too high, or is too close | [Leave room for text](story-and-style.md#the-picture) |
| the film is a little darker than the page | the colours were converted without `accurate_rnd+full_chroma_int`, in a tool of your own | use `render.mjs film`; it converts correctly. For your own ffmpeg step, add these `-sws_flags`. |
| "stays at … LUFS" | the mix has only short hits, no bed and no music | add a quiet bed or music; see the `video-sound-effects` skill, part 4 |
