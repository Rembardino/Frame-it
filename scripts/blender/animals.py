"""Frame It. Sezioni in millimetri, X avanti, Y in alto, Z di lato."""
import sys
from math import sin, cos, tau, exp
import bpy
import bmesh
from mathutils import Vector

name, path = sys.argv[sys.argv.index('--')+1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bones = {}
verts, faces, bindings, paint = [], [], [], []
folded = {}
sides = (-1, 1)


def bone(key, x, y, z=0, parent='Root'):
    bones[key] = ((x, y, z), parent)
    return key


bone('Root', 0, 0, 0, None)


def xyz(p):
    x, y, z = p
    return (x*.001, -z*.001, y*.001)


def ramp(a, b, x):
    return min(1, max(0, (x-a)/(b-a)))


def mix(a, b, f):
    return {a: 1-f, b: f}


# Sezioni ellittiche orientate lungo uno dei tre assi. Le estremità sono chiuse
# anche prima della fusione volumetrica (evita cavità alle spalle).
def loft(rows, axis=0, bind=None, tile=1, n=14, tilt=0, power=1):
    prev = []
    for j, (x, y, z, a, b) in enumerate(rows):
        ring = []
        for i in range(n):
            u, v = cos(tau*i/n), sin(tau*i/n)
            u = a*abs(u)**power*(1 if u>0 else -1)
            v = b*abs(v)**power*(1 if v>0 else -1)
            p = [(x+tilt*u, y+u, z+v), (x+u, y+tilt*u, z+v), (x+u, y+v, z+tilt*u)][axis]
            ring.append(len(verts))
            verts.append(p)
            bindings.append(bind(*p) if callable(bind) else bind)
        if prev:
            for i in range(n):
                faces.append([prev[i-1], prev[i], ring[i], ring[i-1]])
                paint.append(tile)
        else:
            faces.append(ring[::-1])
            paint.append(tile)
        prev = ring
    faces.append(prev)
    paint.append(tile)


def profile(rows, z=0, axis=0, rounded=False, **kw):
    if rounded:
        smooth = []
        for i,(a,b) in enumerate(zip(rows,rows[1:])):
            prev,after = rows[max(0,i-1)],rows[min(i+2,len(rows)-1)]
            smooth.extend([a,tuple((9*(u+v)-p-q)/16 for p,u,v,q in zip(prev,a,b,after))])
        rows = smooth+[rows[-1]]
        kw['n'] = 28
    loft([(x, y, z, a, b) for x, y, a, b in rows], axis, **kw)


def geometry():
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(me)
    bm.free()
    me.update()
    return me


def sculpt(voxel, budget, weight, colour):
    obj = bpy.data.objects.new('sculpt', geometry())
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.data.remesh_voxel_size = voxel
    bpy.ops.object.voxel_remesh()
    smooth = obj.modifiers.new('Skin', 'SMOOTH')
    smooth.factor, smooth.iterations = .72, 4
    bpy.ops.object.modifier_apply(modifier=smooth.name)
    if name == 'cow':
        # Solco centrale del labbro e depressioni laterali delle narici.
        for v in obj.data.vertices:
            x,y,z = v.co
            if -840 < x < -550 and y>700:
                v.co.x += 64*exp(-(z/59)**2-((y-1020)/191)**2)*ramp(-550,-694,x)
            if x>1510:
                d = exp(-((abs(z)-94)/27)**2-((y-1010)/19)**2)
                v.co.x -= ramp(1510,1540,x)*(12*d+7*exp(-(z/13)**2-((y-954)/36)**2))
                v.co.z -= ramp(1510,1540,x)*d*z*.065
    reduce = obj.modifiers.new('Reduce', 'DECIMATE')
    reduce.ratio = budget/len(obj.data.loop_triangles)
    reduce.use_collapse_triangulate = True
    if name in ('dog','cow','gull'):
        detail = obj.vertex_groups.new(name='HeadDetail')
        def head(x,y,z):
            if name == 'dog':
                return x>215 and y>485
            if name == 'cow':
                return x>1045
            return y>213 and x>87
        detail.add([v.index for v in obj.data.vertices if head(*v.co)],.83 if name=='cow' else .59,'REPLACE')
        if name == 'cow':
            detail.add([v.index for v in obj.data.vertices if v.co.x < -650 and v.co.y > 770],.56,'REPLACE')
        reduce.vertex_group = detail.name
        reduce.vertex_group_factor = 2.5
        reduce.invert_vertex_group = True
    bpy.ops.object.modifier_apply(modifier=reduce.name)
    verts[:] = [tuple(v.co) for v in obj.data.vertices]
    faces[:] = [list(f.vertices) for f in obj.data.polygons]
    bindings[:] = [weight(*p) for p in verts]
    # Smussa i pesi sul grafo della pelle, senza contaminare le suole.
    links = [[] for p in verts]
    for e in obj.data.edges:
        a,b = e.vertices
        links[a].append(b)
        links[b].append(a)
    for _ in range(4):
        old = bindings[:]
        for i, adj in enumerate(links):
            if verts[i][1] < voxel*12:
                continue
            weights = {}
            for v in adj + [i]*len(adj):
                w = old[v]
                for k,f in ({w:1} if isinstance(w,str) else w).items():
                    weights[k] = weights.get(k,0)+f
            best = sorted(weights,key=weights.get,reverse=True)[:4]
            total = sum(weights[k] for k in best)
            bindings[i] = {k:weights[k]/total for k in best}
    paint[:] = [colour(*f.center) for f in obj.data.polygons]
    bpy.data.objects.remove(obj, do_unlink=True)


def eye(x, y, z, r, forward, parent='Head', n=12):
    # Lente convessa inclinata verso il muso. UV locali per l'iride.
    for s in sides:
        def uv(a, b, c):
            return 8, .5+(a-x-forward*(abs(c)-z))*.49/r, .5-(b-y)*.57/r
        loft([(x+forward*d*r, y, s*(z+d*r), r*w, r*w*.87)
              for d, w in [(-.58, .81), (.08, 1), (.31, .75), (.43, .32)]],
             2, parent, uv, n, -s*forward)


def legs(front, back):
    for k in range(4):
        z, points = front if k < 2 else back
        for label, (x, y) in zip(['Hip', 'Knee', 'Heel', 'Foot'], points):
            bone(label+str(k), x, y, z*(1 if k%2 else -1))


def leg_weight(k, y, radius):
    k = str(k)
    a, b, c, d = [j+k for j in ('Hip', 'Knee', 'Heel', 'Foot')]
    for j, l, w in [(d, c, radius*.45), (c, b, radius*.72), (b, a, radius)]:
        h = bones[j][0][1]
        if y < h+w:
            return mix(j, l, ramp(h-w, h+w, y))
    return a


def dog():
    bone('Chest', 115, 370)
    bone('Neck', 176, 425, 0, 'Chest')
    bone('Head', 270, 535, 0, 'Neck')
    bone('Jaw', 325, 518, 0, 'Head')
    bone('Tail', -265, 433)
    bone('Brush', -422, 332, 0, 'Tail')
    legs((73, [(161, 365), (114, 243), (153, 89), (147, 30)]),
         (77, [(-210, 378), (-150, 247), (-272, 127), (-254, 30)]))
    profile([(-311,380,37,48),(-292,377,84,86),(-246,376,111,109),(-198,372,119,111),(-120,380,102,92),
             (-53,371,109,96),(55,351,144,122),(140,351,158,124),(198,376,139,112),(247,396,80,74),(259,427,35,39)])
    profile([(133,279,77,91),(180,381,107,116),(212,452,105,104),(247,504,85,84),(269,555,71,77)],axis=1)
    profile([(209,555,50,53),(250,567,81,80),(294,566,88,90),(332,563,76,80),
             (355,550,60,67),(368,541,40,58),(400,533,30,46),(444,533,23,34),(454,537,16,29)],rounded=True)
    for s in sides:
        profile([(152,437,68,54),(153,363,74,60),(116,250,42,38),(120,223,31,29),(150,119,20,20),
                 (153,89,24,23),(145,44,21,21),(159,25,36,31),(171,15,44,31),(172,3,39,29)],s*73,1)
        profile([(-225,448,61,37),(-213,370,91,62),(-203,313,94,63),(-185,268,85,56),(-165,239,66,47),(-177,211,50,37),
                 (-247,156,33,26),(-272,127,27,22),(-268,103,19,18),(-254,43,17,18),(-240,21,40,28),(-232,3,38,28)],s*77,1)
    profile([(-245,431,43,39),(-310,407,48,41),(-388,350,68,47),(-451,312,69,46),(-521,282,48,34),(-562,280,30,22),(-594,274,4,4)])

    def weights(x, y, z):
        if x < -335 and y > 194:
            return mix('Tail','Brush',ramp(-360,-478,x))
        if x < -245 and y > 305 and abs(z) < 56:
            return mix('Root','Tail',ramp(-262,-334,x)*ramp(299,405,y+max(0,-x-302)*2))
        if x < -68 and y < 446:
            k = 2+int(z > 0)
            if y < 197:
                return leg_weight(k,y,34)
            # La groppa ruota poco. La massa laterale segue il femore,
            # la piega del ginocchio resta sotto il ventre.
            thigh = ramp(438,272,y)*ramp(26,84,abs(z))
            thigh = max(thigh,ramp(312,226,y))*ramp(-68,-123,x-2*max(0,264-y))
            shin = ramp(263,192,y)*thigh
            return {'Root':1-thigh,'Hip'+str(k):thigh-shin,'Knee'+str(k):shin}
        if y < 390 and x > 62 and (y < 249 or abs(z) > 32):
            k = int(z > 0)
            if y < 262:
                return leg_weight(k,y,35)
            return mix('Chest','Hip'+str(k),ramp(334,256,y)*(1 if y < 280 else ramp(28,66,abs(z))))
        if x+y > 701:
            return mix('Neck','Head',ramp(701,816,x+y))
        if x > 90:
            return mix('Chest','Neck',ramp(504,706,x+y))
        return mix('Root','Chest',ramp(-104,98,x))

    def fur(x,y,z):
        return 0, (x+620)/1120*2, (720-y)/760*2
    sculpt(5,4660,weights,lambda *p: fur)
    profile([(333,507,14,43),(370,492,13,39),(412,477,10,30),(427,478,7,26)],bind='Jaw',tile=7,n=10)
    profile([(350,504,6,31),(405,489,6,25),(431,478,6,21),(440,466,4,14),(440.5,464,2,8)],bind='Jaw',tile=5,n=9)
    profile([(433,543,13,29),(444,544,19,33),(455,545,18,30),(464,547,13,23),(468,549,7,14),(469,550,3,7)],bind='Head',tile=7,n=16)
    for s in sides:
        ear = bone('Ear'+str(s),266,622,s*67,'Head')
        loft([(267,642,s*69,10,6),(264,639,s*73,26,13),(263,633,s*78,40,19),
              (263,622,s*83,47,24),(265,604,s*94,48,25),(271,583,s*106,41,21),
              (281,562,s*112,29,14),(287,548,s*111,16,9),(290,542,s*109,5,4)],1,ear,10,16)
    eye(351,577,59,15,.63)
    # Il bordo segue il piano obliquo della gorgiera.
    profile([(224,464,84,94),(226,467,91,101),(233,478,90,99),(234,480,84,94)],axis=1,bind='Neck',tile=9,n=24,tilt=-.34)


def cow():
    bone('Chest',380,1020)
    bone('Neck',500,1110,0,'Chest')
    bone('Head',1120,1235,0,'Neck')
    bone('Jaw',1230,1135,0,'Head')
    bone('Tail',-781,1300)
    bone('Brush',-928,790,0,'Tail')
    legs((186, [(536,959),(445,698),(555,384),(525,105)]),
         (198, [(-558,1050),(-442,730),(-679,430),(-633,105)]))
    profile([(-757,1215,91,104),(-697,1116,216,157),(-642,1062,280,232),
             (-559,1042,365,312),(-399,1035,323,282),(-233,998,364,303),
             (-34,974,392,347),(183,986,390,339),(352,998,382,297),
             (508,1002,397,268),(630,1028,343,234),(730,1060,195,139)])
    profile([(509,1024,328,202),(662,1068,292,195),(794,1136,214,162),
             (931,1188,176,139),(1104,1216,125,124),(1177,1227,112,104)])
    profile([(560,831,150,86),(692,848,174,66),(796,891,141,49),(883,946,119,38),(983,1056,69,34),(1101,1140,52,47)])
    profile([(1028,1225,107,117),(1111,1224,186,186),(1208,1207,195,191),
             (1280,1175,165,161),(1346,1110,128,123),(1416,1044,104,101),(1460,1016,91,97)],rounded=True)
    profile([(1370,1064,75,92),(1425,1021,87,104),(1461,1000,87,128),(1501,990,83,140),
             (1533,988,75,131),(1558,987,61,106),(1576,985,39,68),(1584,984,13,22)],rounded=True)
    profile([(1194,1103,54,112),(1306,1038,72,109),(1408,967,72,101),
             (1472,934,54,113),(1519,927,39,106),(1536,932,24,84)],power=.8)
    for s in sides:
        profile([(517,1226,132,83),(534,966,165,116),(445,710,109,91),(459,643,85,72),
                 (548,424,54,46),(555,384,63,54),(549,332,45,38),(519,186,38,35),
                 (514,142,54,46),(544,81,51,48)],s*186,1)
        # Tuberosita ischiatiche e cosce distinte, con incavo sotto la coda.
        loft([(x,y,s*z,a,b) for x,y,z,a,b in [
            (-585,1362,176,78,60),(-644,1320,170,134,103),(-668,1256,155,175,134),
            (-678,1190,152,188,147),(-664,1120,155,187,157),(-633,1033,159,212,164),
            (-600,913,165,218,158),(-540,808,182,201,141),(-472,733,198,161,111),
            (-565,602,198,105,78),(-687,450,198,69,55),(-679,409,198,61,51),
            (-655,317,198,44,37),(-644,166,198,43,38),(-646,136,198,51,44),(-621,83,198,52,47)]],1,n=24)
    profile([(-676,1369,49,46),(-754,1338,49,47),(-811,1292,42,38),(-857,1214,30,31),
             (-893,1105,24,26),(-928,790,22,23),
             (-941,675,23,21),(-953,546,49,44),(-952,403,18,19)],axis=1)
    def weight(x,y,z):
        if x < -840 and abs(z)<56:
            return mix('Tail','Brush',ramp(918,702,y))
        if x>1220 and y<1110:
            return mix('Head','Jaw',ramp(1015,925,y+.35*(x-1400)))
        if x+y*.26 > 1003:
            return mix('Neck','Head',ramp(1240,1434,x+y*.26))
        if x > 465 and y>700:
            return mix('Chest','Neck',ramp(478,771,x))
        if y<1030 and abs(x)>295 and abs(z)>84:
            k = (2 if x < 0 else 0)+int(z>0)
            if y<662:
                return leg_weight(k,y,79)
            return mix('Root' if x<0 else 'Chest','Hip'+str(k),ramp(1018,685,y)*ramp(84,150,abs(z)))
        return mix('Root','Chest',ramp(-250,401,x))

    def patch(x,y,z):
        return 3, .50+(x+z*.13)/1900, .53-(y-922+.18*z)/1230

    def rump(x,y,z):
        return 6, .5+z/865, .51-(y-1020)/982

    def face(x,y,z):
        # Proiezione laterale che gira sulla punta del musello.
        u = x-.49*abs(z)*ramp(860,1070,x)
        u += (1600-1.02*abs(z)-u)*ramp(1400,1510,x)
        return 9, (u-500)/565, min(.965,(1490-y)/900)

    def colour(x,y,z):
        if x < -840 and abs(z)<56:
            return 4 if y<650 else 1
        if (x < -676 or (x < -529 and abs(z)<98)) and y>692:
            return rump
        return face if x>740 else patch
    sculpt(10,4450,weight,colour)
    profile([(-689,684,94,83),(-584,643,174,138),(-455,617,185,158),(-337,632,161,130),(-220,684,87,72)],bind='Root',tile=5)
    for k in range(4):
        x,y,z = bones['Foot'+str(k)][0]
        for s in sides:
            profile([(x+7,107,51,23),(x+18,79,64,28),(x+38,12,80,29),(x+39,1,77,28)],
                    z+s*30,1,bind='Foot'+str(k),tile=4,n=8)
    for s in sides:
        for x in [-533,-391]:
            profile([(x,495,22,20),(x,423,19,17),(x,390,13,13)],s*71,1,bind='Root',tile=5,n=7)
        ear=bone('Ear'+str(s),1111,1309,s*133,'Head')
        loft([(1111,1309,s*126,34,31),(1093,1316,s*202,45,57),(1085,1319,s*239,42,66),(1075,1320,s*269,37,67),
              (1054,1318,s*341,24,46),(1049,1325,s*378,15,26),(1048,1329,s*392,5,9)],2,ear,4,14)
        loft([(1131,1314,s*183,9,10),(1126,1318,s*226,14,33),(1106,1320,s*285,13,44),
              (1075,1320,s*351,6,12)],2,ear,5,10)
    eye(1275,1228,155,31,.42)


def rabbit():
    bone('Chest',-45,155)
    bone('Neck',96,176,0,'Chest')
    bone('Head',148,237,0,'Neck')
    bone('Tail',-172,151)
    legs((32,[(98,161),(65,107),(108,39),(111,15)]),
         (56,[(-105,157),(-36,80),(-161,34),(-71,15)]))
    profile([(-195,138,27,24),(-180,157,63,49),(-147,165,84,66),(-88,173,88,77),
             (-25,171,74,63),(35,157,65,57),(89,157,70,53),(126,166,49,42),(137,172,26,22)])
    profile([(81,145,44,43),(106,181,48,46),(134,225,42,38),(156,247,34,32)],axis=1)
    profile([(117,247,32,31),(141,252,51,43),(172,251,54,49),(201,244,48,44),
             (228,232,34,32),(247,225,21,24),(253,226,11,16)])
    for s in sides:
        profile([(91,192,32,21),(100,155,32,23),(66,105,19,15),(77,85,11,11),
                 (108,41,10,9),(111,18,11,10),(126,11,25,14),(129,3,23,11)],32*s,1)
        profile([(-120,215,34,20),(-112,165,68,35),(-85,125,72,37),(-53,82,50,31),
                 (-54,66,34,26),(-116,48,37,18),(-165,35,20,12),(-164,22,17,11)],56*s,1)
        profile([(-177,21,10,10),(-136,18,13,12),(-82,16,13,15),(-51,14,12,16),(-33,12,7,9)],56*s)
    profile([(-243,184,5,4),(-212,160,29,25),(-171,149,25,20)])

    def weights(x,y,z):
        if x < -181 and y>110:
            return mix('Root','Tail',ramp(-181,-212,x))
        if y < 159 and (y<100 or abs(z)>24):
            k = (2 if x < 20 else 0)+int(z>0)
            if y < 99:
                if x < -22 and y < 32:
                    return mix('Heel'+str(k),'Foot'+str(k),ramp(-145,-93,x))
                return leg_weight(k,y,17)
            return mix('Root' if x<20 else 'Chest','Hip'+str(k),ramp(160,99,y))
        if x+y>342:
            return mix('Neck','Head',ramp(355,399,x+y))
        if x>58:
            return mix('Chest','Neck',ramp(240,342,x+y))
        return mix('Root','Chest',ramp(-123,44,x))
    def fur(x,y,z):
        return 0,(x+258)/530*2,(348-y)/380*2
    sculpt(2.8,2690,weights,lambda *p:fur)
    for s in sides:
        ear=bone('Ear'+str(s),151,283,s*22,'Head')
        loft([(155,276,s*21,13,12),(147,309,s*28,12,13),(137,349,s*37,13,24),
              (126,387,s*49,15,28),(118,419,s*58,10,18),(114,437,s*62,5,7)],1,ear,2,10)
        loft([(158,316,s*31,3,6),(148,357,s*40,5,15),(141,386,s*48,4,19),
              (129,414,s*56,2,9)],1,ear,5,8)
        loft([(122,405,s*54,13,23),(116,430,s*61,10,16),(111,446,s*66,6,9),(107,454,s*70,1,1)],1,ear,7,9)
    profile([(246,230,7,11),(254,231,6,10),(258,232,3,6)],bind='Head',tile=7,n=7)
    eye(203,257,40,14,.31,n=10)


def birds():
    bone('Chest',28,0)
    bone('Head',71,18,0,'Chest')
    bone('Tail',-55,0)
    profile([(-92,6,6,8),(-44,0,24,24),(12,-4,32,34),(56,1,25,29),
             (75,20,27,24),(99,20,18,19),(107,15,7,9)],n=10)
    def feather(x,y,z):
        return 7 if y>4 else (0 if x>59 else 6)
    sculpt(3,144,lambda x,y,z:'Head' if x>61 else 'Chest' if x>0 else 'Root',feather)
    profile([(97,17,7,11),(125,13,1,1)],bind='Head',tile=4,n=5)
    for s in sides:
        a=bone('Wing'+str(s),14,5,26*s)
        b=bone('Tip'+str(s),22,18,133*s,a)
        c=bone('Fork'+str(s),-75,4,10*s,'Tail')
        loft([(5,4,s*22,34,8),(10,8,s*65,47,7),(23,19,s*132,45,6),
              (17,23,s*161,39,5),(-12,23,s*212,25,4),(-55,18,s*255,2,1)],2,
             lambda x,y,z:a if abs(z)<134 else b,lambda x,y,z:(7,.5+x/170,abs(z)/270),6)
        profile([(-84,7,4,17),(-121,9,3,14),(-186,12,1,2)],s*14,bind=c,tile=7,n=4)
        for i in range(len(verts)-12,len(verts)):
            x,y,z=verts[i]
            verts[i]=(x,y,z+s*(-84-x)*.43)
    eye(92,23,19,4,.25,n=4)


def gull():
    bone('Neck',94,179)
    bone('Head',149,239,0,'Neck')
    bone('Tail',-121,152)
    profile([(-190,157,12,34),(-135,152,34,53),(-54,145,60,78),
             (17,148,74,89),(75,158,73,76),(121,173,54,57),(145,188,28,34)])
    # Un solo profilo dalla base del collo alla nuca e alla calotta.
    profile([(96,156,45,54),(98,183,59,61),(107,202,56,53),(123,220,48,46),
             (139,238,49,44),(150,252,56,46),(154,265,50,45),(155,282,41,38),
             (155,296,29,28),(155,304,16,16),(155,306,5,5)],axis=1,rounded=True)
    def weight(x,y,z):
        if x < -90:
            return mix('Root','Tail',ramp(-96,-156,x))
        if y>206 and x>64:
            return mix('Neck','Head',ramp(206,253,y+.19*(x-140)))
        return mix('Root','Neck',ramp(220,298,x+y))
    def plumage(x,y,z):
        return 0,.5+(x+.09*z)/530,.9-y/420
    sculpt(3,1380,weight,lambda *p:plumage)
    profile([(181,252,13,22),(206,251,12,17),(227,250,11,14),(245,249,13,12),
             (254,248,12,10),(261,245,9,8),(265,241,6,5),(267,237,2,2)],bind='Head',tile=10,n=14)
    eye(185,268,36,7,.38,n=8)
    profile([(-262,164,3,63),(-238,163,7,72),(-128,156,15,51)],bind='Tail',tile=6,n=10)
    for s in sides:
        leg=bone('Leg'+str(s),0,99,s*33)
        foot=bone('Foot'+str(s),-5,9,s*33,leg)
        profile([(2,116,14,13),(-9,69,7,6),(-10,53,9,8),(-6,40,5,5),(-5,8,5,5)],s*33,1,bind=leg,tile=5,n=7)
        profile([(-17,5,4,4),(1,7,6,9),(38,4,3,21),(46,3,2,21)],s*33,bind=foot,tile=5,n=8)
        for k in [-1,0,1]:
            loft([(0,7,s*33,4,4),(47,5,s*33+21*k,4,4),(54,3,s*33+23*k,2,2)],0,foot,5,5)
        wing=bone('Wing'+str(s),25,184,s*52)
        tip=bone('Tip'+str(s),52,235,s*327,wing)
        def airfoil(x,y,z):
            return mix(wing,tip,ramp(290,386,abs(z)))
        def feather(x,y,z):
            return 11,.56+x/411,abs(z)/720
        first = len(verts)
        loft([(18,176,49*s,69,16),(15,189,111*s,91,20),(27,202,182*s,96,17),
              (49,229,286*s,88,15),(52,235,327*s,84,11),(36,231,386*s,77,11),
              (0,218,458*s,69,9),(-53,199,541*s,54,7),(-94,178,604*s,28,4),(-117,166,625*s,7,2)],
             2,airfoil,feather,12)
        # A riposo il bordo d'attacco gira lungo il fianco. Le sezioni
        # seguono il dorso fino alle primarie, sovrapposte sopra la coda.
        back = [(92,165,55,60,.18,1.08,4),(60,157,73,81,.015,1.51,9),
                (21,149,77,91,.003,1.74,11),(-36,146,69,85,.003,1.76,10),
                (-59,146,62,80,.01,1.72,10),(-94,149,51,70,.01,1.57,9),
                (-134,153,39,62,.02,1.19,7),(-182,158,26,54,-.14,.91,5),
                (-219,164,16,46,-.58,.22,3),(-239,164,14,43,-.62,-.43,2)]
        def cover(row,u,v):
            x,y,h,w,start,end,thick = back[row]
            a = start+(end-start)*(.5+.5*u)
            lift = s*5*ramp(-135,-183,x)
            return x,y+(h+v*thick)*cos(a)+lift,s*(w+v*thick)*sin(a)

        for row in range(len(back)):
            for i in range(12):
                folded[first+row*12+i] = cover(row,cos(tau*i/12),sin(tau*i/12))
        # Remiganti a punte sfalsate.
        for k in range(5):
            z=632-k*34
            x=-117-k*3
            loft([(x+73,206,(z-118)*s,22,4),(x+18,177+k*7,(z-17)*s,21,3),(x,170+k*7,z*s,6,2)],
                 2,tip,4 if k<4 else feather,6)
            for row in range(3):
                for i in range(6):
                    u,v = cos(tau*i/6),sin(tau*i/6)
                    # In chiusura le penne rientrano tra i due lembi dell'ala.
                    folded[len(verts)-18+6*row+i] = cover(7+row-k//2, .14*(k-2)+.18*u, .25*v)



def export():
    me = geometry()
    uv = me.uv_layers.new()
    for f, tile in zip(me.polygons,paint):
        f.use_smooth = True
        for i in f.loop_indices:
            x,y,z = verts[me.loops[i].vertex_index]
            if callable(tile):
                k,u,v = tile(x,y,z)
            else:
                scale = 3 if name=='cow' else 1
                k,u,v = tile, .5+(x+.31*z)/(1200*scale), .85-(y+.18*z)/(800*scale)
            u,v = [max(.035,min(1.965 if (k==0 and name in ('dog','rabbit')) or (k==9 and name=='cow') else .965,t)) for t in (u,v)]
            uv.data[i].uv = ((k%3+u)/3,1-(k//3+v)/4)
    for v,p in zip(me.vertices,verts):
        v.co = xyz(p)
    me.update()
    if name in ('dog','cow','gull'):
        # Media delle normali tra vicini con orientamento simile, senza
        # trasferire la luce tra le due facce di un orecchio o di una penna.
        normals = [v.normal.copy() for v in me.vertices]
        averaged = [n*3 for n in normals]
        for edge in me.edges:
            a,b = edge.vertices
            influence = max(0,normals[a].dot(normals[b]))**2
            averaged[a] += normals[b]*influence
            averaged[b] += normals[a]*influence
        me.normals_split_custom_set_from_vertices([v.normalized() for v in averaged])
    arm = bpy.data.armatures.new(name)
    rig = bpy.data.objects.new('Rig',arm)
    obj = bpy.data.objects.new(name,me)
    for o in (rig,obj):
        bpy.context.scene.collection.objects.link(o)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    for key,(p,parent) in bones.items():
        b = arm.edit_bones.new(key)
        b.head = xyz(p)
        b.tail = b.head+Vector((0,.03,0))
        if parent:
            b.parent = arm.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    obj.parent = rig
    if folded:
        obj.shape_key_add(name='Basis')
        rest = obj.shape_key_add(name='Fold')
        for index,p in folded.items():
            rest.data[index].co = xyz(p)
    obj.modifiers.new('Armature','ARMATURE').object = rig
    groups = {k:obj.vertex_groups.new(name=k) for k in bones}
    for i,w in enumerate(bindings):
        for k,f in ({w:1} if isinstance(w,str) else w).items():
            if f > 0:
                groups[k].add([i],f,'REPLACE')
    bpy.ops.export_scene.gltf(filepath=path,export_format='GLB',export_animations=False,
                              export_materials='NONE',export_normals=True,export_yup=True)


globals()[name]()
export()
