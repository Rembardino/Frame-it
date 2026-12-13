"""Run with python test_audio.py. All rendered material lives in a temporary directory."""
import json
import subprocess
import sys
import tempfile
import time
import wave
from pathlib import Path

sys.dont_write_bytecode = True
import numpy as np
from scipy import fft, signal
import music

SR = 48000
TEMPOS = dict(house=126, phonk=132, trap=146, dnb=172, cinematic=100,
              funk=114, synthwave=106, lofi=86)
SOUNDS = """whoosh_fast whoosh_soft whoosh_low impact_big impact_tight sub_drop
riser_1s riser_2s reverse_swell shutter rec_beep focus_lock pop tick type_tick
glitch sparkle star_1 star_2 star_3 star_4 star_5 success fail_buzz iris drone_pass
page_flip cash""".split()


def read(path, master=True):
    with wave.open(str(path), "rb") as w:
        assert (w.getframerate(), w.getnchannels(), w.getsampwidth()) == (SR, 2, 3), path
        data = np.frombuffer(w.readframes(w.getnframes()), "u1").reshape(-1, 3).astype("i4")
    values = data[:, 0] | (data[:, 1] << 8) | (data[:, 2] << 16)
    x = ((values ^ 8388608) - 8388608).reshape(-1, 2).astype("f") / 8388608
    assert np.isfinite(x).all(), path
    assert abs(x.mean(axis=0, dtype="d")).max() < 1e-6, path
    if master:
        db = 20*np.log10(abs(x).max())
        assert abs(db+3) < .001, (path, db)
        assert abs(x[-1]).max() == 0, path
    return x


def rms(x):
    return np.sqrt(np.mean(x*x))


def analyze(audio):
    # Positive changes in log-magnitude spectrum, sampled every 5 ms.
    # Search all plausible tempo lags without using the ground truth BPM.
    frames = np.lib.stride_tricks.sliding_window_view(audio.mean(axis=1), 1024)[::240]
    mag = abs(fft.rfft(frames*np.hanning(1024).astype("f"), axis=1))
    spec = mag.sum(axis=0, dtype="d")
    centroid = (spec*fft.rfftfreq(1024, 1/SR)).sum()/spec.sum()
    flux = np.maximum(0, np.diff(np.log1p(mag), axis=0)).mean(axis=1)
    flux -= flux.mean()
    ac = signal.correlate(flux, flux, method="fft")[len(flux)-1:]
    ac /= ac[0]
    peaks = signal.find_peaks(ac)[0]
    peaks = peaks[(peaks >= 55) & (peaks <= 200)]
    lag = peaks[np.argmax(ac[peaks])]
    return centroid, 60*200/lag, ac[lag]


def plan_for(style, bpm, duration=24):
    names = ("hook", "reveal", "demo", "wow", "cta")
    times = [round(t*bpm/60)*60/bpm for t in (0, 2, 6, 17, 22)]
    return dict(style=style, bpm=bpm, key="Am", seed=7, duration=duration,
                sections=[dict(name=name, t=t) for name, t in zip(names, times)],
                hits=[times[1], times[3]])


def tracks(tmp):
    centroids = {}
    for style, bpm in TEMPOS.items():
        plan = plan_for(style, bpm)
        out = tmp / (style+".wav")
        start = time.perf_counter()
        music.render(plan, out, tmp/"stems" if style == "house" else None)
        elapsed = time.perf_counter()-start
        x = read(out)
        assert x.shape == (24*SR, 2) and rms(x[:2400]) > .075, style
        assert rms(x[-480:]) < .002 and rms(x[:, 0]-x[:, 1]) > .01, style
        if style == "house":
            summed = sum(read(tmp/"stems"/(name+".wav"), False) for name in music.STEMS)
            assert abs(summed-x).max() < 1e-6
        demo, wow, cta = [round(s["t"]*SR) for s in plan["sections"][2:]]
        ratio = rms(x[wow:cta])/rms(x[demo:wow])
        centroid, detected, strength = analyze(x)
        print(f"{style:10s} {elapsed:5.2f}s   wow/demo {ratio:.2f}   "
              f"pulse {detected:5.1f} (r={strength:.2f})   centroid {centroid:4.0f} Hz", flush=True)
        assert ratio > 1, style
        assert strength > .10 and min(abs(detected/(bpm*r)-1) for r in (.5, 1, 2)) < .025, style
        centroids[style] = centroid
    values = sorted(centroids.values())
    assert values[-1] > 2*values[0] and min(np.diff(values)) > 15, centroids


def effects(tmp):
    import sfx
    folder = tmp/"sfx"
    sfx.generate(folder)
    assert sorted(p.stem for p in folder.glob("*.wav")) == sorted(SOUNDS)
    stars = []
    for name in SOUNDS:
        x = read(folder/(name+".wav"))
        assert .03 <= len(x)/SR <= 3, name
        assert rms(x[-48:]) < .005, name
        if name.startswith("riser_"):
            assert len(x) == int(name[6])*SR
        if name.startswith("star_"):
            stars.append(abs(fft.rfft(x.mean(axis=1), n=SR)).argmax())
    assert min(np.diff(stars)) > 0, stars


def benchmark(tmp):
    plan = tmp/"plan.json"
    plan.write_text(json.dumps(plan_for("house", 126, 30)), encoding="utf-8")
    # Measure the compute budget with NumPy and SciPy already imported.
    # Also exercise a fresh CLI process, including interpreter startup.
    output = tmp/"long.wav"
    start = time.perf_counter()
    music.render(json.loads(plan.read_text(encoding="utf-8")), output)
    elapsed = time.perf_counter()-start
    print(f"30 s house synthesis and WAV export took {elapsed:.2f} s", flush=True)
    assert elapsed < 25, elapsed
    expected = read(output)
    assert len(expected) == 30*SR
    start = time.perf_counter()
    subprocess.run([sys.executable, "-B", str(Path(music.__file__)), str(plan), str(tmp/"cli.wav")], check=True)
    print(f"Separate CLI run including startup took {time.perf_counter()-start:.2f} s", flush=True)
    assert np.array_equal(expected, read(tmp/"cli.wav")), "Seeded render changed between runs"


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as work:
        folder = Path(work)
        tracks(folder)
        effects(folder)
        benchmark(folder)
    print(f"Passed {len(TEMPOS)} music styles, stem reconstruction and {len(SOUNDS)} effects.")
