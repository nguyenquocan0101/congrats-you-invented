"""Finds the words that music or effects cover. Reads the tracks that Mix.save wrote to out/stems/."""

import json
import sys

import sound  # stops with an install hint when numpy or scipy is missing
import numpy as np

USAGE = """How far does the voice stand above music and effects, word by word, in the band that carries speech
(500 to 4000 Hz)? Run it after the film's sounds.py, which writes the separate tracks to out/stems/.

  python tools/check_voice.py timing.en.json

Exit code 1 when a word is buried."""

LIMIT = (
    3  # dB; in a finished film that is easy to follow, the worst of 372 words stands 3.5 dB above the rest
)
WIDEN = 0.05  # seconds on both sides of a word, because recognised word times are only that exact
SHOWN = 12  # words in the list
SILENT = -80  # dB


def level_db(track, start, end):
    """Mean level of a track between two seconds, in dB."""
    first, last = max(0, int(start * sound.RATE)), int(end * sound.RATE)
    return 10 * np.log10(np.mean(track[first:last] ** 2) + 1e-12)


def read_stem(name):
    path = sound.STEMS / f"{name}.wav"
    if not path.is_file():
        sys.exit(f"There is no {path}. Run the film's sounds.py first; Mix.save writes it.")
    return sound.read_audio(path).mean(axis=1)


def main(arguments):
    if len(arguments) != 1:
        print(USAGE)
        return 1 if arguments else 0
    try:
        timing = sound.load_timing(arguments[0])
    except (FileNotFoundError, json.JSONDecodeError, KeyError) as error:
        sys.exit(f"{arguments[0]} is not a timing file: {error}")

    stems = {name: read_stem(name) for name in ("voice", "music", "effects")}
    length = len(stems["voice"]) / sound.RATE
    if abs(length - timing.duration) > 0.1:
        sys.exit(
            f"out/stems/ is {length:.2f} s long but {arguments[0]} says {timing.duration:.2f} s, so the "
            "tracks belong to another film or language. Run the right sounds.py again."
        )
    if not stems["voice"].any():
        if timing.has_voice:
            sys.exit(
                "FAULT: the timing file belongs to a recorded voice, but the mix has none. Call Mix.voice."
            )
        print("This film has no voice, so there is nothing to check.")
        return 0

    voice, music, effects = (sound.band_pass(track, *sound.SPEECH_BAND, order=4) for track in stems.values())
    words = []
    for id, line in timing.lines.items():
        for word, start, end in line.words:
            span = (start - WIDEN, max(end, start + 0.05) + WIDEN)
            levels = [level_db(track, *span) for track in (voice, music + effects, music, effects)]
            words.append((levels[0] - levels[1], start, id, word, levels))
    words.sort()
    margins = np.array([margin for margin, *_ in words])
    buried = int((margins < LIMIT).sum())

    print(f"{len(words)} words; the voice stands {np.median(margins):.1f} dB above the rest (median)")
    print("Worst words first:  second  margin  voice  music  effects  word (line)")
    for margin, start, id, word, (voice_db, _, music_db, effects_db) in words[: max(SHOWN, buried)]:
        mark = "BURIED" if margin < LIMIT else ""
        cover = "  ".join(f"{db:5.0f}" if db > SILENT else "    -" for db in (voice_db, music_db, effects_db))
        print(f"{mark:18}  {start:6.2f}  {margin:6.1f}  {cover}    {word} ({id})")
    if buried:
        print(f"FAULT: {buried} words stand less than {LIMIT} dB above music and effects. Move or lower the")
        print("effects there, lower the music, or, when the voice itself is low, check the time of the word.")
        return 1
    print(f"OK: every word stands at least {LIMIT} dB above music and effects")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
