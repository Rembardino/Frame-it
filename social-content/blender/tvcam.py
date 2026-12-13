"""Broadcast camera on a pan head: turntable from a three-quarter back view to the front, the tally lights up at 70.
Same design as the game's tv_camera prop (dark body, light grey zoom lens, blue glass, viewfinder, two pan bars),
remodelled with detail: the prop has only 514 faces and does not hold up at this size."""
import math

import bpy

import kit
from kit import RED, TAU, WHITE, YELLOW, lerp, out_back, ramp, smooth

FRAMES = 150
TALLY = 70
YAW_FROM, YAW_TO = 148.0, -26.0           # 0 = lens straight at the viewer, 180 = seen from behind
PITCH = 9.0                               # we look slightly down on it
SCALE = 1.36
RING_TURN = 150.0                         # degrees the focus ring travels


def ribbed(name, r, y0, y1, n, material, parent, depth=0.05):
    """Rubber grip ring with n ribs."""
    import bmesh
    bm = bmesh.new()
    rings = []
    for y, k in ((y0, -0.03), (y0 + 0.03, 0), (y1 - 0.03, 0), (y1, -0.03)):
        ring = []
        for i in range(n):
            for a, rr in ((0.0, r), (0.30, r), (0.42, r - depth), (0.88, r - depth)):
                q = TAU * (i + a) / n
                ring.append(bm.verts.new(((rr + k) * math.cos(q), y, (rr + k) * math.sin(q))))
        rings.append(ring)
    m = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for i in range(m):
            bm.faces.new((a[i], a[(i + 1) % m], b[(i + 1) % m], b[i]))
    return kit.obj(name, bm, material, parent, 30)


def model(root):
    body = kit.mat('Body', 0x1D2740, 0.35, 0.42, coat=0.25, coat_rough=0.2)
    kit.noise_bump(body, 90, 0.10, 0.004)
    panel = kit.mat('Panel', 0x0E1426, 0.2, 0.5)
    trim = kit.mat('Yellow trim', YELLOW, 0.0, 0.3, coat=0.6, emit=0.15)
    white = kit.mat('Lens white', 0xDCE1EA, 0.1, 0.34, coat=0.5)
    rubber = kit.mat('Rubber', 0x0C0E16, 0.0, 0.62)
    metal = kit.mat('Metal', 0xAAB3C8, 1.0, 0.26)
    dark = kit.mat('Dark metal', 0x3A435E, 0.95, 0.32)
    glass = kit.mat('Front glass', 0x0A1C4A, 0.5, 0.04, coat=1.0)
    screen = kit.mat('Screen', 0x000000, 0, 0.15, coat=1.0, emit=1.0, emit_color=0x2C6FB8)
    label = kit.mat('Label', WHITE, 0, 0.4, emit=0.3)
    red = kit.mat('Tally', RED, 0.0, 0.2, coat=1.0)

    cam = kit.empty('Camera head', root)
    cam.location = (0, 0.4, 1.55)
    b = lambda n, size, m, bevel, loc, rot=(0, 0, 0), parent=cam: kit.box(n, size, m, bevel, parent, loc, rot)

    # Body: main block, shoulder, side panels with buttons, rear connector plate.
    b('Body', (1.50, 2.30, 1.75), body, 0.10, (0, 0.55, 0))
    b('Front block', (1.34, 0.40, 1.52), panel, 0.08, (0, -0.72, 0))
    b('Shoulder', (1.12, 1.75, 0.22), body, 0.07, (0, 0.55, 0.95))
    b('Belly', (1.10, 1.9, 0.20), panel, 0.05, (0, 0.5, -0.95))
    b('Yellow line', (1.53, 2.0, 0.07), trim, 0.02, (0, 0.55, 0.56))
    for sx in (-1, 1):
        b('Side panel', (0.06, 1.65, 0.80), panel, 0.025, (sx * 0.755, 0.60, 0.02))
        for i in range(5):
            b('Side vent', (0.05, 0.055, 0.46), rubber, 0.02, (sx * 0.775, 1.28 - 0.13 * i, 0.08))
        for i in range(3):
            for j in range(2):
                b('Button', (0.05, 0.14, 0.10), dark if (i + j) % 3 else trim, 0.02, (sx * 0.795, 0.02 + 0.22 * i, 0.22 - 0.2 * j))
        kit.lathe('Knob', [(0, -0.11), (0.09, -0.11), (0.11, -0.09), (0.11, 0.0)], metal, cam, 32, (sx * 0.785, 0.10, -0.22), (sx * 90, 0, 0))
        kit.lathe('Knob', [(0, -0.09), (0.065, -0.09), (0.08, -0.07), (0.08, 0.0)], dark, cam, 32, (sx * 0.785, 0.40, -0.22), (sx * 90, 0, 0))
        for y in (-0.42, 1.52):
            for z in (-0.70, 0.40):
                kit.lathe('Screw', [(0, -0.015), (0.035, -0.015), (0.05, 0.0)], metal, cam, 16, (sx * 0.752, y, z), (sx * 90, 0, 0))
        kit.place(kit.text('HD LIVE', 0.30, 0.03, 0.005, label, cam, 1.1), (sx * 0.757, 0.55, -0.72), (sx * 90, 0, 0))
    b('Rear plate', (1.24, 0.12, 1.40), panel, 0.04, (0, 1.72, 0))
    for i, (x, z) in enumerate(((-0.38, -0.42), (0.0, -0.42), (0.38, -0.42), (-0.38, -0.08), (0.0, -0.08), (0.38, -0.08))):
        kit.lathe('Socket', [(0.05, 0.02), (0.07, 0.10), (0.11, 0.10), (0.125, 0.0)], metal if i % 2 else trim, cam, 24, (x, 1.76, z))
    b('Rear screen', (0.92, 0.05, 0.42), rubber, 0.03, (0, 1.79, 0.38))
    b('Rear display', (0.82, 0.02, 0.32), screen, 0.008, (0, 1.82, 0.38))
    b('Battery', (0.90, 0.42, 0.70), body, 0.08, (0, 2.0, -0.28))
    b('Battery line', (0.92, 0.05, 0.50), trim, 0.015, (0, 2.12, -0.28))
    # Carry handle
    for y in (-0.15, 1.25):
        b('Handle post', (0.18, 0.20, 0.42), body, 0.05, (0, y, 1.20))
    kit.tube('Handle', [(0, -0.36, 1.42), (0, -0.15, 1.45), (0, 1.25, 1.45), (0, 1.46, 1.42)], 0.115, rubber, cam)

    # Zoom lens: light grey barrel, control rings, big front element, matte box flags.
    lens = kit.empty('Lens', cam)
    lens.location = (0, -0.90, 0.02)
    kit.lathe('Mount', [(0.50, 0.12), (0.50, -0.10), (0.56, -0.12), (0.56, -0.22), (0.52, -0.24)], [dark, metal], lens, 96, slots=[0, 1, 1, 1])
    kit.lathe('Barrel', [(0.52, -0.2), (0.55, -0.26), (0.55, -0.62), (0.50, -0.64), (0.50, -0.96), (0.58, -0.99), (0.60, -1.04), (0.60, -1.48), (0.56, -1.50), (0.56, -1.92), (0.66, -1.97), (0.68, -2.02), (0.68, -2.06)],
              white, lens, 96)
    ring = kit.empty('Focus ring', lens)
    ribbed('Focus grip', 0.645, -1.90, -1.54, 40, rubber, ring)
    b('Focus mark', (0.07, 0.34, 0.05), trim, 0.015, (0, -1.72, 0.655), parent=ring)
    b('Focus lever', (0.12, 0.16, 0.30), dark, 0.04, (0, -1.60, 0.76), parent=ring)
    kit.sphere('Lever ball', 0.10, trim, ring, (0, -1.60, 0.95), 32, 16)
    zoom = kit.empty('Zoom ring', lens)
    ribbed('Zoom grip', 0.575, -0.93, -0.67, 34, rubber, zoom)
    b('Zoom mark', (0.06, 0.24, 0.05), label, 0.012, (0, -0.80, 0.58), parent=zoom)
    kit.lathe('Front ring', [(0.66, -2.02), (0.74, -2.06), (0.76, -2.12), (0.76, -2.44), (0.74, -2.48), (0.68, -2.48), (0.66, -2.42), (0.62, -2.24)], [body, trim], lens, 96, slots=[0, 0, 0, 1, 1, 0, 0])
    kit.lathe('Glass', [(0.63, -2.22), (0.50, -2.33), (0.34, -2.40), (0.17, -2.44), (0.0, -2.45)], glass, lens, 96, smooth_angle=80)
    for r, y in ((0.42, -2.378), (0.24, -2.43)):                           # coatings seen through the glass
        kit.lathe('Coating', [(r - 0.012, y), (r, y - 0.004), (r + 0.012, y + 0.004)], kit.mat('Coating', 0x1C2A78 if r > 0.3 else 0x47206E, 0, 0.2, emit=0.10), lens, 96)
    b('Servo', (0.34, 1.10, 0.46), body, 0.10, (0.72, -0.66, -0.06), parent=lens)                       # zoom motor on the side
    b('Servo rocker', (0.06, 0.40, 0.16), rubber, 0.03, (0.90, -0.60, 0.02), parent=lens)
    b('Lens support', (0.20, 1.5, 0.12), dark, 0.04, (0, -0.55, -0.72), parent=lens)

    # Viewfinder monitor on an arm (left of the operator, as in the game's prop), with hood.
    vf = kit.empty('Viewfinder', cam)
    kit.place(vf, (-0.18, 0.20, 1.98), (0, -6, 0))
    kit.rod('Arm', (0, 0, -0.60), (0, 0, -0.26), 0.07, 0.07, metal, vf)
    b('Monitor', (1.42, 0.30, 0.92), body, 0.08, (0, 0, 0.10), parent=vf)
    b('Monitor screen', (1.22, 0.03, 0.72), screen, 0.01, (0, 0.155, 0.10), parent=vf)
    for x, z, sx, sz in ((-0.46, 0.34, 1, -1), (0.46, 0.34, -1, -1), (-0.46, -0.14, 1, 1), (0.46, -0.14, -1, 1)):   # the brand's framing corners on the picture
        b('Mark', (0.18, 0.012, 0.03), trim, 0, (x + sx * 0.075, 0.175, z), parent=vf)
        b('Mark', (0.03, 0.012, 0.16), trim, 0, (x, 0.175, z + sz * 0.065), parent=vf)
    for size, loc in (((1.46, 0.44, 0.05), (0, 0.30, 0.58)), ((0.05, 0.44, 0.94), (-0.71, 0.30, 0.10)), ((0.05, 0.44, 0.94), (0.71, 0.30, 0.10))):
        b('Hood', size, rubber, 0.02, loc, parent=vf)
    # Tally light: big red lamp over the monitor, readable from the front.
    b('Tally base', (0.74, 0.26, 0.12), panel, 0.04, (0, 0, 0.62), parent=vf)
    kit.hull('Tally lamp', (0.32, 0.15, 0.17), 0.6, 0.6, red, vf, (0, -0.02, 0.74))
    small = kit.hull('Tally front', (0.12, 0.05, 0.07), 0.6, 0.6, red, cam, (0.40, -0.94, 0.62))
    halo, level = kit.glow('Tally glow', RED, 2.3, None, power=2.5, peak=0.0)

    # Pan head, column and two pan bars with rubber grips.
    kit.lathe('Pan plate', [(0, -0.10), (0.62, -0.10), (0.66, -0.06), (0.66, 0.06), (0.62, 0.10), (0, 0.10)], dark, root, 96, (0, 0.85, 0.36), (0, 90, 0))
    b('Cradle', (0.95, 1.10, 0.22), panel, 0.07, (0, 0.85, 0.50), parent=root)
    for sx in (-1, 1):
        kit.lathe('Tilt drum', [(0, -0.16), (0.30, -0.16), (0.36, -0.12), (0.38, 0.0), (0.38, 0.14), (0, 0.14)], [trim, dark], root, 64, (sx * 0.52, 0.85, 0.12), (sx * 90, 0, 0), slots=[0, 1, 1, 1, 1])
    b('Head block', (0.86, 0.90, 0.62), body, 0.12, (0, 0.85, 0.05), parent=root)
    kit.lathe('Column', [(0, 0.28), (0.50, 0.28), (0.56, 0.34), (0.56, 0.52), (0.40, 0.60), (0.34, 0.70), (0.34, 1.30), (0.44, 1.34), (0.44, 1.52), (0.34, 1.56), (0.32, 2.45), (0.50, 2.55), (0.50, 2.72), (0.30, 2.80)],
              [body, trim, dark], root, 96, (0, 0.85, 0.05), (0, -90, 0), slots=[0, 0, 0, 0, 2, 2, 1, 1, 1, 2, 0, 0, 0])
    # Rolling pedestal: low dome, yellow safety ring, three casters.
    kit.lathe('Base', [(0.30, 2.66), (0.62, 2.74), (1.15, 2.88), (1.42, 3.02), (1.50, 3.10), (1.50, 3.24), (1.40, 3.30), (0.0, 3.30)],
              [body, trim], root, 96, (0, 0.85, 0.05), (0, -90, 0), slots=[0, 0, 0, 0, 1, 0, 0])
    for a in (90, 210, 330):
        q = math.radians(a)
        kit.lathe('Caster', [(0, -0.09), (0.15, -0.09), (0.19, -0.06), (0.19, 0.06), (0.15, 0.09), (0, 0.09)], rubber, root, 32,
                  (1.18 * math.cos(q), 0.85 + 1.18 * math.sin(q), -3.36), (a, 0, 0))
    for sx in (-1, 1):
        a, z = (sx * 0.55, 1.15, 0.12), (sx * 1.20, 3.05, -0.45)
        kit.rod('Pan bar', a, z, 0.055, 0.05, metal, root)
        mid = [lerp(p, q, 0.70) for p, q in zip(a, z)]
        kit.rod('Grip', mid, [lerp(p, q, 1.04) for p, q in zip(a, z)], 0.10, 0.10, rubber, root, rim=0.03)
        kit.rod('Grip collar', [lerp(p, q, 0.66) for p, q in zip(a, z)], mid, 0.085, 0.085, trim, root, rim=0.01)
    return cam, vf, ring, zoom, red, halo, level


def build(name='tvcam'):
    s = kit.scene(FRAMES, cam_dist=30.0, samples=48, shutter=0.3, mb_steps=2)
    kit.studio([
        ((-1, -0.6, 0.5), 22, 50, WHITE, 3.4, 0.6),
        ((1, -0.1, 0.3), 10, 60, 0xFFE2A0, 5.5, 0.5),
        ((-1, 0.6, 0.1), 10, 60, 0x86A6FF, 4.5, 0.5),
        ((0, -0.4, 1), 50, 22, WHITE, 2.6, 0.7),
        ((0.3, -1, 0.25), 14, 9, WHITE, 2.2, 0.7),
    ], ambient=(0.09, 0.11, 0.17))
    kit.area((-8, -15, 10), (0, 0, 1), 6, 3600, specular=0.5)
    kit.area((11, -9, 4), (0, 0, 1), 6, 1600, 0xFFF0D0, specular=0.5)
    kit.area((9, 9, 6), (0, 0, 1), (3, 10), 3200, 0xFFD27A)
    kit.area((-9, 9, 5), (0, 0, 1), (3, 10), 2600, 0x86A6FF)

    root = kit.empty('TV camera')
    cam, vf, ring, zoom, red, halo, level = model(root)

    def turn(f):
        t = smooth(ramp(f, 0, 128)) * 0.94 + 0.06 * ramp(f, 0, FRAMES - 1)      # never fully still
        pop = out_back(ramp(f, 0, 16), 1.3)
        return {'loc': (0, 0, -0.55 - 3.0 * (1 - pop)), 'rot': (math.radians(lerp(YAW_FROM, YAW_TO, t)), math.radians(PITCH - 4 * smooth(ramp(f, 60, 149))), 0),
                'scale': max(1e-4, SCALE * pop)}
    kit.bake(root, turn, -1, FRAMES)
    kit.bake(cam, lambda f: {'rot': (0, math.radians(lerp(5, -3, smooth(ramp(f, 40, 130)))), 0)}, -1, FRAMES)
    kit.bake(ring, lambda f: {'rot': (0, 0, math.radians(RING_TURN * smooth(ramp(f, 15, 135)) - 60))}, -1, FRAMES)
    kit.bake(zoom, lambda f: {'rot': (0, 0, math.radians(-70 * smooth(ramp(f, 40, 120)) + 20))}, -1, FRAMES)

    def lamp(f):
        if f < TALLY:
            return 0.0
        if f in (TALLY + 2, TALLY + 3):
            return 0.3
        return 1.0 + 0.25 * math.exp(-(f - TALLY) / 8.0)
    kit.bsdf(red).inputs['Base Color'].default_value = kit.lin(0xB01818)
    kit.bake_value(kit.bsdf(red).inputs['Emission Strength'], lambda f: 0.02 + 0.95 * lamp(f), -1, FRAMES)
    kit.bake_value(level, lambda f: 0.62 * lamp(f), -1, FRAMES)
    for f in range(-1, FRAMES + 1):
        s.frame_set(f)
        p = vf.matrix_world @ kit.Vector((0, -0.02, 0.74))
        halo.location = p + (s.camera.location - p).normalized() * 1.2
        halo.keyframe_insert('location', frame=f)
    return s
