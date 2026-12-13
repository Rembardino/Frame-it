"""Shared kit for the social-video 3D elements (runs inside Blender 5.3, headless).

Stage convention: the camera looks along +Y, X is right, Z is up and, on the plane Y = 0,
1 unit = 100 px of the 1080x1920 canvas. So pixel = (540 + 100 X, 960 - 100 Z).
All motion is baked as one linear key per frame: what you read in an element's fn(frame) is what you get.
"""
import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
SOCIAL = os.path.dirname(HERE)
OUT = os.path.join(SOCIAL, 'motion-graphics', '3d')
SCENES = os.path.join(HERE, 'scenes')
TMP = 'C:/Users/P354606/AppData/Local/frame-it-factory/tmp/blender'
FONT = os.path.join(SOCIAL, 'branding', 'fonts', 'BarlowCondensed-BlackItalic.ttf')

W, H, FPS = 1080, 1920, 60
NAVY, DEEP, YELLOW, RED, WHITE = 0x0B1230, 0x07112B, 0xFFD23F, 0xFF2D2D, 0xFFFFFF
TAU = math.tau


# ---------------------------------------------------------------- maths
def lin(c):
    """0xRRGGBB (sRGB) -> linear RGBA."""
    out = []
    for s in (16, 8, 0):
        v = ((c >> s) & 255) / 255
        out.append(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4)
    return (*out, 1.0)


def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))


def ramp(f, a, b):
    """0..1 progress of frame f between a and b."""
    return clamp((f - a) / (b - a))


def smooth(t):
    t = clamp(t)
    return t * t * (3 - 2 * t)


def out_cubic(t):
    return 1 - (1 - clamp(t)) ** 3


def in_cubic(t):
    return clamp(t) ** 3


def out_back(t, s=1.70158):
    t = clamp(t) - 1
    return 1 + (s + 1) * t ** 3 + s * t ** 2


def spring(t, freq=2.2, damp=6.0):
    """0 -> 1 with a damped ring; t in seconds."""
    return 0.0 if t <= 0 else 1 - math.exp(-damp * t) * math.cos(TAU * freq * t)


def lerp(a, b, t):
    return a + (b - a) * t


# ---------------------------------------------------------------- scene
def scene(frames, cam_dist=40.0, samples=32, shutter=0.4, mb_steps=2):
    """Empty scene, brand colour management, camera framed on the Y = 0 plane."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.edit.keyframe_new_interpolation_type = 'LINEAR'
    s = bpy.context.scene
    s.frame_start, s.frame_end = 0, frames - 1
    r = s.render
    r.engine = 'BLENDER_EEVEE'
    r.resolution_x, r.resolution_y, r.resolution_percentage, r.fps = W, H, 100, FPS
    r.film_transparent = True
    r.use_motion_blur, r.motion_blur_shutter = shutter > 0, max(shutter, 0.01)
    s.eevee.motion_blur_steps = mb_steps
    s.eevee.taa_render_samples = samples
    s.eevee.shadow_pool_size = '1024'
    s.eevee.shadow_resolution_scale = 0.6
    s.view_settings.view_transform = 'Standard'
    s.view_settings.look = 'None'
    i = r.image_settings
    i.file_format, i.color_mode, i.quality = 'WEBP', 'RGBA', 88
    cam = bpy.data.objects.new('Camera', bpy.data.cameras.new('Camera'))
    cam.data.sensor_fit = 'VERTICAL'
    cam.data.angle = 2 * math.atan(H / 200 / cam_dist)
    cam.data.clip_start, cam.data.clip_end = 0.05, 300
    cam.location, cam.rotation_euler = (0, -cam_dist, 0), (math.pi / 2, 0, 0)
    link(cam)
    s.camera = cam
    return s


def link(o, parent=None):
    bpy.context.scene.collection.objects.link(o)
    if parent:
        o.parent = parent
    return o


def empty(name, parent=None):
    return link(bpy.data.objects.new(name, None), parent)


def bake(o, fn, first, last):
    """fn(frame) -> dict(loc=, rot=, scale=); one key per frame.
    rot = (yaw, pitch, roll) in radians: yaw (Z) is applied first, then pitch (X), then roll on the screen (Y)."""
    o.rotation_mode = 'ZXY'
    for f in range(first, last + 1):
        k = fn(f)
        if 'loc' in k:
            o.location = k['loc']
            o.keyframe_insert('location', frame=f)
        if 'rot' in k:
            yaw, pitch, roll = k['rot']
            o.rotation_euler = (pitch, roll, yaw)
            o.keyframe_insert('rotation_euler', frame=f)
        if 'scale' in k:
            v = k['scale']
            o.scale = (v, v, v) if isinstance(v, (int, float)) else v
            o.keyframe_insert('scale', frame=f)


def bake_value(socket, fn, first, last):
    for f in range(first, last + 1):
        socket.default_value = fn(f)
        socket.keyframe_insert('default_value', frame=f)


# ---------------------------------------------------------------- light
def directions(w, h):
    """Unit vector of every pixel of a Blender equirectangular image (row 0 = bottom)."""
    phi = -((np.arange(w) + 0.5) / w - 0.5) * TAU
    th = ((np.arange(h) + 0.5) / h - 0.5) * math.pi
    c = np.cos(th)[:, None]
    return np.stack([c * np.cos(phi), c * np.sin(phi), np.repeat(np.sin(th)[:, None], w, 1)], -1).astype(np.float32)


def image(name, rgb, is_float=False, non_color=False):
    h, w = rgb.shape[:2]
    if rgb.ndim == 2:
        rgb = np.repeat(rgb[..., None], 3, -1)
    im = bpy.data.images.new(name, w, h, float_buffer=is_float)
    if non_color:
        im.colorspace_settings.name = 'Non-Color'
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = rgb
    im.pixels.foreach_set(px.ravel())
    im.update()
    im.pack()
    return im


def studio(boxes, ambient=(0.02, 0.03, 0.06), strength=1.0):
    """World = softboxes painted on an environment map.
    boxes: (direction towards the light, half width deg, half height deg, colour hex, strength, softness 0..1)."""
    d = directions(1024, 512)
    img = np.ones((512, 1024, 3), np.float32) * np.array(ambient, np.float32)
    for dr, hw, hh, col, st, soft in boxes:
        n = Vector(dr).normalized()
        right = n.cross(Vector((0, 0, 1)))
        right = right.normalized() if right.length > 1e-3 else Vector((1, 0, 0))
        up = right.cross(n)
        z = d @ np.array(n, np.float32)
        u = np.degrees(np.arctan2(d @ np.array(right, np.float32), z))
        v = np.degrees(np.arctan2(d @ np.array(up, np.float32), np.hypot(z, d @ np.array(right, np.float32))))
        m = np.clip((1 - np.abs(u) / hw) / soft, 0, 1) * np.clip((1 - np.abs(v) / hh) / soft, 0, 1)
        m = m * m * (3 - 2 * m)
        img += m[..., None] * np.array(lin(col)[:3], np.float32) * st
    w = bpy.data.worlds.new('Studio')
    bpy.context.scene.world = w
    w.use_nodes = True
    nt = w.node_tree
    nt.nodes.clear()
    env, bg, out = (nt.nodes.new(t) for t in ('ShaderNodeTexEnvironment', 'ShaderNodeBackground', 'ShaderNodeOutputWorld'))
    env.image = image('studio', img, is_float=True, non_color=True)
    bg.inputs['Strength'].default_value = strength
    nt.links.new(env.outputs['Color'], bg.inputs['Color'])
    nt.links.new(bg.outputs['Background'], out.inputs['Surface'])
    return w


def area(loc, target, size, power, color=WHITE, spread=None, specular=1.0):
    l = bpy.data.lights.new('Area', 'AREA')
    l.shape, l.size, l.size_y = 'RECTANGLE', *(size if isinstance(size, tuple) else (size, size))
    l.energy, l.color, l.specular_factor = power, lin(color)[:3], specular
    if spread:
        l.spread = math.radians(spread)
    o = link(bpy.data.objects.new('Area', l))
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    return o


# ---------------------------------------------------------------- materials
def mat(name, color=WHITE, metal=0.0, rough=0.35, coat=0.0, emit=0.0, emit_color=None, spec=0.5, coat_rough=0.06):
    """Principled material. emit = share of the pure brand colour added as emission."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = lin(color)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    b.inputs['Specular IOR Level'].default_value = spec
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Coat Roughness'].default_value = coat_rough
    b.inputs['Emission Color'].default_value = lin(color if emit_color is None else emit_color)
    b.inputs['Emission Strength'].default_value = emit
    return m


def bsdf(m):
    return m.node_tree.nodes['Principled BSDF']


def bump(m, height_socket, strength=0.3, distance=0.02):
    n = m.node_tree.nodes.new('ShaderNodeBump')
    n.inputs['Strength'].default_value, n.inputs['Distance'].default_value = strength, distance
    m.node_tree.links.new(height_socket, n.inputs['Height'])
    for s in ('Normal', 'Coat Normal'):
        m.node_tree.links.new(n.outputs['Normal'], bsdf(m).inputs[s])


def noise_bump(m, scale=40.0, strength=0.1, distance=0.01, stretch=(1, 1, 1)):
    nt = m.node_tree
    tc, mp, nz = (nt.nodes.new(t) for t in ('ShaderNodeTexCoord', 'ShaderNodeMapping', 'ShaderNodeTexNoise'))
    mp.inputs['Scale'].default_value = stretch
    nz.inputs['Scale'].default_value = scale
    nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
    nt.links.new(mp.outputs['Vector'], nz.inputs['Vector'])
    bump(m, nz.outputs[0], strength, distance)


def holdout(name='Holdout'):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    h, o = nt.nodes.new('ShaderNodeHoldout'), nt.nodes.new('ShaderNodeOutputMaterial')
    nt.links.new(h.outputs[0], o.inputs['Surface'])
    return m


def see_through(m, blended=True):
    m.surface_render_method = 'BLENDED' if blended else 'DITHERED'
    m.use_transparent_shadow = True
    return m


def glow(name, color, radius, parent=None, power=2.2, peak=0.8):
    """Soft halo: a disc facing the camera (-Y), alpha falling off from the centre. Returns (object, strength socket)."""
    m = see_through(bpy.data.materials.new(name))
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    N = nt.nodes.new
    tc, ln, mr, pw, mul = N('ShaderNodeTexCoord'), N('ShaderNodeVectorMath'), N('ShaderNodeMapRange'), N('ShaderNodeMath'), N('ShaderNodeMath')
    em, tr, mx, out = N('ShaderNodeEmission'), N('ShaderNodeBsdfTransparent'), N('ShaderNodeMixShader'), N('ShaderNodeOutputMaterial')
    ln.operation = 'LENGTH'
    mr.inputs['From Min'].default_value, mr.inputs['From Max'].default_value = radius, 0.0
    pw.operation, mul.operation = 'POWER', 'MULTIPLY'
    pw.inputs[1].default_value, mul.inputs[1].default_value = power, peak
    em.inputs['Color'].default_value = lin(color)
    L = nt.links.new
    L(tc.outputs['Object'], ln.inputs[0])
    L(ln.outputs['Value'], mr.inputs['Value'])
    L(mr.outputs['Result'], pw.inputs[0])
    L(pw.outputs[0], mul.inputs[0])
    L(mul.outputs[0], mx.inputs[0])
    L(tr.outputs[0], mx.inputs[1])
    L(em.outputs[0], mx.inputs[2])
    L(mx.outputs[0], out.inputs['Surface'])
    o = disc(name, radius, m, parent=parent)
    o.visible_shadow = False
    return o, mul.inputs[1]


# ---------------------------------------------------------------- geometry
def obj(name, bm, materials, parent=None, smooth_angle=35.0):
    me = bpy.data.meshes.new(name)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    for m in materials if isinstance(materials, (list, tuple)) else [materials]:
        me.materials.append(m)
    if smooth_angle:
        me.shade_smooth()
        me.set_sharp_from_angle(angle=math.radians(smooth_angle))
    return link(bpy.data.objects.new(name, me), parent)


def place(o, loc=(0, 0, 0), rot=(0, 0, 0), scale=None):
    """Static transform (degrees, yaw-pitch-roll as in bake)."""
    o.rotation_mode = 'ZXY'
    yaw, pitch, roll = (math.radians(a) for a in rot)
    o.location, o.rotation_euler = loc, (pitch, roll, yaw)
    if scale is not None:
        o.scale = (scale,) * 3 if isinstance(scale, (int, float)) else scale
    return o


def round_rect(w, h, r, seg=12):
    """Outline (x, z) of a rounded rectangle, counter-clockwise."""
    r = max(min(r, w / 2 - 1e-4, h / 2 - 1e-4), 1e-4)
    pts = []
    for cx, cz, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for i in range(seg + 1):
            a = math.radians(a0 + 90 * i / seg)
            pts.append((cx * (w / 2 - r) + r * math.cos(a), cz * (h / 2 - r) + r * math.sin(a)))
    return pts


def slab(name, w, h, r, profile, material, parent=None, seg=12, caps=(True, True), smooth_angle=35.0):
    """Rounded rectangle lofted along Y. profile = [(inset, y), ...] from front (-Y) to back (+Y)."""
    bm = bmesh.new()
    rings = [[bm.verts.new((x, y, z)) for x, z in round_rect(w - 2 * i, h - 2 * i, r - i, seg)] for i, y in profile]
    n = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for k in range(n):
            bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
    if caps[0]:
        bm.faces.new(rings[0])
    if caps[1]:
        bm.faces.new(rings[-1])
    return obj(name, bm, material, parent, smooth_angle)


def soft(depth, bevel, seg=4):
    """Loft profile of a box of that depth with rounded edges."""
    prof = []
    for i in range(seg + 1):
        a = math.pi / 2 * i / seg
        prof.append((bevel * (1 - math.sin(a)), -depth / 2 + bevel * (1 - math.cos(a))))
    return prof + [(i, -y) for i, y in reversed(prof)]


def box(name, size, material, bevel=0.05, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), seg=3):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Diagonal(Vector((*size, 1))))
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.49), segments=seg, affect='EDGES', profile=0.5)
    return place(obj(name, bm, material, parent), loc, rot)


def lathe(name, profile, material, parent=None, n=64, loc=(0, 0, 0), rot=(0, 0, 0), smooth_angle=35.0, slots=None):
    """Revolve [(radius, y), ...] around the Y axis. slots: material index of each segment."""
    bm = bmesh.new()
    rings = []
    for r, y in profile:
        if r < 1e-5:
            rings.append([bm.verts.new((0, y, 0))])
        else:
            rings.append([bm.verts.new((r * math.cos(TAU * k / n), y, r * math.sin(TAU * k / n))) for k in range(n)])
    for s, (a, b) in enumerate(zip(rings, rings[1:])):
        for k in range(n):
            j = (k + 1) % n
            if len(a) == 1 and len(b) == 1:
                continue
            f = bm.faces.new((a[0], b[j], b[k]) if len(a) == 1 else (a[k], a[j], b[0]) if len(b) == 1 else (a[k], a[j], b[j], b[k]))
            if slots:
                f.material_index = slots[s]
    return place(obj(name, bm, material, parent, smooth_angle), loc, rot)


def rod(name, a, b, r1, r2, material, parent=None, flat=1.0, n=32, rim=0.0):
    """Tapered bar from point a to point b; flat < 1 squashes it vertically, rim rounds the ends."""
    a, b = Vector(a), Vector(b)
    d = (b - a).length
    o = lathe(name, [(0, 0), (r1 - rim, 0), (r1, rim), (r2, d - rim), (r2 - rim, d), (0, d)], material, parent, n)
    o.rotation_mode = 'QUATERNION'
    o.location, o.rotation_quaternion, o.scale = a, (b - a).to_track_quat('Y', 'Z'), (1, 1, flat)
    return o


def hull(name, half, e1, e2, material, parent=None, loc=(0, 0, 0), shape=None, u=96, v=48):
    """Superellipsoid (half sizes, vertical and horizontal exponents: 1 = sphere, towards 0 = box). shape(co) edits each vertex."""
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=1)
    p = lambda x, e: math.copysign(abs(x) ** e, x)
    for w in bm.verts:
        th, ph = math.asin(clamp(w.co.z, -1, 1)), math.atan2(w.co.y, w.co.x)
        c = p(math.cos(th), e1)
        w.co = (half[0] * c * p(math.cos(ph), e2), half[1] * c * p(math.sin(ph), e2), half[2] * p(math.sin(th), e1))
        if shape:
            w.co = shape(w.co)
    return place(obj(name, bm, material, parent, 60), loc)


def path(keys, f):
    """Smooth interpolation of [(frame, value, value, ...), ...] (cubic Hermite, finite-difference tangents)."""
    f = clamp(f, keys[0][0], keys[-1][0])
    i = max(j for j in range(len(keys) - 1) if keys[j][0] <= f)
    t0, t1 = keys[i][0], keys[i + 1][0]

    def tan(j, c):
        a, b = keys[max(j - 1, 0)], keys[min(j + 1, len(keys) - 1)]
        return (b[c] - a[c]) / (b[0] - a[0])
    h, t = t1 - t0, (f - t0) / (t1 - t0)
    return [(2 * t ** 3 - 3 * t * t + 1) * keys[i][c] + (t ** 3 - 2 * t * t + t) * h * tan(i, c) +
            (3 * t * t - 2 * t ** 3) * keys[i + 1][c] + (t ** 3 - t * t) * h * tan(i + 1, c) for c in range(1, len(keys[0]))]


def disc(name, r, material, parent=None, loc=(0, 0, 0), n=64):
    return lathe(name, [(0, 0), (r, 0)], material, parent, n, loc)


def sphere(name, r, material, parent=None, loc=(0, 0, 0), u=64, v=32):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=r)
    return place(obj(name, bm, material, parent, 180), loc)


def tube(name, pts, r, material, parent=None, cyclic=False, res=6):
    """Round cable / bar through a list of points."""
    c = bpy.data.curves.new(name, 'CURVE')
    c.dimensions, c.bevel_depth, c.bevel_resolution, c.use_fill_caps = '3D', r, res, True
    sp = c.splines.new('POLY')
    sp.points.add(len(pts) - 1)
    for p, q in zip(sp.points, pts):
        p.co = (*q, 1)
    sp.use_cyclic_u = cyclic
    sp.use_smooth = True
    c.materials.append(material)
    return link(bpy.data.objects.new(name, c), parent)


def outline(name, pts, depth, bevel, material, parent=None, res=5):
    """Extruded 2D outline (x, z) with rounded bevels, centred on Y = 0, facing -Y."""
    c = bpy.data.curves.new(name, 'CURVE')
    c.dimensions, c.fill_mode = '2D', 'BOTH'
    c.extrude, c.bevel_depth, c.bevel_resolution, c.offset = depth / 2 - bevel, bevel, res, -bevel
    sp = c.splines.new('POLY')
    sp.points.add(len(pts) - 1)
    for p, q in zip(sp.points, pts):
        p.co = (*q, 0, 1)
    sp.use_cyclic_u = True
    return to_mesh(link(bpy.data.objects.new(name, c)), material, parent)


def fillet(pts, d, seg=6):
    """Round the corners of a closed polygon; d = cut length (number, or one value per corner, cycled)."""
    d = d if isinstance(d, (list, tuple)) else [d]
    out, n = [], len(pts)
    for i in range(n):
        p, a, b = (Vector(pts[j % n]) for j in (i, i - 1, i + 1))
        p0, p2 = p + (a - p).normalized() * d[i % len(d)], p + (b - p).normalized() * d[i % len(d)]
        for s in range(seg + 1):
            t = s / seg
            out.append(tuple(p0 * (1 - t) ** 2 + p * 2 * t * (1 - t) + p2 * t * t))
    return out


def pillow(name, pts, profile, material, parent=None, smooth_angle=35.0, slots=None):
    """Loft of an outline (x, z) that is star-shaped around the origin: profile = [(scale, y), ...] front to back."""
    bm = bmesh.new()
    rings = [[bm.verts.new((x * k, y, z * k)) for x, z in pts] if k > 1e-5 else [bm.verts.new((0, y, 0))] for k, y in profile]
    n = len(pts)
    for s, (a, b) in enumerate(zip(rings, rings[1:])):
        for i in range(n):
            j = (i + 1) % n
            f = bm.faces.new((a[0], b[j], b[i]) if len(a) == 1 else (a[i], a[j], b[0]) if len(b) == 1 else (a[i], a[j], b[j], b[i]))
            f.material_index = slots[s] if slots else 0
    return obj(name, bm, material, parent, smooth_angle)


def to_mesh(o, material, parent=None, rotate=True, smooth_angle=35.0):
    """Curve or text object -> mesh standing on the screen plane (X, Z)."""
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    name = o.name
    data = o.data
    bpy.data.objects.remove(o)
    bpy.data.curves.remove(data)
    if rotate:
        me.transform(Matrix.Rotation(math.pi / 2, 4, 'X'))
    bm = bmesh.new()
    bm.from_mesh(me)
    bpy.data.meshes.remove(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    for f in bm.faces:
        f.material_index = 0
    return obj(name, bm, material, parent, smooth_angle)


def text(body, size, depth, bevel, material, parent=None, spacing=1.0, res=4):
    """Bevelled 3D text in the brand font -> mesh object, centred on X, baseline at Z = 0."""
    c = bpy.data.curves.new(body, 'FONT')
    c.font = bpy.data.fonts.load(FONT, check_existing=True)
    c.body, c.size, c.align_x, c.space_character = body, size, 'CENTER', spacing
    c.extrude, c.bevel_depth, c.bevel_resolution, c.offset = depth / 2 - bevel, bevel, res, -bevel
    c.resolution_u = 8
    return to_mesh(link(bpy.data.objects.new(body, c)), material, parent)


def split_letters(o):
    """One object per letter (left to right), origin in the centre of its bounding box."""
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.mesh.separate(type='LOOSE')
    out = []
    for p in list(bpy.context.selected_objects):
        vs = np.array([v.co for v in p.data.vertices])
        c = Vector((vs.min(0) + vs.max(0)) / 2)
        p.data.transform(Matrix.Translation(-c))
        p.location = p.location + c
        out.append(p)
    return sorted(out, key=lambda p: p.location.x)


def project(co, cam=None):
    """World point -> canvas pixel (x, y from the top)."""
    from bpy_extras.object_utils import world_to_camera_view
    s = bpy.context.scene
    v = world_to_camera_view(s, cam or s.camera, Vector(co))
    return v.x * W, (1 - v.y) * H
