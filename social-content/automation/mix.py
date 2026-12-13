"""Sound mix: music made to measure, voice-over, sound effects and the game's own sound.
python mix.py timeline.json VOICE_DIR out.wav     (48 kHz stereo, loudness and true peak from config/factory.json)
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import imageio_ffmpeg
import numpy as np
from scipy import signal
from scipy.io import wavfile

ROOT = Path(__file__).resolve().parent.parent
RATE = 48000
CFG = json.loads((ROOT / "config" / "factory.json").read_text("utf8"))
db = lambda x: 10 ** (x / 20)


def load(path):
    """Any PCM WAV as float stereo (24-bit files included)."""
    rate, d = wavfile.read(path)
    assert rate == RATE, f"{path}: {rate} Hz"
    scale = {"int16": 2 ** 15, "int32": 2 ** 31}.get(d.dtype.name, 1)
    d = d.astype(np.float64) / scale
    return np.stack([d, d], 1) if d.ndim == 1 else d


def put(bus, clip, t, gain=1.0):
    i = int(round(t * RATE))
    n = min(len(clip), len(bus) - i)
    if n > 0:
        bus[i:i + n] += clip[:n] * gain


def voice_chain(x):
    """Broadcast voice: no rumble, presence, compression."""
    sos = signal.butter(3, 90, "hp", fs=RATE, output="sos")
    x = signal.sosfilt(sos, x, axis=0)
    band = signal.sosfilt(signal.butter(2, [2500, 6500], "bp", fs=RATE, output="sos"), x, axis=0)
    x = x + 0.35 * band
    env = follow(np.abs(x).max(1), 0.004, 0.12)
    over = np.maximum(env / db(-20), 1.0)
    x = x * (over ** (1 / 3.5 - 1))[:, None]
    x = np.tanh(x / np.abs(x).max() * 1.3) / np.tanh(1.3)
    return x


def follow(level, attack, release):
    """Envelope follower at 1 kHz, interpolated (fast enough in plain Python)."""
    step = RATE // 1000
    n = len(level) // step
    blocks = level[:n * step].reshape(n, step).max(1)
    a, r = np.exp(-1 / (attack * 1000)), np.exp(-1 / (release * 1000))
    out, e = np.empty(n), 0.0
    for i, v in enumerate(blocks):
        e = v + (e - v) * (a if v > e else r)
        out[i] = e
    return np.interp(np.arange(len(level)), np.arange(n) * step, out)


def main(timeline, voice_dir, out):
    tl = json.loads(Path(timeline).read_text("utf8"))["audio"]
    n = int(round(tl["duration"] * RATE))
    bus = {k: np.zeros((n, 2)) for k in ("music", "voice", "sfx", "game")}

    with tempfile.TemporaryDirectory() as tmp:
        plan = Path(tmp) / "plan.json"
        plan.write_text(json.dumps(tl["music"]), "utf8")
        subprocess.run([sys.executable, str(ROOT / "automation" / "music.py"), str(plan), str(Path(tmp) / "m.wav")], check=True, capture_output=True)
        put(bus["music"], load(Path(tmp) / "m.wav"), 0)

    for v in tl["vo"]:
        put(bus["voice"], voice_chain(load(Path(voice_dir) / f"{v['id']}.wav")), v["t"])
    for s in tl["sfx"]:
        put(bus["sfx"], load(ROOT / "sound-effects" / f"{s['name']}.wav"), s["t"], s.get("gain", 0.6))
    cache = {}
    for g in tl["game"]:
        src = cache.setdefault(g["clip"], load(ROOT / "gameplay-recordings" / f"{g['clip']}.wav"))
        length = int((g["t1"] - g["t0"]) * RATE)
        pos = g["start"] * RATE + np.arange(length) * g["rate"]
        pos = np.clip(pos, 0, len(src) - 2)
        i = pos.astype(int)
        part = src[i] + (src[i + 1] - src[i]) * (pos - i)[:, None]
        f = min(length // 2, int(0.03 * RATE))
        part[:f] *= np.linspace(0, 1, f)[:, None]
        part[-f:] *= np.linspace(1, 0, f)[:, None]
        put(bus["game"], part, g["t0"], g["gain"])

    def level(x, target):  # RMS of the loud parts
        a = np.abs(x).max(1)
        loud = x[a > 0.02]
        return x * (db(target) / max(1e-6, np.sqrt((loud ** 2).mean()))) if len(loud) else x

    music, voice = level(bus["music"], -19), level(bus["voice"], -15)
    peak = np.abs(bus["game"]).max()
    game = bus["game"] * (db(-9) / peak if peak > 1e-4 else 0)
    sfx = bus["sfx"] * db(-7)
    duck = follow((np.abs(voice).max(1) > 0.015).astype(float), 0.03, 0.28)
    music *= (1 - duck * (1 - db(-7)))[:, None]
    game *= (1 - duck * (1 - db(-6)))[:, None]
    sfx *= (1 - duck * (1 - db(-3)))[:, None]
    mix = music + voice + game + sfx

    # Look-ahead limiter, then loudness to the platform target.
    ceiling = db(-2)
    mix *= db(CFG["loudness"]["lufs"] + 18) / max(1e-6, np.sqrt((mix ** 2).mean()) / db(-18)) / db(4)
    for _ in range(3):
        peakc = signal.oaconvolve(maximum(np.abs(mix).max(1), 240), np.hanning(241) / np.hanning(241).sum(), "same")
        mix *= np.minimum(1, ceiling / np.maximum(peakc, 1e-6))[:, None]
        mix *= db(np.clip(CFG["loudness"]["lufs"] - lufs(mix), -12, 12))
    peakc = signal.oaconvolve(maximum(np.abs(mix).max(1), 240), np.hanning(241) / np.hanning(241).sum(), "same")
    mix *= np.minimum(1, ceiling / np.maximum(peakc, 1e-6))[:, None]
    f = int(0.02 * RATE)
    mix[-f:] *= np.linspace(1, 0, f)[:, None]
    wavfile.write(out, RATE, (np.clip(mix, -1, 1) * (2 ** 31 - 1)).astype(np.int32))
    print(json.dumps({"lufs": round(lufs(mix), 2), "peak_db": round(20 * np.log10(np.abs(mix).max()), 2)}))


def maximum(x, half):
    from scipy.ndimage import maximum_filter1d
    return maximum_filter1d(x, 2 * half + 1)


def lufs(x):
    """Integrated loudness, ITU-R BS.1770 (K weighting and gating)."""
    k = signal.sosfilt([[1.53512485958697, -2.69169618940638, 1.19839281085285, 1, -1.69065929318241, 0.73248077421585],
                        [1.0, -2.0, 1.0, 1, -1.99004745483398, 0.99007225036621]], x, axis=0)
    w, h = int(0.4 * RATE), int(0.1 * RATE)
    e = np.array([(k[i:i + w] ** 2).mean(0).sum() for i in range(0, len(k) - w, h)])
    loud = -0.691 + 10 * np.log10(np.maximum(e, 1e-12))
    e = e[loud > -70]
    if not len(e):
        return -70.0
    gate = -0.691 + 10 * np.log10(e.mean()) - 10
    e = e[-0.691 + 10 * np.log10(e) > gate]
    return float(-0.691 + 10 * np.log10(e.mean()))


if __name__ == "__main__":
    main(*sys.argv[1:4])
