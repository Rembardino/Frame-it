"""End-card logo: FRAME / IT in thick bevelled letters, LIVE SPORTS TV, viewfinder brackets, REC light."""
import math

import bpy

import kit
from kit import RED, TAU, WHITE, YELLOW, lerp, out_back, out_cubic, ramp, smooth

FRAMES = 150
FIRST, STEP, FLIGHT = 1, 4, 9        # letter k leaves at FIRST + STEP*k and hits the plate FLIGHT frames later
BRACKETS = 33                        # brackets start snapping here (they lock about 8 frames later)
REC_ON, SWEEP, SWEEP_LEN = 42, 54, 20
TAG = 38                             # LIVE SPORTS TV
SIZE_1, SIZE_2, DEPTH, BEVEL = 4.05, 6.9, 1.3, 0.11
BASE_1, BASE_2, BASE_TAG = 1.78, -2.5, -3.62      # baselines
REC_AT, REC_R = (2.3, 0.0, -1.62), 0.80          # the full stop after IT
SIDE_WHITE, SIDE_YELLOW = 0x4866C8, 0xC27400
DRIFT_YAW, DRIFT_PITCH = 5.0, 2.5    # degrees


def face_material(name, front, side, sweep_sockets):
    """Front and bevel in the pure brand colour, extruded sides darker; a light band sweeps across."""
    front = [v * (0.88 if front == WHITE else 1.0) for v in kit.lin(front)[:3]] + [1]       # white keeps headroom for the bevels
    m = kit.mat(name, WHITE, 0.0, 0.22, coat=0.6, coat_rough=0.08)
    nt, b = m.node_tree, kit.bsdf(m)
    N, L = nt.nodes.new, nt.links.new
    geo, sep, tc = N('ShaderNodeNewGeometry'), N('ShaderNodeSeparateXYZ'), N('ShaderNodeTexCoord')
    L(tc.outputs['Normal'], sep.inputs[0])
    front_ness = N('ShaderNodeMapRange')                    # object normal Y: -1 = facing the camera, 0 = side
    front_ness.inputs['From Min'].default_value, front_ness.inputs['From Max'].default_value = -0.12, -0.40
    L(sep.outputs['Y'], front_ness.inputs['Value'])
    mix = N('ShaderNodeMix')
    mix.data_type = 'RGBA'
    L(front_ness.outputs['Result'], mix.inputs['Factor'])
    mix.inputs['A'].default_value, mix.inputs['B'].default_value = kit.lin(side), front
    L(mix.outputs['Result'], b.inputs['Base Color'])
    # Sweep: emission band along x + 0.35 z = position
    dot, sub, band = N('ShaderNodeVectorMath'), N('ShaderNodeMath'), N('ShaderNodeMapRange')
    dot.operation, dot.inputs[1].default_value = 'DOT_PRODUCT', (1, 0.5, 0.35)
    L(geo.outputs['Position'], dot.inputs[0])
    sub.operation = 'SUBTRACT'
    L(dot.outputs['Value'], sub.inputs[0])
    ab = N('ShaderNodeMath')
    ab.operation = 'ABSOLUTE'
    L(sub.outputs[0], ab.inputs[0])
    band.interpolation_type = 'SMOOTHSTEP'
    band.inputs['From Min'].default_value, band.inputs['From Max'].default_value = 1.1, 0.1
    L(ab.outputs[0], band.inputs['Value'])
    em = N('ShaderNodeMix')
    em.data_type = 'RGBA'
    L(band.outputs['Result'], em.inputs['Factor'])
    em.inputs['A'].default_value = (*[v * 0.30 for v in front[:3]], 1)   # base glow keeps the hue pure in the shadows
    em.inputs['B'].default_value = (1.0, 0.95, 0.8, 1) if front[2] > 0.5 else (1.0, 0.85, 0.45, 1)
    L(em.outputs['Result'], b.inputs['Emission Color'])
    b.inputs['Emission Strength'].default_value = 1.0
    sweep_sockets.append(sub.inputs[1])
    return m


def slam(o, start, spin):
    home = o.location.copy()

    def fn(f):
        t = ramp(f, start, start + FLIGHT)
        e = t * t * t                                        # accelerates into the plate
        hit = f - (start + FLIGHT)
        punch = -0.45 * math.exp(-hit / 3.0) * math.cos(hit * 0.9) if hit >= 0 else 0     # recoil in depth
        squash = 0.10 * math.exp(-hit / 3.0) * math.cos(hit * 0.9) if hit >= 0 else 0
        hidden = f < start
        return {
            'loc': (home.x + lerp(0.25 * home.x, 0, e), home.y + lerp(-30, 0, e) - punch, home.z + lerp(3.0, 0, e)),
            'rot': (math.radians(spin) * (1 - e), math.radians(-70) * (1 - e), math.radians(spin * 0.4) * (1 - e)),
            'scale': 0.0001 if hidden else (1 + squash, 1 - squash, 1 + squash),
        }
    kit.bake(o, fn, -1, FRAMES)


def build(name='logo'):
    s = kit.scene(FRAMES, cam_dist=34.0, samples=48, shutter=0.35, mb_steps=8)
    kit.studio([
        ((-1, -0.35, 0.5), 12, 50, WHITE, 5.0, 0.5),
        ((1, 0.15, 0.2), 11, 60, 0xFFE2A0, 5.0, 0.5),
        ((0, -0.35, 1), 60, 16, WHITE, 5.0, 0.6),
        ((0, -0.1, -1), 60, 18, 0x4B7BFF, 2.6, 0.7),
        ((0.25, -1, 0.75), 26, 9, WHITE, 1.2, 0.9),
    ], ambient=(0.05, 0.06, 0.10))
    kit.area((-7, -16, 12), (0, 0, 0), 5, 1080, specular=0.2)
    kit.area((9, -14, 2), (0, 0, 0), 6, 400, 0xFFF0CC, specular=0.0)
    kit.area((-9, 7, 6), (0, 0, 1), (3, 10), 1800, 0x86A6FF)
    kit.area((9, 7, 6), (0, 0, 1), (3, 10), 1800, 0xFFD58A)

    root = kit.empty('Logo')
    sweeps = []
    white = face_material('Letter white', WHITE, SIDE_WHITE, sweeps)
    yellow = face_material('Letter yellow', YELLOW, SIDE_YELLOW, sweeps)
    metal = kit.mat('Bracket', YELLOW, 0.0, 0.25, coat=0.5, emit=0.35)
    red = kit.mat('REC', RED, 0.0, 0.18, coat=1.0)
    chrome = kit.mat('Bezel', 0x8A93B5, 1.0, 0.2)

    line1 = kit.split_letters(kit.text('FRAME', SIZE_1, DEPTH, BEVEL, white, root, 1.03))
    line2 = kit.split_letters(kit.text('IT', SIZE_2, DEPTH, BEVEL, yellow, root, 1.05))
    assert (len(line1), len(line2)) == (5, 2), 'letters must be one loose part each'
    for o in line1:
        o.location.z += BASE_1
        o.location.x -= 0.06
    for o in line2:
        o.location.z += BASE_2
        o.location.x -= 0.95
    for k, o in enumerate(line1 + line2):
        slam(o, FIRST + STEP * k, (40, -55, 30, -40, 60, -50, 45)[k])

    tag = kit.text('LIVE SPORTS TV', 1.06, 0.22, 0.02, kit.mat('Tag', WHITE, 0, 0.3, emit=0.55), root, 1.3)
    kit.bake(tag, lambda f: {'loc': (0, 0.2, BASE_TAG - 1.2 * (1 - out_cubic(ramp(f, TAG, TAG + 12)))),
                             'scale': max(1e-4, out_back(ramp(f, TAG, TAG + 12), 1.2))}, -1, FRAMES)

    # Viewfinder brackets: L shapes that snap in from outside.
    bx, bz, arm, t = 4.22, 4.5, 1.5, 0.27
    for sx in (-1, 1):
        for sz in (-1, 1):
            pts = [(0, 0), (-arm, 0), (-arm, -t), (-t, -t), (-t, -arm), (0, -arm)]
            o = kit.outline('Bracket', [(x * sx, z * sz) for x, z in (pts if sx * sz > 0 else pts[::-1])], 0.42, 0.06, metal, root)

            def fn(f, sx=sx, sz=sz):
                a = out_back(ramp(f, BRACKETS, BRACKETS + 10), 2.6)
                return {'loc': (sx * lerp(bx + 4.5, bx, a), lerp(-5, 0, a), sz * lerp(bz + 6.5, bz, a) + 0.22),
                        'scale': 1e-4 if f < BRACKETS else 1}
            kit.bake(o, fn, -1, FRAMES)

    # REC light: the full stop of the name.
    rec = kit.empty('REC', root)
    r = REC_R
    kit.sphere('REC sphere', r * 0.8, red, rec)
    kit.lathe('REC ring', [(r * 0.80, 0.16), (r * 0.80, -0.10), (r * 0.86, -0.22), (r * 0.97, -0.18), (r, 0.0), (r * 0.97, 0.2)], chrome, rec, 96)
    halo, level = kit.glow('REC glow', RED, r * 3.0, rec, power=2.8, peak=0.0)
    halo.location.y = 0.75
    kit.bake(rec, lambda f: {'loc': REC_AT, 'scale': max(1e-4, out_back(ramp(f, BRACKETS + 1, BRACKETS + 11), 2.2))}, -1, FRAMES)

    def light(f):
        if f < REC_ON:
            return 0.04
        flick = 0.35 if f in (REC_ON + 2, REC_ON + 3) else 1.0                                  # it strikes like a lamp
        return flick * (0.80 + 0.20 * math.cos(TAU * (f - REC_ON) / 60))
    kit.bake_value(kit.bsdf(red).inputs['Emission Strength'], lambda f: 1.0 * light(f), -1, FRAMES)
    kit.bake_value(level, lambda f: 0.62 * light(f) if f >= REC_ON else 0.0, -1, FRAMES)

    for sock in sweeps:
        kit.bake_value(sock, lambda f: lerp(-9, 9, smooth(ramp(f, SWEEP - SWEEP_LEN / 2, SWEEP + SWEEP_LEN))), -1, FRAMES)

    def drift(f):
        w = TAU * (f - 60) / 180
        k = smooth(ramp(f, 30, 75))
        shake = 0.07 * sum(math.exp(-(f - h) / 2.5) * math.cos((f - h) * 1.7) for h in [FIRST + FLIGHT + STEP * i for i in range(7)] if f >= h)
        return {'loc': (0, 0, -0.22 - shake * 0.8),
                'rot': (math.radians(lerp(-9, 0, smooth(ramp(f, 0, 60))) + DRIFT_YAW * math.sin(w) * k), math.radians(3 + DRIFT_PITCH * math.sin(w * 0.7 + 1) * k), 0),
                'scale': lerp(1.0, 1.035, smooth(ramp(f, 40, FRAMES)))}
    kit.bake(root, drift, -1, FRAMES)
    return s


def quality(f):
    return (48, 8) if f < 48 else (48, 1)
