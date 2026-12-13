"""Seven sports burst out of the centre towards the lens, then orbit in a ring around an empty middle."""
import math

import bmesh
import bpy
import numpy as np

import kit
from kit import NAVY, TAU, WHITE, YELLOW, lerp, out_back, out_cubic, ramp, smooth

FRAMES = 150
FLIGHT, STAGGER = 50, 1.4                # frames from the centre to the ring, delay between objects
RING = (3.62, 6.75)                      # half width and half height of the ring
TILT = 1.3                               # the sides of the ring are further away than top and bottom
CLOSE_UP = 13.5                          # how far towards the lens the burst travels
ORBIT = 0.062                            # share of the ring travelled per second, once settled
SIZE = {'football': 1.36, 'tennis': 1.12, 'glove': 1.42, 'basketball': 1.42, 'golf': 1.05, 'helmet': 1.42, 'volleyball': 1.36}
TEX = (2048, 1024)


# ---------------------------------------------------------------- painted balls
def smoothstep(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def rgb(c):
    return np.array([((c >> s) & 255) / 255 for s in (16, 8, 0)], np.float32)


def blend(mask, a, b):
    return a * (1 - mask[..., None]) + b * mask[..., None]


def football(d):
    g = (1 + 5 ** 0.5) / 2
    v = np.array([(0, s, t * g) for s in (-1, 1) for t in (-1, 1)], np.float64)
    v = np.concatenate([v, v[:, [1, 2, 0]], v[:, [2, 0, 1]]])
    v /= np.linalg.norm(v[0])
    faces = [(a, b, c) for a in range(12) for b in range(a) for c in range(b) if min(v[a] @ v[b], v[b] @ v[c], v[a] @ v[c]) > 0.4]
    hexa = np.array([v[list(f)].sum(0) for f in faces])
    hexa /= np.linalg.norm(hexa, axis=1)[:, None]
    score = np.concatenate([d @ v.T.astype(np.float32) / 2.32744, d @ hexa.T.astype(np.float32) / 2.26728], -1) * 2.3
    top = np.argmax(score, -1)
    s2 = np.partition(score, -2, -1)
    gap = s2[..., -1] - s2[..., -2]
    seam = 1 - smoothstep(gap, 0.004, 0.016)
    col = blend((top < 12).astype(np.float32), rgb(0xF3F5FA), rgb(0x101A4A))
    return blend(seam * 0.75, col, rgb(0x2A3048)), smoothstep(gap, 0.0, 0.06)


def basketball(d):
    x, z = np.abs(d[..., 0]), np.abs(d[..., 2])
    gap = np.minimum(np.minimum(x, z), np.abs(x - 0.66) * 1.33)
    seam = 1 - smoothstep(gap, 0.016, 0.026)
    return blend(seam, np.broadcast_to(rgb(0xE8651C), d.shape), rgb(0x14100F)), smoothstep(gap, 0.008, 0.045)


def tennis(d):
    t = np.linspace(0, TAU, 900, endpoint=False)
    c = np.stack([0.75 * np.cos(t) + 0.25 * np.cos(3 * t), 0.75 * np.sin(t) - 0.25 * np.sin(3 * t), 0.866 * np.sin(2 * t)], -1).astype(np.float32)
    near = np.stack([(row @ c.T).max(-1) for row in d])
    gap = np.arccos(np.clip(near, -1, 1))
    seam = 1 - smoothstep(gap, 0.050, 0.066)
    return blend(seam, np.broadcast_to(rgb(0xCDE82B), d.shape), rgb(0xF4F6EE)), smoothstep(gap, 0.035, 0.09)


def volleyball(d):
    a = np.abs(d)
    face = np.argmax(a, -1)
    main = np.take_along_axis(a, face[..., None], -1)[..., 0]
    across = np.take_along_axis(d, ((face + 1) % 3)[..., None], -1)[..., 0]
    along = np.take_along_axis(a, ((face + 2) % 3)[..., None], -1)[..., 0]
    u = np.arctan(across / main) / (math.pi / 4)
    strip = np.clip(np.floor((u + 1) * 1.5), 0, 2).astype(int)
    gap = np.minimum(np.minimum(np.abs(u - 1 / 3), np.abs(u + 1 / 3)), np.minimum(1 - np.abs(u), 1 - np.arctan(along / main) / (math.pi / 4)))
    cols = np.stack([rgb(0x1D46C8), rgb(0xF6F7FB), rgb(YELLOW)])
    return blend((1 - smoothstep(gap, 0.008, 0.030)) * 0.6, cols[(strip + face) % 3], rgb(0x1A2040)), smoothstep(gap, 0.0, 0.11)


def golf(d):
    n = 340
    k = np.arange(n) + 0.5
    ph, zz = k * math.pi * (3 - 5 ** 0.5), 1 - 2 * k / n
    c = np.stack([np.sqrt(1 - zz ** 2) * np.cos(ph), np.sqrt(1 - zz ** 2) * np.sin(ph), zz], -1).astype(np.float32)
    ang = np.arccos(np.clip(np.stack([(row @ c.T).max(-1) for row in d]), -1, 1))
    dent = 1 - smoothstep(ang, 0.045, 0.094)
    return blend(dent * 0.16, np.broadcast_to(rgb(0xF7F8FC), d.shape), rgb(0x8FA0C8)), 1 - dent


def ball(name, paint, radius, rough, coat, height, grain=None, sheen=0.0):
    """Sphere painted through an equirectangular map looked up with the object coordinates (no UV, no poles)."""
    col, h = paint(kit.directions(*TEX))
    m = kit.mat(name, WHITE, 0, rough, coat, coat_rough=0.12)
    nt, b = m.node_tree, kit.bsdf(m)
    N, L = nt.nodes.new, nt.links.new
    tc, a, e = N('ShaderNodeTexCoord'), N('ShaderNodeTexEnvironment'), N('ShaderNodeTexEnvironment')
    a.image = kit.image(name + ' colour', np.asarray(col, np.float32))
    e.image = kit.image(name + ' height', np.asarray(h, np.float32), non_color=True)
    L(tc.outputs['Object'], a.inputs['Vector'])
    L(tc.outputs['Object'], e.inputs['Vector'])
    L(a.outputs['Color'], b.inputs['Base Color'])
    sock = e.outputs['Color']
    if grain:
        v, add = N('ShaderNodeTexVoronoi') if grain[2] == 'pebble' else N('ShaderNodeTexNoise'), N('ShaderNodeMath')
        v.inputs['Scale'].default_value = grain[0]
        add.operation = 'MULTIPLY_ADD'
        L(tc.outputs['Object'], v.inputs['Vector'])
        L(v.outputs[0], add.inputs[0])
        add.inputs[1].default_value = grain[1]
        L(e.outputs['Color'], add.inputs[2])
        sock = add.outputs[0]
    kit.bump(m, sock, 0.9, height)
    b.inputs['Sheen Weight'].default_value = sheen
    return kit.sphere(name, radius, m, None, u=128, v=64)


# ---------------------------------------------------------------- glove and helmet
def glove():
    root = kit.empty('glove')
    red = kit.mat('Red leather', 0xE0161C, 0, 0.30, coat=0.7, coat_rough=0.14)
    kit.noise_bump(red, 14, 0.10, 0.02)
    white = kit.mat('Glove white', 0xF2F4FA, 0, 0.4, coat=0.3)
    navy = kit.mat('Glove navy', 0x14205A, 0, 0.4, coat=0.4)
    yellow = kit.mat('Glove yellow', YELLOW, 0, 0.4, emit=0.1)

    def mitt(c):
        up = kit.clamp((c.z + 0.78) / 1.56)
        k = 0.80 + 0.24 * math.sin(min(1, up * 1.25) * math.pi / 2)           # narrow wrist, full knuckles
        c.x *= k
        c.y = c.y * (0.80 + 0.25 * up) - 0.30 * smooth((up - 0.35) / 0.65)     # the fingers curl forward
        if c.y < -0.25:                                                        # soft fold between fingers and palm
            c.y += 0.10 * math.exp(-((c.z + 0.06) / 0.10) ** 2)
        return c
    kit.hull('Mitt', (0.66, 0.56, 0.78), 0.86, 0.86, red, root, (0, 0, 0.28), mitt, 128, 96)

    def thumb(c):
        c.x += 0.16 * (c.z / 0.5) ** 2
        return c
    kit.place(kit.hull('Thumb', (0.21, 0.25, 0.50), 0.9, 0.95, red, root, (0, 0, 0), thumb), (-0.62, -0.26, 0.12), (0, 8, -15))
    cuff = [(0.40, -0.42), (0.46, -0.44), (0.47, -0.50), (0.47, -0.56), (0.46, -0.58), (0.49, -0.60), (0.50, -0.64), (0.50, -0.86), (0.49, -0.90), (0.46, -0.91), (0.48, -0.94), (0.49, -1.10), (0.46, -1.14), (0.38, -1.12), (0.36, -0.7)]
    c = kit.lathe('Cuff', [(r, -z) for r, z in cuff], [red, white, navy, yellow], root, 96, (0, 0, 0.16), (0, -90, 0), slots=[1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 1, 1])
    c.scale = (1.0, 1.0, 0.92)
    return root


def helmet():
    root = kit.empty('helmet')
    shell = kit.mat('Helmet yellow', YELLOW, 0, 0.24, coat=1.0, emit=0.10)
    navy = kit.mat('Helmet navy', 0x14205A, 0, 0.3, coat=1.0)
    foam = kit.mat('Foam', 0x0B0E1A, 0, 0.7)
    strap = kit.mat('Strap', 0x0B0E1A, 0, 0.55)
    NU, NV = 26, 22                                                             # across, front to back

    def point(i, j, k=1.0):
        a, t = math.radians(lerp(-12, 192, i / NU)), math.radians(lerp(0, 180, j / NV))
        s = max(0, math.sin(t)) ** 0.72
        y = -math.cos(t)
        x, z = 0.74 * math.cos(a) * s, 0.74 * math.sin(a) * s
        x *= 1 - 0.16 * max(0, y) ** 2
        z += 0.10 * max(0, y) * max(0, math.sin(a)) + (0.14 * y * y if math.sin(a) < 0.05 else 0)      # raised brow and neck line
        return (x * k, y * 1.04 * k, z * k)
    # Elongated vents between the ribs: (first column, last column, first row, last row)
    vents = [(12, 14, 3, 8), (12, 14, 10, 18), (9, 11, 2, 7), (15, 17, 2, 7), (9, 11, 9, 14), (15, 17, 9, 14), (9, 11, 16, 20), (15, 17, 16, 20),
             (6, 8, 4, 10), (18, 20, 4, 10), (6, 8, 12, 18), (18, 20, 12, 18), (3, 5, 7, 12), (21, 23, 7, 12), (3, 5, 14, 18), (21, 23, 14, 18)]
    bm = bmesh.new()
    grid = [[bm.verts.new(point(i, j)) for j in range(NV + 1)] for i in range(NU + 1)]
    for i in range(NU):
        for j in range(NV):
            if any(a <= i < b and c <= j < d for a, b, c, d in vents):
                continue
            f = bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
            f.material_index = 1 if i < 2 or i >= NU - 2 else 0
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-3)
    o = kit.obj('Shell', bm, [shell, navy], root, 0)
    if sum(p.normal.dot(p.center) for p in o.data.polygons) < 0:
        o.data.flip_normals()
    sol = o.modifiers.new('Thickness', 'SOLIDIFY')
    sol.thickness, sol.offset = 0.085, -1
    sub = o.modifiers.new('Smooth', 'SUBSURF')
    sub.levels = sub.render_levels = 2
    o.data.shade_smooth()
    bm = bmesh.new()
    grid = [[bm.verts.new(point(i, j, 0.85)) for j in range(NV + 1)] for i in range(NU + 1)]
    for i in range(NU):
        for j in range(NV):
            bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-3)
    kit.obj('Liner', bm, foam, root, 180)
    for sx in (-1, 1):
        kit.tube('Strap front', [(sx * 0.66, -0.42, -0.02), (sx * 0.60, -0.30, -0.38), (sx * 0.42, -0.20, -0.72), (sx * 0.06, -0.16, -0.92)], 0.028, strap, root)
        kit.tube('Strap rear', [(sx * 0.62, 0.48, -0.02), (sx * 0.60, 0.10, -0.34), (sx * 0.52, -0.22, -0.54)], 0.026, strap, root)
    kit.box('Buckle', (0.20, 0.08, 0.10), navy, 0.025, root, (0, -0.16, -0.93))
    return root


# ---------------------------------------------------------------- choreography
def ring_point(share):
    """Point of the ellipse at a share of its perimeter (even spacing), clockwise from the top."""
    a = np.linspace(0, TAU, 2001)
    x, z = RING[0] * np.sin(a), RING[1] * np.cos(a)
    s = np.concatenate([[0], np.cumsum(np.hypot(np.diff(x), np.diff(z)))])
    q = np.interp((share % 1.0) * s[-1], s, a)
    return RING[0] * math.sin(q), RING[1] * math.cos(q)


def build(name='balls'):
    s = kit.scene(FRAMES, cam_dist=32.0, samples=48, shutter=0.35, mb_steps=8)
    kit.studio([
        ((-0.8, -0.8, 0.9), 24, 24, WHITE, 3.2, 0.7),
        ((1, 0.1, 0.25), 11, 60, 0xFFE2A0, 5.0, 0.5),
        ((-1, 0.4, 0.0), 11, 60, 0x9DB8FF, 4.5, 0.5),
        ((0, -0.2, 1), 45, 20, WHITE, 2.0, 0.8),
    ], ambient=(0.16, 0.18, 0.25))
    kit.area((-9, -18, 14), (0, 0, 0), 7, 5200, specular=0.6)
    kit.area((10, 10, 6), (0, 0, 0), (3, 14), 4200, 0xFFD27A)
    kit.area((-10, 10, 2), (0, 0, 0), (3, 14), 3600, 0x86A6FF)

    things = {
        'football': lambda: ball('football', football, 1, 0.30, 0.6, 0.035),
        'tennis': lambda: ball('tennis', tennis, 1, 0.85, 0.0, 0.03, (70, 0.55, 'fuzz'), 0.5),
        'glove': glove,
        'basketball': lambda: ball('basketball', basketball, 1, 0.48, 0.15, 0.03, (75, 0.45, 'pebble')),
        'golf': lambda: ball('golf', golf, 1, 0.22, 0.8, 0.05),
        'helmet': helmet,
        'volleyball': lambda: ball('volleyball', volleyball, 1, 0.36, 0.4, 0.045),
    }
    rest = {'glove': (-14, 6, -16), 'helmet': (-38, 14, 6)}                    # flattering angle when they settle (yaw, pitch, roll)
    for k, (key, make) in enumerate(things.items()):
        o = make()
        start = k * STAGGER

        def fn(f, k=k, key=key, start=start):
            t = ramp(f, start, start + FLIGHT)
            turn = k / 7 + ORBIT / 60 * (f - 60) - 0.13 * (1 - out_cubic(t))        # spirals into its place
            x, z = ring_point(turn)
            r = out_back(min(1, t * 1.15), 1.35)
            near = math.sin(math.pi * t ** 0.62) ** 1.6                              # towards the lens and back
            size = SIZE[key] * out_back(ramp(f, start, start + 12), 1.2)
            spin = (1 - out_cubic(t)) * (1 if k % 2 else -1)
            if key in rest:
                y0, p0, r0 = rest[key]
                rot = (y0 + 620 * spin + 12 * math.sin(f / 23 + k), p0 + 400 * spin + 7 * math.sin(f / 19 + k), r0 + 90 * spin)
            else:
                rot = (40 * k + 700 * spin + 0.75 * f, 25 * k + 500 * spin, 18 + 0.35 * f)
            return {'loc': (x * r, TILT * (x / RING[0]) ** 2 - CLOSE_UP * near, z * r), 'rot': [math.radians(v) for v in rot], 'scale': max(1e-4, size if f > start else 0)}
        kit.bake(o, fn, -1, FRAMES)
    return s


def quality(f):
    return (48, 8) if f < 62 else (48, 1)
