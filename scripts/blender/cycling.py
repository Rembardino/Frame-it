"""Road racing. Bind space in millimetres (X left, Y up, Z forward).
Same mesh writer and donor hand seam as basket.py."""
import sys
import math
from math import sin, cos, pi, tau, exp, sqrt


import bpy
import bmesh
from mathutils import Vector


source, out, bike_out = sys.argv[sys.argv.index('--') + 1:]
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
        self.sleeve = set()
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

    def export(self, skinned=True):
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
            if loop.index in self.sleeve:
                u, v = 2, 0
            uv.data[loop.index].uv = (u, 1-v)
        obj.select_set(True)
        if not skinned:
            return
        obj.parent = rig
        obj.modifiers.new('Armature', 'ARMATURE').object = rig
        for i, weights in enumerate(self.weights):
            for name, value in weights.items():
                if value > 0:
                    group = obj.vertex_groups.get(name) or obj.vertex_groups.new(name=name)
                    group.add([i], value, 'REPLACE')


body, shirt, shorts, shoes = map(Part, ['Body', 'Shirt', 'Shorts', 'Shoes_Socks'])


def torso(y):
    if y < 1090:
        return blend('Hips', 'Spine', ramp(965, 1090, y))
    if y < 1210:
        return blend('Spine', 'Spine1', ramp(1090, 1210, y))
    return blend('Spine1', 'Spine2', ramp(1210, 1310, y))


# UVs outside the printed panels encode swatches for the small parts.
def tube(part, path, radii, swatch, bone='Head', n=6, axis=(0,0,1)):
    prev = []
    for i, p in enumerate(path):
        d = (Vector(path[min(i+1,len(path)-1)])-Vector(path[max(0,i-1)])).normalized()
        u = Vector(axis).cross(d).normalized()
        v = d.cross(u)
        r = radii[i] if isinstance(radii,list) else radii
        a,b = r if isinstance(r,tuple) else (r,r)
        colour = swatch[i] if isinstance(swatch,list) else swatch
        ring = [part.add(Vector(p)+u*(a*cos(j*tau/n))+v*(b*sin(j*tau/n)),bone,(colour,0)) for j in range(n)]
        if not prev:
            part.faces.append(ring[::-1])
        part.link(prev,ring)
        prev = ring
    part.faces.append(prev)


# Back and front wrap from the same side seam. Extend the rear hem for the
# riding position. Short collar closes around a continuous neck.
chest = {}
prev = []
for y,w,f,b in [(981,133,91,-105),(1002,131,92,-105),(1060,125,94,-103),
                (1130,122,93,-103),(1210,133,98,-111),(1327,155,100,-125),
                (1357,157,98,-124),(1412,172,90,-118),(1470,160,63,-101),
                (1494,102,45,-87),(1502,72,41,-80),(1518,67,38,-78)]:
    ring = []
    for j in range(21):
        a = tau*j/20-pi/2
        h = y-8*max(0,-cos(a))*ramp(1090,981,y)
        weight = torso(y)
        if y>=1357:
            side = 'Left' if sin(a)>0 else 'Right'
            weight = blend('Spine2',side+'Shoulder',.74*ramp(64,160,w*abs(sin(a)))*ramp(1310,1450,y))
        ring.append(shirt.add((w*sin(a),h,mix(b,f,(1+cos(a))/2)),weight,(.015+.97*j/20,.04+.91*(1513-y)/532)))
    chest[y] = ring
    for j in range(20):
        if prev and (y not in (1412,1470) or j%10 in range(2,8)):
            shirt.faces.append([prev[j],prev[j+1],ring[j+1],ring[j]])
    if not prev:
        waist = ring[:-1]
    prev = ring
prev = [body.seam(shirt,i) for i in prev[:-1]]
for y,w,f,b,t in [(1522,61,38,-77,.08),(1540,56,43,-76,.4),(1559,57,51,-76,.82),(1582,55,60,-74,1)]:
    ring = [body.add(((w+4*sin(2*a)**4)*sin(a),y,mix(b,f,(1+cos(a))/2)),blend('Neck','Head',t))
            for a in [tau*j/20-pi/2 for j in range(20)]]
    body.link(prev,ring)
    prev = ring

# Three curved pocket panels with raised piping and foil packets.
for x0 in (-78,0,78):
    prev = []
    for y,bulge in [(979,2),(1001,16),(1075,20),(1081,23),(1086,21)]:
        ring = []
        for j in range(7):
            x = x0+13*(j-3)
            a = math.asin(x/mix(134,126,(y-979)/107))
            z = -6-99*cos(a)-bulge*(.32+.68*sin(j*pi/6))
            ring.append(shirt.add((x,y,z),torso(y),(4+x/260,(1086-y)/107)))
        shirt.link(prev,ring,True,False)
        prev = ring
    if x0:
        tube(shirt,[(x0,1032,-98),(x0+7,1110,-96)],(17,6),-1,'Spine',4,(1,0,0))

# Number above the pocket openings. Its own UV island keeps the
# sponsor graphics and the piping clear of the digits.
prev = []
for y in (1119,1165,1211):
    ring = [shirt.add((x,y,-114-(y-1119)*.07+.0021*x*x),torso(y),
                      (6-x/144,(1211-y)/92)) for x in range(-72,73,24)]
    shirt.link(prev,ring,True,False)
    prev = ring

# Sleeve and arm, including the exact finger weights of athlete-tee.
for s,side in sides:
    # Knit each sleeve onto a twelve-edge armhole. Split only the print UVs.
    prev = [chest[y][(5+s*(5-j))%20] for y,j in
            [(1357,0),(1357,1),(1357,2),(1412,2),(1470,2),(1470,1),
             (1470,0),(1470,-1),(1470,-2),(1412,-2),(1357,-2),(1357,-1)]]
    start = sum(map(len,shirt.faces))
    for x,r,d in [(183,57,65),(211,55,61),(244,51,55),
                  (295,47,51),(345,45,50),(393,41,44),(402,41,43),(405,38,40),
                  (428,35,36),(450,31,34),(467,34,34),(480,33,35),(506,39,41),
                  (528,39,40),(565,32,34),(610,26,29),(654,21,25),(676,21,26),(686,22,28)]:
        part = shirt if x<=405 else body
        if x==428:
            prev = [body.seam(shirt,i,(1,0)) for i in prev]
        ring = []
        for j in range(12):
            a = tau*j/12
            w = blend(side+'Arm',side+'ForeArm',ramp(423,500,x-12*cos(a)))
            if x<295:
                t = ramp(156,259,x+19*cos(a))
                w = {side+'Arm':t,side+'Shoulder':.84*(1-t),'Spine2':.16*(1-t)}
            y = 1428-14*sin((x-170)*pi/575)
            z = -30-11*sin((x-170)*pi/520)
            y -= 10*ramp(244,183,x)
            # Olecranon points back below the sleeve. The flexor mass
            # peaks on the inside and gives way to two wrist tendons.
            if x>420:
                if x>=654:
                    w = blend(side+'ForeArm',side+'Hand',ramp(656,708,x))
                z -= 13*exp(-((x-468)/15)**2)*max(0,-sin(a))**4
                y += 6*exp(-((x-510)/54)**2)*cos(a+.5)**2
                d += 3*sin(3*a)*exp(-((x-552)/68)**2)
            z += 8*ramp(244,183,x)
            uv = (2+(x-125)/280,j/12) if part==shirt else (ramp(465,407,x),0)
            ring.append(part.add((x*s,y-r*cos(a),z+d*sin(a)),w,uv))
        part.link(prev,ring,s>0)
        if x==183:
            shirt.sleeve.update(start+i for i,v in enumerate(sum(shirt.faces[-12:],[])) if v in prev)
        prev = ring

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
        if abs(x)<713:
            weights = blend(side+'ForeArm',side+'Hand',ramp(656,708,abs(x)))
        ids[v] = body.add((x,y,-z), weights,(0, min(1,(820-abs(x))/55)))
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

# One continuous bib. Share the crotch gusset between legs, then track the
# quadriceps and the two heads of the calf separately.
prev = [shorts.seam(shirt,i) for i in waist]
for y,w,f,b in [(939,154,100,-108),(898,161,96,-115)]:
    ring = []
    for j in range(20):
        a = tau*j/20-pi/2
        side = 'Left' if sin(a)>0 else 'Right'
        t = ramp(965,880,y)*(.26+.32*abs(sin(a))+.17*cos(a))
        ring.append(shorts.add((w*sin(a),y,mix(b,f,(1+cos(a))/2)),blend('Hips',side+'UpLeg',t)))
    shorts.link(prev,ring,True)
    prev = ring
hip = prev
gusset = shorts.add((0,826,-6),'Hips')
for s,side in sides:
    prev = [hip[(5+s*j)%20] for j in range(11)] + [gusset]
    for y,cx,z,rx,rf,rb in [
            (855,82,2,82,97,111),(819,88,6,82,101,103),(755,98,9,77,97,89),
            (700,105,6,71,91,78),(626,115,3,62,78,67),(613,117,3,62,75,65),
            (582,120,1,57,69,60),(578,120,1,54,67,58),(550,123,0,50,59,52),
            (528,126,0,45,54,47),(508,128,-3,46,55,47),(489,129,-4,45,51,46),
            (465,130,-6,41,43,45),(437,131,-9,45,41,56),(421,132,-10,48,42,61),
            (383,134,-13,52,43,65),(342,136,-17,50,39,62),(319,138,-19,47,37,56),
            (313,138,-20,48,38,56),(301,139,-21,45,37,53),(280,140,-23,41,36,49),
            (227,143,-30,32,31,37),(169,146,-35,31,32,32),(117,149,-39,28,30,29),(87,149,-39,23,26,26)]:
        part = shorts if y>=578 else body if y>=319 else shoes
        if y in [550,313]:
            prev = [part.seam(shorts if y==550 else body,i,(1,0)) for i in prev]
        ring = []
        for j in range(12):
            a = (j-2)*tau/12
            k = cos(a)
            swell = 2*sin(3*a+y*.016)*ramp(305,380,y)
            if y>=528:
                swell += 8*exp(-((y-640)/93)**2)*max(0,cos(a+.64))**6
                swell += 7*exp(-((y-724)/78)**2)*max(0,sin(a))**4
            elif y>=319:
                swell += 11*exp(-((y-508)/28)**2)*max(0,k)**7
                for lobe in (-1,1):
                    swell += 12*exp(-((y-390-18*lobe)/49)**2)*max(0,-cos(a+.56*lobe))**10
                swell -= 6*max(0,-k)**20*exp(-((y-393)/48)**2)
            w = blend(side+'UpLeg',side+'Leg',ramp(552,452,y+18*k))
            if y>755:
                w = blend(side+'UpLeg','Hips',ramp(755,900,y)*(.33-.24*k))
            if y<200:
                w = blend(side+'Leg',side+'Foot',ramp(192,102,y))
            uv = (y/1000,sin(a)) if part==shorts else (ramp(511,578,y),0) if part==body else (2 if 300<y<314 else 1,0)
            ring.append(part.add((s*(cx+(rx+swell)*sin(a)),y,z+(swell+(rf if k>0 else rb))*k),w,uv))
        part.link(prev,ring,s>0)
        prev = ring

    # Last, carbon outsole, cleat and rotary closures.
    foot = side+'Foot'
    prev = []
    for y,width,heel,toe,tone in [(20,34,-101,145,0),(30,40,-106,162,0),(32,41,-107,166,3),
                                  (48,44,-109,169,3),(66,42,-107,147,3),(86,40,-101,83,3),
                                  (111,36,-91,24,3),(125,34,-79,4,0),(116,28,-65,-9,0)]:
        ring = []
        for j in range(12):
            a = tau*j/12
            z = mix(heel,toe,(1+cos(a))*.5)
            x = 149+width*math.copysign(abs(sin(a))**.73,sin(a))*(1+.16*cos(a))
            ring.append(shoes.add((s*x,y+16*ramp(110,169,z),z),foot,(tone,0)))
        shoes.link(prev,ring)
        if not prev:
            shoes.faces.append(ring[::-1])
        prev = ring
    tube(shoes,[(s*149,13,86),(s*149,23,86)],(30,25),0,foot,6,(1,0,0))
    # Heel cup, diagonal instep closure and a bevelled dial on the outside.
    tube(shoes,[(s*119,54,-75),(s*128,62,-97),(s*149,64,-108),
                (s*170,62,-97),(s*179,54,-75)],(4,14),2,foot,5,(0,1,0))
    tube(shoes,[(s*106,67,61),(s*120,93,54),(s*147,105,44),
                (s*176,99,33),(s*192,72,26)],(5,17),0,foot,6)
    tube(shoes,[(s*183,76,26),(s*195,81,27),(s*198,83,27)],[15,14,10],[0,0,2],foot,10)


# Bind coordinates for the four portraits are in 627-pixel tiles. The
# temples blend to skin tint beyond the limits of frontal projection.
face = Part('Body_Head')
prev = []
for y,w,f,b,nose in [(1522,40,52,-59,0),(1527,46,74,-68,0),(1536,52,88,-75,0),
                     (1548,56,91,-82,0),(1560,60,90,-88,0),(1570,60,95,-90,0),
                     (1576,61,92,-94,0),(1581,62,95,-97,0),(1592,64,91,-99,0),
                     (1598,66,91,-100,9),(1605,67,91,-102,28),(1612,69,91,-103,26),
                     (1623,71,91,-104,19),(1640,72,88,-105,11),(1654,73,91,-105,4),
                     (1662,74,94,-104,1),(1682,74,91,-98,0),(1698,71,83,-91,0)]:
    ring = []
    for j in range(-14,14):
        a = math.copysign(pi*(abs(j)/14)**1.57,j)
        c = cos(a)
        x = w*sin(a)*mix(1,.84,ramp(1654,1698,y))
        h = y+max(0,1583-y)*(.33*(1-c)+.16*sin(a)**2)-5*exp(-((y-1543)/14)**2)*sin(a)**4
        b0 = ramp(1630,1520,y)*max(0,-c)

        z = mix(b+45*b0,f,(1+c)*.5)+max(0,c)*(1-c)*50
        def bulge(px, py, width, height):
            return exp(-((abs(x)-px)/width)**2-((y-py)/height)**2)*min(1,max(0,c)*4)
        z += 5*bulge(46,1621,21,14)-8*bulge(31,1640,19,10)+4*bulge(31,1659,21,7)
        z += nose*bulge(0,y,12,1)+9*bulge(15,1604,7,6)-5*bulge(49,1595,13,16)
        z *= mix(1,.78,ramp(1654,1698,y))
        if c<0:
            z += 13*(-c)*ramp(1638,1680,y)
        z += 3*bulge(0,1536,25,9)
        x *= 1+.067*exp(-((y-1551)/19)**2)*sin(a)**2
        v = 169+(1640-y)*4.06 if y>=1576 else 429+(1576-y)*3.02
        if c<0 and y>1581:
            z = mix(z,-10+86*c,.84*ramp(1581,1610,y)*ramp(1675,1640,y))
        ring.append(face.add((x,h,z),'Head',((314+3.46*x+math.copysign(39*ramp(.69,.17,c),x))/627,v/627)))
    if not prev:
        face.faces.append(ring[::-1])
    face.link(prev,ring)
    prev = ring
for s,_ in sides:
    prev = []
    for r,dz in [(.74,-11),(1,0),(.86,3),(.67,1),(.48,2),(.27,0)]:
        ring = []
        for j in range(10):
            a = tau*j/10
            u,v = r*cos(a), r*sin(a)
            ring.append(face.add((s*(71+4*u+3*v+dz),1614+28*v,-8-(15+4*v)*u-6*v),'Head',(2+r, .77+.12*v+.06*u if r>.47 else .62)))
        face.link(prev,ring,s<0)
        prev = ring
    face.faces.append(prev if s>0 else prev[::-1])

# A series of ribs lofted from the brow to the exhaust. Each duct has a
# bevel, a return wall and a black floor. Aero version closes the side ducts.
for aero in range(2):
    shell = Part('Shell'+str(aero))
    prev = []
    for i in range(17):
        a = pi*i/16
        ring = []
        for j in range(-28,29):
            q = abs(j)//7*4 + [0,.85,1.35,1.43,2.57,2.65,3.15][abs(j)%7]
            t = math.copysign(q*pi/32,j)
            duct = abs(j)%7 in [3,4] and abs(j)<(15 if aero else 22)
            vent = duct and (1<=i<=6 or 9<=i<=15)
            r = 0.935 if vent else .996 if duct else 1
            if aero and 4<=i<10:
                r = 1
                vent = False
            h = 1648+cos(t)*(31*cos(a)-10*max(0,-cos(a)))
            x = 90*sin(t)*(.965 if vent else 1)
            y = h+(99-5*aero)*sin(a)*cos(t)*r
            z = -7+cos(a)*cos(t)*(121 if i<8 else 122+12*aero)*r
            ring.append(shell.add((x,y,z),'Head',(0 if vent else 1,0)))
        shell.link(prev,ring,False,False)
        prev = ring
    # Lower liner runs under all the slots.
    prev = []
    for i in range(8):
        ring = []
        for j in range(20):
            a = tau*j/20
            t = pi*i/14
            ring.append(shell.add((81*sin(a)*cos(t),1644+32*cos(a)*cos(t)+77*sin(t),-8+111*cos(a)*cos(t)),'Head',(0,0)))
        shell.link(prev,ring)
        if not prev:
            shell.faces.append(ring[::-1])
        prev = ring
    for s,_ in sides:
        tube(shell,[(s*75,1669,39),(s*70,1603,38),(s*62,1567,30),(s*42,1544,45),(s*26,1529,52),(0,1522,56)],(4,2),0,n=4)
        tube(shell,[(s*72,1631,-59),(s*71,1591,-24),(s*62,1567,30)],(4,2),0,n=4)

visor = Part('Gear_Visor')
prev = []
for y,r,swatch in [(1613,1,1),(1620,1.02,2),(1635,1.04,3),(1651,1.04,4),(1655,1.05,0),(1660,1.04,0)]:
    ring = []
    for j in range(-10,11):
        a = j*.132
        ring.append(visor.add((86*sin(a)*r,y+(18*exp(-(j/1.6)**2)+12*(j/10)**4)*ramp(1645,1613,y),112*cos(a)*r),'Head',(swatch,0)))
    visor.link(prev,ring,False,False)
    prev = ring
for s,_ in sides:
    tube(visor,[(s*84,1653,32),(s*81,1648,-18),(s*79,1631,-47)],(5,3),0,n=5,axis=(1,0,0))

# Seat the head forward between the traps without changing the bind skeleton.
for part in (face, visor, *[p for p in parts if p.name.startswith('Shell')]):
    for point in part.points:
        point.y -= 13
        point.z += 5

bpy.ops.object.select_all(action='DESELECT')
rig.select_set(True)
for part in parts:
    part.export()
bpy.context.view_layer.objects.active = rig
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_animations=False,
                          export_skins=True, export_materials='NONE', export_normals=True, export_yup=True)
print('exported', out)


# Bike space is already X-forward. Stationary assemblies share geometry,
# including the rotors. Only the cranks turn. Swatches become vertex colours.
bpy.ops.object.select_all(action='DESELECT')
fixed, crank, blur, road, aero = map(Part, ['RunningGear','Crank','Spokes','Frame0','Frame1'])
black, carbon, grey, alloy, white, paint, flash = range(7)


def bar(path, radii, colour=carbon, n=5, part=fixed, axis=(0,0,1)):
    tube(part,path,radii,colour,None,n,axis)


def lathe(x,y,profile,n=32,part=fixed):
    prev = []
    for r,z,tone in profile:
        ring = [part.add((x+r*cos(a),y+r*sin(a),z),None,(tone,j/n)) for j,a in enumerate([tau*i/n for i in range(n)])]
        part.link(prev,ring)
        prev = ring


for x in [-268,735]:
    lathe(x,340,[(276,-8,grey),(288,-13,carbon),(323,-13,black),(336,-10,black),
                 (340,0,black),(336,10,black),(323,13,black),(288,13,carbon),(276,8,grey),(276,-8,grey)],36)
    lathe(x,340,[(56,-45,grey),(60,-45,alloy),(78,-45,alloy),(78,-42,grey),(56,-42,grey)],16)
    bar([(x,340,-60),(x,340,60)],15,grey,8,axis=(1,0,0))
    for j in range(5):
        a = tau*j/5
        bar([(x,340,-44),(x+60*cos(a),340+60*sin(a),-44)],(5,2),grey,3)
    bar([(x-26,395,-48),(x+8,416,-48)],(16,12),black,5)
    ring = []
    for j in range(32):
        a = tau*j/32
        ring.append(blur.add((x+280*cos(a),340+280*sin(a),0),None,(cos(a),sin(a))))
    blur.faces.append(ring)

# Two chainring plates, spider, sprockets and the return via two jockey wheels.
lathe(0,0,[(69,56,black),(97,56,carbon),(102,58,alloy),(97,61,carbon),(69,61,black)],24,crank)
for j in range(4):
    a = tau*j/4+.34
    bar([(0,0,55),(77*cos(a),77*sin(a),55)],[(18,6),(10,5)],carbon,4,crank)
for s in [-1,1]:
    bar([(0,0,70*s),(170*s,0,78*s)],[(22,10),(14,7)],carbon,6,crank)
    bar([(170*s,0,79*s),(170*s,0,143*s)],10,grey,6,crank,(1,0,0))
lathe(-268,340,[(13,21,grey),(83,21,grey),(83,25,alloy),(66,28,grey),(64,32,alloy),
                (47,37,grey),(45,42,alloy),(25,48,grey),(23,52,alloy),(12,52,carbon)],14)
bar([(158,402,58),(-268,388,41),(-314,347,41),(-302,305,41),(-255,274,50),
     (-220,211,54),(156,198,58)],(3,5),alloy,4)
bar([(-269,344,66),(-295,303,64),(-252,281,55),(-221,211,56)],[15,17,13,9],black,5)
bar([(126,408,37),(181,402,58)],(12,9),grey,4)

# Race bend with wrapped drops, hydraulic lever bodies and head unit.
bar([(626,819,0),(603,891,0),(625,909,0),(647,914,0)],[(23,21),(19,19),(14,26),(14,23)],carbon)
bar([(646,922,0),(690,930,0),(753,938,0)],[(5,10),(10,23),(9,22)],black,4)
bar([(691,941,0),(744,947,0)],(2,18),grey,4)
for s in [-1,1]:
    z = 202*s
    bar([(646,914,0),(645,913,s*139),(651,912,z*.92),(679,912,z),(733,910,z),
         (763,895,z),(778,854,z),(758,806,z),(717,789,z),(652,783,z)],
        [(12,19),15,16,16,16,16,15,16,16,16],carbon,6,axis=(0,1,0))
    bar([(695,921,z),(751,929,z),(769,958,z),(774,961,z)],[15,23,17,12],black,6)
    bar([(763,933,z),(797,887,z),(789,818,z)],[10,8,5],grey,4)
    bar([(653,783,z),(662,784,z)],16,alloy,6)
    bar([(-78,933,s*32),(0,902,s*15),(95,934,s*13)],4,grey,4)
bar([(-111,950,0),(-90,948,0),(-47,945,0),(10,938,0),(117,942,0),(135,939,0)],
    [(8,50),(15,71),(16,69),(13,32),(12,20),(6,15)],black,8)

# Bottle shoulders and caps, with cages on both the seat and down tubes.
for x,y,dx,dy in [(186,459,-.247,.969),(313,416,.66,.751)]:
    path = [(x+dx*t,y+dy*t,0) for t in (0,15,82,88,124,145,151,160,169,185,186,202)]
    bar(path,[30,35,35,35,35,30,30,35,35,32,12,10],
        [grey,white,white,paint,paint,white,white,white,carbon,black,black,grey],7)
    for s in [-1,1]:
        bar([(x-29*dy,y+29*dx,s*15),(x+20*dx,y+20*dy,s*37),
             (x+117*dx,y+117*dy,s*36),(x+146*dx-24*dy,y+146*dy+24*dx,s*21)],5,carbon,4)

for i, frame in enumerate((road,aero)):
    def spar(path,radii,c=paint,n=6):
        bar(path,radii,c,n,frame)
    bb = (160,300,0)
    spar([bb,(48,714,0),(23,800,0),(-8,920,0)],[(42,28),(27+i*8,19),(25,18),(20,14)],
         [paint,paint,carbon,black])
    spar([(18,789,0),(148,795+16*i,0),(489,810+10*i,0),(621,823,0)],
         [(24,18),(15,17),(17,21),(29,25)])
    spar([(653,681,0),(608,860,0)],[(32,25),(27,21)])
    spar([bb,(222,355,0),(270,399,0),(279,407,0),(316,440,0),(529,638,0),(650,738,0)],
         [(42,32),(36,30),(36,30),(36,30),(36,30),(39+6*i,28),(46,24)],
         [carbon,carbon,flash,white,paint,paint,paint])
    for s in [-1,1]:
        rear = (-268,340,s*63)
        spar([bb,(79,303,s*43),rear],[(24,23),(20,13),(10,8)],carbon)
        spar([rear,(-140,491-21*i,s*39),(55,708-47*i,s*15)],[(8,7),(10,7),(13,9)])
        spar([(735,340,56*s),(698,484,46*s),(653,660,29*s),(649,692,12*s)],
             [(9,7),(17+5*i,9),(22,12),(21,15)],[black,carbon,paint,paint])
        spar([(351,474,s*27),(398,518,s*28),(479,592,s*29)],[(8,3),(15,3),(1,3)],flash,4)
        spar([(472,585,29*s),(518,629,29*s)],(7,3),white,4)
for part in [fixed,crank,blur,road,aero]:
    part.export(False)
bpy.ops.export_scene.gltf(filepath=bike_out, export_format='GLB', use_selection=True, export_animations=False,
                          export_materials='NONE', export_normals=True, export_yup=True)
print('exported', bike_out)
