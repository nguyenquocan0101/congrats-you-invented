---
name: congrats-you-invented
description: >-
  Makes a vertical 3D explainer video in the "Congratulations, you just invented…" style, from an idea to a
  1080×1920, 30 fps mp4 with captions and sound effects, using three.js, a browser and ffmpeg. The viewer is "you",
  fixes one problem after another and learns at the end what they invented. Use it when somebody asks for "a
  congratulations you just invented video", "an explainer where the viewer invents the thing", "a 3D short that
  explains how X works", "a TikTok or Reel about how X was invented", or in Vietnamese: "làm video kiểu chúc mừng bạn
  đã phát minh ra", "video người thông minh như bạn", "video 3D giải thích cách hoạt động", "dựng video giải thích
  dọc bằng code". Also use it to change, re-render or check a film made this way.
---

# Congratulations, you just invented…

You will take an idea to a finished mp4. Everything on screen is drawn by code, and every frame depends only on the
second it shows. So you can draw any moment on its own, look at it, change it, and render only that part again.

Code lives in the `starter/` folder next to this file. The user gets a copy; never edit the copy inside the skill. It
holds a finished film of about 20 seconds in two languages, to look things up in and not to read from end to end.

Read these when you reach the step that names them:

| File | Read it for |
|---|---|
| [references/story-and-style.md](references/story-and-style.md) | the formula, the lengths, the look, the beat sheet |
| [references/long-script.md](references/long-script.md) | a full example in English and Vietnamese, for films of 40 seconds and more |
| [references/render-and-check.md](references/render-and-check.md) | every command, scene and timing files, final render, checks, what to do when something looks wrong |
| [references/voice.md](references/voice.md) | only for a film with a voice |
| `threejs-creature` skill | the ready-made crab, hen, chick, crow and person, and how to model another animal |
| `threejs-water` skill | water in tanks, bottles and tubes, streams, bubbles, splashes |
| `threejs-motion` skill | movement on the word, camera path, titles, labels, captions |
| `video-sound-effects` skill | sound effects made in code, the mix, room for the voice |

If a technique skill is not installed, the code comments in `starter/lib/` cover the same functions.

## 1. Set up and prove it works

1. Check the tools: `node --version` (20 or newer), `ffmpeg -version`, `python --version`, and an installed Chrome. On
   Windows, `python` may only print a hint about the Microsoft Store and do nothing; then type `py` in every command. If
   something is missing, tell the user what to install and why. Ask before installing software on their machine.
2. Copy `starter/` into a new folder in the user's project, for example `my-film/`. Run the next commands there.
3. `npm install`, then `python -m pip install -r requirements.txt` (numpy, scipy: for the sound and the checks).
4. Draw one frame: `node tools/render.mjs frame film.html 2`. Open the picture and look at it. If the tool warns of a
   software renderer, tell the user; the last table of `references/render-and-check.md` says what to do.

Do this before writing anything. A set-up problem found after the script is approved costs the user a wait.

Then turn the copy into your own film:

- **Delete** `scenes/siphon.js`, the `*-test.html` pages, and all `script.*.json` and `timing.*.json`.
- **Write anew** `script.<lang>.json`, your scenes, the scene list in `film.js`, and `sounds.py`. Without an English
  version, change `'en'` in `film.js` to your language, or every command needs `"film.html?lang=…"`.
- **Leave** the rest. Files in `lib/` that you do not use do no harm: only what a scene imports is loaded.

## 2. Choose the invention

Pick a real thing with one simple physical idea that a person could reach in three to six steps, where each step
fails for a reason you can **show**: it leaks, falls, smells, breaks, gets heavy. If the reason needs a formula or a
law to explain, choose another thing or another angle.

Check every fact with a source before you write: that each step works, that it fails the way you say, that the next
step fixes it. Keep the list of claims and links; you show it with the script. The steps are a path of ideas, not
history, so do not claim that somebody really invented it in this order.

If the user gives no topic, offer three, each with its steps in one line, and recommend one.

## 3. Write the script, then stop

Follow the formula in `references/story-and-style.md`. In short:

- Second person from the first word, inside a situation. No greeting, no announcement of the topic.
- A fix, "but" a new problem, a better fix. Name every fix on the spot.
- "Someone as smart as you" once, right after the first failure.
- The real name of the thing comes only in the last line: "So congratulations, you just invented…".
- A minute holds about 280 syllables: 12–20 sentences, 4–6 loops. 15 seconds hold about 60 and 10 seconds about 37: five
  or six short lines, one failure, one fix. "Length" in the same file has the forms.

Show the user the script, the estimated length, the steps and the sources. **Wait for their yes before you build
anything.** Scenes, camera and sound all hang on the words, so a changed sentence later means building again.

## 4. Turn the script into timing

Write `script.<lang>.json` (one file per language, same cue names in all of them) and run
`node tools/timing.mjs script.en.json`. It writes `timing.en.json`: when each word is said, the captions, and the
named moments ("cues") that the scenes wait for.

- **No voice yet:** the tool estimates each word from its syllables, at 5 per second. Good enough to build all scenes.
- **With a voice:** follow [references/voice.md](references/voice.md).

Every movement hangs on a word, never on a typed second. So the film moves along when a sentence or a voice changes.

## 5. Write the beat sheet

One row for every 2–3 seconds: the word, what is **new** on screen, where the camera is and how it gets to the next
row. If a row has nothing new, viewers have nothing to stay for: add a change or cut the sentence.

## 6. Block out everything first, then add detail

1. Put rough shapes in **all** scenes, on their cues: boxes, cylinders, and what the starter has already
   ([list](references/render-and-check.md#what-is-ready-in-lib)).
2. Set the full camera path from the first second to the last.
3. Draw a contact sheet of the whole film, one picture per second:
   `node tools/render.mjs sheet film.html 0:60:1`. Look at it yourself.
4. Fix rhythm, framing and story now. Only then model, texture and light, scene by scene: detail hides weak staging,
   and every hour on it makes it harder to throw a shot away.

On each contact sheet, ask:

- Without sound, can I tell what the problem is and what fixed it?
- Is the subject big and in the middle? A small object in a wide empty frame reads as unfinished.
- Is something new in every second or third picture?
- Is the thing there at the word that names it?
- Does any text touch another text, or leave the safe area? The renderer warns with `[safe-zone]`; do not ignore it.
- Does the caption cover the subject? No tool can know this. "Leave room for text" in the same reference has the rule.

## 7. Sound

Place effects by cue, over a quiet bed so that no moment is silent. The `video-sound-effects` skill has the library, the
levels and a whole `sounds.py` to start from.

Music is optional and comes from the user. Remind them to use only music they have the rights to; do not download a
song for them.

## 8. Render, check, deliver

1. Look at a few frames in full size at final quality first (`samples=20`). It is cheaper to find a fault here.
2. Render the film with its sound, then run `check_video.py`: `references/render-and-check.md` has the commands. Fix
   what it reports and render again. A tool that fails is a film that fails.
3. Look yourself: a contact sheet of the **finished mp4**, and full-size frames of the first second, every 3D title,
   the fastest camera move and the last line. The tools cannot see a hand through a wall.
4. Give the user the path of the mp4, its length and size, what you checked, and what you did not. You cannot hear:
   say so, and ask them to listen once with headphones and once on a phone.

## Rules that keep a film whole

- **Scenes are pure functions of time.** `update(t)` places everything for second `t` and remembers nothing. Parts of
  the film are drawn in different processes, in any order, so a value kept from "the frame before" shows up as a jump.
  Use `random(seed)`, never `Math.random()`, and no clocks.
- **Units:** 1 unit = 100 mm, Y is up, the ground is `y = 0`. The lights and shadows are tuned for this size.
- **Text stays inside x 60–960 and y 120–1600.** The app covers the rest with its buttons and texts.
