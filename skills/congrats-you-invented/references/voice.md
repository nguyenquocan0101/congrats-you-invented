# A film with a voice

You need this only when the user wants spoken words. Without it, the tool estimates the times and the captions carry the
story. All scenes can be built before the voice arrives: afterwards you run two commands and the film moves along.

## 1. Get the voice

The user brings it, from any text-to-speech they may use or from their own recording. Never copy the voice of a real
person without their consent. Give them the script with these notes:

- 4.5–5 syllables per second, one sentence straight after the other.
- An even tone, a little excited, like somebody who shows a trick. Stress "but", the name of each step and the verb that
  fails.
- The congratulation is slower and brighter. With text-to-speech, make that line on its own at a lower speed.

## 2. Take the times from it

Second 0 of the film is second 0 of the voice file. `rate` and `gap` in the script no longer count.

```
whisper voice.wav --language en --word_timestamps True --output_format json
node tools/timing.mjs script.en.json words=voice.json
```

`words=` takes that file, or a plain list `[{ "word": "You", "start": 0.12, "end": 0.25 }, …]` from any other tool. Words
that the recogniser missed are placed between their neighbours and listed; if fewer than 70 % match, the tool stops,
because the voice then says another text. The captions always show your script, not what Whisper heard.

The first run downloads a model of 1.5 GB. Whisper can put the first word after a pause too early; in our test it was 0.4
seconds. If a caption or a movement comes before the voice there, correct `start` in `voice.json` and run `timing.mjs` again.

Then draw a contact sheet again. Sentences are now longer or shorter, and two things may have come too close.

## 3. Mix it

Add the file to `sounds.py`, before the effects: `mix.voice("voice.wav")`. Music and effects then make room for it by
themselves; how that works stands in the `video-sound-effects` skill, part 5.

## 4. Check that every word can be heard

```
python sounds.py
python tools/check_voice.py timing.en.json
```

It reads the separate tracks that `sounds.py` leaves in `out/stems/`, and measures for each word how far the voice stands
above the rest between 500 and 4000 Hz. Words below 3 dB are listed as buried, and it ends with exit code 1. Look at which
effect plays at that second and lower that one; if it is the music, use `db=-15`. If it is the first word after a pause,
check its time first, as in part 2.
