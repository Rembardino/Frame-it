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
]

# ---------------------------------------------------------------- knee pads, socks, sleeve, soles
knee = bone('LeftLeg')[0].z


def pad(p, n):
    front = smooth(0.1, 0.7, -n.y)
    bump = math.cos(math.pi / 2 * min(1.0, abs(p.z - knee - 0.012) / 0.08)) ** 2
    return p + n * (0.006 + 0.016 * front * bump)


pieces.append(piece('Pads_Knee', body, [level(knee - 0.09), level(knee + 0.08)], lambda p: knee - 0.09 < p.z < knee + 0.08 and abs(p.x) < 0.3, pad, cuts=1))
pieces.append(piece('Socks_Crew', body, [level(0.27)], lambda p: p.z < 0.27 and abs(p.x) < 0.3, puff(0.005)))
elbow, wrist = bone('LeftForeArm')
pieces.append(piece('Sleeve_Arm', body, [across(elbow.x - 0.15), across(wrist.x - 0.015)], lambda p: elbow.x - 0.15 < p.x < wrist.x - 0.015 and p.z > 1.2, puff(0.004)))
pieces.append(piece('Soles', shoes, [level(0.032)], lambda p: p.z < 0.032, puff(0.003)))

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
               'Sleeve_Arm': (0.05, 0.05, 0.06), 'Soles': (0.95, 0.95, 0.95), 'Band_Wrist': (0.9, 0.1, 0.1), 'Body': (0.62, 0.4, 0.28), 'Shorts': (0.15, 0.15, 0.2), 'Shoes': (0.1, 0.5, 0.9)}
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
                                              ('knee', Vector((0.5, -1, 0.15)), Vector((0, 0, 0.35)), 1.5), ('arm', Vector((0.2, -1, 0.5)), Vector((0.45, 0, 1.4)), 1.3)):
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
