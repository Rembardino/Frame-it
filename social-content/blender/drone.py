"""Broadcast quadcopter: far top left -> very close to the lens near frame 52 -> out at the bottom right."""
import math

import bpy

import kit
from kit import NAVY, RED, TAU, WHITE, YELLOW

FRAMES = 90
CAM = 26.0
# frame, x, y, z, yaw, pitch (+ = nose down, top towards the lens), roll. The lens is at y = -26.
FLIGHT = [
    (0, -14.6, 34, 21.5, 30, 6, -16),
    (9, -11.0, 25, 16.5, 27, 10, -20),
    (20, -6.3, 14, 10, 22, 12, -18),
    (31, -2.1, -1, 5.0, 14, 10, -8),
    (41, -0.35, -12.5, 1.7, 2, 12, 8),
    (49, 0.45, -18.3, 0.25, -10, 24, 24),
    (55, 0.85, -20.3, -0.35, -18, 34, 34),
    (62, 1.40, -20.7, -1.15, -26, 40, 41),
    (71, 2.6, -20.4, -2.9, -34, 41, 46),
    (80, 4.8, -19.8, -5.7, -42, 38, 50),
    (90, 8.6, -19.0, -10.5, -48, 34, 52),
]
SPAN = ((2.05, -1.62), (2.05, 1.75))      # front and rear motors (x, y), mirrored
ROTOR = 1.36
BLINK = 22                                # frames between two flashes of the red light


def rotor_material():
    """Spinning blades: translucent disc with two soft lobes and the painted tips smeared into a yellow ring."""
    m = kit.see_through(bpy.data.materials.new('Rotor blur'))
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    N, L = nt.nodes.new, nt.links.new

    def math_node(op, a, b=None, clamp=False):
        n = N('ShaderNodeMath')
        n.operation, n.use_clamp = op, clamp
        for s, v in zip(n.inputs, (a, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                s.default_value = v
            else:
                L(v, s)
        return n.outputs[0]
    tc, sep, ln = N('ShaderNodeTexCoord'), N('ShaderNodeSeparateXYZ'), N('ShaderNodeVectorMath')
    ln.operation = 'LENGTH'
    L(tc.outputs['Object'], sep.inputs[0])
    L(tc.outputs['Object'], ln.inputs[0])
    r = math_node('DIVIDE', ln.outputs['Value'], ROTOR)
    ang = math_node('ARCTAN2', sep.outputs['Z'], sep.outputs['X'])
    lobe = math_node('POWER', math_node('ABSOLUTE', math_node('COSINE', math_node('ADD', ang, math_node('MULTIPLY', r, 0.5)))), 5.0)
    body = math_node('ADD', 0.10, math_node('MULTIPLY', lobe, 0.38))
    fade = math_node('MULTIPLY', math_node('SUBTRACT', 1.0, r), 60.0, True)
    tip = math_node('MULTIPLY', math_node('SUBTRACT', r, 0.90), 60.0, True)
    alpha = math_node('MULTIPLY', math_node('ADD', body, math_node('MULTIPLY', tip, 0.40)), fade)
    col, b, tr, mx, out = N('ShaderNodeMix'), N('ShaderNodeBsdfPrincipled'), N('ShaderNodeBsdfTransparent'), N('ShaderNodeMixShader'), N('ShaderNodeOutputMaterial')
    col.data_type = 'RGBA'
    col.inputs['A'].default_value, col.inputs['B'].default_value = kit.lin(0x1A2136), kit.lin(YELLOW)
    L(tip, col.inputs['Factor'])
    L(col.outputs['Result'], b.inputs['Base Color'])
    L(col.outputs['Result'], b.inputs['Emission Color'])
    b.inputs['Emission Strength'].default_value = 0.35
    b.inputs['Roughness'].default_value = 0.4
    L(alpha, mx.inputs[0])
    L(tr.outputs[0], mx.inputs[1])
    L(b.outputs[0], mx.inputs[2])
    L(mx.outputs[0], out.inputs['Surface'])
    return m


def model(root):
    paint = kit.mat('Navy paint', 0x16245E, 0.25, 0.30, coat=1.0, coat_rough=0.05)
    under = kit.mat('Belly', 0x0C1434, 0.1, 0.42, coat=0.3)
    yellow = kit.mat('Yellow paint', YELLOW, 0.0, 0.28, coat=0.8, emit=0.18)
    dark = kit.mat('Rubber', 0x0A0C14, 0.0, 0.5)
    carbon = kit.mat('Carbon', 0x1B2031, 0.3, 0.38, coat=0.5, coat_rough=0.15)
    kit.noise_bump(carbon, 60, 0.12, 0.005, (1, 1, 1))
    metal = kit.mat('Metal', 0xAEB6CC, 1.0, 0.24)
    glass = kit.mat('Lens glass', 0x08122E, 0.3, 0.03, coat=1.0)
    blur = rotor_material()

    # Body: tapered nose, raised spine, belly tray.
    def nose(c):
        t = kit.clamp(-c.y / 1.75)
        c.x *= 1 - 0.30 * t * t
        c.z = c.z * (1 - 0.18 * t) - 0.10 * t * t
        c.x *= 1 - 0.16 * kit.clamp(c.y / 1.75) ** 2
        return c
    kit.hull('Body', (0.98, 1.75, 0.46), 0.62, 0.62, paint, root, shape=nose)

    def flank(y):                                                        # half width of the body at height 0
        t = kit.clamp(-y / 1.75)
        return 0.98 * (1 - (abs(y) / 1.75) ** (2 / 0.62)) ** 0.31 * (1 - 0.30 * t * t) * (1 - 0.16 * kit.clamp(y / 1.75) ** 2)

    def spine(c):
        c.x *= 1 - 0.35 * kit.clamp(-c.y / 1.1)
        return c
    kit.hull('Canopy', (0.60, 1.18, 0.30), 0.55, 0.7, under, root, (0, 0.20, 0.36), spine)
    kit.hull('Battery', (0.42, 0.70, 0.16), 0.35, 0.35, paint, root, (0, 0.42, 0.58))
    kit.box('Battery strip', (0.60, 0.10, 0.03), yellow, 0.012, root, (0, 0.02, 0.735))
    kit.box('Battery latch', (0.26, 0.12, 0.05), dark, 0.02, root, (0, 0.86, 0.73))
    for i in range(4):                                                   # charge LEDs
        kit.box('LED', (0.07, 0.035, 0.02), kit.mat('LED on', 0x8DF7FF if i < 3 else 0x22304F, emit=1.0 if i < 3 else 0), 0.006, root, (-0.15 + 0.1 * i, 0.55, 0.742))
    for i in range(6):                                                   # cooling slots on both shoulders
        for sx in (-1, 1):
            kit.box('Vent', (0.05, 0.30, 0.03), dark, 0.014, root, (sx * (0.70 - 0.0 * i), -0.55 + 0.17 * i, 0.395), (sx * -62, 0, sx * 12))
    for sx in (-1, 1):
        kit.tube('Side stripe', [(sx * flank(y), y, 0.06 - 0.10 * kit.clamp(-y / 1.75) ** 2) for y in [-1.45 + 0.1 * i for i in range(28)]], 0.04, yellow, root)
        kit.tube('Skid', [(sx * x, y, z) for x, y, z in ((0.62, -0.95, -0.30), (0.98, -1.02, -0.92), (1.04, -1.0, -1.12), (1.04, -0.7, -1.20), (1.04, 0.9, -1.20), (1.04, 1.2, -1.12), (0.98, 1.12, -0.92), (0.62, 0.95, -0.30))], 0.055, carbon, root)
        kit.tube('Skid foot', [(sx * 1.04, -0.55, -1.2), (sx * 1.04, 0.75, -1.2)], 0.085, yellow, root)
        kit.sphere('Sensor', 0.11, glass, root, (sx * 0.36, -1.63, 0.08), 32, 16)          # obstacle cameras
        kit.lathe('Sensor ring', [(0.10, 0.02), (0.11, -0.05), (0.145, -0.05), (0.16, 0.05)], metal, root, 32, (sx * 0.36, -1.66, 0.08))
        kit.rod('Antenna', (sx * 0.50, 1.45, 0.20), (sx * 0.72, 1.75, 0.95), 0.035, 0.022, dark, root)
    for x, y in ((-0.5, -1.05), (0.5, -1.05), (-0.74, 1.0), (0.74, 1.0)):
        kit.lathe('Screw', [(0, -0.02), (0.035, -0.02), (0.05, 0.0)], metal, root, 16, (x, y, 0.405), (0, 90, 0))
    kit.place(kit.text('LIVE', 0.60, 0.05, 0.008, yellow, root, 1.1), (0, -1.14, 0.43), (0, -78, 0))

    # Arms, motors, rotors.
    rotors = []
    for n, (mx, my) in enumerate(SPAN):
        for sx in (-1, 1):
            hub = (sx * mx, my, 0.30)
            kit.rod('Arm', (sx * 0.55, my * 0.46, 0.10), (sx * (mx - 0.1), my, 0.20), 0.24, 0.15, paint, root, 0.62)
            kit.rod('Arm cuff', (sx * 1.35, my * 0.80, 0.165), (sx * 1.56, my * 0.872, 0.178), 0.215, 0.205, yellow, root, 0.64, rim=0.02)
            m = kit.empty('Motor', root)
            kit.place(m, hub, (0, -90, 0))                               # local -Y points up
            kit.lathe('Motor can', [(0, 0.22), (0.20, 0.22), (0.25, 0.16), (0.26, 0.0), (0.26, -0.16), (0.23, -0.20), (0.22, -0.20), (0.22, -0.24), (0.25, -0.26), (0.25, -0.36), (0.20, -0.42), (0, -0.43)],
                      [carbon, yellow, metal], m, 48, slots=[0, 0, 0, 0, 0, 2, 2, 2, 1, 1, 1])
            for a in range(8):
                q = TAU * a / 8
                kit.box('Cooling slot', (0.06, 0.12, 0.03), dark, 0, m, (0.262 * math.cos(q), -0.06, 0.262 * math.sin(q)), (0, 0, 90 - math.degrees(q)))
            r = kit.empty('Rotor', m)
            r.location.y = -0.40
            kit.disc('Rotor disc', ROTOR, blur, r, n=96)
            kit.lathe('Prop nut', [(0, -0.12), (0.05, -0.11), (0.08, -0.06), (0.11, -0.02), (0.11, 0.03)], metal, r, 24)
            for b in (0, 1):
                kit.box('Blade root', (0.62, 0.02, 0.16), dark, 0.008, r, (0.31 * (1 if b else -1), 0, 0), (0, 14, 0))
            rotors.append((r, 1 if (n + (sx > 0)) % 2 else -1))
            kit.sphere('Arm light', 0.07, kit.mat('Arm LED', RED if n == 0 else WHITE, emit=1.2), root, (sx * mx, my + (-0.3 if n == 0 else 0.3), 0.14), 24, 12)

    # Gimbal camera under the nose.
    g = kit.empty('Gimbal', root)
    g.location = (0, -1.18, -0.62)
    kit.lathe('Gimbal mount', [(0, -0.34), (0.30, -0.34), (0.34, -0.28), (0.34, -0.20), (0.18, -0.14), (0.16, 0.0)], under, g, 48, rot=(0, 90, 0))
    kit.rod('Damper', (0, 0, 0.42), (0, 0, 0.10), 0.16, 0.16, carbon, g)
    for sx in (-1, 1):
        kit.box('Yoke', (0.10, 0.26, 0.62), paint, 0.045, g, (sx * 0.50, 0, -0.14))
        kit.lathe('Yoke axis', [(0, -0.05), (0.12, -0.05), (0.15, 0.0), (0.15, 0.08)], yellow, g, 32, (sx * 0.55, 0, -0.30), (sx * 90, 0, 0))
    kit.box('Yoke bridge', (1.08, 0.26, 0.10), paint, 0.045, g, (0, 0, 0.14))
    eye = kit.empty('Eye', g)
    eye.location = (0, 0, -0.30)
    kit.hull('Camera body', (0.42, 0.40, 0.38), 0.45, 0.45, under, eye)
    kit.lathe('Lens barrel', [(0.33, -0.30), (0.33, -0.52), (0.335, -0.53), (0.335, -0.60), (0.32, -0.62), (0.27, -0.62), (0.25, -0.54), (0.0, -0.50)],
              [carbon, yellow, dark, glass], eye, 64, slots=[0, 1, 1, 1, 2, 2, 3])
    kit.lathe('Inner ring', [(0.13, -0.525), (0.16, -0.535), (0.19, -0.525)], metal, eye, 48)
    return rotors, g, eye


def build(name='drone'):
    s = kit.scene(FRAMES, cam_dist=CAM, samples=48, shutter=0.4, mb_steps=8)
    kit.studio([
        ((-0.8, -0.5, 0.9), 34, 26, WHITE, 3.4, 0.7),
        ((1, 0.0, 0.25), 12, 60, 0xFFE2A0, 5.0, 0.5),
        ((-1, 0.4, 0.0), 12, 60, 0x9DB8FF, 4.0, 0.5),
        ((0, 0.2, 1), 40, 30, 0xE6EEFF, 1.6, 0.8),
        ((0.3, -0.6, -1), 60, 24, 0x6A82D8, 0.9, 0.9),
    ], ambient=(0.10, 0.12, 0.18))
    sun = bpy.data.lights.new('Sun', 'SUN')
    sun.energy, sun.angle = 2.6, math.radians(6)
    o = kit.link(bpy.data.objects.new('Sun', sun))
    o.rotation_euler = (math.radians(48), math.radians(-22), 0)
    rim = bpy.data.lights.new('Rim', 'SUN')
    rim.energy, rim.color, rim.angle = 2.2, kit.lin(0xFFD27A)[:3], math.radians(10)
    o = kit.link(bpy.data.objects.new('Rim', rim))
    o.rotation_euler = (math.radians(-70), math.radians(30), 0)

    root = kit.empty('Drone')
    rotors, gimbal, eye = model(root)
    light = kit.mat('Beacon', RED, 0, 0.2, coat=1.0)
    kit.sphere('Beacon', 0.13, light, root, (0, 1.22, 0.66), 32, 16)
    flare, level = kit.glow('Beacon glow', RED, 1.5, None, power=2.4, peak=0.0)

    def pose(f):
        v = kit.path(FLIGHT, f)
        return {'loc': v[:3], 'rot': [math.radians(a) for a in v[3:]]}
    kit.bake(root, pose, -1, FRAMES)
    for r, way in rotors:
        kit.bake(r, lambda f, way=way: {'rot': (0, 0, way * math.radians(61) * f)}, -1, FRAMES)
    kit.bake(eye, lambda f: {'rot': (math.radians(14 * math.sin(f / 9)), math.radians(-kit.path(FLIGHT, f)[4] * 0.6), 0)}, -1, FRAMES)

    flash = lambda f: math.exp(-((f - 8) % BLINK) / 5.0)
    kit.bake_value(kit.bsdf(light).inputs['Emission Strength'], lambda f: 0.25 + 1.1 * flash(f), -1, FRAMES)
    kit.bake_value(level, lambda f: 0.85 * flash(f), -1, FRAMES)
    s.frame_set(0)
    for f in range(-1, FRAMES + 1):                                     # the halo follows the beacon, always facing the lens
        s.frame_set(f)
        flare.location = root.matrix_world @ kit.Vector((0, 1.22, 0.72)) + kit.Vector((0, -0.2, 0))
        flare.keyframe_insert('location', frame=f)
    return s
