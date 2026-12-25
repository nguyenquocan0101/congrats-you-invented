"""The sound of the siphon film: effects only. Usage: python sounds.py [en] [vi] -> out/sound.<lang>.wav

Every sound hangs on the cue of the thing that makes it, with the same small offsets as in scenes/siphon.js.
"""

import sys

from tools.sound import *


def water_bed(mix, timing):
    """Quiet water under the whole film, so that no moment is silent."""
    mix.place(0, flow(timing.duration, density=0.5, band=(350, 900), seed=1), db=-27)


def tank_and_crab(mix, timing):
    crab_in = timing.cue("crabIn")
    mix.place(0.28, thud(105, seed=1), db=-14)
    mix.place(0.31, clack(520, seed=2), db=-22, pan=0.2)
    mix.place(0.34, splash(0.5, amount=0.6, seed=3), db=-23)
    mix.place(crab_in + 0.08, splash(1.0, amount=1.8, seed=4), db=-12)
    for i in range(12):
        mix.place(crab_in + 0.25 + i * 0.07, bubble(500 + 60 * (i % 5), rise=0.6), db=-26 - i * 0.4)
    footsteps(mix, crab_in + 1.0, 7)


def footsteps(mix, start, count):
    """The toes of the crab on glass."""
    for i in range(count):
        mix.place(start + i * 0.11, clack(1500 + 170 * (i % 3), 0.04, seed=20 + i), db=-31, pan=(-1) ** i * 0.15)


def days_and_dirt(mix, timing):
    start, end = timing.cue("daysPass") - 0.1, timing.cue("bottom") + 0.35
    for day in range(5):  # one tick for each number of the day counter
        mix.place(start + day * (end - start) / 5, clack(760 - 40 * day, seed=30 + day), db=-20)
    for i in range(26):  # grains land on the bottom
        t = start + 0.9 + (timing.cue("dirty") + 0.5 - start - 0.9) * i / 26
        mix.place(t, bubble(230 + 37 * (i % 6), 0.05, rise=-0.4), db=-27, pan=((i * 7) % 11 - 5) / 9)
    mix.place(timing.cue("dirty"), thud(80, 0.35, seed=5), db=-17)


def mug(mix, timing):
    for i, dip in enumerate((timing.cue("firstMug") - 0.05, timing.cue("secondMug") + 0.25)):
        mix.place(dip, splash(0.6, amount=0.8, seed=40 + i), db=-16, pan=0.15)
        mix.place(dip + 0.3, bubble(420, 0.12, rise=0.8), db=-24, pan=0.15)
        mix.place(dip + 0.64, flow(0.5, density=2, band=(300, 900), seed=42 + i), db=-19, pan=0.5)
        mix.place(dip + 0.9, splash(0.5, amount=1, seed=44 + i), db=-20, pan=0.5)
    swirl = timing.cue("swirl")
    mix.place(swirl - 0.15, flow(1.4, density=2.4, band=(140, 420), seed=46), db=-17)
    mix.place(swirl, thud(70, 0.4, seed=47), db=-15)


def hose(mix, timing):
    smart = timing.cue("smart")
    for i, freq in enumerate((1318.5, 1661.2, 1975.5)):
        mix.place(smart - 0.05 + i * 0.08, bell(freq, 0.9), db=-20 - i)
    mix.place(timing.cue("hoseIn") - 0.05, pop(260, seed=50), db=-18, pan=0.2)

    fill = timing.cue("fill")
    mix.place(fill - 0.05, flow(0.75, density=2.5, band=(400, 1100), seed=51), db=-18)
    for i in range(9):  # the pitch climbs as the hose gets full
        mix.place(fill + i * 0.07, bubble(330 + 75 * i, 0.07), db=-23)

    mix.place(timing.cue("intakeDown") - 0.2, splash(0.6, amount=0.9, seed=52), db=-17, pan=0.2)
    mix.place(timing.cue("intakeDown") + 0.1, clack(420, seed=53), db=-20, pan=0.2)
    lower = timing.cue("lower")
    mix.place(lower - 0.03, metal_hit(0.4, seed=54), db=-20, pan=0.35)
    mix.place(lower + 0.4, pop(420, seed=55), db=-21, pan=0.4)  # the arrow arrives


def siphon_runs(mix, timing):
    start = timing.cue("flow")
    mix.place(start - 0.1, clack(900, seed=60), db=-15, pan=0.3)  # the tap opens
    mix.place(start - 0.05, metal_hit(0.3, seed=61), db=-23, pan=0.3)
    mix.place(start + 0.2, splash(0.8, amount=1.4, seed=62), db=-15, pan=0.35)
    mix.place(start, flow(timing.duration - start, density=1.6, band=(300, 1000), seed=63), db=-20, pan=0.3)
    for i in range(34):  # grains rattle through the hose
        mix.place(start + 1.0 + i * 0.09, clack(1100 + 130 * (i % 7), 0.03, seed=70 + i), db=-33, pan=0.25)


def party(mix, timing):
    congrats, title = timing.cue("congrats"), timing.cue("title")
    mix.place(congrats - 0.05, confetti_burst(seed=110), db=-13)
    for i in range(int((title - congrats) / 0.42)):
        mix.place(congrats + 0.15 + i * 0.42, claw_snap(seed=120 + i), db=-20, pan=0.35 * (-1) ** i)
    mix.place(title - 0.05, boom(seed=130), db=-10)
    for i, freq in enumerate((1046.5, 1318.5, 1568.0, 2093.0)):
        mix.place(title + i * 0.06, bell(freq, 1.3), db=-19)
    mix.place(title, confetti_burst(seed=131), db=-18, pan=-0.3)


def main():
    for lang in sys.argv[1:] or ["en", "vi"]:
        timing = load_timing(f"timing.{lang}.json")
        mix = Mix(timing.duration)
        for part in (water_bed, tank_and_crab, days_and_dirt, mug, hose, siphon_runs, party):
            part(mix, timing)
        mix.save(f"out/sound.{lang}.wav")


if __name__ == "__main__":
    main()
