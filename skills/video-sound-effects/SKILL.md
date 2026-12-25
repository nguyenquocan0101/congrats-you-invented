---
name: video-sound-effects
description: >-
  Makes the sound of a short video in Python code: bubbles, splashes, running water, clacks, thuds, bells, pops,
  confetti and more are synthesised, placed on the words of the script and mixed with a voice and music to −14 LUFS so
  that no word is buried. Use it for "add sound effects", "synthesise a splash sound", "mix voice and music", "the music
  is too loud", "I can't hear the words", "sound design for a short video", or in Vietnamese: "tạo tiếng động bằng
  code", "thêm hiệu ứng âm thanh", "trộn giọng với nhạc", "nhạc lấn giọng", "tiếng nước chảy, tiếng bọt khí".
---

# Sound made in code

The code is not in this skill. It is in the `starter/` folder of the `congrats-you-invented` skill, next to this one
(`../congrats-you-invented/starter/`). If you installed only this skill, get it from
<https://github.com/nguyenquocan0101/congrats-you-invented>.

The effects and the mix are in `tools/sound.py`. You write `sounds.py`, next to `film.html`, for each film. Needs Python 3
with numpy and scipy (`python -m pip install -r requirements.txt`), and ffmpeg.

## 1. The effects

| Effect | Sounds like | Use it for |
|---|---|---|
| `bubble(freq=700, duration=0.07, rise=0.9)` | one drop or bubble | bubbles, small wet details |
| `splash(duration=0.7, amount=1.0)` | water thrown about | something falls into water |
| `flow(duration, density=1.0, band=(500, 1500))` | running water, an air pump in water | tubes, pouring, a quiet bed |
| `clack(freq=620, duration=0.09)` | hard plastic touching | boxes, stacking, small parts |
| `thud(freq=130, duration=0.22)` | a heavy thing put down | landings |
| `claw_snap(duration=0.06)` | a dry snap | claws, clips, switches |
| `bell(freq=1318.5, duration=1.3)` | a clear ting | an idea, something that works |
| `pop(freq=330, duration=0.13)` | a soft pop | titles and objects that appear |
| `metal_hit(duration=0.5)` | a struck frame | shelves, tools |
| `electric_on(duration=0.4)` | a buzz that starts | lamps |
| `hum(duration, freq=98)` | a quiet motor | pumps, fridges |
| `confetti_burst(duration=0.9)` | a party popper | the congratulation |
| `boom(duration=1.6)` | a deep hit with shimmer | the final name lands |

Seconds and Hz. All but `bubble` and `bell` also take `seed=`: the same seed gives the same sound. Give repeated sounds
other seeds and pitches, or they sound like a machine. A lower `freq` makes a thing bigger.

There is no whoosh. We leave it out on purpose because we find it cheap. Give a camera move the sound of what it
passes.

## 2. Place them on words

`timing.cue(name)` is the second of a word, the same one that the scene uses, so picture and sound cannot drift apart.
This is the whole `sounds.py` for the small film in the
[scenes part of render-and-check.md](../congrats-you-invented/references/render-and-check.md#scenes):

```python
from tools.sound import *

timing = load_timing("timing.en.json")
mix = Mix(timing.duration)
# mix.voice("voice.wav")                    # optional; second 0 of the file is second 0 of the film
# mix.music("music.mp3", db=-13, start=0)   # optional; 13 dB under the voice, from this second of the song

# a quiet bed from the first to the last second
mix.place(0, flow(timing.duration, density=0.35, band=(250, 700), seed=1), db=-30)

# the sink lands, then fills
mix.place(timing.cue("sinkIn"), thud(110, seed=2), db=-14)
mix.place(timing.cue("sinkIn") + 0.4, flow(0.9, density=1.2, seed=3), db=-22)

# the pipe grows: five clacks that go up
for i in range(5):
    mix.place(timing.cue("pipeDown") + 0.09 * i, clack(420 + 70 * i, seed=i), db=-23)

# the water runs away
gone = timing.line("gone").start
mix.place(gone, flow(timing.cue("waterGone") + 0.7 - gone, density=2, band=(300, 900), seed=4), db=-19)
for i in range(4):
    mix.place(timing.cue("waterGone") + 0.75 + 0.13 * i, bubble(520 + 90 * i), db=-26, pan=-0.3 + 0.2 * i)

# the title, and a ting because it works
mix.place(timing.cue("drainTitle") - 0.05, pop(seed=5), db=-15)
mix.place(timing.cue("drainTitle") + 0.05, bell(), db=-22)

mix.save("out/sound.en.wav")
```

Run it with `python sounds.py`; it prints the length, the loudness and the peak. In `mix.place(t, sound, db, pan)`, `db`
is the peak of the sound (0 is full scale) and `pan` goes from −1 left to 1 right.

- A sound starts when things touch, not when they begin to move. For an object that falls onto its word, that is the
  cue itself.
- Sound the things the viewer sees and nothing else. Three to five sounds for each sentence are enough.
- Give a thing the same sound each time it comes back.
- **What repeats** (steps, pecks, drops) is counted from a cue on both sides, like the five clacks above: every 0.32 s
  after `timing.cue("knock")` here, and every 0.32 s after `cue('knock')` in the scene. When the scene swings freely, with
  `Math.sin(t * 6)`, its hits fall between your sounds. Part 3 of the `threejs-motion` skill has the code for the scene.
- The `sounds.py` in the starter is bigger: one function for each beat, and both languages in one run. Take that form
  when your film has more than a few sentences.

## 3. Levels that worked

Peak level of a single sound, before the final gain:

| Kind | Level |
|---|---|
| beds: running water, humming pump | −28 to −36 dB |
| small sounds: bubbles, clacks, snaps | −20 to −30 dB |
| titles and landings: pop, thud | −14 to −20 dB |
| big hits: splash, confetti, boom | −10 to −17 dB |

Set levels against each other only. `save` brings the whole mix to −14 LUFS afterwards.

You cannot hear the result. Say so to the user, and ask them to listen once with headphones and once on a phone speaker,
where the bass is missing and small sounds disappear.

## 4. No silence

A gap of more than about 0.3 seconds without any sound feels like the end of the video. So lay a bed under the whole
film first: quiet water, a pump, a fridge, a room. Change it when the place changes, and let the beds overlap by half a
second. `check_video.py` notes every gap that is left in the finished film.

`flow` and `hum` fade in and out by themselves. With music you still want the bed, because it makes the place real.

If `save` says that the mix **stays at** a lower loudness than −14 LUFS, the film has only short hits and little under
them. Making it louder would crush the hits. Raise the bed, or add music; do not raise the hits.

## 5. Room for the voice

`save` makes this room by itself:

- Words are understood between 500 and 4000 Hz. While a word is spoken, music and effects go down in this band only, and
  only as far as needed: at most 8 dB for music and 9 dB for effects. Bass and sparkle stay, so nobody hears pumping.
- Music stands 13 dB under the voice and comes up by 4.5 dB in pauses longer than half a second.
- One fixed gain and a peak limiter bring the mix to −14 LUFS with peaks under −1 dB.

What is left for you: no loud splash, bell or clack on the word that carries the meaning. Move it into the gap after the
word, or make it 4 to 6 dB quieter. A song with singing fights with the voice; take one without.

Whether every word can be heard is measured by a tool: [voice.md](../congrats-you-invented/references/voice.md).

## 6. An effect of your own

An effect is a numpy array with `RATE` (48000) numbers for each second and a peak of 1. Try first whether two effects of
the library make the new one. This is the "glug" of air that goes up into a bottle, a deep bubble with a small one behind
it. The first line of `sounds.py` must be `import numpy as np`; the rest goes above `mix.save`:

```python
def gulp(size=1.0):
    low = 210 / size  # Hz; a bigger bubble is deeper
    x = np.zeros(int(0.18 * RATE))  # silence, to add sounds to
    for start, level, sound in (0, 1, bubble(low, 0.13)), (0.05, 0.5, bubble(low * 1.9, 0.07, rise=0.6)):
        first = int(start * RATE)
        x[first : first + len(sound)] += level * sound
    return x / np.abs(x).max()  # peak 1, so that db= means the same as for every other effect


for i in range(5):
    mix.place(timing.cue("waterGone") + 0.1 * i, gulp(1 + 0.08 * i), db=-15)
```

When you start from nothing, with `t = np.arange(int(seconds * RATE)) / RATE`:

| Block | Gives |
|---|---|
| `np.sin(2 * np.pi * 440 * t)` | a tone of 440 Hz; several together make metal or glass |
| `band_pass(np.random.default_rng(1).standard_normal(len(t)), 180, 1100)` | noise between two pitches: wind low, a hiss high |
| `… * np.exp(-t / 0.05)` | dies away; 0.01 is a click, 0.05 a knock, 0.5 a ring |
| `… * np.minimum(1, t / 0.005)` | a soft start, without a crack |

The voice of an animal is a buzzing tone through two or three such bands, and no number tells whether it sounds like a
hen or like a toy: let the user listen to it alone before it goes into the film.
