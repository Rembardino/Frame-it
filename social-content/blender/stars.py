"""Rating: gold stars land one after another in dark sockets. stars = 5 of 5, stars_4 = 4 of 5 (last socket empty)."""
import math
import random

import bpy

import kit
from kit import TAU, WHITE, YELLOW, lerp, out_back, out_cubic, ramp, smooth

FRAMES = 120
LAND, STEP, FLIGHT = 8, 9, 10                     # star k touches down at LAND + STEP * k
SPACING, ARC, SIZES = 1.78, 0.42, (0.92, 1.0, 1.12, 1.0, 0.92)
GOLD, DARK, RIM = 0xFFCF38, 0x0A1030, 0x4C64B8
PARTICLES, SEED = 24, 7
GLINTS = ((62, 1, 0), (72, 3, 1), (83, 0, 4), (92, 2, 0), (103, 3, 4), (110, 1, 1))     # frame, star, tip


def star_outline(r=1.0, inner=0.53, tip=0.17, notch=0.12):
    pts = []
    for i in range(10):
        a = math.pi / 2 + TAU * i / 10
        q = r if i % 2 == 0 else r * inner
        pts.append((q * math.cos(a), q * math.sin(a)))
    return kit.fillet(pts, [tip * r, notch * r])


def slot(k):
    """Centre, roll and size of socket k."""
    u = k - 2
    return (u * SPACING, 0.0, ARC * (1 - u * u / 2) * 0.8), math.radians(u * 6), SIZES[k]


def build(name='stars'):
    lit = 5 if name == 'stars' else 4
    s = kit.scene(FRAMES, cam_dist=34.0, samples=48, shutter=0.35, mb_steps=8)
    kit.studio([
        ((-1, -0.5, 0.6), 22, 40, WHITE, 3.6, 0.6),
        ((1, -0.2, 0.3), 14, 60, 0xFFF0C0, 4.0, 0.5),
        ((0, -0.5, 1), 60, 18, WHITE, 3.4, 0.7),
        ((0, -0.6, -1), 60, 24, 0xFFC04A, 1.6, 0.8),
        ((0.1, -1, 0.15), 75, 60, 0xFFF0C8, 1.05, 1.0),
    ], ambient=(0.10, 0.09, 0.09))
    kit.area((-6, -14, 12), (0, 0, 0), 5, 1500, specular=0.3)
    kit.area((8, 7, 6), (0, 0, 0), (3, 9), 1500, 0xFFD58A)
    kit.area((-8, 7, 5), (0, 0, 0), (3, 9), 1200, 0x8FB0FF)

    gold = kit.mat('Gold', GOLD, 0.92, 0.21, emit=0.14, emit_color=YELLOW)
    spark = kit.mat('Spark', YELLOW, 0.6, 0.25, emit=0.6)
    plate, rim = kit.mat('Socket', DARK, 0.0, 0.6, spec=0.1), kit.mat('Socket rim', RIM, 0.85, 0.3)
    outline = star_outline()
    body = [(0, -0.40), (0.55, -0.36), (0.80, -0.315), (0.90, -0.26), (0.965, -0.17), (1, -0.04), (1, 0.04), (0.965, 0.17), (0.88, 0.25), (0, 0.28)]
    random.seed(SEED)
    root = kit.empty('Stars')
    for k in range(5):
        home, roll, size = slot(k)
        hit = LAND + STEP * k
        socket = kit.pillow('Socket', outline, [(0, 0.14), (0.80, 0.12), (0.84, 0.10), (0.90, -0.02), (0.96, -0.06), (1.02, 0.0), (1.03, 0.2), (0, 0.22)],
                            [plate, rim], root, slots=[0, 0, 0, 1, 1, 1, 0])

        def sock(f, k=k, home=home, roll=roll, size=size, hit=hit):
            a = out_back(ramp(f, k, k + 8), 1.8)
            h = f - hit
            kick = 0.09 * math.exp(-h / 4) * math.cos(h * 0.8) if h >= 0 and k < lit else 0
            return {'loc': (home[0], 0.35 + 2 * kick, home[2]), 'rot': (0, 0, roll), 'scale': max(1e-4, a * size * 1.17 * (1 + kick))}
        kit.bake(socket, sock, -1, FRAMES)
        if k >= lit:
            continue

        star = kit.pillow('Star', outline, body, gold, root, smooth_angle=28)

        def fly(f, k=k, home=home, roll=roll, size=size, hit=hit):
            t = ramp(f, hit - FLIGHT, hit)
            e = t ** 2.2
            h = f - hit
            q = math.exp(-h / 4.2) * math.cos(h * 0.75) if h >= 0 else 0           # squash and stretch after the landing
            sway = smooth(ramp(f, 52, 75)) * math.radians(15) * math.sin(TAU * f / 75 - k * 0.75)
            w = size * (1 + 0.24 * q)
            return {
                'loc': (lerp(home[0] * 0.3, home[0], e), lerp(-25, 0, e) + 0.3 * max(0, q) - 0.05, lerp(home[2] + 2.2, home[2], e) + 0.05 * math.sin(TAU * f / 75 - k * 0.75) * smooth(ramp(f, 52, 75))),
                'rot': (math.radians(-560) * (1 - e) + sway, math.radians(35) * (1 - e) + 0.06 * math.sin(TAU * f / 60 - k), roll + math.radians(-50) * (1 - e)),
                'scale': 1e-4 if f < hit - FLIGHT else (w, size * (1 - 0.45 * q), w),
            }
        kit.bake(star, fly, -1, FRAMES)
        burst(root, home, hit, size, spark, gold, outline)

    for f0, k, tip in GLINTS:
        if k < lit:
            glint(root, f0, k, tip)
    return s


def burst(root, home, hit, size, spark, gold, outline):
    """Small gold chips plus one thin shock ring."""
    mini = kit.pillow('Chip star', outline, [(0, -0.5), (0.8, -0.3), (1, 0), (0.8, 0.3), (0, 0.5)], gold, root).data
    chip = kit.sphere('Chip', 1.0, spark, root, u=12, v=8).data
    for o in [o for o in root.children if o.data in (mini, chip)]:
        bpy.data.objects.remove(o)
    for i in range(PARTICLES):
        a = TAU * (i + random.random() * 0.8) / PARTICLES
        v, up, life = random.uniform(0.10, 0.25), random.uniform(-0.12, 0.02), random.uniform(20, 38)
        r, sp = (random.uniform(0.12, 0.21), random.uniform(-0.5, 0.5)) if i % 3 == 0 else (random.uniform(0.04, 0.09), 0.2)
        o = kit.link(bpy.data.objects.new('Chip', mini if i % 3 == 0 else chip), root)

        def fn(f, a=a, v=v, up=up, life=life, r=r, sp=sp):
            t = f - hit
            d = size * 0.75 + v * (1 - math.exp(-t * 0.085)) / 0.085
            k = ramp(t, 0, life)
            return {'loc': (home[0] + d * math.cos(a), -0.2 + up * t, home[2] + d * math.sin(a) * 0.95 - 0.0016 * t * t),
                    'rot': (sp * t, sp * 0.7 * t, sp * 0.4 * t), 'scale': 1e-4 if t < 0 or k >= 1 else r * (1 - k ** 3)}
        kit.bake(o, fn, hit - 2, min(FRAMES, hit + 42))
    ring, level = kit.glow('Shock', YELLOW, 1.0, root, power=0.0, peak=0.0)
    old = ring.data
    ring.data = kit.lathe('Shock mesh', [(0.93, 0), (1.0, 0)], old.materials[0], root, 96).data
    for o in [o for o in root.children if o.data == ring.data and o != ring]:
        bpy.data.objects.remove(o)
    bpy.data.meshes.remove(old)
    ring.location = (home[0], 0.1, home[2])
    kit.bake(ring, lambda f: {'scale': 1e-4 if f < hit or f > hit + 13 else size * lerp(0.9, 2.1, out_cubic(ramp(f, hit, hit + 13)))}, hit - 2, hit + 15)
    kit.bake_value(level, lambda f: 0.0 if f < hit else 0.8 * (1 - ramp(f, hit, hit + 13)) ** 1.5, hit - 2, hit + 15)


def glint(root, f0, k, tip):
    """Four-pointed sparkle on a star tip."""
    home, roll, size = slot(k)
    a = math.pi / 2 + TAU * tip / 5 - roll
    g, _ = kit.glow('Glint', 0xFFF6D8, 1.0, root, power=1.2, peak=1.0)
    old = g.data
    pts = [(math.cos(TAU * i / 8) * (1.0 if i % 2 == 0 else 0.10), math.sin(TAU * i / 8) * (1.0 if i % 2 == 0 else 0.10)) for i in range(8)]
    m = kit.pillow('Glint mesh', pts, [(0, 0), (1, 0)], old.materials[0], root)
    g.data = m.data
    bpy.data.objects.remove(m)
    bpy.data.meshes.remove(old)
    g.location = (home[0] + 0.80 * size * math.cos(a), -1.0, home[2] + 0.80 * size * math.sin(a))
    kit.bake(g, lambda f: {'rot': (0, 0, math.radians(3 * (f - f0))), 'scale': max(1e-4, 0.85 * math.sin(math.pi * ramp(f, f0, f0 + 16)) ** 1.5)}, f0 - 1, f0 + 17)


def quality(f):
    return (48, 8) if f < 75 else (48, 1)
