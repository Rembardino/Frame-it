"""Checks the rendered 3D elements and writes motion-graphics/3d/manifest.json.   python social-content/blender/validate.py"""
import json
import os
import re
import sys

import cv2
import numpy as np

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'motion-graphics', '3d')
W, H = 1080, 1920

ELEMENTS = {
    'phone': (300, 'Generic smartphone, landscape, spins in and settles in a slight 3/4 view. The display is a hole: put the gameplay UNDER these '
                   'frames with the corners of phone/screen.json.', {'off_canvas': 0, 'display_turns_to_viewer': None, 'settled': 48, 'loop_start': 48, 'loop_end': 299}),
    'phone_gloss': (300, 'Moving reflection on the display only (white, low alpha). Stack: gameplay, phone_gloss, phone. Same frame numbers as phone.', {'loop_start': 48, 'loop_end': 299}),
    'logo': (150, 'End card: FRAME IT + LIVE SPORTS TV, viewfinder brackets, REC light as the full stop. For dark backgrounds.',
             {'letter_hits': [10 + 4 * k for k in range(7)], 'brackets_snap': 38, 'rec_on': 42, 'light_sweep': 60, 'hold_from': 75}),
    'stars': (120, 'Five gold stars land one by one in dark sockets.', {'star_hits': [8 + 9 * k for k in range(5)], 'shimmer_from': 60}),
    'stars_4': (120, 'Same timing with four gold stars, the fifth socket stays empty.', {'star_hits': [8 + 9 * k for k in range(4)], 'shimmer_from': 60}),
    'iris': (40, 'Nine-blade camera aperture, the scene transition: cut the scene underneath while it is shut.', {'shut_from': 18, 'cut_at': 20, 'shut_to': 21, 'empty_from': 38}),
    'drone': (90, 'Quadcopter with gimbal camera: far top left, very close pass, out at the bottom right.', {'enters': None, 'closest': 55, 'gone_from': None}),
    'tvcam': (150, 'Broadcast camera on a pan head with pedestal: 3/4 back view to 3/4 front view, focus ring turns, tally lights up.',
              {'full_size_from': 16, 'tally_on': 70, 'lens_straight_at_viewer': None, 'hold_from': 128}),
    'balls': (150, 'Football, tennis ball, boxing glove, basketball, golf ball, cycling helmet and volleyball burst out of the centre and orbit in a ring.',
              {'burst': 1, 'ring_settled': 60}),
}

errors = []


def check(ok, text):
    print(('ok    ' if ok else 'FAIL  ') + text)
    if not ok:
        errors.append(text)


def load(name, f):
    im = cv2.imdecode(np.fromfile(os.path.join(OUT, name, f'{f:04d}.webp'), np.uint8), cv2.IMREAD_UNCHANGED)
    if im is not None and im.shape == (H, W, 3):                              # WebP drops the alpha of a fully opaque picture
        im = np.dstack([im, np.full((H, W), 255, np.uint8)])
    assert im is not None and im.shape == (H, W, 4), f'{name} {f}: not a {W}x{H} RGBA image'
    return im


def coverage(name, n):
    """Share of the canvas with alpha > 2, per frame (also proves that every frame decodes)."""
    return [float((load(name, f)[..., 3] > 2).mean()) for f in range(n)]


def phone(key):
    frames = json.load(open(os.path.join(OUT, 'phone', 'screen.json')))['frames']
    check(len(frames) == 300, 'screen.json has 300 frames')
    key['display_turns_to_viewer'] = next(f['frame'] for f in frames if f['visible'])
    worst, leaks, opaque = 0, 0, 1.0
    for f in range(48, 300, 3):
        a = load('phone', f)[..., 3].astype(np.float32) / 255
        q = np.float32(frames[f]['corners'])
        centre = q.mean(0)
        inside = np.zeros((H, W), np.uint8)
        cv2.fillConvexPoly(inside, np.round(centre + (q - centre) * 0.90).astype(int), 1)
        p = (q[0] * 0.965 + q[1] * 0.035 + q[3] * 0.965 + q[2] * 0.035) / 2      # front camera dot, the only thing allowed inside
        cv2.circle(inside, tuple(int(v) for v in p), 45, 0, -1)
        leaks = max(leaks, float(a[inside > 0].max()))
        # Distance between the edge of the hole (alpha = 0.5) and the quad, at 5 places of every side.
        for i in range(4):
            s, e = q[i], q[(i + 1) % 4]
            n = np.array([-(e - s)[1], (e - s)[0]]) / np.linalg.norm(e - s)
            n = n if np.dot(n, centre - s) < 0 else -n                          # outwards
            for t in (0.2, 0.35, 0.5, 0.65, 0.8):
                d = np.arange(-8, 8.01, 0.25)
                pts = (s + (e - s) * t)[None] + d[:, None] * n[None]
                v = cv2.remap(a, np.float32(pts[:, :1]), np.float32(pts[:, 1:]), cv2.INTER_LINEAR)[:, 0]
                opaque = min(opaque, float(v[-1]))                              # 8 px outside: bezel
                if v[-1] > 0.5 > v[0]:
                    k = int(np.argmax(v > 0.5))
                    worst = max(worst, abs(d[k - 1] + 0.25 * (0.5 - v[k - 1]) / (v[k] - v[k - 1])))
                else:
                    worst = 99
    check(leaks == 0, f'phone: hole fully transparent, highest alpha inside {leaks:.3f}')
    check(opaque > 0.97, f'phone: bezel around the hole opaque, lowest alpha {opaque:.3f}')
    check(worst < 2.5, f'phone: screen.json matches the edge of the hole, worst distance {worst:.2f} px')
    c = np.float32([f['corners'] for f in frames[48:]])
    print(f'      display centre x {c[..., 0].mean():.0f}, y {c[..., 1].mean() / H:.3f} H')
    boxes = [np.where((load('phone', f)[..., 3] > 128).any(0))[0] for f in range(48, 300, 21)]
    widths = [b.max() - b.min() for b in boxes]
    check(960 < np.mean(widths) < 1060, f'phone: {min(widths)} to {max(widths)} px wide, mean {np.mean(widths):.0f}')
    moves = np.abs(np.diff(c, axis=0)).max((1, 2))
    check(moves.min() > 0, f'phone: never static after 48 (slowest corner motion {moves.min():.3f} px per frame)')
    if not os.path.exists(os.path.join(OUT, 'phone_gloss', '0299.webp')):
        return check(False, 'phone_gloss: not rendered')
    g = [load('phone_gloss', f)[..., 3] for f in range(48, 300, 12)]
    check(0 < max(x.max() for x in g) < 90, f'phone_gloss: highest alpha {max(x.max() for x in g)} of 255')


def main():
    manifest = {'fps': 60, 'width': W, 'height': H, 'format': 'webp, RGBA, straight alpha, %04d.webp from 0000',
                'rendered_by': 'blender --background --factory-startup --python social-content/blender/render.py -- <element>', 'elements': []}
    total = 0
    for name, (n, text, key) in ELEMENTS.items():
        folder = os.path.join(OUT, name)
        files = sorted(x for x in os.listdir(folder) if x.endswith('.webp')) if os.path.isdir(folder) else []
        size = sum(os.path.getsize(os.path.join(folder, x)) for x in files)
        total += size
        check(files == [f'{f:04d}.webp' for f in range(n)] and all(os.path.getsize(os.path.join(folder, x)) for x in files), f'{name}: {len(files)} of {n} frames, {size / 1e6:.1f} MB')
        if len(files) != n:
            continue
        cov = coverage(name, n)
        if name == 'phone':
            phone(key)
        if name == 'iris':
            low = min(int(load(name, f)[..., 3].min()) for f in range(18, 22))
            check(low == 255, f'iris: opaque at 18-21, lowest alpha {low}')
            check(cov[38] == 0 and cov[39] == 0 and cov[0] == 0, 'iris: empty at 0, 38 and 39')
        if name == 'drone':
            key['enters'] = next(f for f in range(n) if cov[f] > 0)
            key['closest'] = int(np.argmax(cov))
            key['gone_from'] = max(f for f in range(n) if cov[f] > 0) + 1
            check(48 <= key['closest'] <= 60, f'drone: biggest at frame {key["closest"]}, covers {max(cov):.0%}, visible {key["enters"]}-{key["gone_from"] - 1}')
        if name in ('logo', 'stars', 'stars_4'):
            a = load(name, n - 1 if name == 'logo' else 80)[..., 3]
            xs, ys = np.where((a > 200).any(0))[0], np.where((a > 200).any(1))[0]
            check(xs.max() - xs.min() <= 900, f'{name}: {xs.max() - xs.min()} px wide, centre {(xs.max() + xs.min()) / 2:.0f}, {(ys.max() + ys.min()) / 2:.0f}')
        if name == 'balls':
            mid = max(int(load(name, f)[760:1160, 400:680, 3].max()) for f in range(60, 150, 5))
            check(mid == 0, f'balls: centre 280x400 empty from 60 on (alpha {mid})')
            edge = max(int(max(x[0].max(), x[-1].max(), x[:, 0].max(), x[:, -1].max())) for x in (load(name, f)[..., 3] for f in range(60, 150, 5)))
            check(edge == 0, f'balls: ring inside the canvas from 60 on (alpha on the border {edge})')
        manifest['elements'].append({'name': name, 'folder': name, 'frames': n, 'fps': 60, 'width': W, 'height': H, 'description': text,
                                     'key_frames': {k: v for k, v in key.items() if v is not None}})
    check(total < 250e6, f'total {total / 1e6:.0f} MB')
    text = json.dumps(manifest, indent=2)
    text = re.sub(r'\[\s+((?:\d+,?\s+)+)\]', lambda m: '[' + ' '.join(m.group(1).split()) + ']', text)
    with open(os.path.join(OUT, 'manifest.json'), 'w') as fh:
        fh.write(text + '\n')
    print(f'{len(errors)} problems')
    return bool(errors)


sys.exit(main())
