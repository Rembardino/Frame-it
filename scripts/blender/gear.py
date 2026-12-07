"""
Sportswear cut in Blender out of the athlete's own body and clothes, so every piece keeps the skin weights and bends with the limbs.

  blender --background --factory-startup --python scripts/blender/gear.py -- <athlete.glb> <out.glb> [previewDir]

Pieces (names are what src/render/gear.ts asks for):
  Shirt_Tank      the T-shirt without sleeves (basketball vest)
  Body_Shoulders  the sleeves shrunk onto the arm: bare shoulders under the vest, painted in the skin colour
  Pads_Knee       volleyball knee pads: a sleeve around the knee with the padding in front
  Socks_Crew      socks up to the calf
  Band_Wrist      two wristbands
  Sleeve_Arm      compression sleeve on the shooting arm (the rig's left)
  Soles           midsole and sole of the trainers, to be painted white
  Sleeves_Long    both arms covered down to the wrist (long-sleeved shirt, tracksuit top, sweater)
  Pants_Long      both legs covered down to the shoes (tracksuit bottoms, trousers under the shorts)
  Jacket          the shirt puffed out into a jacket open in a V at the front (the shirt shows in the V)
  Sleeves_Jacket  thicker long sleeves for the jacket
  Tie, Cap, Glasses, Glasses_Lens, Towel_Shoulder   rigid staff accessories bound to the chest or the head
  Headband, Lanyard, Whistle, Armband   headband (players), lanyard and whistle (referees), captain's armband

The polo model (athlete-polo, already in trousers) gets only the pieces that make sense on it: long sleeves and the jacket.

scripts/prepare-gear.mjs runs this and writes src/assets/characters/gear-tee.glb.
"""
import math
import os
import sys
import bmesh
import bpy
from mathutils import Vector

args = sys.argv[sys.argv.index('--') + 1:]
source, out, preview_dir = args[0], args[1], (args + [None])[2]

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
bpy.ops.import_scene.gltf(filepath=source)
rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
meshes = {o.name.replace('Ch38_', ''): o for o in bpy.data.objects if o.type == 'MESH'}
body, shirt, shoes = meshes['Body'], meshes['Shirt'], meshes['Shoes']
shorts = meshes.get('Shorts')


def bone(name):
    b = rig.data.bones[name]
    return rig.matrix_world @ b.head_local, rig.matrix_world @ b.tail_local


def smooth(lo, hi, x):
    t = max(0.0, min(1.0, (x - lo) / (hi - lo)))
    return t * t * (3 - 2 * t)


def piece(name, origin, planes, keep, move=None, cuts=0):
    """
    A copy of `origin` cut along the planes [(point, normal)...] and reduced to the faces whose centre passes keep(point); each vertex is then
    moved by move(point, normal) -> new point. Cutting (instead of dropping whole triangles) gives straight hems; the weights are interpolated.
    Points are in metres, x = the athlete's left, z = up, -y = forwards. cuts = subdivisions.
    """
    obj = origin.copy()
    obj.data = origin.data.copy()
    obj.name = obj.data.name = name
    bpy.context.scene.collection.objects.link(obj)
    world, back = obj.matrix_world.copy(), obj.matrix_world.inverted()
    turn = world.to_3x3()
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    for point, normal in planes:
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-5, plane_co=back @ point, plane_no=(turn.transposed() @ normal).normalized())
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not keep(world @ f.calc_center_median())], context='FACES')
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS')
    if cuts:
        bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=cuts, use_grid_fill=True, smooth=0.5)
    bm.normal_update()
    if move:
        placed = [(v, move(world @ v.co, (turn @ v.normal).normalized())) for v in bm.verts]
        for v, p in placed:
            v.co = back @ p
    bm.normal_update()
    bm.to_mesh(obj.data)
    bm.free()
    finish(obj)
    return obj


def level(z):
    return Vector((0, 0, z)), Vector((0, 0, 1))


def across(x):
    return Vector((x, 0, 0)), Vector((1, 0, 0))


def finish(obj):
    me = obj.data
    for layer in list(me.uv_layers):
        me.uv_layers.remove(layer)
    for attribute in [a for a in me.attributes if a.name == 'custom_normal']:
        me.attributes.remove(attribute)
    for polygon in me.polygons:
        polygon.use_smooth = True
    me.materials.clear()
    print('piece', obj.name, len(me.vertices), 'vertices', len(me.polygons), 'faces')


def puff(distance):
    return lambda p, n: p + n * (distance(p, n) if callable(distance) else distance)


# ---------------------------------------------------------------- basketball vest and bare shoulders
# The armhole of a vest: a slanted cut from the top of the shoulder (close to the neck) down to the armpit, one per side.
STRAP, ARMPIT = Vector((0.125, 0, 1.475)), Vector((0.2, 0, 1.3))
slant = Vector((STRAP.z - ARMPIT.z, 0, ARMPIT.x - STRAP.x)).normalized()
holes = {1: (STRAP, slant), -1: (Vector((-STRAP.x, 0, STRAP.z)), Vector((-slant.x, 0, slant.z)))}
arms = {1: bone('LeftArm'), -1: bone('RightArm')}


def beyond(p):
    """Distance past the armhole on the point's own side (positive = sleeve)."""
    point, normal = holes[1 if p.x > 0 else -1]
    return (p - point).dot(normal)


# How thick the bare arm is where the sleeve used to end: the shoulder skin has to meet it.
cuff = max(abs((shirt.matrix_world @ v.co).x) for v in shirt.data.vertices)
radii = []
for v in body.data.vertices:
    p = body.matrix_world @ v.co
    if cuff - 0.05 < abs(p.x) < cuff + 0.03 and p.z > 1.2:
        a, b = arms[1 if p.x > 0 else -1]
        d = (b - a).normalized()
        radii.append((p - a - d * (p - a).dot(d)).length)
arm_radius = (sorted(radii)[int(len(radii) * 0.8)] if radii else 0.045) + 0.004
print('sleeve ends at', round(cuff, 3), 'arm radius there', round(arm_radius, 3))


def shoulder(p, n):
    a, b = arms[1 if p.x > 0 else -1]
    d = (b - a).normalized()
    centre = a + d * (p - a).dot(d)
    radial = p - centre
    r = radial.length
    if r < 1e-5:
        return p
    # From the width of the shirt at the armhole down to the arm at the old cuff: a deltoid, not a sleeve.
    target = min(r, 0.068 + (arm_radius - 0.068) * smooth(0.02, cuff - ARMPIT.x, beyond(p)))
    return centre + radial.normalized() * (r + (target - r) * smooth(0.0, 0.05, beyond(p)))


pieces = [
    piece('Shirt_Tank', shirt, holes.values(), lambda p: beyond(p) <= 0),
    piece('Body_Shoulders', shirt, holes.values(), lambda p: beyond(p) > 0, shoulder),
] if shorts else []

# ---------------------------------------------------------------- knee pads, socks, sleeve, soles
knee = bone('LeftLeg')[0].z


def pad(p, n):
    front = smooth(0.1, 0.7, -n.y)
    bump = math.cos(math.pi / 2 * min(1.0, abs(p.z - knee - 0.012) / 0.08)) ** 2
    return p + n * (0.006 + 0.016 * front * bump)


if shorts:
  pieces.append(piece('Pads_Knee', body, [level(knee - 0.09), level(knee + 0.08)], lambda p: knee - 0.09 < p.z < knee + 0.08 and abs(p.x) < 0.3, pad, cuts=1))
  pieces.append(piece('Socks_Crew', body, [level(0.27)], lambda p: p.z < 0.27 and abs(p.x) < 0.3, puff(0.005)))
elbow, wrist = bone('LeftForeArm')
if shorts:
  pieces.append(piece('Sleeve_Arm', body, [across(elbow.x - 0.15), across(wrist.x - 0.015)], lambda p: elbow.x - 0.15 < p.x < wrist.x - 0.015 and p.z > 1.2, puff(0.004)))
  pieces.append(piece('Soles', shoes, [level(0.032)], lambda p: p.z < 0.032, puff(0.003)))

# ---------------------------------------------------------------- long sleeves, long trousers, jacket (staff: coaches, cornermen, stewards)
def flare(base, extra, lo, hi, axis):
    """Puff that grows from `base` to `base + extra` metres as the point goes from lo to hi along axis ('x' = |x|, 'z' = height)."""
    return lambda p, n: p + n * (base + extra * smooth(lo, hi, abs(p.x) if axis == 'x' else p.z))


def sleeve(p):
    return p.z > 1.2 and cuff - 0.06 < abs(p.x) < wrist.x - 0.012


pieces.append(piece('Sleeves_Long', body, [across(cuff - 0.06), across(-(cuff - 0.06)), across(wrist.x - 0.012), across(-(wrist.x - 0.012))],
                    sleeve, flare(0.005, 0.004, wrist.x - 0.12, wrist.x, 'x')))
# Starts inside the jacket's short sleeve, as wide as it, and narrows to the forearm.
sleeve_gap = max(0.0, max(abs((shirt.matrix_world @ v.co).y) for v in shirt.data.vertices if abs(abs((shirt.matrix_world @ v.co).x) - cuff) < 0.03) - arm_radius)
pieces.append(piece('Sleeves_Jacket', body, [across(cuff - 0.05), across(-(cuff - 0.05)), across(wrist.x - 0.02), across(-(wrist.x - 0.02))],
                    lambda p: p.z > 1.2 and cuff - 0.05 < abs(p.x) < wrist.x - 0.02,
                    lambda p, n: p + n * (0.014 + (sleeve_gap + 0.006) * (1 - smooth(cuff - 0.01, cuff + 0.12, abs(p.x))))))
if shorts:
    hem = min((shorts.matrix_world @ v.co).z for v in shorts.data.vertices)
    top = hem + 0.06
    shoe_top = max((shoes.matrix_world @ v.co).z for v in shoes.data.vertices)
    bottom = shoe_top - 0.035
    print('trousers from', round(bottom, 3), 'to', round(top, 3))
    # Down to the shoe collar, a little wider at the ankle so the hem covers it.
    pieces.append(piece('Pants_Long', body, [level(top), level(bottom)], lambda p: bottom < p.z < top and abs(p.x) < 0.3,
                        lambda p, n: p + n * (0.009 + 0.012 * (1 - smooth(bottom, bottom + 0.2, p.z)))))


def opening(p):
    """The V at the front of the jacket: from the collar down to the top button, at the middle of the chest."""
    chest = 1.1 if shorts else 1.08
    return p.y < -0.02 and chest < p.z < 1.62 and abs(p.x) < 0.012 + (p.z - chest) * 0.2


chest = 1.1 if shorts else 1.08
lapels = [(Vector((s * 0.012, 0, chest)), Vector((s, 0, -0.2)).normalized()) for s in (1, -1)]
pieces.append(piece('Jacket', shirt, lapels + [level(chest)], lambda p: not opening(p), puff(0.013)))

# ---------------------------------------------------------------- wristbands: two rigid rings, the forearm has too few vertices to cut one out
ring = bpy.data.meshes.new('Band_Wrist')
band = bpy.data.objects.new('Band_Wrist', ring)
bpy.context.scene.collection.objects.link(band)
points, faces, owners = [], [], []
SEGMENTS, WIDTH = 14, 0.058
for side, name in ((1, 'LeftForeArm'), (-1, 'RightForeArm')):
    a, b = bone(name)
    d = (b - a).normalized()
    inner = [body.matrix_world @ v.co for v in body.data.vertices]
    near = [p for p in inner if (p.x > 0) == (side > 0) and p.z > 1.2 and (b - a).length - 0.09 < (p - a).dot(d) < (b - a).length + 0.01]
    # Half-widths of the forearm near the wrist, front-to-back and top-to-bottom.
    ry = max((abs((p - a - d * (p - a).dot(d)).y) for p in near), default=0.03) + 0.006
    rz = max((abs((p - a - d * (p - a).dot(d)).z) for p in near), default=0.025) + 0.006
    centre = sum((p - d * (p - a).dot(d) for p in near), Vector()) / max(1, len(near)) if near else a
    start = len(points)
    # Rounded profile: thin at the edges, fuller in the middle (terry cloth).
    profile = [(-0.5, -0.002), (-0.42, 0.004), (0, 0.006), (0.42, 0.004), (0.5, -0.002)]
    for along, swell in profile:
        base = centre + d * ((b - a).length - 0.012 - WIDTH / 2 + along * WIDTH)
        for i in range(SEGMENTS):
            angle = i / SEGMENTS * math.tau
            points.append(base + Vector((0, math.cos(angle) * (ry + swell), math.sin(angle) * (rz + swell))))
            owners.append(name)
    for row in range(len(profile) - 1):
        for i in range(SEGMENTS):
            j = (i + 1) % SEGMENTS
            quad = [start + row * SEGMENTS + i, start + row * SEGMENTS + j, start + (row + 1) * SEGMENTS + j, start + (row + 1) * SEGMENTS + i]
            faces.append(quad if side > 0 else quad[::-1])
ring.from_pydata(points, [], faces)
ring.update()
band.parent = rig
modifier = band.modifiers.new('Armature', 'ARMATURE')
modifier.object = rig
for name in ('LeftForeArm', 'RightForeArm'):
    group = band.vertex_groups.new(name=name)
    group.add([i for i, owner in enumerate(owners) if owner == name], 1.0, 'REPLACE')
finish(band)
pieces.append(band)

# ---------------------------------------------------------------- staff accessories: rigid pieces bound to one or two bones
# Tie, cap, glasses (frame and dark lenses) and a towel over the left shoulder. Measured on the model itself: the eyelashes give
# the eyes, the vertices of the head the skull, the shirt the chest and the shoulder, so the pieces sit on this body.
def rigid(name, points, faces, weights):
    """weights: per vertex, a list of (bone, weight)."""
    me = bpy.data.meshes.new(name)
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    me.from_pydata([tuple(p) for p in points], [], faces)
    me.update()
    obj.parent = rig
    modifier = obj.modifiers.new('Armature', 'ARMATURE')
    modifier.object = rig
    groups = {}
    for i, pairs in enumerate(weights):
        for name_, w in pairs:
            if name_ not in groups:
                groups[name_] = obj.vertex_groups.new(name=name_)
            groups[name_].add([i], w, 'REPLACE')
    finish(obj)
    return obj


def tube(path, radius, sides=6, closed=False):
    """Points and quads of a thin tube along a path (list of Vectors)."""
    points, faces, n = [], [], len(path)
    for i, p in enumerate(path):
        a, b = path[max(0, i - 1)], path[min(n - 1, i + 1)]
        if closed:
            a, b = path[(i - 1) % n], path[(i + 1) % n]
        d = (b - a).normalized()
        side = d.cross(Vector((0, 0, 1)))
        if side.length < 1e-4:
            side = d.cross(Vector((0, 1, 0)))
        side.normalize()
        up = side.cross(d).normalized()
        for k in range(sides):
            angle = k / sides * math.tau
            points.append(p + (side * math.cos(angle) + up * math.sin(angle)) * radius)
    for i in range(n if closed else n - 1):
        j = (i + 1) % n
        for k in range(sides):
            l = (k + 1) % sides
            faces.append([i * sides + k, i * sides + l, j * sides + l, j * sides + k])
    return points, faces


def merge(*parts):
    points, faces = [], []
    for p, f in parts:
        base = len(points)
        points += p
        faces += [[base + i for i in face] for face in f]
    return points, faces


def weighted(obj, group_name, minimum=0.5):
    group = obj.vertex_groups.get(group_name)
    if group is None:
        return []
    out = []
    for v in obj.data.vertices:
        for g in v.groups:
            if g.group == group.index and g.weight >= minimum:
                out.append(obj.matrix_world @ v.co)
                break
    return out


skull = weighted(body, 'Head')
lashes = [meshes['Eyelashes'].matrix_world @ v.co for v in meshes['Eyelashes'].data.vertices]
eye_z = sum(p.z for p in lashes) / len(lashes)
eye_y = min(p.y for p in lashes)
eye_dx = sum(abs(p.x) for p in lashes) / len(lashes)
head_top = max(p.z for p in skull)
head_front, head_back = min(p.y for p in skull), max(p.y for p in skull)
head_cy = (head_front + head_back) / 2


def half_width(z, span=0.025):
    return max((abs(p.x) for p in skull if abs(p.z - z) < span), default=0.075)


print('head: eyes', round(eye_z, 3), 'top', round(head_top, 3), 'front', round(head_front, 3), 'half width', round(half_width(eye_z), 3))
on_head = lambda count: [[('Head', 1.0)]] * count

# Glasses: two rounded frames in front of the eyes, a bridge, temples back to the ears; dark lenses as a separate piece.
LX, LZ = 0.027, 0.019
frame_parts, lens_points, lens_faces = [], [], []
for s in (1, -1):
    centre = Vector((s * (eye_dx + 0.004), eye_y - 0.013, eye_z - 0.003))
    ring = [centre + Vector((math.cos(a) * LX, 0, math.sin(a) * LZ * (1 - 0.15 * math.sin(a)))) for a in (k / 18 * math.tau for k in range(18))]
    frame_parts.append(tube(ring, 0.0022, 5, closed=True))
    start = len(lens_points)
    lens_points += [centre + Vector((0, 0.001, 0))] + [p + Vector((0, 0.001, 0)) for p in ring]
    lens_faces += [[start, start + 1 + k, start + 1 + (k + 1) % 18] for k in range(18)]
    lens_faces += [[start, start + 1 + (k + 1) % 18, start + 1 + k] for k in range(18)]
    ear = Vector((s * (half_width(eye_z) + 0.006), head_cy + 0.01, eye_z + 0.006))
    hinge = centre + Vector((s * LX, 0.002, 0.004))
    frame_parts.append(tube([hinge, hinge.lerp(ear, 0.5) + Vector((s * 0.004, 0, 0.002)), ear, ear + Vector((0, 0.012, -0.02))], 0.0022, 4))
inner = [Vector((s * (eye_dx + 0.004 - LX), eye_y - 0.013, eye_z + 0.004)) for s in (1, -1)]
frame_parts.append(tube([inner[0], (inner[0] + inner[1]) / 2 + Vector((0, -0.003, 0.003)), inner[1]], 0.002, 4))
points, faces = merge(*frame_parts)
pieces.append(rigid('Glasses', points, faces, on_head(len(points))))
pieces.append(rigid('Glasses_Lens', lens_points, lens_faces, on_head(len(lens_points))))

# Cap: a dome from the brow up over the skull, and a curved peak forwards.
brow = eye_z + 0.03
ra, rb, rh = half_width(brow) + 0.006, (head_back - head_front) / 2 + 0.006, head_top - brow + 0.006
points, faces, COLS, ROWS = [], [], 24, 7
for r in range(ROWS + 1):
    t = r / ROWS * math.pi / 2
    for c in range(COLS):
        phi = c / COLS * math.tau
        # The back of the cap reaches lower, down to the nape; the crown is a little flattened.
        drop = 0.03 * max(0.0, math.sin(phi)) * (1 - r / ROWS)
        points.append(Vector((math.cos(phi) * ra * math.cos(t) ** 0.8, head_cy + math.sin(phi) * rb * math.cos(t) ** 0.8, brow - drop + rh * math.sin(t) ** 1.3)))
for r in range(ROWS):
    for c in range(COLS):
        d = (c + 1) % COLS
        faces.append([r * COLS + c, r * COLS + d, (r + 1) * COLS + d, (r + 1) * COLS + c])
base = len(points)
PEAK = 9
for k in range(PEAK):
    phi = -math.pi / 2 + (k / (PEAK - 1) - 0.5) * math.radians(130)
    rim = Vector((math.cos(phi) * ra, head_cy + math.sin(phi) * rb, brow))
    peak = Vector((math.cos(phi) * (ra + 0.012), head_cy + math.sin(phi) * (rb + 0.09), brow - 0.018))
    bend = 0.012 * (1 - (2 * k / (PEAK - 1) - 1) ** 2)
    for p in (rim, peak + Vector((0, 0, -bend))):
        points += [p, p + Vector((0, 0, -0.005))]
for k in range(PEAK - 1):
    a, b = base + k * 4, base + (k + 1) * 4
    faces += [[a, b, b + 2, a + 2], [a + 1, a + 3, b + 3, b + 1], [a + 2, b + 2, b + 3, a + 3]]
pieces.append(rigid('Cap', points, faces, on_head(len(points))))

# Tie: a knot under the collar and a blade down the shirt front to the belt, a few millimetres off the cloth.
front = [shirt.matrix_world @ v.co for v in shirt.data.vertices]
front = [p for p in front if abs(p.x) < 0.03 and p.y < head_cy]


def chest_y(z):
    near = [p.y for p in front if abs(p.z - z) < 0.02]
    return (min(near) if near else min(p.y for p in front)) - 0.006


knot = max(p.z for p in front if p.z < eye_z - 0.12) - 0.02
bottom = 1.0 if shorts else 0.98
points, faces, weights = [], [], []


def chest_bones(z):
    w = smooth(1.18, 1.34, z)
    return [('Spine2', w), ('Spine1', 1 - w)] if 0 < w < 1 else [('Spine2' if w >= 1 else 'Spine1', 1.0)]


STEPS = 10
for i in range(STEPS + 1):
    z = knot - 0.04 - (knot - 0.04 - bottom) * i / STEPS
    w = 0.036 + 0.05 * (i / STEPS)
    y = chest_y(z)
    points += [Vector((-w / 2, y, z)), Vector((0, y - 0.004, z)), Vector((w / 2, y, z))]
    weights += [chest_bones(z)] * 3
for i in range(STEPS):
    a, b = i * 3, (i + 1) * 3
    faces += [[a, a + 1, b + 1, b], [a + 1, a + 2, b + 2, b + 1]]
tip = len(points)
points.append(Vector((0, chest_y(bottom) - 0.004, bottom - 0.045)))
weights.append(chest_bones(bottom))
last = STEPS * 3
faces += [[last, last + 1, tip], [last + 1, last + 2, tip]]
# Knot: a small wedge.
k0 = len(points)
y = chest_y(knot)
for z, w, dy in ((knot, 0.046, 0.0), (knot - 0.045, 0.03, 0.004)):
    points += [Vector((-w / 2, y - 0.002 - dy, z)), Vector((w / 2, y - 0.002 - dy, z)), Vector((w / 2, y - 0.018 - dy, z)), Vector((-w / 2, y - 0.018 - dy, z))]
    weights += [chest_bones(z)] * 4
faces += [[k0 + i, k0 + (i + 1) % 4, k0 + 4 + (i + 1) % 4, k0 + 4 + i] for i in range(4)] + [[k0 + 3, k0 + 2, k0 + 1, k0]]
pieces.append(rigid('Tie', points, faces, weights))
print('tie from', round(knot, 3), 'to', round(bottom, 3))

# Towel over the left shoulder: slices across the shoulder follow the shirt from the chest over the top to the back, then hang.
cloth = [shirt.matrix_world @ v.co for v in shirt.data.vertices]
SLICES = (0.05, 0.11, 0.17, 0.23)
ANGLES = [math.radians(a) for a in range(0, 181, 15)]
HANG = 0.3
grid = []
for x0 in SLICES:
    near = [p for p in cloth if abs(p.x - x0) < 0.03 and p.z > 1.1]
    top = max(p.z for p in near)
    chest = [p for p in near if top - 0.25 < p.z < top - 0.08] or near
    y0, y1 = min(p.y for p in chest), max(p.y for p in chest)
    # A smooth arch over the shoulder (an ellipse through the chest, the top and the back), a little off the cloth.
    cy, cz, ry, rz = (y0 + y1) / 2, top - 0.12, (y1 - y0) / 2 + 0.016, 0.12 + 0.016
    column = [Vector((x0, cy - math.cos(a) * ry, cz + math.sin(a) * rz)) for a in ANGLES]
    front_hang = [column[0] + Vector((0, -0.004 * k, -HANG * k / 4)) for k in (4, 3, 2, 1)]
    back_hang = [column[-1] + Vector((0, 0.004 * k, -HANG * k / 4)) for k in (1, 2, 3, 4)]
    grid.append(front_hang + column + back_hang)
rows = len(grid[0])
points = [p for column in grid for p in column]
faces = []
for i in range(len(SLICES) - 1):
    for j in range(rows - 1):
        a, b = i * rows + j, (i + 1) * rows + j
        faces.append([a, b, b + 1, a + 1])
count = len(points)
points += points[:]
faces += [list(reversed([v + count for v in f])) for f in faces]
pieces.append(rigid('Towel_Shoulder', points, faces, [[('Spine2', 1.0)]] * len(points)))

# ---------------------------------------------------------------- headband, whistle on a lanyard, captain's armband
def band_ring(centre, d, radius, half_width_, rows=2, cols=20):
    """A two-sided cloth band around an axis d through centre."""
    d = d.normalized()
    side = d.cross(Vector((0, 0, 1)))
    if side.length < 1e-3:
        side = d.cross(Vector((0, 1, 0)))
    side.normalize()
    up = side.cross(d)
    pts = []
    for r in range(rows):
        off = d * (-half_width_ + 2 * half_width_ * r / (rows - 1))
        for c in range(cols):
            a = c / cols * math.tau
            pts.append(centre + off + (side * math.cos(a) + up * math.sin(a)) * radius)
    fs = []
    for r in range(rows - 1):
        for c in range(cols):
            e = (c + 1) % cols
            fs.append([r * cols + c, r * cols + e, (r + 1) * cols + e, (r + 1) * cols + c])
    n = len(pts)
    pts += pts[:]
    fs += [[v + n for v in reversed(f)] for f in fs]
    return pts, fs


# Headband: across the forehead and round the skull, a little outside the hair.
HB, COLS = eye_z + 0.04, 28
ring_top = [Vector((math.cos(c / COLS * math.tau) * (ra + 0.014), head_cy + math.sin(c / COLS * math.tau) * (rb + 0.014), HB + (0.012 if math.sin(c / COLS * math.tau) < 0 else 0.0))) for c in range(COLS)]
ring_low = [p - Vector((0, 0, 0.032)) for p in ring_top]
points, faces = ring_top + ring_low, []
for c in range(COLS):
    e = (c + 1) % COLS
    faces.append([c, e, COLS + e, COLS + c])
n = len(points)
points += points[:]
faces += [[v + n for v in reversed(f)] for f in faces]
pieces.append(rigid('Headband', points, faces, on_head(len(points))))

# Lanyard round the neck down to a V on the chest, and the whistle at its tip (separate pieces, so the game paints them apart).
neck_z = knot + 0.045
front_y, back_y = chest_y(neck_z) - 0.004, head_cy + 0.045
tip_z = neck_z - 0.2
path = [Vector((0, back_y, neck_z + 0.01)), Vector((0.07, (front_y + back_y) / 2 + 0.01, neck_z + 0.005)), Vector((0.055, front_y, neck_z - 0.05)),
        Vector((0.012, chest_y(tip_z), tip_z + 0.01)), Vector((-0.012, chest_y(tip_z), tip_z + 0.01)),
        Vector((-0.055, front_y, neck_z - 0.05)), Vector((-0.07, (front_y + back_y) / 2 + 0.01, neck_z + 0.005))]
points, faces = tube(path, 0.0022, 4, closed=True)
pieces.append(rigid('Lanyard', points, faces, [[('Spine2', 1.0)]] * len(points)))
wy = chest_y(tip_z) - 0.008
whistle = [Vector((x, y, z)) for z in (tip_z + 0.006, tip_z - 0.012) for y in (wy - 0.014, wy + 0.004) for x in (-0.011, 0.011)]
box = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 2, 6, 4], [1, 5, 7, 3], [0, 4, 5, 1], [2, 3, 7, 6]]
pieces.append(rigid('Whistle', whistle, box, [[('Spine2', 1.0)]] * 8))

# Captain's armband on the upper arm (the rig's left).
a_start, a_end = arms[1]
dir_arm = (a_end - a_start).normalized()
points, faces = band_ring(a_start + (a_end - a_start) * 0.45, dir_arm, arm_radius + 0.012, 0.03)
pieces.append(rigid('Armband', points, faces, [[('LeftArm', 1.0)]] * len(points)))

# ---------------------------------------------------------------- preview (the T pose, pieces painted over the body), then export
if preview_dir:
    os.makedirs(preview_dir, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 16
    scene.render.resolution_x, scene.render.resolution_y = 900, 900
    scene.world = bpy.data.worlds.new('w')
    scene.world.use_nodes = True
    scene.world.node_tree.nodes['Background'].inputs[0].default_value = (0.75, 0.8, 0.9, 1)
    colours = {'Shirt_Tank': (0.9, 0.3, 0.05), 'Body_Shoulders': (0.62, 0.4, 0.28), 'Pads_Knee': (0.9, 0.9, 0.9), 'Socks_Crew': (0.1, 0.2, 0.7),
               'Sleeve_Arm': (0.05, 0.05, 0.06), 'Soles': (0.95, 0.95, 0.95), 'Band_Wrist': (0.9, 0.1, 0.1), 'Body': (0.62, 0.4, 0.28), 'Shorts': (0.15, 0.15, 0.2), 'Shoes': (0.1, 0.5, 0.9),
               'Pants_Long': (0.15, 0.15, 0.2), 'Jacket': (0.1, 0.14, 0.3), 'Sleeves_Jacket': (0.1, 0.14, 0.3), 'Shirt': (0.95, 0.95, 0.95), 'Pants': (0.2, 0.2, 0.22),
               'Tie': (0.6, 0.05, 0.08), 'Cap': (0.9, 0.5, 0.05), 'Glasses': (0.05, 0.05, 0.05), 'Glasses_Lens': (0.1, 0.12, 0.15), 'Towel_Shoulder': (0.97, 0.97, 0.95),
               'Headband': (0.9, 0.1, 0.1), 'Lanyard': (0.05, 0.05, 0.05), 'Whistle': (0.8, 0.8, 0.85), 'Armband': (0.95, 0.8, 0.1)}
    if preview_dir.endswith('-jacket'):
        for name in ('Sleeves_Long', 'Shirt_Tank', 'Body_Shoulders', 'Pads_Knee', 'Socks_Crew', 'Sleeve_Arm', 'Band_Wrist'):
            colours.pop(name, None)
    for obj in [o for o in bpy.data.objects if o.type == 'MESH']:
        colour = colours.get(obj.name.replace('Ch38_', ''))
        obj.hide_render = colour is None
        if colour:
            material = bpy.data.materials.new(obj.name)
            material.diffuse_color = (*colour, 1)
            material.use_nodes = True
            material.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*colour, 1)
            obj.data.materials.clear()
            obj.data.materials.append(material)
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 2.5
    sun.rotation_euler = (math.radians(55), 0, math.radians(-40))
    scene.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    scene.collection.objects.link(cam)
    scene.camera = cam
    for view, direction, target, distance in (('front', Vector((0.35, -1, 0.1)), Vector((0, 0, 0.95)), 3.4), ('back', Vector((-0.35, 1, 0.1)), Vector((0, 0, 0.95)), 3.4),
                                              ('knee', Vector((0.5, -1, 0.15)), Vector((0, 0, 0.35)), 1.5), ('arm', Vector((0.2, -1, 0.5)), Vector((0.45, 0, 1.4)), 1.3),
                                              ('head', Vector((0.6, -1, 0.25)), Vector((0, 0, 1.45)), 1.0)):
        direction.normalize()
        cam.location = target + direction * distance
        cam.rotation_euler = (-direction).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = f'{preview_dir}/gear-{view}.png'
        bpy.ops.render.render(write_still=True)
    for obj in pieces:
        obj.data.materials.clear()

bpy.ops.object.select_all(action='DESELECT')
rig.select_set(True)
for obj in pieces:
    obj.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_animations=False, export_skins=True, export_materials='NONE',
                          export_texcoords=False, export_normals=True, export_yup=True)
print('exported', out)
