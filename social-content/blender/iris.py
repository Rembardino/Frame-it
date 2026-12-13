"""Scene transition: camera aperture of 9 blades. Opaque at 18-21, empty at 39 (and at 0)."""
import math

from mathutils import Matrix, Vector

import kit
from kit import TAU, WHITE, YELLOW, lerp, ramp, smooth

FRAMES, BLADES = 40, 9
CLOSED, REOPEN, EMPTY = 18, 21, 38        # shut from CLOSED to REOPEN (included), nothing on canvas from EMPTY on
PIVOT = 17.0                              # blade hinges, far outside the canvas (half diagonal = 11 units)
OPEN_ANGLE, SHUT_ANGLE = 45.0, -1.6       # degrees of blade rotation; below 0 the blades overlap in the centre
TILT, TILT_AXIS = 7.0, 35.0               # each blade lies under the next one; axis 35 degrees from its hinge keeps the order right
TIP = 0.45                                # how far a blade reaches past the centre when shut
SWIRL = 42.0                              # rotation of the whole diaphragm while it works
STEEL, EDGE_W = 0x1B2447, 0.20


def aperture(f):
    """1 = open (out of the canvas), 0 = shut."""
    if f <= CLOSED:
        t = ramp(f, 0, CLOSED)
        return 1 - t ** 1.45
    t = ramp(f, REOPEN, EMPTY)
    return t ** 1.9


def blade_outline():
    """(x, y) in the blade plane: edge along y = 0 from beyond the centre to the hinge, slightly curved, body on y > 0."""
    return [(-TIP, 0.0), (19.5, 0.0), (20.0, 5.0), (16.0, 12.5), (9.0, 15.5), (1.0, 14.5), (-6.0, 8.0), (-6.0, (6.0 - TIP) * 0.7)]


def plate(name, pts, z0, z1, bevel, material, parent):
    """Flat plate in the XZ plane with a chamfer towards the camera."""
    import bmesh
    bm = bmesh.new()
    cx, cz = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)

    def ring(y, k):
        out = []
        n = len(pts)
        for i in range(n):
            a, b, c = pts[i - 1], pts[i], pts[(i + 1) % n]
            e1, e2 = (b[0] - a[0], b[1] - a[1]), (c[0] - b[0], c[1] - b[1])
            l1, l2 = math.hypot(*e1), math.hypot(*e2)
            n1, n2 = (-e1[1] / l1, e1[0] / l1), (-e2[1] / l2, e2[0] / l2)
            m = (n1[0] + n2[0], n1[1] + n2[1])
            q = k / max(0.3, (1 + n1[0] * n2[0] + n1[1] * n2[1]))
            out.append(bm.verts.new((b[0] + m[0] * q, y, b[1] + m[1] * q)))
        return out
    r = [ring(z1, 0), ring(z0 + bevel, 0), ring(z0, bevel)]
    for a, b in zip(r, r[1:]):
        for i in range(len(pts)):
            j = (i + 1) % len(pts)
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(r[0])
    bm.faces.new(r[-1])
    return kit.obj(name, bm, material, parent, 20)


def build(name='iris'):
    s = kit.scene(FRAMES, cam_dist=40.0, samples=48, shutter=0.35, mb_steps=8)
    kit.studio([
        ((-0.6, -1, 0.7), 30, 22, 0xDDE6FF, 2.0, 0.9),
        ((0.8, -1, -0.5), 22, 16, 0x5E86FF, 2.6, 0.9),
        ((0.9, -0.7, 0.8), 18, 30, 0xFFE3A0, 2.4, 0.8),
        ((-1, -0.3, -0.6), 14, 40, WHITE, 1.5, 0.8),
    ], ambient=(0.05, 0.06, 0.10))
    kit.area((-10, -16, 14), (0, 0, 0), 7, 5200, specular=0.6)
    kit.area((13, -12, -8), (0, 0, 0), 7, 2600, 0x7F9CFF, specular=0.6)

    steel = kit.mat('Blade steel', STEEL, 0.8, 0.30)
    kit.noise_bump(steel, 3.0, 0.10, 0.02, (0.25, 1, 14))                       # brushed along the blade
    edge = kit.mat('Yellow edge', YELLOW, 0.0, 0.3, emit=0.5)
    groove = kit.mat('Groove', 0x060A1C, 0.3, 0.5)
    screw = kit.mat('Screw', 0x8C97BE, 1.0, 0.25)

    whole = kit.empty('Diaphragm')
    pts = blade_outline()
    strip = [(-TIP, 0.0), (19.5, 0.0), (19.5, EDGE_W), (-TIP - EDGE_W / 0.7, EDGE_W)]
    for k in range(BLADES):
        hub = kit.empty(f'Blade {k + 1} axis', whole)
        hub.rotation_mode = 'ZXY'
        hub.rotation_euler = (0, -TAU * k / BLADES, 0)
        lean = kit.empty('Tilt', hub)
        a = math.radians(TILT_AXIS)
        lean.matrix_local = Matrix.Rotation(math.radians(-TILT), 4, Vector((math.cos(a), 0, math.sin(a))))
        hinge = kit.empty('Hinge', lean)
        body = kit.empty('Offset', hinge)
        body.location.x = -PIVOT
        plate('Blade', pts, -0.03, 0.03, 0.02, steel, body)
        plate('Edge', strip, -0.085, -0.02, 0.035, edge, body)
        for a, w in ((0.46, 0.035), (2.1, 0.05)):
            plate('Groove', [(-0.4, a), (15.5, a), (15.5, a + w), (-0.4, a + w)], -0.034, 0.0, 0.002, groove, body)
        for x in (2.6, 5.0, 7.4, 9.8, 12.2):
            o = kit.lathe('Screw', [(0, -0.075), (0.10, -0.075), (0.135, -0.055), (0.15, -0.02)], screw, body, 24, (x, 0, 1.28))
            kit.box('Slot', (0.2, 0.02, 0.035), groove, 0, body, (x, -0.076, 1.28), (0, 0, 35 * x))
        kit.bake(hinge, lambda f: {'loc': (PIVOT, 0, 0), 'rot': (0, 0, math.radians(lerp(SHUT_ANGLE, OPEN_ANGLE, aperture(f))))}, -1, FRAMES)

    def swirl(f):
        bump = math.exp(-max(0, f - CLOSED) / 2.0) if f >= CLOSED else 0
        return {'rot': (0, 0, math.radians(-SWIRL * (1 - aperture(f)) if f <= CLOSED else -SWIRL - SWIRL * aperture(f))),
                'scale': 1 + 0.025 * bump * math.cos((f - CLOSED) * 1.2)}
    kit.bake(whole, swirl, -1, FRAMES)
    kit.bake_value(kit.bsdf(edge).inputs['Emission Strength'], lambda f: 0.45 + 0.35 * math.exp(-abs(f - CLOSED - 1) / 2.5), -1, FRAMES)
    return s
