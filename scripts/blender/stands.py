"""Two matching supporter silhouettes in crowd bind coordinates (mm, Y up, Z forward).
Integer U identifies a fabric, the fractional part is local to that panel.
"""
import bpy
import json
import sys
from math import sin, cos, pi, exp

bpy.ops.wm.read_factory_settings(use_empty=True)
parts = {}


class Part:
    def __init__(self, name):
        self.name = name
        self.points, self.uv, self.faces, self.weights = [], [], [], []

    def point(self, p, bone, panel, u=.5, v=.5):
        self.points.append(tuple(k / 1000 for k in p))
        self.uv.append((panel + max(.001, min(.999, u)), v))
        self.weights.append([bone, bone, 0] if isinstance(bone, str) else bone)
        return len(self.points)-1

    def link(self, a, b, flip=False):
        for j in range(len(a)):
            f = [a[j-1], a[j], b[j], b[j-1]]
            self.faces.append(f[::-1] if flip else f)

    def tube(self, panel, n, rows, arm=0):
        prev = []
        for h, x, z, w, d, bone in rows:
            ring = []
            for j in range(n):
                a = 2*pi*j/n
                p = (x+w*sin(a), h, z+d*cos(a))
                if arm:
                    p = (h*arm, x+w*sin(a), z+d*cos(a))
                ring.append(self.point(p, bone, panel, .5+p[0]/1100, p[1]/1000))
            if prev:
                self.link(prev, ring, arm > 0)
            elif panel != 1:
                self.faces.append(ring if arm > 0 else ring[::-1])
            prev = ring
        if panel not in (1, 2):
            self.faces.append(prev[::-1] if arm > 0 else prev)

    def finish(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata([(x, -z, y) for x, y, z in self.points], [], self.faces)
        mesh.update()
        mesh.calc_loop_triangles()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        parts[self.name] = dict(points=self.points, uv=self.uv, weights=self.weights,
                                indices=[list(t.vertices) for t in mesh.loop_triangles])


legs = Part('Jeans')
for s, side in ((1, 'Left'), (-1, 'Right')):
    thigh, leg, foot = [side + k for k in ['UpLeg', 'Leg', 'Foot']]
    legs.tube(1, 4, [(97, s*144,-37,64,69,leg), (515,s*125,0,81,91,(leg,thigh,.5)),
                     (814,s*96,23,104,111,thigh), (909,s*86,23,91,109,'Hips')])
    legs.tube(2, 4, [(0,s*146,29,79,148,foot), (66,s*146,30,78,148,foot),
                     (132,s*146,-38,55,64,foot)])
legs.finish()

for near in (False, True):
    top = Part('Coat' if near else 'Distant')
    # Hem, belt, ribcage, shoulders, collar
    torso = [(837,0,21,185,120,'Hips'), (957,0,20,205,136,'Hips'),
             (1080,0,10,186,133,'Spine'), (1220,0,0,203,149,'Spine1'),
             (1350,0,-12,224,145,'Spine2'), (1444,0,-23,239,111,'Spine2'),
             (1481,0,-31,147,94,'Spine2'), (1514,0,-30,66,71,'Neck')]
    top.tube(3, 10 if near else 6, torso if near else [torso[i] for i in [0,2,5,7]])
    for s, side in ((1, 'Left'), (-1, 'Right')):
        upper, lower, palm = [side+k for k in ['Arm','ForeArm','Hand']]
        sleeve = [(132,1416,-23,78,87,('Spine2',upper,.35)),
                  (192,1419,-28,84,95,('Spine2',upper,.72)),
                  (275,1412,-30,81,81,upper), (394,1414,-36,72,75,upper),
                  (462,1416,-41,72,71,(upper,lower,.5)), (520,1417,-42,65,66,lower),
                  (645,1422,-38,49,49,lower), (670,1423,-37,43,43,lower)]
        top.tube(4, 7 if near else 4, sleeve if near else [sleeve[i] for i in [0,2,4,7]], s)
        hand = [(654,1423,-37,35,38,lower), (714,1424,-37,34,46,palm),
                (747,1419,-42,31,43,palm), (756,1410,-44,23,38,palm)]
        top.tube(5, 6 if near else 4, hand if near else [hand[0],(788,1409,-44,25,39,palm)], s)
        if near:
            top.tube(5, 5, [(704,1422,0,18,17,palm),(740,1398,6,14,13,palm),
                            (754,1390,-9,11,10,palm)], s)
            for k, length in enumerate([45,52,48,38]):
                z = -13-19*k
                top.tube(5, 4, [(744,1415,z,16,11,palm), (740+length,1397,z,12,10,palm),
                                (749+length,1379,z,8,7,palm)], s)
    top.tube(5, 8 if near else 4, [(1455,0,-28,61,65,'Neck'), (1600,0,-7,52,55,'Head')])
    if near:
        top.tube(6, 10, [(1444,0,-16,112,117,'Spine2'), (1484,0,-20,125,124,'Neck'),
                         (1524,0,-21,99,104,'Neck')])
        top.finish()
        top = Part('Portrait')
    # Jaw turns up behind the cheek. Project the eyes, nose and lips only onto the front.
    skull = [(1529,37,35,43,.94), (1541,53,21,68,.86), (1558,64,12,83,.79), (1582,71,15,88,.68),
             (1605,79,6,103,.54), (1644,82,0,105,.374), (1666,83,-2,111,.29),
             (1692,85,-7,110,.18), (1721,78,-10,99,.09), (1744,61,-14,76,.06), (1757,40,-14,50,.04),
             (1762,16,-14,22,.02)]
    prev = []
    n = 20 if near else 6
    for y, w, z, d, v in (skull if near else [skull[i] for i in [0,4,7,10]]):
        ring = []
        for j in range(n):
            a = 2*pi*j/n
            c = cos(a)
            x = w*sin(a)
            h = y + max(0, 1610-y)*(.21*(1-c)+.20*max(0,-c)**.5) + (9 if y==1530 else 0)*abs(sin(a))
            f = z+d*c+exp(-(x/16)**2)*max(0,c)*(19 if y==1605 else 6)
            if y > 1690 and near:
                h += 2.4*sin(3*a+.7) + 1.6*cos(7*a)
            if c > .38:
                f += (1-c)*26
            ring.append(top.point((x,h,f),'Head',7,.505+x*.0041,v))
        if prev:
            top.link(prev,ring)
        else:
            top.faces.append(ring[::-1])
        prev = ring
    top.faces.append(prev)
    if near:
        for s in (-1,1):
            top.tube(5,5,[(1596,s*80,-5,6,8,'Head'),(1621,s*84,-10,11,16,'Head'),
                          (1653,s*84,-17,9,13,'Head')])
    # Knitted cap with a separate visor. Collapsed by the vertex shader on bare heads.
    top.tube(8, 14 if near else 8, [(1662,0,-3,103,133,'Head'), (1720,0,-6,101,128,'Head'),
                                     (1761,0,-11,76,88,'Head'),(1781,0,-12,38,53,'Head')])
    top.tube(8, 6 if near else 4, [(1668,0,121,90,77,'Head'),(1676,0,121,90,78,'Head')])
    top.finish()

with open(sys.argv[-1], 'w') as stream:
    json.dump(parts, stream, separators=(',', ':'))
print('exported', {k: len(v['indices']) for k,v in parts.items()})
