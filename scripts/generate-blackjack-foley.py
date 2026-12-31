"""Original procedural Blackjack warning tick. Other effects use licensed Kenney recordings."""
import math
import random
import struct
import wave
from pathlib import Path

RATE = 44100
OUT = Path(__file__).resolve().parents[1] / "client/public/audio"
rng = random.Random(2100)


def blank(duration):
    return [0.0] * round(duration * RATE)


def texture(dst, at, duration, gain, low, high, attack, decay):
    """Band-limited aperiodic friction with a shaped transient envelope."""
    lp = hp = 0.0
    hi_a = 1 - math.exp(-2 * math.pi * high / RATE)
    lo_a = 1 - math.exp(-2 * math.pi * low / RATE)
    for i in range(round(duration * RATE)):
        t = i / RATE
        lp += hi_a * (rng.uniform(-1, 1) - lp)
        hp += lo_a * (lp - hp)
        env = min(1.0, t / attack) * math.exp(-t / decay)
        env *= min(1.0, (duration - t) / 0.008)
        pos = round(at * RATE) + i
        if pos < len(dst):
            dst[pos] += gain * env * (lp - hp)


def clack(dst, at, gain, pitch=1.0, hard=False):
    """A short damped contact: clay/plastic rim or paper landing on felt."""
    length = 0.056 if hard else 0.038
    modes = [(770, .5, .018), (1470, .33, .012), (2710, .20, .007), (4090, .10, .003)] if hard else [(220, .42, .012), (530, .23, .008), (1160, .10, .004)]
    for i in range(round(length * RATE)):
        t = i / RATE
        env = min(1, t / .0008) * min(1, (length - t) / .006)
        v = sum(a * math.sin(2 * math.pi * freq * pitch * t) * math.exp(-t / d) for freq, a, d in modes)
        pos = round(at * RATE) + i
        if pos < len(dst):
            dst[pos] += gain * v * env
    texture(dst, at, length, gain * .55, 900, 9000, .001, .008)


def write(name, samples, peak):
    # Preserve dynamics but avoid clipping, DC, or a click at either boundary.
    mean = sum(samples) / len(samples)
    samples = [v - mean for v in samples]
    fade = round(.006 * RATE)
    samples = [v * min(1, i / fade, (len(samples) - 1 - i) / fade) for i, v in enumerate(samples)]
    scale = peak / max(abs(v) for v in samples)
    with wave.open(str(OUT / (name + ".wav")), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes(b"".join(struct.pack("<h", round(v * scale * 32767)) for v in samples))


# Preserve the original random stream for the retained countdown tick.
# All card/chip/shuffle effects were replaced by licensed recordings.
used = sum(round(d*RATE) for d in (.135,.12,.038)+(.17,)*5+(.038,)*3)
used += 24*(4+round(.052*RATE)+round(.038*RATE))
used += round(.128*RATE)+round(.038*RATE)
used += 3*round(.056*RATE)+round(.15*RATE)+3*round(.056*RATE)
used += sum(round(d*RATE) for d in (.105,.079,.038))
for _ in range(used):
    rng.uniform(-1,1)

# Quiet, brief dry tick, independent of the musical soundtrack.
x = blank(.10)
clack(x, .008, .4, pitch=1.48, hard=True)
write("blackjack-tick", x, .26)
