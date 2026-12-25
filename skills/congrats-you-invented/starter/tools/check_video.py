"""Looks through a finished film for the faults that are easy to miss when watching it once."""

import json
import sys
from concurrent.futures import ThreadPoolExecutor
from fractions import Fraction
from pathlib import Path

import sound  # stops with an install hint when numpy or scipy is missing
import numpy as np

USAGE = """Look for damaged data, lone flashes, black frames, frozen frames and a wrong size or length.
Also notes where the sound pauses.

  python tools/check_video.py out/film.mp4

Exit code 1 when there is a fault; each one is printed with its second. A note is not a fault."""

SIZE = (1080, 1920)
SMALL = (54, 96)  # every frame is compared at this size, which hides the noise of the compression
BLACK = 6  # mean brightness (0-255) under which a frame counts as black
LONGEST_BLACK = 0.5  # seconds; a longer dark stretch is meant to be there
FLASH = 6  # mean change (0-255) to both neighbours from which a frame can be a lone flash
STILL = 0.02  # mean change under which a frame repeats the one before
FROZEN = 4  # this many repeats in a row are a fault; the camera of these films never stands still
LENGTH_TOLERANCE = 0.05  # seconds between the end of the sound and the end of the picture
QUIET = -45  # dB of full scale; sound that stays under it counts as silence
LONGEST_PAUSE = 0.3  # seconds; a pause from this length on gets a note


def read_facts(path):
    """What the file says about itself, from ffprobe."""
    entries = (
        "stream=codec_type,codec_name,width,height,pix_fmt,color_space,avg_frame_rate,nb_frames,duration"
    )
    process = sound.run_ffmpeg("ffprobe", "-v", "error", "-show_entries", entries, "-of", "json", path)
    streams = json.loads(process.stdout or "{}").get("streams", [])
    facts = {stream["codec_type"]: stream for stream in reversed(streams)}
    if process.returncode or "video" not in facts:
        reason = process.stderr.decode("utf-8", "replace").strip()
        sys.exit(f"FAULT: {path} cannot be opened as a video (cut off or damaged?)\n{reason}")
    return facts


def read_frames(path):
    """Decodes the picture; returns all frames, small and grey, and what the decoder complained about."""
    width, height = SMALL
    filters = f"scale={width}:{height}:flags=area,format=gray"
    output = ("-map", "0:v:0", "-fps_mode", "passthrough", "-vf", filters, "-f", "rawvideo", "-")
    process = sound.run_ffmpeg("ffmpeg", "-v", "error", "-i", path, *output)
    whole = len(process.stdout) // (width * height)
    frames = np.frombuffer(process.stdout, np.uint8, whole * width * height).reshape(whole, height, width)
    return frames.astype(np.float32), process.stderr.decode("utf-8", "replace").strip()


def runs(flags):
    """(first, length) of every unbroken run of True."""
    edges = np.flatnonzero(np.diff(np.concatenate(([False], flags, [False])).astype(int)))
    return [(int(first), int(end - first)) for first, end in zip(edges[::2], edges[1::2])]


def find_picture_faults(frames, fps):
    """Black, flashing and frozen frames as a list of (second, text)."""
    if len(frames) < 3:
        return []
    faults = []
    black = frames.mean((1, 2)) < BLACK
    for first, length in runs(black):
        if length <= LONGEST_BLACK * fps:
            faults.append((first / fps, f"{length} black frame(s)"))

    change = np.abs(np.diff(frames, axis=0)).mean((1, 2))  # change[i]: from frame i to frame i + 1
    around = np.abs(frames[2:] - frames[:-2]).mean((1, 2))  # between the two neighbours of frame i + 1
    smaller = np.minimum(change[:-1], change[1:])
    # A cut changes the picture once. A flash changes it and changes it back, so its neighbours look alike.
    for i in np.flatnonzero((smaller > FLASH) & (around < 0.45 * smaller)) + 1:
        if not black[i]:
            faults.append((i / fps, "a single frame that does not belong to its neighbours"))

    for first, length in runs(change < STILL):
        if length >= FROZEN and not black[first]:
            faults.append(((first + 1) / fps, f"the picture stands still for {length} frames"))
    return faults


def find_pauses(path):
    """Where the sound is silent, as a list of (second, seconds)."""
    loudest = np.abs(sound.read_audio(path)).max(axis=1)  # of the two channels
    quiet = runs(loudest < 10 ** (QUIET / 20))
    return [(first / sound.RATE, n / sound.RATE) for first, n in quiet if n >= LONGEST_PAUSE * sound.RATE]


def main(arguments):
    if len(arguments) != 1:
        print(USAGE)
        return 1 if arguments else 0
    path = Path(sound.ROOT / arguments[0])
    if not path.is_file():
        sys.exit(f"There is no file {path}")

    facts = read_facts(path)
    video, audio = facts["video"], facts.get("audio")
    with ThreadPoolExecutor() as pool:  # picture and sound are decoded at the same time
        picture = pool.submit(read_frames, path)
        volume = pool.submit(sound.loudness, path) if audio else None
        silence = pool.submit(find_pauses, path) if audio else None
        frames, complaints = picture.result()
        try:
            levels = volume.result() if volume else None
            pauses = silence.result() if silence else []
        except RuntimeError as error:
            levels, pauses, complaints = None, [], f"{complaints}\n{error}".strip()

    fps = float(Fraction(video["avg_frame_rate"]))
    size = (video["width"], video["height"])
    seconds = float(video["duration"])
    look = f"{video['codec_name']} {video['pix_fmt']} {video.get('color_space', 'no colour space')}"
    print(f"{size[0]}x{size[1]}, {fps:g} fps, {seconds:.2f} s, {len(frames)} frames, {look}")
    if levels:
        length = float(audio["duration"])
        print(
            f"Sound: {audio['codec_name']}, {length:.2f} s, {levels[0]:.1f} LUFS, peak {levels[1]:.1f} dBTP"
        )
    elif not audio:
        print("Sound: none")

    faults = []
    if size != SIZE:
        faults.append((0, f"the size is not {SIZE[0]}x{SIZE[1]}"))
    expected = int(video.get("nb_frames", len(frames)))
    if len(frames) < expected:
        faults.append(
            (len(frames) / fps, f"the picture ends here; {expected - len(frames)} frames are missing")
        )
    if complaints:
        first = complaints.splitlines()
        faults.append(
            (len(frames) / fps, f"the decoder reports {len(first)} error(s), such as: {first[0][:200]}")
        )
    if audio and abs(float(audio["duration"]) - seconds) > LENGTH_TOLERANCE:
        shorter = min(float(audio["duration"]), seconds)
        faults.append(
            (shorter, f"sound and picture differ by {abs(float(audio['duration']) - seconds):.2f} s")
        )
    if levels and levels[0] == -np.inf:
        faults.append((0, "the sound is silent"))
    faults += find_picture_faults(frames, fps)

    for second, length in pauses:
        print(f"NOTE at {second:.2f} s: no sound for {length:.2f} s (under {QUIET} dB)")
    for second, text in sorted(faults):
        print(f"FAULT at {second:.2f} s: {text}")
    if not faults:
        print(
            "OK: no damaged, black, flashing or frozen frames" + ("; sound and picture fit" if audio else "")
        )
    return 1 if faults else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
