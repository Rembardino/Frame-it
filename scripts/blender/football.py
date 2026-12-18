"""Football player, built on athlete-tee. Run via npm run football:model.
Profiles in millimetres, X left, Y up, Z forward. The original bind transforms
are restored by prepare-football.mjs after export (Blender reorients bones).
"""
import sys
import math
from math import sin, cos, pi, tau, exp, sqrt
from random import Random

import bpy
import bmesh
from mathutils import Vector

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



# All cloth, limbs and boots share one atlas, in pixels on a 512 square.
body = shirt = shorts = shoes = Part('Body_Shirt_Shorts_Socks_Shoes')


def torso(y):
    if y < 1090:
        return blend('Hips', 'Spine', ramp(965, 1090, y))
    if y < 1210:
        return blend('Spine', 'Spine1', ramp(1090, 1210, y))
    return blend('Spine1', 'Spine2', ramp(1210, 1310, y))


# Jersey. Two half panels meet at the side up to the armpit, then
# separate and meet again above each shoulder. Each half uses the full width of its atlas tile.
profile = [(927,185,139),(937,187,139),(966,172,128),(983,181,135),
           (1000,169,123),(1014,172,130),(1039,156,117),(1055,163,121),
           (1102,152,109),(1180,161,113),(1240,177,119),(1280,185,124)]
hem = {}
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
            ring.append(shirt.add((x, h, z), torso(h), ((128 if f>0 else 384)+i*(12*f), 264-(y-927)*.447)))
        if not prev:
            hem[f] = ring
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
            x = edge*mix(sin(a), i/10, min(.68, t*1.35))
            top = 1493 + 12*(1-u) - (60 if f>0 else 23)*sqrt(max(0, 1-(u/.6)**2))
            h = mix(1280, top, t) + (y-mix(1280,1493,t))*u
            d = mix(125+9*sin(t*pi), (90 if f>0 else 76)*sqrt(max(0,1-(u/.6)**2)), t**3)
            z = mix(-13,-22,t) + f*mix(d,depth,u**(2+4*t))
            w = blend('Spine2', ('Right' if i < 0 else 'Left')+'Shoulder', ramp(.42,1,u)*t*.72)
            ring.append(shirt.add((x,h,z), w, ((128 if f>0 else 384)+i*(12*f), 106-98*t)))
        shirt.link(prev, ring, f < 0, False)
        prev = ring
        for s, _ in sides:
            armholes[s][f].append(ring[10+s*10])
    collar[f] = prev[4:17]


# A rolled binding sewn through the neck opening. Preserve a little lip above the cloth.
edge = collar[1][:-1] + collar[-1][:0:-1]
prev = [body.seam(shirt,i,(220,455)) for i in edge]
for scale, rise in [(.98,5),(.86,9),(.84,3)]:
    ring = []
    for i in edge:
        x,y,z = shirt.points[i]
        ring.append(body.add((x*scale,y+rise,-22+(z+22)*scale),shirt.weights[i],(220,455)))
    body.link(prev,ring)
    prev = ring
prev = [body.seam(body,i,(220,485)) for i in prev]
for t, radius, height, weight in [(.32,76,1504,.12),(.74,56,1515,.4),(1,50,1528,.78)]:
    ring = []
    for i, v in enumerate(edge):
        a = (i-6)*tau/24
        ridge = 7*exp(-((abs(sin(a))-(.36+.36*t))/.18)**2)
        p = Vector(((radius+ridge)*sin(a),height-18*cos(a),-21+3*t+(radius*1.11+ridge)*cos(a)))
        ring.append(body.add(shirt.points[v].lerp(p,t), blend('Spine2','Neck',weight),(220,485)))
    body.link(prev,ring)
    prev = ring
neck = prev

# Arms. Front of the biceps, triceps and brachioradialis have different peaks.
# V along the limb, U around it, for cuffs, tape and base layers.
for s, side in sides:
    edge = armholes[s][1][:-1] + armholes[s][-1][:0:-1]
    # Continue the actual armhole over the deltoid. The lower edge starts
    # further out and lower than the shoulder pivot. Ease it into the sleeve.
    u = 6+100*(s<0)
    prev = [body.seam(shirt,i,(u+j*5.5,282)) for j,i in enumerate(edge+[edge[0]])]
    for x, y, rz, up, down in [
            (167,1429,76,64,100),(195,1428,78,66,85),(224,1427,76,66,76),
            (258,1425,72,65,72),(295,1422,68,61,68),(317,1420,68,60,67),
            (337,1419,69,62,69),(337,1419,60,54,60),(368,1418,58,51,66),
            (410,1417,51,45,57),(447,1416,44,42,45),(466,1415,44,44,41),
            (483,1415,46,43,42),(517,1416,49,46,46),(558,1417,45,42,43),
            (614,1419,35,32,31),(651,1420,33,27,26),(685,1421,31,24,22)]:
        ring = []
        count = 16 if x<224 else 12
        for j in range(count+1):
            a = tau*j/count
            front, high = sin(a), -cos(a)
            swell = sin(3*a+x*.013)*2.8*ramp(680,580,x)*ramp(205,305,x)
            biceps = exp(-((x-364)/55)**2)*max(0,front)*8
            elbow = x + 17*high*ramp(415,465,x)*ramp(520,465,x)
            if x < 285:
                arm = ramp(148,264,x)
                weight = blend(side+'Shoulder',side+'Arm',arm*arm*(3-2*arm))
            else:
                weight = blend(side+'Arm',side+'ForeArm',ramp(428,505,elbow))
            underarm = max(0,-high)**2*ramp(246,167,x)
            p = Vector((s*(x+30*underarm),y+high*((up if high>0 else down)+swell),
                        -29-10*sin((x-180)*pi/505)+front*(rz+swell+biceps)))
            if x==167:
                p = body.points[prev[j]].lerp(p,.66)
            ring.append(body.add(p,weight,(u+88*j/count,max(284,281+(x-190)*.44))))
        if len(prev)==len(ring):
            body.link(prev,ring,s>0,False)
        else:
            # Reduce sixteen edges to twelve beyond the shoulder.
            i = j = 0
            while i<16 or j<12:
                tri = [prev[i],ring[j]]
                if (i+1)*12 <= (j+1)*16:
                    i += 1
                    tri.append(prev[i])
                else:
                    j += 1
                    tri.append(ring[j])
                body.faces.append(tri[::s])
        prev = ring
    prev = [body.seam(body,i,(260,485)) for i in prev[:-1]]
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
        ids[v] = body.add((x,y,-z), weights,(260 if y>1421 else 290,485))
    for face in bm.faces:
        body.faces.append([ids[v] for v in face.verts])
    rim = [ids[v] for v in bm.verts if abs(abs(v.co.x)-.701)<.00001]
    def phase(i):
        _, y, z = body.points[i]
        return math.atan2(z+32,1421-y) % tau
    rim.sort(key=phase)
    i = j = 0
    while i < 12 or j < len(rim):
        a, b = prev[i%12], rim[j%len(rim)]
        if (i+1)*tau/12 <= (phase(rim[j+1]) if j+1<len(rim) else tau):
            i += 1
            tri = [a,prev[i%12],b]
        else:
            j += 1
            tri = [a,rim[j%len(rim)],b]
        body.faces.append(tri[::-1] if s>0 else tri)
    bm.free()

# Anatomical calf and a raised pad over the tibia. The sock is part of
# this surface, including the turn-over at the top.
for s, side in sides:
    prev = []
    for y, rx, depth, dz in [(83,22,25,0),(118,30,34,0),(169,37,42,0),(206,39,46,1),
                             (278,45,51,0),(337,55,59,-3),(378,59,62,-4),
                             (411,55,59,-3),(427,53,56,-1),(433,55,57,-1),
                             (453,54,56,0),(455,49,52,0),(476,49,53,2),(505,54,58,4),
                             (535,60,65,2),(568,70,74,0),(622,79,86,0),(675,85,91,0)]:
        ring = []
        for j in range(17):
            a = j*tau/16
            x = 128-(y-503)*.063
            z = -4+(y-503)*.09
            shin = max(0,cos(a))**3 * 10*ramp(158,240,y)*ramp(455,398,y)
            # Gastrocnemius, with the medial belly extending a little further down.
            for sign in (-1,1):
                muscle = exp(-((y-396-sign*10)/43)**2 - ((sin(a)-.46*sign)/.37)**2)
                shin -= 8*muscle*max(0,-cos(a))
            w = blend(side+'Foot',side+'Leg',ramp(94,176,y)) if y<176 else blend(side+'Leg',side+'UpLeg',ramp(452,554,y))
            ring.append(body.add((s*(x+rx*sin(a)),y,z+dz+depth*cos(a)+shin), w, (340+j*3.5, 283+(675-y)*.34)))
        body.link(prev,ring,s<0,False)
        prev = ring

    # Inner arc closes the crotch. The two outer arcs continue up to
    # a shared centre seam, with equal weights where they meet.
    prev = [body.seam(body,prev[i%16],(246+(i-4 if s>0 else abs(i-4))*7,382)) for i in range(-2,15)]
    for y, rx, rz in [(628,101,107),(636,102,109),(666,100,107),(729,101,112),(795,102,119)]:
        ring = []
        for i in range(-2,15):
            a = i*tau/16
            fold = 4*sin(5*a+y*.006)+2*sin(7*a)
            x = 113-(y-628)*.06 + (rx+fold)*sin(a)
            if y == 795 and (i<=0 or i>=8):
                x = 0 if i<=-2 or i>=10 else 90+45*min(i,8-i)
            h = y + ramp(700,628,y)*(8*sin(a)+5*cos(3*a))
            z = 7+(rz+fold)*cos(a)
            w = blend('Hips',side+'UpLeg',ramp(0,88,x)*ramp(910,800,y) if y==795 else 1)
            ring.append(shorts.add((s*x,h,z), w, (246+(i-4 if s>0 else abs(i-4))*7,282+(980-y)*.30)))
        shorts.link(prev,ring,s<0,False)
        prev = ring
    prev = prev[:13]
    # Keep the inseam off the coloured stripe on the outer thigh.
    for y, rx, rz in [(839,197,135),(874,185,131)]:
        ring = []
        for i in range(13):
            a = pi*i/12
            x = rx*sin(a)
            z = 6+rz*cos(a)
            w = blend('Hips',side+'UpLeg',ramp(945,785,y)*ramp(0,105,x))
            ring.append(shorts.add((s*x,y,z), w, (246+(i-6 if s>0 else abs(i-6))*7,282+(980-y)*.30)))
        shorts.link(prev,ring,s<0,False)
        prev = ring
    # The twenty edges of the shirt hem meet twelve edges at the hips.
    # Sew them together with the same weights, even during a deep bend.
    rim = [hem[1][10+s*i] for i in range(10)]+[hem[-1][10+s*i] for i in range(10,-1,-1)]
    upper = [shorts.seam(shirt,k,(246+(j-10 if s>0 else abs(j-10))*4,296)) for j,k in enumerate(rim)]
    i = j = 0
    while i<12 or j<20:
        a, b = prev[i], upper[j]
        if (i+1)*20 <= (j+1)*12:
            i += 1
            tri = [a,prev[i],b]
        else:
            j += 1
            tri = [a,upper[j],b]
        shorts.faces.append(tri[::s])


    # A thin plate flexes at the metatarsal joint. Studs end on Y=0.
    def foot(x, y, z, uv):
        w = blend(side+'Foot',side+'ToeBase',ramp(88,167,z))
        return shoes.add((s*(149+x+.137*z),y,-39+z), w, uv)

    prev = []
    for heel,toe,width,h0,h1,v in [
        (-64,201,47,10,10,408),(-67,205,51,17,17,397),(-68,205,51,24,22,388),
        (-66,198,50,53,40,368),(-62,177,49,71,51,353),(-56,142,46,83,63,337),
        (-51,100,42,89,85,319),(-47,65,38,95,108,301),(-39,46,35,92,111,290),
        (-24,27,22,87,97,283)]:
        ring = []
        for i in range(-8,9):
            a = tau*i/16
            t = (1+cos(a))*.5
            z = mix(heel,toe,t)
            waist = 1-.17*exp(-((z-35)/49)**2)
            x = width*abs(sin(a))**.78*(1 if i>=0 else -1)*(1-.11*(1-t))*waist
            x -= 6*ramp(135,205,z)
            tongue = 10*exp(-(i/1.26)**2)*ramp(353,298,v)
            y = mix(h0,h1,t)+ramp(157,205,z)**2*11+tongue
            ring.append(foot(x,y,z,(457+i*6,v)))
        shoes.link(prev,ring,s<0,False)
        if not prev:
            shoes.faces.append(ring[:-1][::-s])
        prev = ring
    for z, width in [(-41,22),(-8,25),(92,31),(130,32),(164,23)]:
        for x in [-width,width]:
            prev = []
            for h,r in [(0,6),(12,9)]:
                ring = [foot(x+r*sin(i*tau/5),h,z+r*cos(i*tau/5),(422,390)) for i in range(5)]
                shoes.link(prev,ring,s<0)
                if not prev:
                    shoes.faces.append(ring[::-s])
                prev = ring

# Watch case on the left wrist, whistle barrel and mouthpiece on the right.
# On players these small details retract inside the forearm.
for s,side in sides:
    centers = [(660,1449,17,7,8)] if s>0 else [(661,1388,13,9,7),(676,1390,7,10,4)]
    for cx,cy,r,h,count in centers:
        prev = []
        for v in [0,1]:
            ring = []
            for i in range(count):
                a = tau*i/count
                ring.append(body.add((s*(cx+r*sin(a)),cy+s*v*h,-32+r*cos(a)),side+'ForeArm',(440+v*22,460)))
            body.link(prev,ring)
            prev = ring
        body.faces.append(prev)
body.uv = [(u/512,v/512) for u,v in body.uv]

# Atlas crops from the original concept. Eye, nose, mouth and chin heights
# are measured separately in each 180 x 270 portrait.
faces = [(90,111,155,183,233,1.02,1.05,22,14,1.32,-1,33),
         (90,111,156,182,232,.94,1.00,16,21,.79,2,34),
         (90,110,155,181,235,.98,.92,18,19,.96,5,32),
         (90,112,154,184,235,1.05,.95,23,14,1.45,-2,31),
         (90,116,163,193,240,1.03,.96,17,13,1.05,-2,34),
         (90,114,157,184,232,.96,.89,19,18,1.12,-4,30),
         (90,113,159,186,246,.98,1.09,19,22,.86,6,32),
         (90,109,155,182,232,.97,1.02,17,21,.67,2,35)]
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
         (1676,77,94,1676,-108),(1687,78,92,1687,-106)]
# Bridge to tip and columella. The alae have independent width and height.
nose_profile = {1600:(.08,.46,0),1604:(.47,.56,3),1607:(.81,.65,6),1610:(.97,.71,7),1614:(1,.69,6),
                1619:(.94,.64,3),1627:(.81,.59,1),1636:(.64,.58,0),1645:(.4,.57,0),
                1652:(.17,.65,0),1660:(.09,.75,0)}


def dome(a, h):
    y = min(h,1687)
    k = next(i for i,row in enumerate(skull) if row[0]>=y)
    lo, hi = skull[k-1], skull[k]
    rx, front, back = [mix(lo[i], hi[i], ramp(lo[0],hi[0],y)) for i in (1,2,4)]
    # Broad parietal vault with the apex behind the auditory canal.
    up = max(0,(h-1660)/94)
    arc = sqrt(max(.0002,1-up**2.65))
    f = ramp(1636,1676,h)
    rx = mix(rx,80*arc,f)
    center = -9-14*up**3
    back = mix(back,center-103*arc,f)
    front = mix(front,center+103*arc,f)
    return Vector((rx*sin(a)*(1-.055*cos(a)*ramp(1600,1660,h)),h,mix(back,front,(1+cos(a))*.5)))


angles = [math.copysign(pi*(abs(j)/16)**1.39,j) for j in range(-16,16)]
for n, (cx,eye,nose,mouth,chin,cheek,jaw,bridge,tip,lip,chin_z,ear) in enumerate(faces):
    face = Part('Body_Head'+str(n))

    def tile(u,v):
        return ((n%4+u/180)/4,(n//4+v/270)/2)

    # Common weighted neck seam. The upper throat moves with the mandible.
    prev = []
    for i in neck[18:]+neck[:18]:
        k = face.seam(body,i)
        face.points[k].y += 13
        prev.append(k)
    ring = []
    for a in angles:
        c = cos(a)
        ring.append(face.add(((44+2*exp(-((c-.33)/.3)**2))*sin(a),1551-13*c,-17+53*c),
                             blend('Neck','Head',.65),tile(cx,chin)))
    i = j = 0
    while i<24 or j<32:
        a, b = prev[i%24], ring[j%32]
        if (i+1)*tau/24-pi <= (angles[j+1] if j+1<32 else pi):
            i += 1
            face.faces.append([a,prev[i%24],b])
        else:
            j += 1
            face.faces.append([a,ring[j%32],b])
    prev = ring
    for y, rx, front, rear, back in skull:
        if y in (1555,1578,1607,1610,1667):
            continue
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
                z += (tip+4)*height*exp(-(x/(bridge*spread*1.11))**2)*c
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
            u = cx + x * 1.075 / width * (1-.12*(1-c))
            if y>=1645:
                v = eye-(y-1645)*1.15
            elif y>=1604:
                v = mix(nose,eye,(y-1604)/41)
            elif y>=1581:
                v = mix(mouth,nose,(y-1581)/23)
            else:
                v = mix(chin,mouth,(y-1530)/51)
            ring.append(face.add((x,h-(7 if n==6 else 0)*low,z),'Head',tile(u,v)))
        face.link(prev,ring)
        prev = ring
        if y == 1687:
            break

    # Ear in local profile, posterior and superior in mm. Roll the helix
    # into the cheek at the tragus and pinch the antihelix above the lobe.
    outline = [(-10,1),(-13,15),(-10,25),(-3,30),(7,30),(14,24),
               (16,13),(14,0),(9,-12),(4,-23),(-3,-25),(-9,-21),(-8,-11),(-11,-6)]
    fold = [(-8,5),(-7,12),(-4,16),(-1,13),(4,18),(7,16),
            (7,10),(6,3),(4,-4),(3,-11),(-1,-13),(-4,-10),(-1,-6),(-6,-1)]
    for s,_ in sides:
        prev = []
        for r, depth, shade in [(.52,-13,1),(1,2,.92),(.89,8,1),(.72,4,.63),
                                (.60,6,.96),(.40,2,.56),(.12,1,.65)]:
            ring = []
            for j, (u,v) in enumerate(outline):
                inner = ramp(.76,.6,r) if depth>0 else 0
                u = mix(u*r,fold[j][0]*r/.60,inner)
                v = mix(v*r,fold[j][1]*r/.60,inner)
                h = v*ear/32
                x = 75*cheek + .29*u + .16*h + depth
                if j in (9,10,11):
                    x += 2*inner-1
                if j in (0,1,13) and r>.6:
                    x -= 2
                ring.append(face.add((s*x,1624+h,-7-u-.22*h),'Head',(shade,2)))
            if not prev:
                face.faces.append(ring if s>0 else ring[::-1])
            face.link(prev,ring,s>0)
            prev = ring
        face.faces.append(prev[::-1] if s>0 else prev)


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



rng = Random(71)
for style in ['Shaved','Buzz','Fade','Part','Curls','Slick','Bun','Twists']:
    mesh = Part('Hair_'+style)
    prev = []
    steps = {'Shaved':8,'Buzz':8,'Twists':5,'Curls':13}.get(style,12)
    volume = {'Buzz':1,'Fade':21,'Part':17,'Curls':24,'Slick':12,'Bun':6,'Twists':7}.get(style,0)
    for i in range(steps+1):
        t = i/steps
        ring = []
        for j,a in enumerate(angles):
            p = dome(a,1687+67*sin(t*pi/2))
            normal = Vector((p.x*1.25,p.y-1674,p.z+10)).normalized()
            front = max(0,cos(a))
            rise = ramp(0,.52,t)**1.5
            edge = sin(pi*t)
            pad = volume*rise*(.8+.35*front*edge)
            if style in ('Curls','Fade'):
                pad += edge*(sin(11*a+t*8)*3+rng.uniform(-7,7)*(1 if style=='Curls' else .45))
                p.x *= 1+.06*edge
            if style in ('Part','Slick','Bun'):
                part = 11*exp(-((a+.72-.48*t)/.17)**2) if style=='Part' else 0
                pad += (3*sin(13*a+t*6)-part)*edge
                if style == 'Part':
                    p.x += 14*edge
                    p.y += 6*edge*cos(a-.1)
                else:
                    p.z -= 11*t
            ring.append(mesh.add(p+normal*pad,'Head',(j/16,t)))
        mesh.link(prev,ring)
        prev = ring
    mesh.faces.append(prev)
    if style=='Bun':
        lock(mesh,[Vector(p) for p in [(0,1718,-64),(0,1734,-90),(0,1748,-107),(0,1763,-121),(0,1773,-133)]],
             [18,14,32,28,0],12)
    if style=='Curls':
        for k in range(17):
            a = (k-8)*.133+rng.uniform(-.04,.04)
            p = dome(a,rng.randint(1715,1728))
            v = Vector((sin(a),0,cos(a)))
            tangent = Vector((cos(a),0,-sin(a)))
            # Curl the tips back into the hair, keeping only the round arc
            # above the hairline. Avoid a row of exposed cone tips.
            down = Vector((0,-1,0))
            lock(mesh,[p+v*5-tangent*6,p+v*16-tangent*4,p+v*17+tangent*5+down*6,
                       p+v*8+tangent*8+down*9],[7,8,7,0],6)
    if style=='Twists':
        # Stagger the roots. Each tapered lock follows a short arc under
        # gravity, tangent to the scalp, with a different lateral drift.
        for k in range(31):
            a = (k+rng.uniform(-.26,.26))*tau/31
            root = rng.randint(1710,1727) if k%2 else rng.randint(1740,1753)
            drop = rng.uniform(36,58) if k%2 else rng.uniform(39,70)
            drift = rng.uniform(-.22,.28)
            size = rng.uniform(4.5,6.1)
            lift = rng.uniform(7,13)
            path = []
            for t in (0,.30,.62,.95,1):
                h = root-drop*t**1.5
                q = dome(a+drift*t,max(1687,h))
                normal = Vector((q.x*1.25,max(0,h-1674),q.z+10)).normalized()
                q.y = h
                path.append(q+normal*lift*sin(t*pi*.74))
            lock(mesh,path,[size,size,.87*size,.59*size,0])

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
