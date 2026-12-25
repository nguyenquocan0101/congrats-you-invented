# congrats-you-invented

Skills for coding agents. You name a thing, and your agent makes a vertical 3D explainer video about it in the
"Congratulations, you just invented…" style: the viewer fixes one problem after another and learns in the last
sentence what they have invented.

![Frames from the demo film](docs/demo/overview.webp)

*The demo film, made with the code in this repository. This picture has no sound:*
[Download the film with sound](docs/demo/overview.mp4?raw=true) (mp4, 3.7 MB).

[Tiếng Việt](README.vi.md)

## What you get

- An mp4, 1080×1920, 30 frames per second, with captions and sound effects.
- 3D scenes made fully in code with three.js. No Blender and no video editor.
- The project behind the film. Change a sentence, and every movement follows the new timing.

## Install

**Claude Code**, inside a session:

```
/plugin marketplace add nguyenquocan0101/congrats-you-invented
/plugin install congrats-you-invented@congrats-you-invented
```

**Codex, Cursor and other agents:**

```
npx skills add nguyenquocan0101/congrats-you-invented
```

Select all five skills when it asks. They work together, and the code is in the one called `congrats-you-invented`.

## What to say to your agent

> Make a "Congratulations, you just invented…" video about the bent pipe under the sink. One minute, in English.

The agent checks your computer, looks up the facts, and shows you a script. It builds nothing before you say yes.
After that you can talk to it as you would to an editor:

> The second problem is not clear without sound. Show the smell coming back up the pipe.

> Here is my voice recording, voice.wav. Fit the film to it.

Two agents that had never seen this repository each got the installed skills and one request:

<table>
<tr>
<td width="50%"><img src="docs/demo/waterer.webp" alt="Frames from the clip about the chicken waterer"></td>
<td width="50%"><img src="docs/demo/scarecrow.webp" alt="Frames from the clip about the scarecrow"></td>
</tr>
<tr>
<td>"Make me a vertical clip of about 10 seconds in the 'Congratulations, you just invented…' style about the automatic
waterer for chickens, the kind with a water bottle turned upside down on a dish. In Vietnamese, with sound effects, no
voice needed." <em>(asked in Vietnamese)</em></td>
<td>"Make me a vertical clip of about 15 seconds in the 'Congratulations, you just invented…' style about the scarecrow.
English, with sound effects, no voice."</td>
</tr>
</table>

Nobody answered their questions or corrected them, so they also approved their own scripts. The first clip, 11.5 seconds
long, was done in under 15 minutes; the second, 15.5 seconds long, took 17 and a half. Both were made on a laptop with an
RTX 3050.

## What is inside

| Skill | What it does |
|---|---|
| `congrats-you-invented` | the whole way from an idea to the mp4: script, timing, scenes, render, checks |
| `threejs-creature` | a crab, a hen, a chick, a crow that flies and a person, ready to pose, and the method to model other animals in code |
| `threejs-water` | tanks, tubes, streams, bubbles, splashes, water that turns dirty |
| `threejs-motion` | movement on the word, one unbroken camera path, 3D titles, labels, captions |
| `video-sound-effects` | sound effects made in Python, and a mix that keeps every word clear |

## Requirements

- [Node.js](https://nodejs.org) 20 or newer. The `npx skills` installer itself asks for 22.20 or newer.
- [ffmpeg](https://ffmpeg.org/download.html) on the PATH.
- Google Chrome. Playwright's Chromium works too.
- [Python 3](https://www.python.org/downloads/) with numpy and scipy, for the sound and the checks.
- A real graphics card. Without one it still draws, but very slowly.

## Render by hand

These commands make the demo film: a sheet with one picture per second, the sound, and the mp4.

```
cd skills/congrats-you-invented/starter
npm install
python -m pip install -r requirements.txt
node tools/render.mjs sheet film.html 0:22:1
python sounds.py
node tools/render.mjs film film.html out/film.mp4 sound=out/sound.en.wav
```

The files land in `out/`. The film takes about a minute and a half on a laptop with an RTX 3050. On Windows, type `py`
if `python` is not found. For the Vietnamese film, use `"film.html?lang=vi"` and `sound.vi.wav`.

All commands and the checks are described in
[render-and-check.md](skills/congrats-you-invented/references/render-and-check.md).

## Limits

- Tested only on Windows 11 with Chrome and an NVIDIA card. macOS and Linux are untested.
- The demo has sound effects, but no voice and no music. You bring your own voice: a text-to-speech service you may
  use, or your own recording.
- The picture is simple 3D made in code. It does not look like a photo, and people look like toys.
- Finished are the crab, the hen, the chick, the crow, one person and a farm yard. All but the crab come from the two
  clips above. Other animals and places have to be modelled, and that can take an agent several rounds.
- An agent cannot hear and can miss things. Watch the film once with sound before you publish it, and check the facts.

## Licence and credits

[MIT](LICENSE). The film you make is yours; for music, voices and pictures that you add, you need the rights yourself.

Built on [three.js](https://threejs.org), [Playwright](https://playwright.dev), ffmpeg and the typeface Be Vietnam Pro.
Thanks to the makers of the "Congratulations, you just invented…" and "Chúc mừng bạn đã phát minh ra…" videos, whose
way of telling a story we studied. Nothing from their videos is included. Details are in [NOTICE.md](NOTICE.md).
