"""Voice-over with word timings (Kokoro-82M, Apache 2.0, runs on this computer: no account, no cost, no data sent).
python voice.py lines.json OUTDIR     lines.json = [{"id": "hook", "text": "...", "voice": "am_michael", "speed": 1.08}]
Writes OUTDIR/<id>.wav (48 kHz mono) and OUTDIR/voice.json = {id: {"duration": s, "words": [{"w","t0","t1"}]}}.
"""
import json
import os
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
from kokoro_onnx.tokenizer import Tokenizer
from scipy import signal
from scipy.io import wavfile

MODELS = Path(os.environ["LOCALAPPDATA"]) / "frame-it-factory" / "models"
RATE = 24000
# How the voice should read words that it would mispronounce. The text on screen is not affected.
SAY = {"FrameTube": "Frame Tube", "UFO": "U F O", "vs": "versus"}


def words_of(text, phonemes, durations, samples):
    """Word timings from the duration of every phoneme."""
    words = text.split()
    unit = samples / durations.sum() / RATE
    starts = np.concatenate([[0], np.cumsum(durations)]) * unit  # token 0 is the leading pad
    spans, begin = [], None
    for i, ch in enumerate(phonemes + " "):
        if ch == " ":
            if begin is not None:
                spans.append((starts[begin + 1], starts[i + 1]))
            begin = None
        elif begin is None:
            begin = i
    if len(spans) != len(words):  # numbers or abbreviations read as several words: share the time by length
        t0, t1 = (spans[0][0], spans[-1][1]) if spans else (0, samples / RATE)
        size = np.array([len(w) + 1.5 for w in words], float)
        edge = t0 + (t1 - t0) * np.concatenate([[0], np.cumsum(size) / size.sum()])
        spans = list(zip(edge[:-1], edge[1:]))
    return [{"w": w, "t0": float(a), "t1": float(b)} for w, (a, b) in zip(words, spans)]


def main(lines, out):
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    model = ort.InferenceSession(str(MODELS / "kokoro.onnx"), providers=["CPUExecutionProvider"])
    voices = np.load(MODELS / "voices.npz")
    tok = Tokenizer()
    result = {}
    for line in json.loads(Path(lines).read_text("utf8")):
        spoken = " ".join(SAY.get(w.strip(".,!?"), w) if w.strip(".,!?") in SAY else w for w in line["text"].split())
        phonemes = tok.phonemize(spoken, "en-gb" if line["voice"].startswith("b") else "en-us").strip()
        ids = tok.tokenize(phonemes)
        phonemes = "".join(p for p in phonemes if tok.tokenize(p))  # same characters as the ids
        style = voices[line["voice"]][min(len(ids), 509)].astype(np.float32)
        wave, dur = model.run(None, {"input_ids": np.array([[0, *ids, 0]], np.int64), "style": style.reshape(1, 256), "speed": np.array([line.get("speed", 1.0)], np.float32)})
        wave, dur = wave.squeeze(), dur.squeeze()
        words = words_of(line["text"], phonemes, dur, len(wave))
        # Trim silence, keep 30 ms of air.
        loud = np.flatnonzero(np.abs(wave) > 0.012)
        a, b = max(0, loud[0] - int(0.03 * RATE)), min(len(wave), loud[-1] + int(0.08 * RATE))
        wave = wave[a:b]
        for w in words:
            w["t0"], w["t1"] = round(max(0, w["t0"] - a / RATE), 3), round(min(len(wave) / RATE, max(0.02, w["t1"] - a / RATE)), 3)
        fade = int(0.008 * RATE)
        wave[:fade] *= np.linspace(0, 1, fade)
        wave[-fade:] *= np.linspace(1, 0, fade)
        hi = signal.resample_poly(wave, 2, 1)
        wavfile.write(out / f"{line['id']}.wav", 48000, (np.clip(hi / max(1e-6, np.abs(hi).max()) * 0.8, -1, 1) * 32767).astype(np.int16))
        result[line["id"]] = {"duration": round(len(wave) / RATE, 3), "words": words}
    (out / "voice.json").write_text(json.dumps(result, indent=1), "utf8")


if __name__ == "__main__":
    main(*sys.argv[1:3])
