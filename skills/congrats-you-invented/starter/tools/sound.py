"""Synthesised sound effects and the mix of voice, music and effects. A film's own sounds.py imports it."""

import json
import re
import shutil
import subprocess
import sys
from collections import namedtuple
from math import gcd
from pathlib import Path

try:
    import numpy as np
    from scipy.ndimage import uniform_filter1d
    from scipy.signal import butter, fftconvolve, lfilter, resample_poly, sosfilt, sosfiltfilt
except ImportError as error:
    sys.exit(f"The Python package {error.name} is missing. Run: pip install -r requirements.txt")

USAGE = """Sound effects and mix, used as a library. Write sounds.py next to film.html, for example:

  from tools.sound import *

  timing = load_timing("timing.en.json")
  mix = Mix(timing.duration)
  mix.voice("voice.wav")                          # optional
  mix.music("music.mp3", db=-13, start=0)         # optional; db against the voice, start = second of the song
  mix.place(timing.cue("tankIn"), splash(seed=1), db=-14, pan=0.2)
  for i in range(6):
      mix.place(1.0 + i * 0.1, clack(400 + 40 * i, seed=i), db=-22)
  mix.save("out/sound.wav")                       # -14 LUFS; also out/stems/ for check_voice.py

and run it with Python. Paths are relative to the starter folder.

Effects (seconds, Hz): bubble(freq, duration, rise)  splash(duration, amount)  flow(duration, density, band)
  clack(freq, duration)  thud(freq, duration)  claw_snap(duration)  bell(freq, duration)  pop(freq, duration)
  metal_hit(duration)  electric_on(duration)  hum(duration, freq)  confetti_burst(duration)  boom(duration)
The same seed= always gives the same sound; give repeated sounds different seeds.
An effect of your own is any numpy array of RATE samples per second; band_pass(x, low, high) filters noise for it.
Levels: -10 dB the biggest hit of the film, -15 to -20 an action on screen, -22 to -30 small ones."""

__all__ = [
    *("Mix load_timing bubble splash flow clack thud claw_snap bell pop metal_hit".split()),
    *("electric_on hum confetti_burst boom".split()),
    *("RATE band_pass".split()),  # to write effects of your own
]

ROOT = Path(__file__).resolve().parent.parent
STEMS = ROOT / "out" / "stems"
RATE = 48000  # samples per second, everywhere

# Words are understood by this band, so only this band of music and effects makes room for the voice.
SPEECH_BAND = (500, 4000)  # Hz
MUSIC_MARGIN = 15  # dB by which the voice should stand above the music in the speech band
EFFECTS_MARGIN = 14  # the same for the effects
MUSIC_MAX_CUT = 8  # dB; more than this is heard as pumping
EFFECTS_MAX_CUT = 9
PAUSE_LIFT = 4.5  # dB more music where nobody speaks for longer than half a second
VOICE_LEVEL = -16.5  # dB; stands in for the level of the voice when a film has music but no voice
PEAK_LIMIT = 0.86  # of full scale, -1.3 dB: room for the peaks that AAC adds
MAX_LIMITING = 10  # dB the limiter may take off; beyond that single hits sound crushed

# Paths and words can hold any letter, but a redirected Windows console cannot print them all by default.
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8")


# ── Building blocks of the effects ──────────────────────────────────────────────────────────────────────────


def band_pass(x, low, high, order=2):
    """Keeps the frequencies from low to high (Hz)."""
    return sosfilt(butter(order, [low, high], "band", fs=RATE, output="sos"), x)


def _time(duration):
    return np.arange(int(duration * RATE)) / RATE


def _noise(rng, duration):
    return rng.standard_normal(int(duration * RATE))


def _decay(duration, tau, attack=0.002):
    """Rises within `attack` seconds, then falls to 1/e every `tau` seconds."""
    t = _time(duration)
    return np.exp(-t / tau) * np.minimum(1, t / attack)


def _normalise(x):
    """Peak 1, so that the db of Mix.place is the peak level of the sound."""
    return x / (np.abs(x).max() + 1e-9)


def _fade_ends(x, seconds):
    n = min(int(seconds * RATE), len(x) // 2)
    envelope = np.ones(len(x))
    if n:
        envelope[:n] = np.linspace(0, 1, n)
        envelope[-n:] = np.linspace(1, 0, n)
    return x * envelope


# ── Effects ─────────────────────────────────────────────────────────────────────────────────────────────────
# Each returns mono samples with a peak of about 1. `seed` is a number, or a numpy Generator to draw from.


def bubble(freq=700, duration=0.07, rise=0.9):
    """One air bubble. freq in Hz; the pitch climbs by the share `rise` (negative: it sinks)."""
    t = _time(duration)
    phase = 2 * np.pi * np.cumsum(freq * (1 + rise * (t / duration) ** 2)) / RATE
    return np.sin(phase) * _decay(duration, duration * 0.33, 0.003)


def splash(duration=0.7, amount=1.0, seed=0):
    """Something falls into water. `amount` sets how many drops follow the hit."""
    rng = np.random.default_rng(seed)
    x = _normalise(band_pass(_noise(rng, duration), 350, 5200)) * _decay(duration, 0.13, 0.006)
    x += 0.5 * _normalise(band_pass(_noise(rng, duration), 120, 500)) * _decay(duration, 0.09, 0.004)
    for _ in range(int(16 * amount)):
        drop = bubble(rng.uniform(420, 1300), rng.uniform(0.03, 0.08))
        i = int(rng.uniform(0.03, duration - 0.1) * RATE)
        x[i : i + len(drop)] += 0.34 * rng.uniform(0.3, 1) * drop
    return _normalise(x)


def flow(duration, density=1.0, band=(500, 1500), seed=0):
    """Running water or an air stone: 46 bubbles a second times `density`, pitched inside band (Hz)."""
    rng = np.random.default_rng(seed)
    ripple = 0.8 + 0.2 * np.sin(2 * np.pi * 3.1 * _time(duration))
    x = 0.20 * _normalise(band_pass(_noise(rng, duration), 300, 3800)) * ripple
    for _ in range(int(46 * density * duration)):
        drop = bubble(rng.uniform(*band), rng.uniform(0.025, 0.07), rng.uniform(0.3, 1.1))
        i = int(rng.uniform(0, max(0.01, duration - 0.08)) * RATE)
        drop = drop[: max(0, len(x) - i)]
        x[i : i + len(drop)] += 0.3 * rng.uniform(0.2, 1) ** 1.5 * drop
    return _normalise(_fade_ends(x, 0.12))


def clack(freq=620, duration=0.09, seed=0):
    """Plastic boxes or pebbles touch."""
    rng = np.random.default_rng(seed)
    t = _time(duration)
    x = np.sin(2 * np.pi * freq * t) * np.exp(-t / 0.016)
    x += 0.5 * np.sin(2 * np.pi * freq * 2.37 * t) * np.exp(-t / 0.009)
    x += 0.35 * band_pass(_noise(rng, duration), 900, 6000) * np.exp(-t / 0.004)
    return _normalise(x)


def thud(freq=130, duration=0.22, seed=0):
    """Something heavy is set down."""
    rng = np.random.default_rng(seed)
    t = _time(duration)
    x = np.sin(2 * np.pi * freq * np.exp(-t * 3) * t) * np.exp(-t / 0.055)
    x += 0.22 * band_pass(_noise(rng, duration), 200, 1800) * np.exp(-t / 0.014)
    return _normalise(x)


def claw_snap(duration=0.06, seed=0):
    """A crab claw clicks shut."""
    rng = np.random.default_rng(seed)
    t = _time(duration)
    freq = rng.uniform(1500, 1900)
    x = np.sin(2 * np.pi * freq * t) * np.exp(-t / 0.007)
    x += 0.6 * np.sin(2 * np.pi * freq * 1.62 * t) * np.exp(-t / 0.005)
    x += 0.7 * band_pass(_noise(rng, duration), 1500, 8000) * np.exp(-t / 0.003)
    return _normalise(x)


def bell(freq=1318.5, duration=1.3):
    """A clear "ting"."""
    t = _time(duration)
    partials = ((1, 1, 0.42), (2.0, 0.45, 0.28), (2.76, 0.3, 0.16), (5.4, 0.12, 0.06))  # ratio, level, decay
    x = sum(a * np.sin(2 * np.pi * freq * k * t) * np.exp(-t / tau) for k, a, tau in partials)
    return _normalise(x * np.minimum(1, t / 0.002))


def pop(freq=330, duration=0.13, seed=0):
    """A title or a picture pops up."""
    rng = np.random.default_rng(seed)
    t = _time(duration)
    phase = 2 * np.pi * np.cumsum(freq * (1 + 1.1 * np.minimum(1, t / 0.05))) / RATE
    x = np.sin(phase) * _decay(duration, 0.035, 0.003)
    x += 0.12 * band_pass(_noise(rng, duration), 800, 4000) * np.exp(-t / 0.006)
    return _normalise(x)


def metal_hit(duration=0.5, seed=0):
    """A metal frame is set down."""
    rng = np.random.default_rng(seed)
    t = _time(duration)
    partials = ((410, 1, 0.12, 0), (1030, 0.6, 0.09, 1), (1710, 0.4, 0.06, 2), (2630, 0.25, 0.04, 0.5))
    x = sum(a * np.sin(2 * np.pi * f * t + phase) * np.exp(-t / tau) for f, a, tau, phase in partials)
    x += 0.3 * band_pass(_noise(rng, duration), 300, 3000) * np.exp(-t / 0.01)
    return _normalise(x)


def electric_on(duration=0.4, seed=0):
    """A lamp or tube light flickers on."""
    rng = np.random.default_rng(seed)
    t = _time(duration)
    mains = np.sign(np.sin(2 * np.pi * 100 * t))
    x = band_pass(mains * (0.5 + 0.5 * (rng.random(len(t)) > 0.35)), 300, 5000)
    return _normalise(x * np.exp(-t / 0.13) * np.minimum(1, t / 0.004))


def hum(duration, freq=98, seed=0):
    """A pump or motor runs quietly."""
    rng = np.random.default_rng(seed)
    t = _time(duration)
    x = sum(np.sin(2 * np.pi * freq * k * t + k) / k for k in (1, 2, 3, 4))
    x = x * (0.9 + 0.1 * np.sin(2 * np.pi * 7 * t)) + 0.25 * _normalise(
        band_pass(_noise(rng, duration), 200, 1200)
    )
    return _normalise(_fade_ends(x, 0.18))


def confetti_burst(duration=0.9, seed=0):
    """A confetti cannon: a bang, then paper rustles."""
    rng = np.random.default_rng(seed)
    t = _time(duration)
    x = band_pass(_noise(rng, duration), 250, 7000) * np.exp(-t / 0.035)
    x += 0.8 * np.sin(2 * np.pi * 95 * np.exp(-t * 5) * t) * np.exp(-t / 0.07)
    rustle = 0.10 * band_pass(_noise(rng, duration), 3500, 12000) * np.exp(-t / 0.3)
    x += rustle * (0.5 + 0.5 * (rng.random(len(t)) > 0.5))
    return _normalise(x)


def boom(duration=1.6, seed=0):
    """The big title lands."""
    rng = np.random.default_rng(seed)
    t = _time(duration)
    x = np.sin(2 * np.pi * (52 + 60 * np.exp(-t / 0.03)) * t) * np.exp(-t / 0.38)
    x += 0.20 * band_pass(_noise(rng, duration), 3500, 14000) * np.exp(-t / 0.5) * np.minimum(1, t / 0.004)
    x += 0.2 * band_pass(_noise(rng, duration), 200, 2000) * np.exp(-t / 0.03)
    return _normalise(x)


# ── Timing file ─────────────────────────────────────────────────────────────────────────────────────────────

Line = namedtuple("Line", "start end words")  # seconds; words = [(word, start, end), …]


class Timing:
    """The times of timing.<lang>.json, in seconds."""

    def __init__(self, data):
        self.duration = data["duration"]
        self.has_voice = data["voice"]  # False: the times are estimates
        self.lines = {
            line["id"]: Line(line["start"], line["end"], [tuple(word) for word in line["words"]])
            for line in data["lines"]
        }
        self._cues = data["cues"]

    def cue(self, name):
        """The second at which the word of this cue starts."""
        return _look_up(self._cues, name, "cue")

    def line(self, id):
        """The spoken line with this id: .start, .end and .words."""
        return _look_up(self.lines, id, "line")


def _look_up(table, name, kind):
    if name not in table:
        raise KeyError(f"There is no {kind} {name!r}. Known: {', '.join(table)}")
    return table[name]


def load_timing(path):
    """Reads a timing file made by tools/timing.mjs."""
    path = _existing(path)
    return Timing(json.loads(path.read_text(encoding="utf-8")))


# ── Reading, writing and measuring with ffmpeg ──────────────────────────────────────────────────────────────


def _existing(path):
    path = ROOT / path  # an absolute path stays as it is
    if not path.is_file():
        raise FileNotFoundError(f"There is no file {path}")
    return path


def run_ffmpeg(program, *arguments, data=None):
    """Runs ffmpeg or ffprobe and returns the finished process; stops when the program is not installed."""
    if not shutil.which(program):
        sys.exit(
            f"{program} was not found on the PATH. Install FFmpeg: winget install Gyan.FFmpeg (Windows), "
            "brew install ffmpeg (macOS), sudo apt install ffmpeg (Linux). Then open a new terminal."
        )
    return subprocess.run([program, "-hide_banner", *map(str, arguments)], input=data, capture_output=True)


def _checked(process, path):
    if process.returncode:
        raise RuntimeError(f"ffmpeg failed on {path}:\n{process.stderr.decode('utf-8', 'replace')[-1000:]}")
    return process.stdout


def read_audio(path):
    """Reads the sound of any audio or video file as an array (samples, 1 or 2 channels) at 48 kHz."""
    path = _existing(path)
    entries = ("-select_streams", "a:0", "-show_entries", "stream=sample_rate,channels", "-of", "json")
    streams = json.loads(_checked(run_ffmpeg("ffprobe", "-v", "error", *entries, path), path))["streams"]
    if not streams:
        raise ValueError(f"There is no sound in {path}")
    rate = int(streams[0]["sample_rate"])
    channels = min(2, streams[0]["channels"])
    raw = ("-map", "0:a:0", "-ac", channels, "-f", "f32le", "-")
    samples = _checked(run_ffmpeg("ffmpeg", "-v", "error", "-i", path, *raw), path)
    x = np.frombuffer(samples, np.float32).reshape(-1, channels).astype(float)
    if rate != RATE:
        divisor = gcd(RATE, rate)
        x = resample_poly(x, RATE // divisor, rate // divisor, axis=0)
    return x


def _write_audio(path, x, codec, filters="anull"):
    """Writes samples (mono or stereo) as a WAV file, through ffmpeg filters."""
    path.parent.mkdir(parents=True, exist_ok=True)
    channels = 1 if x.ndim == 1 else x.shape[1]
    source = ("-f", "f32le", "-ar", RATE, "-ac", channels, "-i", "-")
    target = ("-af", filters, "-c:a", codec, path)
    _checked(
        run_ffmpeg("ffmpeg", "-v", "error", "-y", *source, *target, data=x.astype("<f4").tobytes()), path
    )


def loudness(path):
    """Integrated loudness (LUFS) and true peak (dBTP) of a file; -inf when it is silent."""
    process = run_ffmpeg(
        "ffmpeg", "-nostats", "-i", path, "-map", "0:a:0", "-af", "ebur128=peak=true", "-f", "null", "-"
    )
    _checked(process, path)
    summary = process.stderr.decode("utf-8", "replace").rpartition("Integrated loudness")[2]
    integrated, peak = (float(re.search(rf"{name}:\s*(\S+)", summary)[1]) for name in ("I", "Peak"))
    return (integrated if integrated > -70 else -np.inf), peak


# ── Mix ─────────────────────────────────────────────────────────────────────────────────────────────────────


def _rms_db(x):
    return 20 * np.log10(np.sqrt(np.mean(x**2)) + 1e-12)


def _gain(db):
    return 10 ** (db / 20)


def _smooth(x, seconds):
    """Averages with a bell-shaped window, so that a level never jumps."""
    window = np.hanning(int(seconds * RATE))
    return fftconvolve(x, window / window.sum(), "same")


def _running_rms(x, seconds):
    return np.sqrt(np.maximum(uniform_filter1d(x**2, int(seconds * RATE)), 1e-12))


def _dip_consonants(x):
    """Lowers the music by 4.5 dB around 2.6 kHz, where the consonants of a voice are."""
    a = 10 ** (-4.5 / 40)
    w = 2 * np.pi * 2600 / RATE
    alpha = np.sin(w) / (2 * 0.75)
    numerator = np.array([1 + alpha * a, -2 * np.cos(w), 1 - alpha * a])
    denominator = np.array([1 + alpha / a, -2 * np.cos(w), 1 - alpha / a])
    return lfilter(numerator / denominator[0], denominator / denominator[0], x, axis=0)


class Mix:
    """Voice, music and effects of one film. duration in seconds."""

    def __init__(self, duration):
        self.length = int(duration * RATE)
        self._voice = np.zeros(self.length)
        self._music = None
        self._effects = np.zeros((self.length, 2))
        self._count = 0

    def place(self, t, sound, db, pan=0.0):
        """Puts an effect at second t with its peak at db (0 = full scale); pan from -1 left to 1 right."""
        i = int(t * RATE)
        if i >= self.length:
            raise ValueError(f"The effect at {t:.2f} s starts after the end of the film")
        self._count += 1
        if i < 0:
            sound, i = sound[-i:], 0
        sound = sound[: self.length - i] * _gain(db)
        angle = (pan + 1) * np.pi / 4
        self._effects[i : i + len(sound), 0] += sound * np.cos(angle) * 1.2
        self._effects[i : i + len(sound), 1] += sound * np.sin(angle) * 1.2

    def voice(self, path):
        """The recorded voice; it starts at second 0 of the film."""
        x = read_audio(path).mean(axis=1)
        if len(x) > self.length:
            print(f"Note: the voice is {len(x) / RATE:.2f} s long and is cut at the end of the film")
        self._voice[: len(x)] = x[: self.length]

    def music(self, path, db=-13, start=0):
        """Music at db against the level of the voice, beginning at second `start` of the song."""
        x = read_audio(path)[int(start * RATE) :][: self.length]
        if not len(x):
            raise ValueError(f"The music is shorter than start={start} s")
        if len(x) < self.length:
            print(f"Note: the music ends at {len(x) / RATE:.2f} s, before the film does")
        self._music = (x * np.ones((1, 2)), db)

    def save(self, path, loudness=-14):
        """Writes the mix as a 16-bit WAV at the given loudness (LUFS), and the three tracks to out/stems/."""
        path = ROOT / path
        spoken = self._spoken()
        voice, effects = self._voice, self._effects
        voice_level = _rms_db(voice[spoken]) if spoken.any() else VOICE_LEVEL
        music = self._level_music(spoken, voice_level)
        if spoken.any():
            music = self._make_room(music, spoken, MUSIC_MARGIN, MUSIC_MAX_CUT)
            effects = self._make_room(effects, spoken, EFFECTS_MARGIN, EFFECTS_MAX_CUT)
        for name, track in (("voice", voice), ("music", music), ("effects", effects)):
            _write_audio(STEMS / f"{name}.wav", track, "pcm_f32le")
        reached, peak = _master(path, voice[:, None] + music + effects, loudness)
        seconds = self.length / RATE
        print(f"{path}  {seconds:.2f} s, {reached:.1f} LUFS, peak {peak:.1f} dBTP, {self._count} effects")
        for name, track in (("music is", music), ("effects are", effects)):
            if spoken.any() and track.any():
                below = voice_level - _rms_db(track.mean(1)[spoken])
                print(f"While someone speaks, the {name} {below:.1f} dB below the voice")

    def _spoken(self):
        """True for every sample at which the voice is heard."""
        level = np.sqrt(np.maximum(uniform_filter1d(self._voice**2, int(0.02 * RATE)), 0))
        return level > 0.1 * np.percentile(level, 95)

    def _level_music(self, spoken, voice_level):
        """Sets one level for the whole song and raises it only in long pauses and after the last word."""
        music = np.zeros((self.length, 2))
        if self._music is None:
            return music
        song, db = self._music
        song = _dip_consonants(song)
        lift = _smooth(_long_pauses(spoken, 0.5), 0.35)
        level = _gain(voice_level + db - _rms_db(song.mean(1))) * _gain(PAUSE_LIFT * lift)
        song = song * level[: len(song), None]
        fade_in, fade_out = (min(len(song), int(seconds * RATE)) for seconds in (0.08, 1.3))
        song[:fade_in] *= np.linspace(0, 1, fade_in)[:, None]
        song[-fade_out:] *= (np.cos(np.linspace(0, np.pi, fade_out)) * 0.5 + 0.5)[:, None]
        music[: len(song)] = song
        return music

    def _make_room(self, x, spoken, margin, max_cut):
        """
        Lowers the speech band of x, only while a word is spoken and only as far as the voice needs to stand
        margin dB above it, at most max_cut dB. The rest of the sound keeps its level, so nothing pumps.
        """
        band = butter(2, SPEECH_BAND, "band", fs=RATE, output="sos")
        voice_level = _running_rms(sosfiltfilt(band, self._voice), 0.3)
        speaking = np.clip(1.6 * _smooth(spoken.astype(float), 0.24), 0, 1)
        part = sosfiltfilt(band, x, axis=0)
        wanted = voice_level * _gain(-margin) / _running_rms(part.mean(1), 0.16)
        factor = 1 + (np.clip(wanted, _gain(-max_cut), 1.0) - 1) * speaking
        return x + part * (_smooth(factor, 0.1) - 1)[:, None]


def _long_pauses(spoken, seconds):
    """1 inside every stretch longer than `seconds` in which nobody speaks, else 0."""
    edges = np.flatnonzero(np.diff(np.concatenate(([True], spoken, [True])).astype(int)))
    pauses = np.zeros(len(spoken))
    for start, end in zip(edges[::2], edges[1::2]):
        if end - start > seconds * RATE:
            pauses[start:end] = 1
    return pauses


def _master(path, mix, target):
    """
    Brings the mix to the target loudness with one fixed gain and a peak limiter, so that the balance between
    voice and music never changes over time. Returns the loudness and the peak that were reached.
    """
    if not np.abs(mix).max() > 0:
        sys.exit("The mix is silent: add a voice, music or effects before save().")
    _write_audio(path, mix, "pcm_f32le")
    gain = target - loudness(path)[0]
    most = 20 * np.log10(PEAK_LIMIT / np.abs(mix).max()) + MAX_LIMITING
    # The limiter lowers the loudness a little, so measure and correct. It works at four times the sample rate
    # to catch the peaks between two samples as well.
    for _ in range(3):
        limited = gain > most
        gain = min(gain, most)
        limiter = f"alimiter=limit={PEAK_LIMIT}:level=false:attack=4:release=70"
        filters = f"volume={gain:.2f}dB,aresample={4 * RATE},{limiter},aresample={RATE}"
        _write_audio(path, mix, "pcm_s16le", filters)
        reached, peak = loudness(path)
        if limited or abs(reached - target) < 0.15:
            break
        gain += target - reached
    if limited:
        print(
            f"Note: {target} LUFS would crush the short hits of this mix, so it stays at {reached:.1f} LUFS"
        )
    return reached, peak


if __name__ == "__main__":
    print(USAGE)
