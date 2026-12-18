"""Basketball player, built on athlete-tee. Run via npm run basket:model.
Profiles in millimetres, X left, Y up, Z forward. The original bind transforms
are restored by prepare-basket.mjs after export (Blender reorients bones).
"""
import sys
import math
from math import sin, cos, pi, tau, exp, sqrt
from random import Random

import bpy
import bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree

source, out = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)
rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
hands = next(o for o in bpy.data.objects if o.type == 'MESH' and 'Body' in o.name)
for o in list(bpy.data.objects):
    if o.type == 'MESH':
        o.name = 'Source_' + o.name
        o.data.name = o.name
parts = []
sides = [(1, 'Left'), (-1, 'Right')]


def mix(a, b, t):
    return a + (b - a) * t


def ramp(a, b, x):
    return min(1, max(0, (x - a) / (b - a)))


def blend(a, b, t):
    return {a: 1 - t, b: t}


class Part:
    def __init__(self, name):
        self.name = name
        self.points, self.faces, self.weights, self.uv = [], [], [], []
        parts.append(self)

    def add(self, p, w, uv=(0, 0)):
        self.points.append(Vector(p))
        self.weights.append({w: 1} if isinstance(w, str) else w)
        self.uv.append(uv)
        return len(self.points) - 1

    def seam(self, other, i, uv=(0, 0)):
        return self.add(other.points[i], other.weights[i], uv)

    def link(self, a, b, flip=False, closed=True):
        if not a:
            return
        assert len(a) == len(b)
        for i in range(0 if closed else 1, len(a)):
            f = [a[i-1], a[i], b[i], b[i-1]]
            self.faces.append(f[::-1] if flip else f)

    def export(self):
        me = bpy.data.meshes.new(self.name)
        obj = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(obj)
        me.from_pydata([(x*.001, -z*.001, y*.001) for x, y, z in self.points], [], self.faces)
        me.update()
        for f in me.polygons:
            f.use_smooth = True
        uv = me.uv_layers.new()
        for loop in me.loops:
            u, v = self.uv[loop.vertex_index]
            uv.data[loop.index].uv = (u, 1-v)
        obj.parent = rig
        obj.modifiers.new('Armature', 'ARMATURE').object = rig
        for i, weights in enumerate(self.weights):
            for name, value in weights.items():
                if value > 0:
                    group = obj.vertex_groups.get(name) or obj.vertex_groups.new(name=name)
                    group.add([i], value, 'REPLACE')
        obj.select_set(True)


body, shirt, shorts, shoes = map(Part, ['Body', 'Shirt', 'Shorts', 'Shoes_Socks'])


def torso(y):
    if y < 1090:
        return blend('Hips', 'Spine', ramp(965, 1090, y))
    if y < 1210:
        return blend('Spine', 'Spine1', ramp(1090, 1210, y))
    return blend('Spine1', 'Spine2', ramp(1210, 1310, y))


# Jersey. Two half panels meet at the side up to the armpit, then
# separate and meet again on top of each strap. UVs measure edge distances.
profile = [(912, 189, 147), (921, 190, 147), (951, 174, 133), (976, 183, 142),
           (994, 181, 136), (1012, 156, 114), (1031, 165, 126), (1044, 163, 126),
           (1062, 149, 109), (1110, 154, 111), (1180, 158, 111), (1240, 171, 116), (1280, 185, 122)]
collar, armholes = {}, {1: {}, -1: {}}
for f in [1, -1]:
    prev = []
    for row, (y, rx, rz) in enumerate(profile):
        ring = []
        for i in range(-10, 11):
            a = i*pi/20
            fold = ramp(1220, 995, y)
            ripple = sin(9*a + y*.009)*4 + sin(15*a - y*.007)*3
            x = sin(a)*(rx + ripple*fold)
            h = y + fold*(sin(a*3 + y*.016)*10 + 19*sin(a)*cos(y*.021) + 10*sin(a*2 + y*.045))
            z = 10 - (y-930)*.065 + f*cos(a)*(rz + ripple*(.4+fold))
            ring.append(shirt.add((x, h, z), torso(h), ((10-abs(i))*23, 300)))
        shirt.link(prev, ring, f < 0, False)
        prev = ring
    for s, _ in sides:
        armholes[s][f] = [prev[10+s*10]]
    # armhole contour from underarm, round the pec and over the shoulder
    for row, (y, edge, depth) in enumerate([(1303,182,43),(1345,163,72),(1389,145,78),(1431,134,69),
                                            (1460,132,54),(1478,134,36),(1488,137,19),(1493,139,0)]):
        t = (row+1)/8
        ring = []
        for i in range(-10, 11):
            u = abs(i)/10
            a = i*pi/20
            x = edge*mix(sin(a), i/10, min(1, t*2))
            top = 1493 + 12*(1-u) - (78 if f>0 else 31)*sqrt(max(0, 1-(u/.6)**2))
            h = mix(1280, top, t) + (y-mix(1280,1493,t))*u
            d = mix(125+9*sin(t*pi), (90 if f>0 else 76)*sqrt(max(0,1-(u/.6)**2)), t**3)
            z = mix(-13,-22,t) + f*mix(d,depth,u**(2+4*t))
            w = blend('Spine2', ('Right' if i < 0 else 'Left')+'Shoulder', ramp(.42,1,u)*t*.72)
            ring.append(shirt.add((x,h,z), w, ((1-u)*edge, (1-t)*170+max(0,u-.6)*140)))
        shirt.link(prev, ring, f < 0, False)
        prev = ring
        for s, _ in sides:
            armholes[s][f].append(ring[10+s*10])
    collar[f] = prev[4:17]

# Skin sewn to the collar. Broader at the base of the neck.
edge = collar[1][:-1] + collar[-1][:0:-1]
prev = [body.seam(shirt,i) for i in edge]
for t, radius, height, weight in [(.32,76,1504,.12),(.74,53,1515,.4),(1,47,1528,.78)]:
    ring = []
    for i, v in enumerate(edge):
        a = (i-6)*tau/24
        ridge = 7*exp(-((abs(sin(a))-(.36+.36*t))/.18)**2)
        p = Vector(((radius+ridge)*sin(a),height-18*cos(a),-21+3*t+(radius*1.11+ridge)*cos(a)))
        ring.append(body.add(shirt.points[v].lerp(p,t), blend('Spine2','Neck',weight)))
    body.link(prev,ring)
    prev = ring
neck = prev

# Arms. Front of the biceps, triceps and brachioradialis have different peaks.
# U along the limb, V around it, for ink and compression gear.
for s, side in sides:
    edge = armholes[s][1][:-1] + armholes[s][-1][:0:-1]
    # Close the entire opening under the strap with a rounded shoulder socket.
    # The humerus turns inside it. No ring has to interpolate a half turn of twist.
    prev = [body.seam(shirt,i, (0,j/16)) for j,i in enumerate(edge)]
    for x, radius in [(160,66),(181,59),(201,50),(219,35),(231,16),(234,4)]:
        ring = []
        for j,i in enumerate(edge):
            a = tau*j/16
            p = Vector((s*x,1429-radius*cos(a),-29+radius*sin(a)))
            if x == 160:
                p = shirt.points[i].lerp(p,.54)
                p.y += 1.5*max(0,-cos(a))
            ring.append(body.add(p,blend('Spine2',side+'Shoulder',.8 if x==160 else 1),(.2,j/16)))
        body.link(prev,ring,s>0)
        prev = ring
    body.faces.append(prev[::-1] if s>0 else prev)
    prev = []
    for x, y, rz, up, down in [
            (144,1428,13,13,13),(154,1428,36,36,36),(171,1428,54,54,54),
            (194,1428,60,58,58),(220,1426,66,63,61),(252,1424,65,60,61),(285,1421,63,55,61),(301,1419,61,52,61),
            (330,1418,60,51,64),(364,1418,57,50,66),(396,1418,52,45,59),
            (426,1417,45,42,49),(448,1416,43,42,42),(465,1415,44,44,41),
            (484,1415,45,42,40),(514,1416,48,45,44),(543,1417,46,42,42),
            (577,1418,40,36,37),(622,1419,34,30,30),(665,1420,32,25,25),(685,1421,31,24,22)]:
        ring = []
        for j in range(16):
            a = tau*j/16
            front, high = sin(a), -cos(a)
            swell = sin(3*a + x*.013)*2.8*ramp(680,580,x)
            biceps = exp(-((x-364)/55)**2)*max(0,front)*8
            elbow = x + 17*high*ramp(415,465,x)*ramp(520,465,x)
            # Anchor the deltoid origin to the clavicle. Fade out before
            # the insertion so that the biceps follows the humerus fully.
            if x < 285:
                anchor = .16*ramp(254,149,x)*(.84+.16*high)
                weight = blend(side+'Arm',side+'Shoulder',anchor)
            else:
                weight = blend(side+'Arm',side+'ForeArm',ramp(428,505,elbow))
            p = Vector((x*s,y+high*((up if high>0 else down)+swell),-30-10*sin((x-180)*pi/505)+front*(rz+swell+biceps)))
            if x < 220:
                p.z = -29+front*rz
            ring.append(body.add(p,weight,(x/700,j/16)))
        body.link(prev,ring,s>0)
        prev = ring

    # Cut the donor hand at the wrist, weld UV splits, stitch its actual
    # boundary to the forearm. Keep the donor weights through the fingertips.
    bm = bmesh.new()
    bm.from_mesh(hands.data)
    bm.transform(hands.matrix_world)
    deform = bm.verts.layers.deform.active
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=.00005)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:]+bm.edges[:]+bm.faces[:], plane_co=(s*.701,0,0),
                           plane_no=(s,0,0), clear_inner=True, dist=.000001)
    ids = {}
    for v in bm.verts:
        x,z,y = v.co*1000
        weights = {hands.vertex_groups[k].name:w for k,w in v[deform].items()}
        ids[v] = body.add((x,y,-z), weights,(1,0))
    for face in bm.faces:
        body.faces.append([ids[v] for v in face.verts])
    rim = [ids[v] for v in bm.verts if abs(abs(v.co.x)-.701)<.00001]
    def phase(i):
        _, y, z = body.points[i]
        return math.atan2(z+32,1421-y) % tau
    rim.sort(key=phase)
    i = j = 0
    while i < 16 or j < len(rim):
        a, b = prev[i%16], rim[j%len(rim)]
        if (i+1)*tau/16 <= (phase(rim[j+1]) if j+1<len(rim) else tau):
            i += 1
            tri = [a,prev[i%16],b]
        else:
            j += 1
            tri = [a,rim[j%len(rim)],b]
        body.faces.append(tri[::-1] if s>0 else tri)
    bm.free()

# Leg, shoe and shorts. The leg starts inside the returned hem.
for s, side in sides:
    prev = []
    for y, rx, depth, dz in [(251,31,34,0),(273,41,43,-2),(287,45,49,-4),
                             (323,46,49,-2),(365,50,53,-3),(397,52,54,-3),(418,51,52,-2),(445,47,50,0),
                             (467,47,51,0),(488,50,53,4),(506,52,55,5),(532,54,59,3),(555,61,65,0),(606,70,75,0),(650,75,79,0)]:
        ring = []
        for j in range(16):
            a = j*tau/16
            x = 128-(y-503)*.063
            z = -4+(y-503)*.09
            shin = max(0,cos(a))**12 * 4
            # Gastrocnemius, with the medial belly extending a little further down.
            for sign in (-1,1):
                muscle = exp(-((y-396-sign*10)/43)**2 - ((sin(a)-.46*sign)/.37)**2)
                shin -= 8*muscle*max(0,-cos(a))
            w = blend(side+'Leg',side+'UpLeg',ramp(452,554,y))
            ring.append(body.add((s*(x+rx*sin(a)),y,z+dz+depth*cos(a)+shin), w, (0,0)))
        body.link(prev,ring,s<0)
        prev = ring

    # Inner arc closes the crotch. The two outer arcs continue up to
    # a shared centre seam, with equal weights where they meet.
    prev = []
    for y, rx, rz in [(590,86,92),(562,101,109),(569,103,110),(600,102,108),(729,99,110),(795,102,119)]:
        ring = []
        for i in range(-2,14):
            a = i*tau/16
            fold = 4*sin(5*a+y*.006)+2*sin(7*a)
            x = 116-(y-562)*.06 + (rx+fold)*sin(a)
            if y == 795 and (i<=0 or i>=8):
                x = 0 if i<=-2 or i>=10 else 90+45*min(i,8-i)
            h = y + ramp(700,562,y)*(8*sin(a)+5*cos(3*a))
            z = 7+(rz+fold)*cos(a)
            w = blend('Hips',side+'UpLeg',ramp(0,88,x)*ramp(910,800,y) if y==795 else 1)
            ring.append(shorts.add((s*x,h,z), w, (abs(4-i)*42,y-562)))
        shorts.link(prev,ring,s<0)
        prev = ring
    prev = prev[:13]
    for y, rx, rz in [(839,197,135),(895,181,129),(948,158,113),(980,135,90)]:
        ring = []
        for i in range(13):
            a = pi*i/12
            x = rx*sin(a)
            z = 6+rz*cos(a)
            w = blend('Hips',side+'UpLeg',ramp(945,785,y)*ramp(0,105,x))
            ring.append(shorts.add((s*x,y,z), w, (abs(6-i)*40, y-562)))
        shorts.link(prev,ring,s<0,False)
        prev = ring
    shorts.faces.append(prev if s>0 else prev[::-1])

    # U = colour slot in the shoe palette. Each section shares its edge
    # with the next, but keeps a sharp colour break.
    def foot(x, y, z, slot, sock=False):
        w = blend(side+'Foot',side+'Leg',ramp(109,186,y)) if sock else blend(side+'Foot',side+'ToeBase',ramp(88,167,z))
        return shoes.add((s*(149+x+.137*z),y,-39+z), w, (slot,0))

    # heel, toe, width, heights at heel and toe, colour of strip below
    prev = []
    for heel,toe,width,h0,h1,slot in [
        (-71,226,56,0,0,0),(-78,235,61,9,7,0),(-79,237,62,15,12,2),
        (-81,236,63,32,24,1),(-79,233,62,40,28,1),(-75,231,59,45,33,0),
        (-72,227,57,70,56,3),(-70,207,54,93,67,4),(-67,160,52,111,81,4),
        (-64,103,51,124,111,3),(-61,72,49,131,153,3),(-61,69,50,148,174,0),
        (-56,61,45,155,177,1),(-42,45,35,147,154,0),(-30,33,26,121,125,0)]:
        ring = []
        for i in range(16):
            a = tau*i/16
            t = (1+cos(a))*.5
            z = mix(heel,toe,t)
            x = width*(abs(sin(a))**.61)*(1 if i<=8 else -1)*(1-.13*(1-t))
            y = mix(h0,h1,t)+ramp(190,234,z)*12
            # Raised heel counter and angular quarter panel over the forefoot.
            if h0 == 93:
                y += max(0,1-abs(z-38)/61)*19 - max(0,1-abs(z-123)/52)*11
            if h0 == 70:
                y += max(0,1-abs(z-20)/79)*13
            if h0 == 40:
                y += max(0,1-abs(z-105)/64)*10
            ring.append(foot(x,y,z,slot))
        if prev:
            if shoes.uv[prev[0]][0] != slot:
                prev = [shoes.seam(shoes,k,(slot,0)) for k in prev]
            shoes.link(prev,ring,s<0)
        else:
            shoes.faces.append(ring[::-1] if s>0 else ring)
        prev = ring

    # Cross laces on the instep
    for z, h, slope in [(170,81,.18),(148,90,.38),(126,102,.5),(104,118,.75),(88,138,1.3),(77,158,1.6)]:
        for sign in [1,-1]:
            prev = []
            for x in [-31,0,31]:
                ring = []
                for dz in [-2.7,2.7]:
                    offset = dz+x*.21*sign
                    ring.append(foot(x,h-offset*slope-14*(x/31)**2,z+offset,5))
                shoes.link(prev,ring,s<0,False)
                prev = ring
    # Tread blocks on the outsole
    for z in [-38,-17,4,97,117,137,157,177]:
        width = 32 if z < 40 else 40
        row = []
        for x in [-width,0,width]:
            strip = [foot(x,-.7,z+dz+abs(x)*.25,4) for dz in [-4,4]]
            shoes.link(row,strip,s>0,False)
            row = strip
    # Crew socks with rolled welt
    prev = []
    for y, width, slot in [(113,39,1),(150,41,1),(184,39,1),(210,40,1),(237,42,1),(245,44,2),
                           (253,46,1),(259,47,2),(267,49,1),(273,50,1),(272,36,1)]:
        ring = []
        for i in range(12):
            a = tau*i/12
            dz = (y-128)*.09
            x = width*sin(a)-(y-128)*.075
            ring.append(foot(x-.137*dz,y,dz+(width+4)*cos(a),slot,True))
        if prev:
            prev = [shoes.seam(shoes,k,(slot,0)) for k in prev]
            shoes.link(prev,ring,s<0)
        prev = ring


# Atlas coordinates in 627-unit tiles, followed by cheek, jaw, nasal width,
# projection, lip fullness, chin projection and ear size.
faces = [(320,237,353,434,565, .91, .86, 20,16,1, -3,27),
         (316,231,329,418,567,1.07,1.05, 26,14,1.3,1,30),
         (323,225,323,411,574,1.03,1.11, 24,18,1.1,4,29),
         (316,228,359,435,580, .96, .95, 19,19,.84,0,31),
         (321,255,380,454,582,1.05,1.04, 22,14,.91,-1,28),
         (317,250,373,454,581, .94, .92, 23,17,1.2,2,32)]
# Front height, half width, facial plane, rear height, occipital depth.
# The mandibular angle drops below the ear, the cranium rises behind it.
skull = [(1530,51,75,1583,-80),(1536,55,86,1586,-83),(1546,60,92,1590,-86),
         (1555,62,92,1594,-87),(1564,63,90,1598,-91),(1573,64,92,1601,-94),
         (1578,65,92,1604,-96),(1581,66,92,1606,-97),(1586,67,92,1609,-99),
         (1592,68,92,1612,-101),(1600,70,91,1616,-103),(1604,71,91,1618,-104),
         (1607,72,91,1620,-105),(1610,72.5,91,1622,-105.6),(1614,73,91,1624,-106),
         (1619,74,91,1627,-107),
         (1627,75,91,1632,-108),(1636,76,90,1639,-109),(1645,76,89,1646,-110),
         (1652,75,90,1652,-110),(1660,75,93,1660,-110),(1667,76,95,1667,-109),
         (1676,77,94,1676,-108),(1687,78,92,1687,-106),(1703,77,88,1703,-102),
         (1719,73,81,1719,-93),(1735,64,70,1735,-81),(1748,51,55,1748,-66),
         (1758,35,36,1758,-48),(1764,17,13,1764,-28),(1766,2,-5,1766,-9)]
# Bridge to tip and columella. The alae have independent width and height.
nose_profile = {1600:(.08,.46,0),1604:(.47,.56,3),1607:(.81,.65,6),1610:(.97,.71,7),1614:(1,.69,6),
                1619:(.94,.64,3),1627:(.81,.59,1),1636:(.64,.58,0),1645:(.4,.57,0),
                1652:(.17,.65,0),1660:(.09,.75,0)}


def dome(a, h):
    y = min(h,1766)
    k = next(i for i,row in enumerate(skull) if row[0]>=y)
    lo, hi = skull[k-1], skull[k]
    rx, front, back = [mix(lo[i], hi[i], ramp(lo[0],hi[0],y)) for i in (1,2,4)]
    # High parietal vault, fuller behind the ears. Continue the same
    # ellipse through the seam shared by all hair meshes.
    up = max(0,(h-1660)/106)
    arc = sqrt(max(.0003,1-up*up))
    f = ramp(1636,1676,h)
    rx = mix(rx,80*arc,f)
    back = mix(back,-10-104*arc,f)
    front = mix(front,-10+104*arc,f)
    return Vector((rx*sin(a)*(1-.074*cos(a)*ramp(1600,1660,h)),h,mix(back,front,(1+cos(a))*.5)))


angles = [math.copysign(pi*(abs(j)/18)**1.37,j) for j in range(-18,18)]
for n, (cx,eye,nose,mouth,chin,cheek,jaw,bridge,tip,lip,chin_z,ear) in enumerate(faces):
    face = Part('Body_Head'+str(n))

    def tile(u,v):
        return ((n%2+u/627)/2,(n//2+v/627)/2 if n<4 else v/627)

    # Common weighted neck seam. The upper throat moves with the mandible.
    prev = []
    for i in neck[18:]+neck[:18]:
        k = face.seam(body,i)
        face.points[k].y += 13
        prev.append(k)
    ring = []
    for a in angles:
        c = cos(a)
        ring.append(face.add(((46+4*exp(-((c-.33)/.3)**2))*sin(a),1555-16*c,-17+54*c),blend('Neck','Head',.65)))
    i = j = 0
    while i<24 or j<36:
        a, b = prev[i%24], ring[j%36]
        if (i+1)*tau/24-pi <= (angles[j+1] if j+1<36 else pi):
            i += 1
            face.faces.append([a,prev[i%24],b])
        else:
            j += 1
            face.faces.append([a,ring[j%36],b])
    prev = ring
    for y, rx, front, rear, back in skull:
        ring = []
        for a in angles:
            c = max(0,cos(a))
            x, _, z = dome(a,y)
            width = mix(1,mix(jaw,cheek,ramp(1570,1635,y)),ramp(1687,1640,y))
            x *= width
            z += c*(1-c)*ramp(1687,1650,y)*ramp(1520,1550,y)*49
            def bulge(px, py, w, h):
                return exp(-((abs(x)-px)/w)**2-((y-py)/h)**2)*min(1,c*4)
            z += (4+chin_z*.35)*bulge(31,1664,24,9)-9*bulge(34,1646,19,10)+6*bulge(49,1626,18,13)
            if y in nose_profile:
                height, spread, wing = nose_profile[y]
                z += (tip+[4,3,4,4,4,5][n])*height*exp(-(x/(bridge*spread*1.11))**2)*c
                z += wing*bulge(bridge*.72,1609,bridge*.36,11)
            z += lip*(5*bulge(0,1587,24,6)+5*bulge(0,1575,21,6)-1.4*bulge(0,1581,25,3))
            z += chin_z*bulge(0,1546,37,15)-2*bulge(0,1565,22,6)
            if y == 1687:
                z = dome(a,y).z
            h = mix(y,rear,(1-cos(a))*.5)
            # Keep the jaw low as far as the masseter, then turn up to the ear.
            low = ramp(1600,1530,y)
            h -= low*(4*exp(-((cos(a)-.24)/.42)**2)-6*ramp(.28,-.43,cos(a)))
            x *= 1+low*(.014*exp(-((cos(a)-.24)/.42)**2)-.18*ramp(.37,-.48,cos(a)))
            # Ease the last two mandibular rings into the neck.
            throat = ramp(1550,1530,y)*ramp(.68,.02,cos(a))
            x = mix(x,47*sin(a),.75*throat)
            z += 6*low*max(0,-cos(a))
            z = mix(z,-17+58*cos(a),.27*throat)
            # Keep the projection inside the face, including under the jaw.
            u = cx + x * 2.71 / width * (1-.13*(1-c))
            if y>=1645:
                v = eye-(y-1645)*2.5
            elif y>=1604:
                v = mix(nose,eye,(y-1604)/41)
            elif y>=1581:
                v = mix(mouth,nose,(y-1581)/23)
            else:
                v = mix(chin,mouth,(y-1530)/51)
            ring.append(face.add((x,h,z),'Head',tile(u,v)))
        face.link(prev,ring)
        prev = ring
        if y == 1687:
            break

    for s,_ in sides:
        prev = []
        for r, dz in [(.2,-16),(.85,-11),(1,0),(.9,6),(.64,5),(.49,0),(.26,4),(.05,2)]:
            ring = []
            for j in range(12):
                a = tau*j/12
                u,v = r*cos(a), r*sin(a)
                x = 75*cheek + u*5 + 2*v + dz*.85
                h = 1630+v*ear*.87
                ring.append(face.add((s*x,h,-7-13*u-5*v+dz*.35),'Head',tile(314+s*(206+u*21),294-v*66)))
            if not prev:
                face.faces.append(ring[::-1] if s>0 else ring)
            face.link(prev,ring,s<0)
            prev = ring
        face.faces.append(prev if s>0 else prev[::-1])


def lock(mesh, path, width, count=5):
    prev = []
    for i, p in enumerate(path):
        d = (path[min(len(path)-1,i+1)]-path[max(0,i-1)]).normalized()
        # Transport the tangent frame to avoid turning the strand inside out.
        if i == 0:
            across = d.cross(Vector((1,0,0))).normalized()
        else:
            across = (across-d*d.dot(across)).normalized()
        up = d.cross(across)
        if width[i] == 0:
            end = mesh.add(p,'Head',(.5,2+i*.29))
            for j in range(count):
                mesh.faces.append([prev[j-1],prev[j],end])
            return
        ring = []
        for k in range(count):
            a = tau*k/count
            point = p+(across*cos(a)+up*sin(a))*width[i]
            ring.append(mesh.add(point,'Head',(k/count,2+i*.29)))
        mesh.link(prev,ring)
        prev = ring
    mesh.faces.append(prev)


rng = Random(541)
for style in ['Shaved','Rows','Fade','Buzz','Waves','Afro','Locks']:
    mesh = Part('Hair_'+style)
    prev = []
    # All seven crowns continue the last skull ring. Stubble and temple
    # gradients are painted directly on both sides of this common seam.
    curly = style in ['Afro','Fade']
    steps = 13 if curly else 5 if style=='Locks' else 7
    for i in range(steps+1):
        t = i/steps
        ring = []
        for j, a in enumerate(angles):
            y = mix(1687,1766,sin(t*pi/2))
            p = dome(a,y)
            normal = (p-Vector((0,1658,-6))).normalized()
            bump = {'Rows':1,'Buzz':1,'Waves':2,'Locks':9}.get(style,0)*ramp(0,.35,t)
            if curly:
                size = 29 if style=='Afro' else 17
                lift = sin(t*pi/2)
                # Carry width up to the parietal ridge before rounding
                # across the crown, with less height directly at the pole.
                p.x *= 1+.29*lift**2
                bump = lift**1.5*(size*(1-.33*lift**4)+(1-t**5)*(.9*sin(13*a+i*.6)+rng.uniform(-1,1.8)))
            if style == 'Waves':
                bump += .65*cos(i*pi+.8*sin(a*5))*ramp(0,.2,t)
            ring.append(mesh.add(p+normal*bump,'Head',(j/18,t)))
        mesh.link(prev,ring)
        prev = ring
    mesh.faces.append(prev)
    if style == 'Rows':
        scalp = BVHTree.FromPolygons(mesh.points, mesh.faces)
        origin = Vector((0,1658,-6))
        for k in range(-4,5):
            path = []
            for j in range(14):
                a = mix(.48-.024*abs(k),3.49,j/13)
                lane = k*.316
                p = Vector((80*sin(lane),1658+112*cos(lane)*sin(a),-6+104*cos(lane)*cos(a)))
                point, normal, _, _ = scalp.ray_cast(origin, (p-origin).normalized())
                path.append(point+normal*3 if point else p)
            path.append(path[-1]+Vector((0,-22,-2)))
            lock(mesh,path,[2]+[6]*12+[5,2],5)
    if style == 'Locks':
        for k in range(65):
            a = k*2.4+rng.uniform(-.13,.13)
            p = dome(a,1690+k*1.16)
            d = (p-Vector((0,1658,-6))).normalized()
            # Comb out and down about the scalp. At the crown the tangents
            # spread radially, near the temples they hang alongside the face.
            fall = Vector((sin(a),0,cos(a)))*d.y-Vector((0,1,0))*math.hypot(d.x,d.z)
            fall += Vector((cos(a),0,-sin(a)))*rng.uniform(-.46,.46)
            length = rng.uniform(35,58)
            radius = rng.uniform(5.3,7.1)
            path = [p+d*h+fall*(length*t) for h,t in [(2,0),(17,.45),(18,.91),(17,1)]]
            lock(mesh,path,[radius,radius*1.05,radius*.8,0],6)

band = Part('Gear_Headband')
prev = []
for h, pad in [(0,-2),(1,3),(4,4),(18,4),(21,3),(22,-2)]:
    ring = []
    for a in angles:
        p = dome(a,1667+11*cos(a)+h)
        ring.append(band.add(p+Vector((sin(a)*pad,0,cos(a)*pad)),'Head'))
    band.link(prev,ring)
    prev = ring

bpy.ops.object.select_all(action='DESELECT')
rig.select_set(True)
for part in parts:
    if part.name.startswith(('Body_Head','Hair_','Gear_')):
        for p in part.points:
            p.y -= 13
    part.export()
bpy.context.view_layer.objects.active = rig
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_animations=False,
                          export_skins=True, export_materials='NONE', export_normals=True, export_yup=True)
print('exported', out)

