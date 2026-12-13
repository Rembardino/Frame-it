"""Synthesize a camera, motion and arcade sound library. python sfx.py OUTDIR"""
import argparse
import wave
from pathlib import Path

import numpy as np
from scipy import signal

SR = 48000
TAU = np.pi * 2
PEAK = 10 ** (-3/20)


def clock(duration):
    return np.arange(round(SR*duration)) / SR


def envelope(t, attack=.001, release=.01):
    a = np.minimum(t/attack, 1)
    b = np.minimum((t[-1]-t)/release, 1)
    return np.sin(np.pi*.5*a)**2 * np.sin(np.pi*.5*b)**2


def phase(freq):
    return np.cumsum(freq) * (TAU/SR)


def band(x, lo, hi):
    return signal.sosfilt(signal.butter(2, [lo, hi], btype="bandpass", fs=SR, output="sos"), x)


class Scene:
    def __init__(self, duration, seed):
        self.t = clock(duration)
        self.audio = np.zeros((len(self.t), 2))
        self.rng = np.random.default_rng(seed)

    def noise(self, t, lo, hi):
        air = band(self.rng.standard_normal(len(t)), lo, hi)
        return air/air.std()

    def add(self, x, at=0, gain=1, pan=0):
        """Constant-power pan. A vector gives a moving source."""
        i = round(SR*at)
        dest = self.audio[i:i+len(x)]
        y = x*gain
        dest[:, 0] += (y*np.sqrt(1-pan))[:len(dest)]
        dest[:, 1] += (y*np.sqrt(1+pan))[:len(dest)]

    def room(self, level=.12, length=.18):
        dry = self.audio.copy()
        t = clock(length)
        for side in range(2):
            ir = self.noise(t, 350, 7200) * np.exp(-6*t/length)*envelope(t, .009)
            ir /= np.linalg.norm(ir)
            ir[round(SR*(.008+.004*side))] += .55
            self.audio[:, side] += level*signal.fftconvolve(dry[:, 1-side], ir)[:len(dry)]
        return self

    def click(self, at, size, gain, pan, decay=.016):
        # A spring releases, a stop engages and a small case rings.
        t = clock(decay*5)
        impulse = self.noise(t, 1600*size, min(15800, 8500*size))*np.exp(-t*5/decay)
        body = sum(a*np.sin(TAU*f*size*t)*np.exp(-t*d/decay)
                   for f, a, d in ((337, .46, 1.8), (891, .56, 1.3),
                                   (1637, .31, 1), (3470, .23, 1.7)))
        self.add((impulse+body)*envelope(t, .00013, .004), at, gain, pan)

    def bell(self, at, freq, gain, pan, decay):
        t = clock(4.7*decay)
        x = np.zeros_like(t)
        for ratio, amp, rate in ((1, 1, 1), (2.008, .49, 1.6), (2.72, .21, 2.6),
                                 (4.013, .26, 3.2), (5.43, .105, 5.3)):
            x += amp*np.sin(TAU*freq*ratio*t)*np.exp(-t*rate/decay)
        self.add(x*envelope(t, .0017, .015), at, gain, pan)
        self.add(np.sin(TAU*freq*1.004*t)*np.exp(-1.1*t/decay)*envelope(t, .01, .02),
                 at+.009, .27*gain, -pan)

    def save(self, path):
        x = signal.sosfilt(signal.butter(2, 22, "high", fs=SR, output="sos"), self.audio, axis=0)
        fade = envelope(self.t, .0005, min(.055, len(x)/SR*.19))[:, None]
        x = (x - (x*fade).sum(axis=0)/fade.sum())*fade
        if not np.isfinite(x).all() or abs(x).max() == 0:
            raise ValueError(f"Bad synthesis for {path}")
        pcm = np.rint(x*(PEAK*8388607/abs(x).max())).astype("<i4", order="C")
        with wave.open(str(path), "wb") as w:
            w.setparams((2, 3, SR, 0, "NONE", ""))
            w.writeframes(pcm.view("u1").reshape(-1, 4)[:, :3].tobytes())


def whoosh(length, center, width, base, seed):
    s = Scene(length, seed)
    t = s.t
    u = t/length
    motion = np.tanh((u-center)/width)
    amp = (1-motion**2)*envelope(t, .024, .044)
    for i, freq in enumerate((base, base*2.35, base*5, base*9)):
        # Crossfade overlapping bands as the source approaches and recedes.
        weight = np.exp(-((motion+.36*i-.5)/.83)**2)
        s.add(s.noise(t, .48*freq, 1.59*freq) * amp * weight, pan=.82*motion)
    s.add(.8*np.sin(phase(.54*base*(1-.5*motion))) * amp**2, pan=.34*motion)
    return s.room(.17)


def impact(length, tone, seed, sub_only=False):
    s = Scene(length, seed)
    t = s.t
    u = t/length
    f = tone*(.51+.91*np.exp(-4.3*u)+2.25*np.exp(-61*t))
    p = phase(f)
    low = np.tanh(1.47*np.sin(p)+.31*np.sin(2*p)*np.exp(-5*u))
    s.add(low*np.exp(-3.8*u)*envelope(t, .005 if sub_only else .0004))
    if not sub_only:
        s.click(0, .73, .59, -.19)
        for pan in (-.68, .68):
            shatter = s.noise(t, 1800, 13000)*np.exp(-42*u)
            dust = s.noise(t, 115, 800)*np.exp(-6*u)
            s.add((.41*shatter+.32*dust)*envelope(t, .001), pan=pan)
        s.room(.24, .45*length)
    return s


def riser(length):
    s = Scene(length, 28)
    t = s.t
    u = t/length
    a = u**1.65*envelope(t, .04, .048)
    tremolo = .8+.2*np.sin(phase(3+17*u**2))
    for pan in (-.65, .65):
        p = phase(205*2**(2.7*u)*(1+pan*.011))
        x = np.tanh(1.9*np.sin(p)+.51*np.sin(2*p))+.31*np.sin(3*p)
        air = s.noise(t, 240, 2800)+s.noise(t, 3500, 15000)*u**4
        s.add((.48*x+.43*air)*a*tremolo, pan=pan)
    return s.room(.14)


def reverse_swell():
    s = Scene(1.18, 35)
    for i, f in enumerate((392, 587.33, 783.99, 987.77)):
        s.bell(.029*i, f, .68, i*.42-.66, .32)
    s.add(s.noise(s.t, 1450, 10000)*np.exp(-s.t*5), gain=.47)
    s.room(.55, .91)
    s.audio[:] = s.audio[::-1].copy()
    return s


def shutter():
    s = Scene(.34, 21)
    for start, pitch, level, pan in ((.004, 1.12, .94, -.26), (.098, .76, 1.17, .24)):
        s.click(start, pitch, level, pan, .014)
        s.click(start+.006, 1.42*pitch, level*.45, -pan, .009)
        s.click(start+.019, .56*pitch, level*.57, pan, .021)
        t = clock(.047)
        s.add(s.noise(t, 670, 5200)*envelope(t, .007, .038), start, .105, pan)
    s.click(.159, .68, .24, -.1, .014)
    return s.room(.145, .09)


def iris():
    s = Scene(.49, 55)
    t = s.t
    drive = np.sin(phase(750+810*np.sin(np.pi*t/.47)))
    s.add((.21*drive+.25*s.noise(t, 920, 5900))*envelope(t, .086, .18))
    for i, u in enumerate(np.linspace(0, 1, 16)):
        s.click(.012+.36*u**1.38, 1.3-.59*u, .52+.25*u, .49*np.sin(i*1.6), .008)
    s.click(.392, .62, 1.07, 0)
    return s.room(.09, .09)


def camera_tone(focus):
    s = Scene(.34 if focus else .43, 74)
    for j in range(2):
        t = clock(.067 if focus else .091)
        freq = (1110+j*400)*(1+.29*(1-np.exp(-65*t))) if focus else np.full_like(t, 1030)
        p = phase(freq)
        x = np.sin(p)+.21*np.sin(2*p)+.095*np.sin(3*p)
        s.add(x*envelope(t, .003, .021), .126*j if focus else .175*j, pan=.12*(-1)**j)
    return s.room(.095, .135)


def drone():
    s = Scene(2.88, 212)
    t = s.t
    # Moving rotor bank. The phase uses propagation delay at each ear.
    along = 29*(t-1.42)
    distance = np.hypot(along, 5.4)
    amp = (5.4/distance)**1.37
    for j, rpm in enumerate((5320, 5575, 5780, 5480)):
        pan = (along+(-1)**j*.45)/distance*.85
        retarded = t-distance/343
        p = TAU*rpm/60*retarded+.34*np.sin(TAU*(3.3+j*.31)*retarded+j)
        rotors = sum(np.sin(p*k+j)*a for k, a in
                     ((1, .26), (2, 1), (4, .57), (6, .39), (10, .31), (14, .17), (22, .09)))
        wind = s.noise(t, 150, 3800)*(.36+.16*np.sin(2*p))
        s.add((rotors+wind)*amp*envelope(t, .36, .44), pan=pan)
    return s.room(.17, .29)


def page():
    s = Scene(.56, 72)
    t = s.t
    a = np.exp(-((t-.203)/.107)**2)
    s.add((s.noise(t, 420, 2300)+s.noise(t, 3300, 10500)*.47)*a,
          pan=.72*np.tanh(11*(t-.21)))
    for i in range(38):
        u = s.rng.uniform(.028, .35)
        local = clock(s.rng.uniform(.006, .023))
        crinkle = s.noise(local, 950, 7800)*envelope(local, .0005, .012)
        s.add(crinkle, u, s.rng.uniform(.21, .71), 4*u-.76)
    slap = clock(.16)
    s.add(s.noise(slap, 140, 1230)*np.exp(-41*slap)*envelope(slap), .341, 1.44, .44)
    return s


def glitch():
    s = Scene(.39, 61)
    for j, start in enumerate((0, .036, .072, .122, .138, .154, .199, .25, .279, .308)):
        t = clock(.014 if j in (3, 4, 5) else .027)
        period = (12, 12, 8, 24, 24, 24, 6, 32, 16, 8)[j]
        p = TAU*(141+77*(j%4))*t
        x = np.tanh(2.4*np.sin(p+2.7*np.sin(4.2*p))) + .24*s.rng.standard_normal(len(t))
        held = np.repeat(x[::period], period)[:len(x)]
        s.add(band(held, 100, 9600)*envelope(t, .0005, .003), start, 1-.053*j, .57*(-1)**j)
    return s


def notes(events, decay, length, seed):
    s = Scene(length, seed)
    for i, (start, midi) in enumerate(events):
        s.bell(start, 440*2**((midi-69)/12), .88**i, .41*(-1)**i, decay)
    return s.room(.25, .38)


def generate(outdir):
    directory = Path(outdir)
    directory.mkdir(parents=True, exist_ok=True)

    def save(name, scene):
        scene.save(directory/(name+".wav"))

    save("whoosh_fast", whoosh(.32, .47, .24, 835, 9))
    save("whoosh_soft", whoosh(.78, .51, .33, 414, 10))
    save("whoosh_low", whoosh(.92, .42, .27, 154, 11))
    save("impact_big", impact(1.61, 58, 12))
    save("impact_tight", impact(.36, 108, 13))
    save("sub_drop", impact(1.44, 49, 14, True))
    save("riser_1s", riser(1))
    save("riser_2s", riser(2))
    save("reverse_swell", reverse_swell())
    save("shutter", shutter())
    save("rec_beep", camera_tone(False))
    save("focus_lock", camera_tone(True))
    save("iris", iris())
    save("drone_pass", drone())
    save("page_flip", page())
    save("glitch", glitch())

    s = Scene(.197, 15)
    p = phase(385+658*np.exp(-36*s.t))
    s.add((np.sin(p)+.32*np.sin(p*2.03))*np.exp(-25*s.t)*envelope(s.t, .002))
    save("pop", s.room(.14, .084))
    s = Scene(.079, 16)
    s.click(.001, 1.73, 1, -.16, .009)
    save("tick", s)
    s = Scene(.158, 17)
    s.click(0, .78, 1, -.18, .012)
    s.click(.046, 1.14, .54, .23, .017)
    save("type_tick", s.room(.093, .082))
    save("sparkle", notes([(i*.046, m) for i, m in enumerate((88, 95, 92, 100, 107, 104))], .167, 1.07, 18))
    for i, midi in enumerate((72, 76, 79, 83, 86), 1):
        save(f"star_{i}", notes([(0, midi)], .215, 1.08, 81+i))
    save("success", notes([(0, 67), (.081, 74), (.172, 79), (.266, 83), (.266, 86)], .245, 1.46, 19))
    s = Scene(.65, 20)
    for i, freq in enumerate((196, 146.83)):
        t = clock(.20+.11*i)
        p = phase(freq*(1-.34*t)+2*np.sin(TAU*23*t))
        x = np.tanh(3.2*np.sin(p)+1.4*np.sin(2.01*p))
        s.add(band(x, 90, 2400)*envelope(t, .008, .051), i*.236, pan=.15*(-1)**i)
    save("fail_buzz", s.room(.16))
    s = Scene(1.21, 63)
    for at, size, gain, pan in ((0, .8, .83, -.46), (.037, .49, 1, .21),
                                (.154, .63, .67, .3), (.243, 1.11, .38, -.41)):
        s.click(at, size, gain, pan, .024)
    for j in range(7):
        s.bell(.064+.027*j, s.rng.uniform(1940, 3650), .16, s.rng.uniform(-.6, .6), .043)
    s.bell(.095, 1318.51, .84, .19, .23)
    save("cash", s.room(.17))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("outdir", type=Path)
    generate(parser.parse_args().outdir)
    print("Wrote 28 stereo effects at 48 kHz, 24-bit.")
