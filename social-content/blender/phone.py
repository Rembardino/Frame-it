"""Generic smartphone held landscape, display area = hole (alpha 0). phone_gloss = only the reflection on the glass."""
import json
import math
import os

import bpy
from mathutils import Vector

import kit
from kit import TAU, lerp, ramp, smooth

FRAMES, LAND = 300, 48          # the drift 48..299 is one full period, so that part loops
CENTRE = (-0.12, 0.0, (0.5 - 0.47) * 19.2)
DISPLAY_W = 9.95                # units on the Y = 0 plane (1 unit = 100 px)
DISPLAY_H = DISPLAY_W * 1080 / 2340
BEZEL, THICK, CORNER = 0.19, 0.56, 0.52   # such a corner hides the square corners of the picture underneath
HOLE_INSET = 0.012              # the hole is about 1 px smaller than the quad in screen.json: no hairline gaps
PUNCH_HOLE = True               # front camera dot
REST = (-20.0, 8.5, -1.5)       # settled yaw, pitch, roll in degrees
SPIN = 252.0                    # degrees of yaw travelled while flying in (starts edge-on)
DRIFT = (5.0, 2.6, 0.6)         # yaw, pitch, roll amplitude in degrees
GLOSS_ALPHA = 0.17


def pose(f):
    w = TAU * (f - LAND) / (FRAMES - LAND)
    k = smooth(f / LAND)
    yaw = REST[0] + DRIFT[0] * math.sin(w) * k
    pitch = REST[1] + DRIFT[1] * math.cos(w) * k
    roll = REST[2] + DRIFT[2] * math.sin(w + 0.9) * k
    turn = kit.out_back(ramp(f, 0, 46), 1.15)
    fly = kit.out_back(ramp(f, 0, 40), 1.25)
    tilt = 1 - kit.out_back(ramp(f, 0, 47), 1.5)
    return {
        'loc': (CENTRE[0] + lerp(-4.5, 0, fly), lerp(9, 0, fly), CENTRE[2] + lerp(-18.5, 0, fly) + 0.05 * math.sin(w + 2) * k),
        'rot': [math.radians(a) for a in (yaw - SPIN * (1 - turn), pitch - 26 * tilt, roll - 38 * tilt)],
    }


def quality(f):
    """(samples, motion blur steps): the spin needs many steps, the drift none."""
    return (48, 12) if f <= LAND else (32, 1)


def build(name='phone'):
    s = kit.scene(FRAMES, cam_dist=27.0, samples=32, shutter=0.3, mb_steps=8)
    gloss = name == 'phone_gloss'
    kit.studio([
        ((-1, -0.25, 0.25), 13, 60, 0xFFFFFF, 5.5, 0.5),     # tall strip, left
        ((1, 0.1, 0.1), 10, 60, 0xFFE9A8, 6.0, 0.5),         # warm strip, right
        ((0, -0.15, 1), 60, 16, 0xDCE8FF, 4.5, 0.5),         # overhead
        ((0.2, 0.3, -1), 60, 14, 0x3D6BFF, 2.0, 0.6),        # blue kick from below
        ((0, 1, -0.3), 55, 13, 0xE8EEFF, 1.5, 0.9),          # behind the phone: seen by the lower side of the frame
        ((0.5, -1, 0.55), 16, 9, 0xFFFFFF, 1.4, 0.8),        # soft window behind the camera
    ], ambient=(0.035, 0.045, 0.08))
    kit.area((-9, -10, 9), (0, 0, 0), 5, 1400)
    kit.area((10, 6, 5), (0, 0, 0), (2, 8), 1800, 0xFFDC7A)
    kit.area((-10, 7, -2), (0, 0, 0), (2, 8), 1200, 0x6C93FF)

    root = kit.empty('Phone')
    W, H = DISPLAY_W + 2 * BEZEL, DISPLAY_H + 2 * BEZEL
    front = -THICK / 2
    titan = kit.mat('Titanium', 0xB9BCC4, 0.95, 0.27)
    kit.noise_bump(titan, 30, 0.05, 0.004, (0.3, 8, 8))
    band = kit.mat('Antenna band', 0x8D9098, 0.2, 0.45)
    glass = kit.mat('Bezel glass', 0x020308, 0.0, 0.12, spec=0.25)
    back = kit.mat('Back glass', 0x101C4A, 0.0, 0.38, spec=0.2)
    dark = kit.mat('Dark', 0x05060A, 0.0, 0.35)
    lens = kit.mat('Lens', 0x05070F, 0.2, 0.04, coat=1.0)
    bronze = kit.mat('Lens ring', 0xC9CCD6, 1.0, 0.18)

    # Frame: flat titanium band with two chamfers, then the back glass and the bezel ring.
    t = THICK / 2
    kit.slab('Frame', W, H, CORNER, [(0.09, -t), (0.035, -t + 0.012), (0.008, -t + 0.05), (0, -t + 0.1),
                                     (0, t - 0.1), (0.008, t - 0.05), (0.035, t - 0.012), (0.09, t)],
             titan, root, 20, (False, False), 50)
    kit.slab('Back', W, H, CORNER, [(0.09, t - 0.004), (0.12, t + 0.004), (0.2, t + 0.008)], back, root, 20, (False, True))
    r_out, r_in = CORNER, CORNER - BEZEL
    import bmesh
    bm = bmesh.new()
    hw, hh = DISPLAY_W - 2 * HOLE_INSET, DISPLAY_H - 2 * HOLE_INSET
    a = [bm.verts.new((x, front, z)) for x, z in kit.round_rect(W - 0.17, H - 0.17, r_out - 0.085, 20)]
    b = [bm.verts.new((x, front, z)) for x, z in kit.round_rect(hw, hh, r_in, 20)]
    for k in range(len(a)):
        j = (k + 1) % len(a)
        bm.faces.new((a[k], b[k], b[j], a[j]))
    kit.obj('Bezel', bm, glass, root, 0)
    bm = bmesh.new()
    bm.faces.new([bm.verts.new((x, front, z)) for x, z in kit.round_rect(hw, hh, r_in, 20)])
    display = kit.obj('Display', bm, kit.holdout(), root, 0)
    if PUNCH_HOLE:
        kit.lathe('Front camera', [(0, front - 0.004), (0.045, front - 0.004), (0.10, front - 0.003), (0.105, front)], [dark, lens], root, 40,
                  (-DISPLAY_W / 2 + 0.36, 0, 0), slots=[1, 0, 0])

    # Edge details: buttons on the long side, port and speaker on the short one, antenna bands.
    for x, l in ((2.0, 1.15), (-0.2, 0.62), (-1.0, 0.62)):
        kit.box('Button', (l, 0.17, 0.09), titan, 0.04, root, (x, 0, H / 2 + 0.012))
    kit.box('Port', (0.03, 0.15, 0.62), dark, 0.014, root, (W / 2 - 0.008, 0, 0))
    for k in range(5):
        for sgn in (-1, 1):
            kit.lathe('Speaker hole', [(0, 0), (0.045, 0)], dark, root, 16, (W / 2 + 0.003, 0, sgn * (0.62 + 0.17 * k)), (90, 0, 0))
    for x in (-W / 2 + 1.0, W / 2 - 1.0):
        for z in (-1, 1):
            kit.box('Antenna', (0.07, THICK - 0.18, 0.02), band, 0, root, (x, 0, z * (H / 2 - 0.006)))
    # Camera island on the back: a pill with three generic lenses (seen during the spin).
    isle = kit.empty('Island', root)
    isle.location = (W / 2 - 1.15, t, 0)
    kit.slab('Pill', 1.25, 3.3, 0.6, [(0.0, 0.0), (0.0, 0.12), (0.05, 0.17)], back, isle, 16, (False, True))
    for z in (-0.98, 0, 0.98):
        kit.lathe('Lens', [(0.40, 0.15), (0.40, 0.24), (0.36, 0.27), (0.31, 0.27), (0.29, 0.22), (0, 0.22)], [bronze, lens, dark], isle, 48,
                  (0, 0, z), slots=[0, 0, 0, 2, 1])

    kit.bake(root, pose, -1, FRAMES)

    if gloss:
        hold = kit.holdout('Body holdout')
        for o in list(root.children_recursive):
            if o.type == 'MESH' and o is not display:
                o.data.materials.clear()
                o.data.materials.append(hold)
                for p in o.data.polygons:
                    p.material_index = 0
        display.data.materials[0] = reflection()
        s.render.use_motion_blur = False
    else:
        write_screen(s, root, front)
    return s


def reflection():
    """Two slanted light bands that slide with the angle of the glass (white, low alpha)."""
    m = kit.see_through(bpy.data.materials.new('Gloss'))
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new
    geo, ref, dot, out = N('ShaderNodeNewGeometry'), N('ShaderNodeVectorMath'), N('ShaderNodeVectorMath'), N('ShaderNodeOutputMaterial')
    ref.operation, dot.operation = 'REFLECT', 'DOT_PRODUCT'
    dot.inputs[1].default_value = (-1.0, 0.0, -0.42)        # minus: REFLECT of the view vector points into the glass
    L(geo.outputs['Incoming'], ref.inputs[0])
    L(geo.outputs['Normal'], ref.inputs[1])
    L(ref.outputs[0], dot.inputs[0])
    cr = N('ShaderNodeValToRGB')
    mr = N('ShaderNodeMapRange')
    mr.inputs['From Min'].default_value, mr.inputs['From Max'].default_value = -1.35, 0.10
    L(dot.outputs['Value'], mr.inputs['Value'])
    L(mr.outputs['Result'], cr.inputs['Fac'])
    e = cr.color_ramp.elements
    e[0].position, e[0].color = 0.0, (0.0, 0, 0, 1)
    e[1].position, e[1].color = 1.0, (0.0, 0, 0, 1)
    for p, v in ((0.30, 0.04), (0.40, 0.10), (0.415, 1.0), (0.50, 0.50), (0.515, 0.08), (0.545, 0.08), (0.55, 0.55), (0.575, 0.45), (0.585, 0.03), (0.75, 0.0)):
        n = e.new(p)
        n.color = (v, v, v, 1)
    mul, em, tr, mx = N('ShaderNodeMath'), N('ShaderNodeEmission'), N('ShaderNodeBsdfTransparent'), N('ShaderNodeMixShader')
    mul.operation = 'MULTIPLY'
    mul.inputs[1].default_value = GLOSS_ALPHA
    L(cr.outputs['Color'], mul.inputs[0])
    L(mul.outputs[0], mx.inputs[0])
    L(tr.outputs[0], mx.inputs[1])
    L(em.outputs[0], mx.inputs[2])
    L(mx.outputs[0], out.inputs['Surface'])
    return m


def write_screen(s, root, front):
    """Projected corners of the display, order TL, TR, BR, BL of the landscape picture."""
    cam = Vector(s.camera.location)
    frames = []
    x, z = DISPLAY_W / 2, DISPLAY_H / 2
    for f in range(FRAMES):
        s.frame_set(f)
        m = root.matrix_world
        pts = [m @ Vector(p) for p in ((-x, front, z), (x, front, z), (x, front, -z), (-x, front, -z))]
        normal = (m.to_3x3() @ Vector((0, -1, 0))).normalized()
        facing = normal.dot((cam - sum(pts, Vector()) / 4).normalized())
        frames.append({'frame': f, 'visible': facing > 0.02, 'facing': round(facing, 4),
                       'corners': [[round(v, 3) for v in kit.project(p)] for p in pts]})
    path = os.path.join(kit.OUT, 'phone')
    os.makedirs(path, exist_ok=True)
    head = {'width': kit.W, 'height': kit.H, 'fps': kit.FPS, 'display_aspect': [2340, 1080],
            'order': ['top-left', 'top-right', 'bottom-right', 'bottom-left'], 'loop': [LAND, FRAMES - 1],
            'hole_corner_radius_in_picture_px': round((CORNER - BEZEL) / DISPLAY_W * 2340, 1)}
    with open(os.path.join(path, 'screen.json'), 'w') as fh:
        fh.write(json.dumps(head)[:-1] + ', "frames": [\n' + ',\n'.join(json.dumps(f) for f in frames) + '\n]}\n')
