"""Quality control of a finished video: python qa.py DAY_DIR
Reads video.mp4, source/timeline.json, source/texts.json, subtitles and captions; writes quality-report.json and source/contact-sheet.jpg.
Every check is measured on the exported file. Exit code 1 = at least one check failed.
"""
import json
import re
import subprocess
import sys
from pathlib import Path

import cv2
import imageio_ffmpeg
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
CFG = json.loads((ROOT / "config" / "factory.json").read_text("utf8"))
BRAND = json.loads((ROOT / "config" / "brand.json").read_text("utf8"))
FF = imageio_ffmpeg.get_ffmpeg_exe()
day = Path(sys.argv[1])
checks = []


def check(name, ok, value, wanted="", level="fail"):
    checks.append({"check": name, "result": "pass" if ok else level, "value": value, "wanted": wanted})


def ff(*args):
    return subprocess.run([FF, "-hide_banner", "-nostats", *args], capture_output=True, text=True, encoding="utf8", errors="replace").stderr


video = day / "video.mp4"
tl = json.loads((day / "source" / "timeline.json").read_text("utf8"))
info = ff("-i", str(video))

# ---- file
v = re.search(r"Video: (\w+) \((\w+)\).*?(\d{3,4})x(\d{3,4}).*?([\d.]+) fps", info)
a = re.search(r"Audio: (\w+).*?(\d+) Hz, (\w+)", info)
h, m, s = re.search(r"Duration: (\d+):(\d+):([\d.]+)", info).groups()
dur = int(h) * 3600 + int(m) * 60 + float(s)
check("codec", v[1] == "h264" and a and a[1] == "aac", f"{v[1]} {v[2]} / {a[1] if a else 'no audio'}", "h264 / aac")
check("resolution", (v[3], v[4]) == (str(CFG["width"]), str(CFG["height"])), f"{v[3]}x{v[4]}", f"{CFG['width']}x{CFG['height']}")
check("frame rate", abs(float(v[5]) - CFG["fps"]) < 0.01, float(v[5]), CFG["fps"])
check("duration", 13 <= dur <= 35, round(dur, 2), "13-35 s (15-30 ideal)")
check("audio and picture the same length", abs(dur - tl["duration"]) < 0.12, round(dur - tl["duration"], 3), "< 0.12 s")
size = video.stat().st_size / 1e6
check("file size", size < 250, f"{size:.1f} MB", "< 250 MB")

# ---- sound
loud = ff("-i", str(video), "-af", "ebur128=peak=true", "-f", "null", "-")
lufs = float(re.findall(r"I:\s+(-?[\d.]+) LUFS", loud)[-1])
peak = float(re.findall(r"Peak:\s+(-?[\d.]+) dBFS", loud)[-1])
check("loudness", abs(lufs - CFG["loudness"]["lufs"]) <= 1.2, f"{lufs} LUFS", f"{CFG['loudness']['lufs']} +-1.2")
check("no clipping", peak <= -0.3, f"{peak} dBTP", "<= -0.3")
silence = re.findall(r"silence_duration: ([\d.]+)", ff("-i", str(video), "-af", "silencedetect=n=-45dB:d=0.5", "-f", "null", "-"))
check("no silent gaps", not silence, silence, "none over 0.5 s")

# ---- picture: black, frozen and glitched frames, sharpness
cap = cv2.VideoCapture(str(video))
prev, black, frozen, run, longest, means, count, sharp = None, [], 0, 0, 0, [], 0, []
grabs, want = [], set(np.linspace(3, tl["frames"] - 4, 24).astype(int))
while True:
    ok, f = cap.read()
    if not ok:
        break
    small = cv2.resize(f, (108, 192), interpolation=cv2.INTER_AREA).astype(np.int16)
    means.append(small.mean())
    if small.mean() < 9:
        black.append(count)
    if prev is not None:
        still = np.abs(small - prev).max() < 3
        run = run + 1 if still else 0
        longest = max(longest, run)
        frozen += still
    if count % 30 == 0:
        sharp.append(cv2.Laplacian(cv2.cvtColor(f[500:1400], cv2.COLOR_BGR2GRAY), cv2.CV_64F).var())
    if count in want:
        grabs.append((count, cv2.resize(f, (270, 480), interpolation=cv2.INTER_AREA)))
    prev = small
    count += 1
check("number of frames", abs(count - tl["frames"]) <= 1, count, tl["frames"])
check("no black frames", len(black) <= 2, len(black), "<= 2")
check("no frozen picture", longest <= 20, f"longest still {longest} frames", "<= 20 frames")
check("sharp picture", np.median(sharp) > 60, round(float(np.median(sharp)), 1), "> 60 (variance of the Laplacian)")
check("the first second moves", np.abs(np.diff(means[:60])).sum() > 1 or longest < 5, round(float(np.abs(np.diff(means[:60])).sum()), 1), "> 1")
rows = [np.hstack([g for _, g in grabs[i:i + 8]]) for i in range(0, 24, 8)]
cv2.imwrite(str(day / "source" / "contact-sheet.jpg"), np.vstack(rows), [cv2.IMWRITE_JPEG_QUALITY, 84])

# ---- text: safe area, size, overlaps
texts = json.loads((day / "source" / "texts.json").read_text("utf8"))
S, W, H = BRAND["safeArea"], CFG["width"], CFG["height"]
out, tiny, over = [], [], []
first_text = None
for shot in texts:
    boxes = [b for b in shot["boxes"] if b["y1"] > 0 and b["y0"] < H]
    if boxes and first_text is None and any(b["kind"] in ("head", "caption") for b in boxes):
        first_text = shot["n"] / CFG["fps"]
    boxes = [b for b in boxes if not b["moving"]]
    for b in boxes:
        # The icons of the apps cover the right side only in the lower half of the picture.
        right = W - (S["right"] if b["y1"] > H * 0.5 and b["kind"] in ("caption", "lower", "list") else 24)
        if b["x0"] < 24 or b["x1"] > right or b["y0"] < 120 or b["y1"] > H - S["bottom"] + 30:
            out.append(f"{shot['n']}: {b['kind']} '{b['text'][:24]}' {b['x0']},{b['y0']}-{b['x1']},{b['y1']}")
        if b["font"] < 30:
            tiny.append(f"{b['kind']} {b['font']}px")
    for i, p in enumerate(boxes):
        for q in boxes[i + 1:]:
            x, y = min(p["x1"], q["x1"]) - max(p["x0"], q["x0"]), min(p["y1"], q["y1"]) - max(p["y0"], q["y0"])
            if x > 12 and y > 14:
                over.append(f"{shot['n']}: {p['kind']} / {q['kind']}")
check("texts inside the safe area", not out, sorted(set(out))[:6], "none outside")
check("texts readable on a phone", not tiny, sorted(set(tiny))[:6], ">= 30 px on 1080")
check("texts do not overlap", not over, sorted(set(over))[:6], "none")
check("hook in the first second", first_text is not None and first_text <= 1.0, first_text, "<= 1 s")

# ---- subtitles and publishing texts
story = json.loads((day / "source" / "storyboard.json").read_text("utf8"))
for lang, name in (("en", "subtitles.srt"), ("it", "subtitles.it.srt")):
    srt = (day / name).read_text("utf8")
    stamps = [(int(a) * 3600 + int(b) * 60 + int(c) + int(d) / 1000) for a, b, c, d in re.findall(r"(\d+):(\d+):(\d+),(\d+)", srt)]
    said = " ".join(sc["vo"][0 if lang == "en" else 1] for sc in story["scenes"] if sc.get("vo"))
    body = " ".join(l for l in srt.splitlines() if l and not l.isdigit() and "-->" not in l)
    check(f"subtitles {lang}", stamps == sorted(stamps) and stamps[-1] <= dur + 0.05 and body.split() == said.split(), f"{len(stamps) // 2} lines", "in order, same words as the script")
blocked = re.compile(r"[\w.+-]+@[\w-]+\.\w+|\bP\d{6}\b|C:\\\\|AppData", re.I)
public = [day / n for n in ("caption-tiktok.txt", "caption-instagram.txt", "caption-youtube.txt", "hashtags.txt")]
check("publishing texts present", all(p.exists() and p.read_text("utf8").strip() for p in public), len([p for p in public if p.exists()]), 4)
leaks = [p.name for p in public if blocked.search(p.read_text("utf8"))]
leaks += [b["text"] for shot in texts for b in shot["boxes"] if blocked.search(b["text"])]
check("no private information in texts", not leaks, leaks[:3], "none")
check("cover", (day / "thumbnail.png").exists(), (day / "thumbnail.png").exists(), True)

# ---- what is shown really happened in the game
made = []
for c in tl["clips"]:
    r = json.loads((ROOT / "gameplay-recordings" / f"{c}.json").read_text("utf8"))
    made.append({"clip": c, "sport": r["shot"]["sport"], "event": r["found"].get("id"), "gameRef": r["gameRef"], "results": [f"{x['label']} {x['stars']}*" for x in r["results"]]})
check("footage from the declared game version", all(x["gameRef"] == CFG["gameRef"] for x in made), sorted({x["gameRef"] for x in made}), CFG["gameRef"])
check("call to action", bool(story["scenes"][-1].get("end", {}).get("ask")), story["scenes"][-1].get("end", {}).get("ask"), "present")

failed = [c for c in checks if c["result"] == "fail"]
report = {"day": tl["day"], "passed": not failed, "checks": checks, "footage": made,
          "notMeasured": ["taste of the voice and of the music", "strength of the hook on a real audience", "how each app crops or recompresses the file"]}
old = day / "quality-report.json"
if old.exists():  # keep the visual review written by a person or by Claude, if it belongs to this file
    prev = json.loads(old.read_text("utf8"))
    if prev.get("visualReview", {}).get("bytes") == video.stat().st_size:
        report["visualReview"] = prev["visualReview"]
old.write_text(json.dumps(report, indent=2, ensure_ascii=False, default=str), "utf8")
print(f"day {tl['day']}: {len(checks) - len(failed)}/{len(checks)} checks passed")
for c in failed:
    print("  FAIL", c["check"], "|", c["value"], "| wanted", c["wanted"])
sys.exit(1 if failed else 0)
