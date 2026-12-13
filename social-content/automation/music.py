"""Original procedural score. python music.py plan.json out.wav [--stems DIR]"""
import argparse
import json
import re
import wave
from pathlib import Path

import numpy as np
from scipy import signal

SR = 48000
TAU = np.float32(2 * np.pi)
PEAK = 10 ** (-3 / 20)
STEMS = ("drums", "bass", "chords", "lead", "effects", "space")

# Sixteenth-note positions within a bar. Bass entries are (step, octave).
# Last four fields control swing in seconds per second of beat, ducking,
# low-pass corner for the mix, and room decay time.
PATTERNS = {
    "house": ((0, 4, 8, 12), (4, 12), (0, 2, 6, 8, 11, 14),
              ((2, 0), (6, 0), (9, 1), (10, 0), (14, 0)), .018, .78, 17700, 1.15),
    "phonk": ((0, 4, 7, 8, 12, 14), (4, 12), (0, 6, 10),
              ((0, 0), (6, 0), (8, 0), (12, 0), (14, 1)), .012, .40, 7650, .85),
    "trap": ((0, 4, 7, 12, 14), (8,), (0, 7, 12),
             ((0, 0), (4, 0), (7, 1), (8, 0), (12, 0), (14, 1)), .025, .49, 14600, 1.65),
    "dnb": ((0, 6, 10), (4, 12), (0, 7),
            ((0, 0), (5, 0), (6, 0), (10, 0), (14, 1)), .012, .51, 19600, 1.8),
    "cinematic": ((0, 6, 8, 12), (4, 12), (0, 8),
                  ((0, 0), (6, 0), (8, 0), (12, 0)), 0, .26, 5900, 2.45),
    "funk": ((0, 3, 6, 8, 11, 14), (4, 12), (1, 3, 6, 9, 11, 14),
             ((0, 0), (3, 1), (5, 0), (6, 1), (8, 0), (11, 0), (14, 1)), .044, .38, 13300, .68),
    "synthwave": ((0, 4, 8, 12), (4, 12), (0, 8),
                  tuple((i, (i // 2) % 2) for i in range(0, 16, 2)), 0, .55, 10200, 1.85),
    "lofi": ((0, 8, 11), (4, 12), (0, 7, 12),
             ((0, 0), (7, 0), (8, 0), (11, 0)), .069, .30, 3850, 1.28),
}


def write_wav(path, x):
    """Pack signed PCM explicitly since scipy.io.wavfile has no int24 dtype."""
    if not np.isfinite(x).all():
        raise ValueError(f"Non-finite samples in {path}")
    pcm = np.rint(x * 8388607).astype("<i4", order="C")
    if np.max(np.abs(pcm)) > 8388607:
        raise ValueError(f"PCM overflow in {path}")
    with wave.open(str(path), "wb") as w:
        w.setparams((2, 3, SR, 0, "NONE", ""))
        w.writeframes(pcm.view("u1").reshape(-1, 4)[:, :3].tobytes())


def timebase(seconds):
    return np.arange(round(seconds * SR), dtype=np.float32) / SR


def filt(x, hz, mode="low", order=2):
    b, a = signal.butter(order, hz, mode, fs=SR)
    # Keep recursive state in double precision. A negligible bias prevents
    # long rests on a stem from sending filter histories into subnormals.
    return signal.lfilter(b, a, x + np.float32(1e-18), axis=0).astype("f")


def unit(x):
    return x / max(1e-8, float(np.max(np.abs(x))))


def gate(t, attack=.0006, release=.008):
    return np.minimum(t / attack, 1) * np.minimum((t[-1] - t) / release, 1)


def sweep(t, start, end, rate):
    return np.sin(TAU * (end * t + (start - end) * (-np.expm1(-rate*t)) / rate))


def kit_for(style, rng):
    """Render the drum rack once, including pitched shells and noisy snares."""
    def noise(t, low, high):
        x = filt(rng.standard_normal(len(t), dtype="f"), [low, high], "band")
        return x / x.std()

    soft = style == "lofi"
    big = style == "cinematic"
    t = timebase(.61)
    f = dict(dnb=64, funk=70, trap=54, cinematic=48, lofi=61).get(style, 53)
    body = sweep(t, 186, f, 62) * np.exp(-t * (17 if style in ("dnb", "funk") else 12))
    punch = sweep(t, 400, 98, 105) * np.exp(-42*t)
    click = noise(t, 2200, 7800) * np.exp(-260*t)
    kick = unit(np.tanh(1.7*body + .74*punch + (.13 if soft else .48)*click) * gate(t, .00018))

    t = timebase(.58)
    shell = sweep(t, 335, 194 if not big else 123, 80) * np.exp(-23*t)
    wire = noise(t, 1300, 11000) * np.exp(-21*t)
    clap = np.zeros_like(t)
    for delay in (0, .009, .017, .029):
        clap += np.exp(-np.maximum(t-delay, 0)*95) * (t >= delay)
    clap *= noise(t, 780, 3600)
    if style == "synthwave":
        wire += .42 * noise(t, 660, 8400) * np.clip((.245-t)*42, 0, 1)
    snare = unit(np.tanh(1.45*shell + .89*wire + .4*clap) * gate(t))
    clap = unit(np.tanh(.94*clap + .37*wire) * gate(t))
    # Metallic partials plus turbulent air, with separate choke lengths.
    metal = sum(np.sign(np.sin(TAU*f*t)) for f in (419, 611, 863, 1192, 1640))
    hat = .72*noise(t, 6500, 17500) + .62*filt(metal, 7200, "high")
    closed = unit(hat * np.exp(-65*t)*gate(t, .0003))[:6000]
    opened = unit(hat * np.exp(-12*t)*gate(t, .0008))
    shaker = unit(noise(t, 3600, 12000) * t * np.exp(-92*t))[:7200]
    toms = []
    for f in (82, 116, 154):
        skin = sum(sweep(t, f*r*1.45, f*r, 31) * a * np.exp(-t*d)
                   for r, a, d in ((1, 1, 8), (1.51, .62, 12), (2.31, .45, 17), (4.11, .26, 26)))
        toms.append(unit(np.tanh(skin + .4*noise(t, 240, 1500)*np.exp(-45*t))*gate(t)))
    t = timebase(1.44)
    crash = unit((noise(t, 4400, 16400) + .3*noise(t, 1800, 6600)) *
                 np.exp(-3.9*t) * gate(t, .002, .12))
    return dict(kick=kick, snare=snare, clap=clap, hat=closed, open=opened,
                shaker=shaker, crash=crash, low=toms[0], mid=toms[1], high=toms[2])


def scale_for(key):
    m = re.fullmatch(r"([a-gA-G])([#b]?)(m|min|maj|major|minor)?", key.strip())
    if not m:
        raise ValueError("Expected a key such as Am, C, F#m or Bb")
    note, acc, mode = m.groups()
    root = "C D EF G A B".index(note.upper()) + {"#": 1, "b": -1, "": 0}[acc]
    scale = (0, 2, 3, 5, 7, 8, 10) if mode in ("m", "min", "minor") else (0, 2, 4, 5, 7, 9, 11)

    def pitch(degree):
        return 60 + root % 12 + scale[degree % 7] + 12*(degree // 7)
    return pitch


def hz(midi):
    return 440 * 2 ** ((midi-69)/12)


class Synth:
    """Cached articulations. A note can have a separate portamento source."""
    def __init__(self, style, beat):
        self.style, self.beat = style, beat
        self.cache = {}

    def note(self, voice, midi, beats, previous=None):
        key = voice, midi, beats, previous
        if key not in self.cache:
            self.cache[key] = self.play(voice, hz(midi), self.beat*beats, previous)
        return self.cache[key]

    def play(self, voice, f, length, previous):
        t = timebase(length)
        p = TAU*f*t
        if voice == "bass":
            glide = hz(previous)-f if previous is not None else .29*f
            rate = 21 if previous is not None else 110
            p += TAU * glide * (-np.expm1(-t*rate)) / rate
            sub = np.sin(p)
            if self.style in ("phonk", "trap"):
                grit = np.tanh((3.7*sub + 1.3*np.sin(2*p+.6)) * (1+.5*np.exp(-11*t)))
                x = .70*sub + (1.14 if self.style == "phonk" else .72)*grit
                x += .23*np.sin(3*p) + .11*np.sin(5*p)
                x *= np.exp(-1.35*t)
            elif self.style == "funk":
                x = sub + .69*np.sin(2*p) + .5*np.sin(3*p + 2.8*np.exp(-35*t)*np.sin(5.1*p))
                x += .6*np.sin(8*p+4*np.sin(12.1*p))*np.exp(-72*t)
                x *= np.exp(-6*t)
            elif self.style == "lofi":
                x = (sub + .48*np.sin(2*p) + .14*np.sin(3*p)) * np.exp(-3*t)
            else:
                # Detuned mid bass rides a stable mono fundamental.
                buzz = np.sin(2*p) + .56*np.sin(3*p) + .34*np.sin(4*p) + .23*np.sin(5.004*p)
                x = sub + np.tanh(buzz + .55*np.sin(2*p+TAU*1.8*t)) * (.32+.4*np.exp(-13*t))
                if self.style == "house":
                    x *= np.exp(-4.2*t)
            return unit(np.tanh(.97*x)*gate(t, .002, .026))

        if voice == "bell":
            # Two inharmonic pulse oscillators, each with a different damper.
            x = np.tanh(2.8*np.sin(p)) + .77*np.tanh(2.2*np.sin(p*1.484))*np.exp(-5*t)
            x = filt(x, [410, 5400], "band")
            return unit(x * gate(t) * np.exp(-8*t))
        if voice in ("keys", "clav", "chime"):
            bite = {"keys": 1.1, "clav": 3.8, "chime": 2.2}[voice]
            phase = p + .024*np.sin(TAU*4.3*t)
            x = np.sin(phase + bite*np.exp(-8*t)*np.sin(p*(3.01 if voice == "clav" else 2.002)))
            x += .38*np.sin(2.005*p+.22)*np.exp(-4*t) + .18*np.sin(4.015*p)*np.exp(-10*t)
            if voice == "clav":
                x = filt(np.tanh(2*x), [370, 4800], "band")
            return unit(x * gate(t, .002, .032) * np.exp(-(12 if voice == "clav" else 3.1)*t))

        # Additive saw stacks. The upper partials open or close independently.
        attack, decay, cut, detune = {
            "pluck": (.002, 6, 16, .006), "brass": (.025, 2.9, 6, .004),
            "strings": (.015, 5, 9, .003), "braam": (.035, 1.1, 2, .009),
            "pad": (.054, .75, 2, .006), "lead": (.006, 2, 5, .005),
            "arp": (.002, 8, 11, .003),
        }[voice]
        if voice in ("braam", "brass"):
            p += TAU*f*.0022*np.expm1(-48*t)
        if voice == "lead":
            p += .14*np.sin(TAU*5.7*t)*np.minimum(4*t, 1)
        x = np.zeros_like(t)
        for k in range(1, min(18, int(17600/f))+1):
            phase = p*k
            part = np.sin(phase) + .58*np.sin(phase*(1+detune)+.59*k)
            part += .5*np.sin(phase*(1-detune)-.29*k)
            if k > 2:
                part *= .17 + .83*np.exp(-cut*(k/5)*t)
            x += part / (k ** (.79 if voice in ("brass", "strings", "braam") else 1.1))
        return unit(np.tanh(.54*x) * gate(t, attack, min(.06, length*.24)) * np.exp(-decay*t))


def arrange(plan):
    style = plan["style"]
    kicks, snares, chords, bass, swing, depth, cutoff, decay = PATTERNS[style]
    duration = float(plan["duration"])
    beat = 60 / float(plan["bpm"])
    n = round(duration * SR)
    if n < 2 or beat <= 0:
        raise ValueError("Duration and tempo must be positive")
    rng = np.random.default_rng(plan.get("seed", 0))
    pitch = scale_for(plan.get("key", "Am"))
    synth = Synth(style, beat)
    kit = kit_for(style, rng)
    buses = {k: np.zeros((n, 2), "f") for k in STEMS}
    duck = np.ones(n, "f")
    room_for_voice = np.zeros(n, "f")
    levels = {"hook": 1., "reveal": 1.07, "demo": .73, "wow": 1.23, "cta": .95}
    # Quantize rounded timestamps (e.g. 1.9 s at 126 bpm) to the beat clock.
    sections = {0: "hook"}
    for s in plan.get("sections", []):
        sections[round(s["t"]/beat)] = s["name"]
    end = int(np.ceil(duration/beat))
    sections = {b: sections[b] for b in sorted(sections) if 0 <= b < end}
    stops = {b-1 for b, name in sections.items() if name == "wow" and b > 0}
    changes = set(sections) - {0}

    def put(bus, seconds, x, vol, pan=0):
        i = round(seconds*SR)
        j = min(n, i+len(x))
        if j <= max(i, 0):
            return
        out = buses[bus][max(i, 0):j]
        x = x[max(0, -i):j-i]
        out[:, 0] += x * (vol*np.sqrt(1-pan))
        out[:, 1] += x * (vol*np.sqrt(1+pan))

    def drum(which, seconds, vol, pan=0):
        put("drums", seconds, kit[which], vol, pan)
        if which == "kick":
            i = round(seconds*SR)
            d = duck[i:i+round(.96*beat*SR)]
            u = np.arange(len(d), dtype="f") / (beat*SR)
            np.minimum(d, 1-depth*np.exp(-4.6*u)*np.minimum(180*u, 1), out=d)

    # Progressions use scale degrees. A short motif is answered in bar two
    # and turns around in bar four. The seed changes both shape and voicing.
    progression = {
        "house": (0, 5, 2, 6), "trap": (0, 0, 5, 4), "phonk": (0, 0, 6, 5),
        "dnb": (0, 2, 5, 3), "cinematic": (0, 5, 3, 4), "synthwave": (0, 5, 6, 4),
        "funk": (0, 3, 0, 4), "lofi": (0, 3, 5, 4)
    }[style]
    motif = rng.choice([0, 1, 2, 4, 5, 7], size=8, p=[.2, .08, .22, .27, .08, .15])
    motif[0], motif[4] = 4, 2
    leads = {
        "house": ("lead", (0, 3, 6, 9, 10, 14)), "trap": ("brass", (0, 6, 10, 13)),
        "dnb": ("chime", (0, 3, 6, 8, 11, 14)), "funk": ("clav", (0, 2, 5, 8, 11, 14)),
        "cinematic": ("strings", tuple(range(0, 16, 2))), "synthwave": ("arp", tuple(range(0, 16, 2))),
        "phonk": ("bell", (0, 3, 4, 6, 9, 10, 12, 14)), "lofi": ("keys", (0, 3, 7, 10, 14))
    }
    lead, lead_steps = leads[style]
    chord = dict(house="pluck", phonk="pad", trap="brass", dnb="pad",
                 cinematic="braam", funk="clav", synthwave="pad", lofi="keys")[style]
    hats = dict(house=.26, phonk=.20, trap=.30, dnb=.41, cinematic=.09,
                funk=.25, synthwave=.20, lofi=.155)[style]
    bass_pattern = dict(bass)
    section = "hook"
    previous = None
    for step in range(end*4):
        bar, k = divmod(step, 16)
        b, q = divmod(step, 4)
        now = step*beat/4
        if q == 0 and b in sections:
            section = sections[b]
        wow, demo, cta = section == "wow", section == "demo", section == "cta"
        if demo:
            room_for_voice[round(now*SR):round((now+beat/4)*SR)] = 1
        if b in stops:
            continue
        g = levels[section]
        down = q == 0 and b in sections
        fill = b+1 in changes or (k >= 12 and bar%4 == 3) or b+1 in stops
        pos = now + (swing*beat if k%2 else 0)
        velocity = float(rng.uniform(.91, 1.05))
        root = 0 if cta else progression[bar%4]
        if k in kicks or down or (bar%2 and k == 15 and not fill and style in ("trap", "dnb", "funk")):
            drum("kick", now, .83*g*(1 if not q else .84))
            if style == "cinematic":
                drum("low", now+.009, .65*g, -.24)
        if k in snares:
            late = .016 if style == "lofi" else .002
            drum("snare", now+late, g*(.54 if style in ("house", "funk", "lofi") else .83))
            drum("clap", now+late+.007, g*(.53 if style in ("house", "funk", "trap") else .22), .18)
            if style == "cinematic":
                drum("mid", now, .63*g, .45)
        if style == "dnb" and k in (3, 7, 9, 13, 15):
            drum("snare", pos+.005, .205*g*velocity, -.32)
        if style == "lofi" and q == 0:
            drum("shaker", now, .27*g*velocity, -.26)
        if q%2 == 0 or style in ("dnb", "trap", "funk") or (wow and style != "cinematic"):
            opened = (q == 2 and style in ("house", "synthwave")) or (k == 14 and bar%2)
            drum("open" if opened else "hat", pos, hats*g*velocity*(.55 if q%2 else 1.12 if not q else .88),
                 -.29 if q == 0 else .34)
        if k%2 and (bar%2 or wow) and not demo:
            drum("shaker", pos, hats*g*.52, -.53)
        if style == "trap" and k in (7, 14, 15):
            for j in (1, 2):
                drum("hat", now+beat*j/12, g*(.13+.045*j), .38*(-1)**j)
        if fill and q in (1, 2, 3):
            drum(("high", "mid", "low")[q-1] if style != "trap" else "snare",
                 now, g*(.23+.085*q), (q-2)*.55)
            if q == 3 and bar%2:
                drum("snare", now+beat/8, .21*g)
        if down and not (demo or cta):
            drum("crash", now, .41*g, -.38)
            drum("open", now+.007, .26*g, .54)

        if k in bass_pattern or down:
            m = pitch(root)
            while m > 42:
                m -= 12
            m += 12*bass_pattern.get(k, 0)
            if style == "funk" and k == 11:
                m -= 5
            gap = min([i-k for i in bass_pattern if i > k]+[16-k])
            length = min(gap/4, .44 if style in ("house", "funk") else 1.65)
            source = previous if style in ("trap", "phonk") and q != 0 else None
            put("bass", pos, synth.note("bass", m, length, source), .55*g)
            previous = m
        if k in chords or down:
            tones = [0, 2, 4, 6] if style in ("funk", "lofi", "dnb") else [0, 2, 4]
            length = dict(pluck=.61, pad=2.18, brass=.74, braam=1.89, clav=.31, keys=1.54)[chord]
            for j, degree in enumerate(tones):
                m = pitch(root+degree)
                while m > (58 if chord == "braam" else 71):
                    m -= 12
                v = .19 if chord in ("pad", "keys") else .246
                put("chords", pos+.003*j, synth.note(chord, m, length),
                    v*g*velocity*(.78 if demo else 1), (-.61, .52, .12, -.3)[j])
        if k in lead_steps and (not demo or (bar%2 and k in (6, 10, 14))):
            idx = lead_steps.index(k)
            degree = int(motif[idx])
            if lead in ("arp", "strings"):
                degree = (0, 4, 2, 7, 4, 2, 4, 7 if bar%2 else 2)[idx]
            elif bar%2 and k >= 8:
                degree = (4, 2, 1, 0)[idx%4]
            if bar%4 == 3 and k >= 12:
                degree = 2 if k == 12 else 0
            if cta:
                degree = 0 if k >= 8 else 4
            m = pitch(root+degree)
            while m > 83:
                m -= 12
            if m < 68:
                m += 12
            length = .45 if lead in ("arp", "strings", "bell", "clav") else .71
            put("lead", pos, synth.note(lead, m, length), .39*g*(.44 if demo else 1), .09)
            if wow:
                put("lead", pos+.012, synth.note("chime" if lead != "chime" else "lead", m+12, .68),
                    .18*g, -.37)
        if wow and q == 0:
            m = pitch(root+4)
            put("chords", now, synth.note("pad", m, 1.45), .20, .58)
            drum("mid" if style == "cinematic" else "shaker", now, .23, .42)

    # Clear previous instrument tails for a one-beat break before the lift.
    for b in stops:
        i, j = round(b*beat*SR), round((b+1)*beat*SR)
        for bus in ("drums", "bass", "chords", "lead"):
            a = buses[bus][i:j]
            a *= np.clip(1-np.arange(len(a), dtype="f")[:, None]/960, 0, 1)
    for b in sorted(changes):
        loud = sections[b] in ("wow", "reveal")
        t = timebase(beat)
        u = t/beat
        air = rng.standard_normal(len(t), dtype="f")
        build = sum(filt(air, freq, "low") * u**power for freq, power in
                    [(800, 1), (3100, 3), (11600, 7)])
        build = unit(build)*gate(t, .02, .036)
        put("effects", (b-1)*beat, build, .49 if loud else .18, -.35)
        if loud:
            rise = np.sin(TAU*hz(pitch(0)-12)*beat*(u + u**3)) * u**2 * gate(t, .03, .043)
            put("effects", (b-1)*beat, rise, .135, .37)
    for hit in plan.get("hits", []):
        t = timebase(1.37)
        drop = sweep(t, 103, 30, 5.2)*np.exp(-3.6*t)*gate(t, .001, .14)
        put("effects", hit, drop, .69)
        put("effects", hit, kit["low"], .52, -.13)
        put("effects", hit, kit["crash"], .55, .4)
        put("effects", hit+.012, kit["clap"], .37, -.45)

    # Smooth the speech-band cut so changes do not click.
    mask = filt(room_for_voice, 19)[:, None].clip(0, 1)
    for name in ("chords", "lead", "bass"):
        buses[name] *= duck[:, None]
    for name in ("chords", "lead", "drums"):
        x = buses[name]
        x -= (.64 if name != "drums" else .37)*mask*filt(x, [1000, 4000], "band", 1)
    return mix(buses, rng, beat, cutoff, decay, duck)


def mix(buses, rng, beat, cutoff, decay, duck):
    drums, bass, chords, lead, effects, space = buses.values()
    n = len(space)
    # Parallel drum crush and a high-passed, alternating dotted-eighth delay.
    drums[:] = .82*drums + .21*np.tanh(3.2*drums)
    # Soften the sub shelf while keeping upper bass harmonics on small speakers.
    for x in (drums, bass, effects):
        x -= .34*filt(x, 118, "low", 1)
    # Widen just the pitched instruments. Keep their mono fold-down intact.
    for x in (chords, lead):
        side = .21*(x[:, 0]-x[:, 1])
        side[673:] += .18*x[:-673, 0]
        side[929:] -= .16*x[:-929, 1]
        x[:, 0] += side
        x[:, 1] -= side
    send = filt(.33*lead+.11*chords, [410, 6500], "band")
    for tap in range(1, 5):
        lag = round(.75*beat*SR*tap)
        if lag < n:
            c = tap%2
            space[lag:, c] += send[:-lag, 1-c]*(.56**(tap-1))
    # Independent diffuse impulse responses, with pre-delay and early reflections.
    send = filt(.29*chords+.32*lead+.095*drums+.31*effects+.31*space, [280, 7700], "band")
    t = timebase(decay)
    for c in range(2):
        ir = rng.standard_normal(len(t), dtype="f") * np.exp(-6.9*t/decay) * np.clip((t-.019)*50, 0, 1)
        ir /= np.sqrt(np.sum(ir*ir))
        for ms in (23, 41, 63, 85):
            ir[round((ms+c*4)*SR/1000)] += .29
        space[:, c] += signal.oaconvolve(send[:, c], ir)[:n]
    space *= (.5+.5*duck[:, None])
    # A linked stereo soft clipper, with its gain also applied to each stem.
    total = np.zeros_like(space)
    stem_peak = np.zeros(n, "f")
    for x in buses.values():
        x[:] = filt(filt(x, 24, "high"), cutoff, "low", 4)
        total += x
        np.maximum(stem_peak, np.maximum(abs(x[:, 0]), abs(x[:, 1])), out=stem_peak)
    drive = 1.1*np.maximum(np.maximum(abs(total[:, 0]), abs(total[:, 1])), stem_peak*.8)
    gain = np.tanh(drive)/np.maximum(drive, 1e-8)
    tail = min(round(.35*SR), n)
    gain[-tail:] *= np.cos(np.linspace(0, np.pi/2, tail))**2
    # Remove residual offset after dynamics without lifting the tail off zero.
    weight = np.ones((n, 1), "f")
    weight[-tail:, 0] = np.cos(np.linspace(0, np.pi/2, tail))**2
    weight[:min(n, 240), 0] *= np.linspace(0, 1, min(n, 240))
    total.fill(0)
    for x in buses.values():
        x *= gain[:, None]
        x -= weight * (x.sum(axis=0, dtype="d") / weight.sum()).astype("f")
        total += x
    level = PEAK / float(np.max(np.abs(total)))
    for x in buses.values():
        x *= level
    return total*level, buses


def render(plan, output, stems=None):
    audio, buses = arrange(plan)
    write_wav(output, audio)
    if stems is not None:
        folder = Path(stems)
        folder.mkdir(parents=True, exist_ok=True)
        for name, x in buses.items():
            write_wav(folder / (name+".wav"), x)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("plan", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--stems", type=Path)
    args = parser.parse_args()
    render(json.loads(args.plan.read_text(encoding="utf-8-sig")), args.output, args.stems)
