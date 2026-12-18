"""Boxers in millimetres, Y up. Use npm run boxing:model."""
import sys
import math
from math import sin, cos, pi, tau, exp, sqrt
from random import Random

import bpy
from mathutils import Vector

source, out = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=source)
rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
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


def ease(a, b, x):
    t = ramp(a, b, x)
    return t*t*(3-2*t)


def cervical(y, c):
    # The nape stretches as the chin drops. Start the turn below C7.
    h = y + 13*c
    base = 1-ease(1420, 1532, h)
    head = ease(1490, 1575, h)
    return {'Spine2': base, 'Neck': (1-base)*(1-head), 'Head': (1-base)*head}


def blend(a, b, t):
    return {a: 1 - t, b: t}


class Part:
    def __init__(self, name):
        self.name = name
        self.points, self.faces, self.weights, self.uv = [], [], [], []
        self.shapes = {}
        parts.append(self)

    def add(self, p, w, uv=(0, 0), heavy=None):
        self.points.append(Vector(p))
        for n, points in enumerate(self.shapes.values()):
            points.append(Vector(p if heavy is None else heavy[n]))
        self.weights.append({w: 1} if isinstance(w, str) else w)
        self.uv.append(uv)
        return len(self.points) - 1

    def seam(self, other, i, uv=(0, 0)):
        return self.add(other.points[i], other.weights[i], uv, [v[i] for v in other.shapes.values()])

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
        if self.shapes:
            obj.shape_key_add(name='Basis')
            for name, points in self.shapes.items():
                key = obj.shape_key_add(name=name, from_mix=False)
                for v, (x, y, z) in zip(key.data, points):
                    v.co = x*.001, -z*.001, y*.001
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



body = Part('Body_Shorts_Socks_Shoes')
body.shapes = {'Kord': [], 'Zeno': []}


def atlas(u,v):
    return u/1024, v/1024


def torso(y):
    if y < 1090:
        return blend('Hips', 'Spine', ramp(965, 1090, y))
    if y < 1210:
        return blend('Spine', 'Spine1', ramp(1090, 1210, y))
    return blend('Spine1', 'Spine2', ramp(1210, 1310, y))


# Half width, front and back from the elastic to the armpit. Keep the
# lumbar hollow independent of the forward arc of the abdominal wall.
mass = {
    1050: ((180,155,-128), (165,131,-117)),
    1063: ((187,165,-130), (170,137,-118)),
    1080: ((190,173,-129), (172,141,-117)),
    1103: ((188,179,-126), (170,144,-114)),
    1116: ((186,181,-124), (169,145,-113)),
    1130: ((185,182,-123), (169,145,-113)),
    1153: ((186,181,-124), (172,144,-115)),
    1168: ((189,178,-126), (176,142,-118)),
    1186: ((194,173,-130), (182,139,-122)),
    1204: ((200,166,-135), (189,135,-128)),
    1221: ((206,159,-141), (196,132,-135)),
    1240: ((213,152,-148), (203,130,-143)),
    1257: ((219,146,-154), (209,129,-150)),
    1276: ((223,141,-160), (214,127,-156)),
    1291: ((225,139,-164), (217,126,-160)),
}


def ribs(y, a, f, n):
    rx, front, back = mass[y][n]
    x = rx*sin(a)
    u = abs(x)
    mid = mix(5,-16,ease(1070,1291,y))
    z = mix(mid, front if f>0 else back, cos(a)**.88)
    cut = ease(1050,1095,y)
    if f>0:
        z += cut*((3+3*n)*exp(-((u-49)/42)**2-((y-1246)/36)**2)
                  -4*exp(-(u/13)**2)-5*exp(-(u/12)**2-((y-1103)/10)**2))
        for rib in (1186,1222,1258):
            z += 3*exp(-((u-151)/32)**2-((y-rib-.48*(u-151))/14)**2)
    else:
        z += cut*(12*exp(-(u/18)**2)-11*exp(-((u-36)/27)**2))
        z -= 25*exp(-((u-132)/46)**2)*ease(1120,1270,y)
    return Vector((x,y,mid if abs(a)==pi/2 else z))


def thorax(i, t, f, h, n, base):
    u = abs(i)/16
    sign = -1 if i<0 else 1
    # Round off the lateral pec and turn it under the front deltoid.
    x = base.x + sign*(26-7*n)*sin(u*pi/2)*(1-t**2)
    px = abs(x)
    h += (13-n)*t**3*exp(-((px-78)/57)**2)
    z = base.z
    if f>0:
        fold = 1301+15*exp(-(px/35)**2)+.55*max(0,px-110)
        pec = ease(0,37,px)*exp(-((px-83)/80)**4)
        z += (35-9*n)*cos(u*1.35)*(1-t**2)
        z += pec*(17+11*n)*ease(fold-13,fold+34,h)*(1-ease(1357,1463,h))
        z -= (4+4*n)*exp(-((h-fold)/13)**2)*pec
    else:
        blade = exp(-((px-113+.25*(h-1370))/50)**2-((h-1380)/64)**2)
        z -= (23-3*n)*(1-t**3)+17*blade
        z -= 21*exp(-((px-58)/40)**2-((h-1460)/57)**2)*(1-t**5)
    start = ribs(1291,i*pi/32,f,n)
    p = start.lerp(Vector((x,h,z)),ease(0,.32,t))
    p.y = h
    if t==1:
        p.z = base.z*(1.08+.07*ease(6,0,abs(i)) if f<0 else 1.08)
        p.x = base.x*(1+.10*(1-ease(6,13,abs(i))))
    return p


# From the waistband to the axilla. Sculpt the serratus, pectoral fold,
# linea alba and erector spinae directly in the cross sections.
waist, collar = {}, {}
armholes = {1:{}, -1:{}}
for f in [1,-1]:
    prev = []
    for y,rx,depth in [(1050,143,98),(1063,143,99),(1080,142,100),(1103,143,102),
                       (1116,143,102),(1130,144,102),(1153,147,104),(1168,150,106),
                       (1186,154,109),(1204,158,111),(1221,164,113),(1240,170,114),
                       (1257,177,116),(1276,182,117),(1291,184,118)]:
        ring = []
        for i in range(-16,17):
            a = i*pi/32
            x = rx*sin(a)
            u = abs(x)
            z = -7-(y-1050)*.042 + f*depth*cos(a)
            if f>0:
                # Stagger the intersections a little to either side of the linea alba.
                cut=ease(1050,1095,y)
                height=y-.085*u+3*sin(a*3)
                rectus=sum(exp(-((height-h)/29)**2) for h in (1102,1166,1230,1290))
                z+=cut*((4+14*rectus)*exp(-((u-40)/34)**2)
                        -6*exp(-(u/10)**2)-5*exp(-((u-79)/14)**2)
                        +8*exp(-((u-112)/27)**2))
                z-=5*exp(-(x/9)**2-((y-1080)/8)**2)
                for rib in (1184,1222,1260):
                    z+=6*exp(-((u-121)/28)**2-((y-rib-.61*(u-121))/15)**2)
            else:
                # Preserve the elliptical rim shared with the belt. Bring
                # in the lumbar groove only above the rolled edge.
                z+=ease(1050,1095,y)*(12*exp(-(x/15)**2)-14*exp(-((u-31)/22)**2))
                z-=18*exp(-((u-111)/38)**2)*ease(1085,1240,y)
            x*=1+.066*ease(1140,1280,y)*ease(30,145,u)
            if abs(i)==16:
                z=-7-(y-1050)*.042
            ring.append(body.add((x,y,z),torso(y),atlas((128 if f>0 else 384)+i*7,470-(y-1050)*.94),
                                 [ribs(y,a,f,n) for n in range(2)]))
        if not prev:
            waist[f]=ring
        body.link(prev,ring,f<0,False)
        prev=ring
    for s,_ in sides:
        armholes[s][f]=[prev[16+s*16]]
    # The upper panel spans the chest up to the clavicle. Leave a
    # 24-edge opening for the neck and 20 edges for each deltoid.
    for row,(y,edge,depth) in enumerate([(1305,179,42),(1320,175,63),(1345,166,76),(1367,154,82),
                                         (1390,148,79),(1412,142,71),(1430,137,61),(1453,133,49),
                                         (1476,132,28),(1490,134,0)]):
        t=(row+1)/10
        ring=[]
        for i in range(-16,17):
            u=abs(i)/16
            x=(edge+12*(1-ease(0,.35,t)))*mix(sin(i*pi/32),i/16,min(.59,t))
            inside = abs(i)<=6
            a = min(1,u/.375)*pi/2
            c = f*cos(a)
            top = 1490+24*(1-ease(.05,.95,u))-31*abs(c)-12*c
            h=mix(1291,top,t)+(y-mix(1291,1490,t))*u
            d=mix(119,0,t**3)
            z=mix(-17,-22,t)+f*mix(d,depth,u**(2+4*t))
            if inside:
                x=mix(x,75*sin(i*pi/12),t**4)
                z+=c*(69 if f>0 else 64)*t**4
                if f<0:
                    z-=6*exp(-((abs(x)-23)/14)**2)*ease(.58,1,t)
                    z-=3*exp(-(x/9)**2-((h-1481)/15)**2)
            else:
                x+=14*math.copysign(1,i)*t**4*(1-u)
            # Round the upper trapezius where it passes behind the clavicle.
            if f<0:
                z-=13*exp(-((abs(x)-58)/39)**2-((h-1443)/47)**2)*(1-t**6)
            mid=sin(pi*t)**.65
            if f>0:
                # Paired pectorals, with the axillary border rising laterally.
                px=abs(x)
                edge_y=1298+17*exp(-(px/31)**2)+.38*max(0,px-104)
                pec=exp(-((px-76)/72)**4)*ease(0,31,px)
                z+=pec*ease(edge_y-15,edge_y+46,h)*(1-ease(1357,1471,h))*27
                z-=mid*(10*exp(-(x/13)**2)+3*exp(-((h-edge_y)/14)**2))
                z+=6*exp(-((h-1428-.14*px)/11)**2)*mid
            else:
                lat=exp(-((abs(x)-106+.35*(h-1320))/41)**2)
                z+=mid*(19*exp(-(x/16)**2)-16*lat-14*exp(-((abs(x)-28)/21)**2))
                z-=(1-ease(0,.36,t))*(12*exp(-((abs(x)-30)/24)**2)+18*lat-10*exp(-(x/15)**2)+10*abs(i/16)**3)
                # Blend the elliptical lower ribs into the flatter scapula
                # panel before reaching the armhole, without a shelf.
                arc=-17-118*cos(i*pi/32)
                arc+=12*exp(-(x/15)**2)-14*exp(-((abs(x)-31)/22)**2)-18*exp(-((abs(x)-111)/38)**2)
                z=mix(arc-12*t,z,ease(0,.46,t)+u**6*(1-ease(0,.46,t)))
            # Keep head turns out of the outer trapezius. Let the scapula
            # slide over the ribs, leaving the axillary fold on Spine2.
            outer=ease(.375,.85,u)
            shoulder=ease(.27,1,u)*ease(0,.88,t)*.92
            w={k:v*(1-outer)*(1-shoulder) for k,v in cervical(h,c).items()}
            w['Spine2']+=outer*(1-shoulder)
            w[('Right' if i<0 else 'Left')+'Shoulder']=shoulder
            p=Vector((x,h,z))
            ring.append(body.add(p,w,atlas((128 if f>0 else 384)+i*7,243-220*t),
                                 [thorax(i,t,f,h,n,p) for n in range(2)]))
        body.link(prev,ring,f<0,False)
        prev=ring
        for s,_ in sides:
            armholes[s][f].append(ring[16+s*16])
    collar[f]=prev[10:23]

edge=collar[1][:-1]+collar[-1][:0:-1]
# The nape occupies the free strip beside the shins, split at the throat.
edge=edge[6:]+edge[:7]
prev=[body.seam(body,v,atlas(278+i*9,957)) for i,v in enumerate(edge)]
for j in range(1,10):
    t=j/9
    ring=[]
    for i,v in enumerate(edge):
        a=i*tau/24
        c,s=cos(a),sin(a)
        start=body.points[v]
        h=mix(start.y,1529-14*c,t)
        # Neck narrows gradually from the traps, then widens to the mastoid.
        rx=56+19*(1-t)**2+1*t*t
        depth=56+(13 if c>0 else 8)*(1-t)**2
        cord=5*exp(-((c-(.81-.93*t))/.26)**2)*sin(pi*t*.78)
        nape=6*exp(-((abs(s)-(.31+.11*t))/.21)**2)*max(0,-c)
        r=cord+nape
        z=-22+9*t+(depth+r)*c
        z-=2.2*sin(pi*t)*max(0,-c)
        z-=3*exp(-(s/.17)**2-((h-1481)/15)**2)*max(0,-c)
        p=Vector(((rx+r)*s,h,z))
        heavy=[]
        for points in body.shapes.values():
            delta=(points[v]-start)*(1-t)
            heavy.append(p+delta+Vector((4*s*sin(pi*t),0,0)))
        ring.append(body.add(p,cervical(h,c),atlas(278+i*9,957-136*t),heavy))
    body.link(prev,ring,False,False)
    prev=ring
neck=prev[:24]

for s,side in sides:
    edge=armholes[s][1][:-1]+armholes[s][-1][:0:-1]
    prev=[body.seam(body,i,atlas(16+j*24,522)) for j,i in enumerate(edge+[edge[0]])]
    # Deltoid, triceps, elbow, brachioradialis and wrist sections.
    arm_mass=[(94,67,108),(98,73,102),(100,77,95),(99,80,89),
              (94,80,84),(85,72,78),(78,66,74),(76,68,76),
              (75,69,76),(73,68,73),(65,60,65),(56,53,55),
              (52,49,51),(51,48,48),(55,53,50),(59,55,53),
              (60,54,54),(55,50,48),(47,43,42),(40,35,34),
              (34,28,27),(31,24,23)]
    section=0
    for x,rz,up,down in [(163,80,62,101),(185,83,64,89),(208,86,65,79),(230,83,66,73),
                          (252,77,62,70),(274,69,55,66),(293,63,52,65),(310,61,55,65),
                          (338,61,57,65),(364,59,57,61),(395,53,51,54),(420,48,44,47),
                          (445,44,42,44),(464,44,43,41),(483,47,45,43),(500,51,47,45),
                          (523,52,46,46),(550,48,44,43),(585,41,38,38),(615,36,32,31),
                          (655,33,27,26),(684,31,24,23)]:
        ring=[]
        for j in range(21):
            a=tau*j/20
            front,high=sin(a),-cos(a)
            biceps=exp(-((x-351)/53)**2)*max(0,front)*16
            triceps=exp(-((x-333)/65)**2)*max(0,-front)*11
            swell=sin(3*a+x*.014)*4*ramp(680,580,x)*ramp(190,273,x)
            swell+=(6+4*cos(3*a+.26))*exp(-((x-231)/45)**2)
            swell-=7*exp(-((x-279-18*high)/19)**2)*(.6+.4*abs(front))
            swell+=9*exp(-((x-515-12*front)/39)**2)*(.82+.32*sin(2*a))
            elbow=x+17*high*ramp(415,465,x)*ramp(520,465,x)
            if x<285:
                # A broad clavicular insertion above, a mobile fold below.
                arm=ease(117,268,x+7*high+13*front)
                # Carry the scapula around the ribs. The first rings
                # inherit the panel weights before rotating with the arm.
                base=body.weights[edge[j%20]].get('Spine2',0)
                trunk=base*(1-ease(129,249,x))
                w={'Spine2':trunk,side+'Shoulder':(1-trunk)*(1-arm),side+'Arm':(1-trunk)*arm}
            else:
                w=blend(side+'Arm',side+'ForeArm',ramp(427,503,elbow))
            y=1429-14*sin((x-180)*pi/560)
            p=Vector((s*(x+35*max(0,-high)**2*ramp(236,163,x)),y+high*((up if high>0 else down)+swell),
                      -29-12*sin((x-180)*pi/505)+front*(rz+swell+biceps+triceps)))
            depth,top,bottom=arm_mass[section]
            cap=exp(-((x-250)/61)**2)
            p.z+=9*cap
            rear=max(0,-front)*ease(.3,-.65,high)*exp(-((x-201)/66)**2)
            p.x+=s*19*rear
            p.z-=13*rear
            heavy=[]
            for n,points in enumerate(body.shapes.values()):
                relief=swell*.88-3*n*ease(655,510,x)
                q=Vector((s*(x+24*rear+53*max(0,-high)**2*ramp(260,163,x)),
                          y+high*((top if high>0 else bottom)+relief),
                          -29-12*sin((x-180)*pi/505)+12*cap-17*rear+front*(depth+relief+biceps+triceps)))
                if x<208:
                    q=points[prev[j]].lerp(q,.38 if x==163 else .64)
                heavy.append(q)
            if x<208:
                p=body.points[prev[j]].lerp(p,.38 if x==163 else .64)
            ring.append(body.add(p,w,atlas(16+j*24,531+(x-163)*.46),heavy))
        body.link(prev,ring,s>0,False)
        prev=ring
        section+=1

    # One uninterrupted boot, sole to sock. Toe weights roll off at the ball.
    prev=[]
    for heel,toe,width,h0,h1,v in [
        (-64,204,49,0,0,1008),(-67,208,52,5,5,999),(-68,208,52,13,12,988),(-67,204,51,17,16,979),
        (-66,198,51,46,34,950),(-63,182,50,62,47,920),(-57,146,47,79,59,899),
        (-51,100,44,94,83,873),(-46,67,42,109,109,850),(-43,51,41,134,134,818),
        (-43,49,42,165,165,777),(-43,51,44,207,207,727),(-46,57,49,253,253,665),
        (-48,58,50,266,266,647),(-49,59,51,270,270,640),(-45,56,47,272,272,632),
        (-46,57,49,279,279,620),(-48,60,50,302,302,584),(-46,58,48,307,307,575)]:
        ring=[]
        for j in range(-12,13):
            a=tau*j/24
            t=(1+cos(a))*.5
            z=mix(heel,toe,t)
            waist_in=1-.16*exp(-((z-35)/49)**2)*ramp(140,46,h0)
            x=width*abs(sin(a))**.81*(1 if j>=0 else -1)*(1-.11*(1-t))*waist_in
            x-=6*ramp(135,205,z)
            tongue=7*exp(-(j/1.65)**2)*ramp(945,877,v)*ramp(634,660,v)
            y=mix(h0,h1,t)+ramp(157,205,z)**2*10+tongue
            w=blend(side+'Foot',side+'ToeBase',ramp(88,167,z)) if y<95 else blend(side+'Foot',side+'Leg',ramp(94,187,y))
            shin=ramp(124,307,y)
            p=(s*(149+x+.137*z-8*shin),y,-39+z+14*shin)
            cuff=ease(270,307,y)
            ring.append(body.add(p,w,atlas(646+j*9,v),
                                 [(p[0]+s*(8-n)*sin(a)*cuff,y,p[2]+(10-n)*cos(a)*cuff) for n in range(2)]))
        if not prev:
            body.faces.append(ring[:-1][::-s])
        body.link(prev,ring,s<0,False)
        prev=ring
    prev=[body.seam(body,i,atlas(120,870)) for i in prev]
    leg_mass={309:(55,62),325:(60,68),357:(68,75),390:(70,74),413:(65,67),446:(58,61),
              478:(57,62),503:(62,67),526:(68,74),551:(76,82),573:(83,91)}
    for y,rx,rz in [(309,47,53),(325,51,58),(357,57,63),(390,59,63),(413,55,58),
                    (446,49,52),(478,48,53),(503,53,57),(526,56,62),(551,64,68),(573,69,76)]:
        ring=[]
        for j in range(-12,13):
            a=tau*j/24
            shin=max(0,cos(a))**3*9*ramp(455,398,y)
            for sign in (-1,1):
                muscle=exp(-((y-388-sign*13)/48)**2-((sin(a)-.46*sign)/.37)**2)
                shin-=10*muscle*max(0,-cos(a))
            w=blend(side+'Leg',side+'UpLeg',ramp(452,554,y))
            cx,cz=128-(y-503)*.063,-4+(y-503)*.09
            width,depth=leg_mass[y]
            heavy=[(s*(cx+(width-2*n)*sin(a)),y,cz+(depth-2*n)*cos(a)+shin) for n in range(2)]
            ring.append(body.add((s*(cx+rx*sin(a)),y,cz+rz*cos(a)+shin),w,atlas(130+j*8,820+(y-309)*.65),heavy))
        body.link(prev,ring,s<0,False)
        prev=ring

    # A returned hem joins the thigh. Split the outseam up to the vent,
    # then close the inner arc at the saddle and fan out to the waistband.
    prev=[body.seam(body,prev[(j+12)%24],atlas(536+(j-6)*19.5,435)) for j in range(6,31)]
    vent=[]
    for y,rx,rz,v in [(564,104,111,431),(571,109,117,425),(582,109,117,412),(617,107,117,373),
                      (654,106,119,330),(708,105,121,268),(762,104,123,207),(803,105,124,159)]:
        ring=[]
        for j in range(6,31):
            a=j*tau/24+ramp(654,564,y)*.105*((j==6)-(j==30))
            fold=7*sin(7*a+.013*y)+5*cos(10*a-.009*y)+3*sin(4*a+y*.029)
            x=118-(y-564)*.079+(rx+fold)*sin(a)
            if y==803 and 12<=j<=24:
                x=33*max(15-j,j-21,0)
            h=y+ramp(754,564,y)*(5*sin(3*a)+5*sin(a))
            z=4+(rz+fold)*cos(a)
            if y==803:
                w=blend('Hips',side+'UpLeg',ramp(0,92,x))
            else:
                # The vent follows the knee slightly. Never pin the hem
                # to the pelvis or it will stretch across a bent thigh.
                w=blend(side+'UpLeg',side+'Leg',.11*ramp(630,564,y)*(.65+.35*sin(a)))
            heavy=[(s*(x+(13-3*n)*sin(a)*ease(0,100,x)),h,z+(15-3*n)*cos(a)) for n in range(2)]
            ring.append(body.add((s*x,h,z),w,atlas(536+(j-6)*19.5,v),heavy))
        body.link(prev,ring,s<0,False)
        prev=ring
        if y<=654:
            # Fold a darker facing inside the vent; the open edges move
            # with the thigh without revealing the far side of the ring.
            inset=[]
            for j in (0,-1):
                q=body.points[ring[j]].copy()
                q.x-=s*(12 if y<654 else 2)
                inset.append(body.add(q,body.weights[ring[j]],atlas(584,401),
                                      [points[ring[j]]+q-body.points[ring[j]] for points in body.shapes.values()]))
            if vent:
                body.faces.append([vent[0],vent[1],inset[1],inset[0]][::-s])
                body.faces.append([vent[0],vent[1],inset[1],inset[0]][::s])
                for j in range(2):
                    edge=[vent[2+j],vent[j],inset[j],ring[-j]]
                    body.faces.append(edge[::s if j==0 else -s])
            vent=inset+[ring[0],ring[-1]]
    prev=prev[15:]+prev[1:10]
    # Remap the wrap at the stripe so that no triangle crosses its UV cut.
    hips={839:((216,157),(211,151)),882:((211,153),(202,145)),
          917:((199,146),(187,135)),932:((190,142),(176,128))}
    for y,rx,rz,v in [(839,201,138,121),(882,194,133,78),(917,173,118,39),(932,157,110,21)]:
        ring=[]
        for j in range(19):
            a=pi*j/18
            fold=(4*sin(11*a+y*.012)+3*cos(7*a-y*.023))*ramp(942,880,y)
            w=blend('Hips',side+'UpLeg',ramp(945,785,y)*ramp(0,105,rx*sin(a)))
            heavy=[(s*(r+fold)*sin(a),y,4+(d+fold)*cos(a)) for r,d in hips[y]]
            ring.append(body.add((s*(rx+fold)*sin(a),y,4+(rz+fold)*cos(a)),w,atlas(536+((j-9)%24)*19.5,v),heavy))
        for j in range(18):
            def at(row,k):
                i=row[k]
                return body.seam(body,i,atlas(1004,body.uv[i][1]*1024)) if j==8 and k==9 else body.seam(body,i,atlas(536,body.uv[i][1]*1024)) if j==9 and k==9 else i
            body.faces.append([at(prev,j),at(prev,j+1),at(ring,j+1),at(ring,j)][::s])
        prev=ring
    # Elastic belt, gathered at the bottom, flush with the skin at the top.
    def belt(j,v):
        return atlas(770+s*j*13,v)
    prev=[body.seam(body,k,belt(j,544)) for j,k in enumerate(prev)]
    for y,rx,rz,v in [(937,158,111,540),(945,157,110,535),(959,154,107,526),
                      (996,149,104,500),(1038,149,104,468),(1048,149,104,462)]:
        ring=[]
        for j in range(19):
            a=pi*j/18
            heavy=[]
            for n,(r,d) in enumerate(hips[932]):
                t=ramp(932,1048,y)
                width=mix(r,184-15*n,t)-3*sin(t*pi)
                depth=mix(d,146-18*n,t)-4*sin(t*pi)
                heavy.append((s*width*sin(a),y,mix(4,13-6*n,t)+depth*cos(a)))
            ring.append(body.add((s*rx*sin(a),y,mix(4,-7,(y-932)/118)+rz*cos(a)),torso(y),belt(j,v),heavy))
        body.link(prev,ring,s<0,False)
        prev=ring
    rim=[waist[1][16+s*i] for i in range(16)]+[waist[-1][16+s*i] for i in range(16,-1,-1)]
    upper=[body.seam(body,k,belt(j*18/32,459)) for j,k in enumerate(rim)]
    i=j=0
    while i<18 or j<32:
        a,b=prev[i],upper[j]
        if (i+1)*32 <= (j+1)*18:
            i+=1
            tri=[a,prev[i],b]
        else:
            j+=1
            tri=[a,upper[j],b]
        body.faces.append(tri[::s])

    # In hand-local space, knuckles at +225 mm. The preparer attaches
    # each rigid glove directly to its joint, keeping the complete finger rig.
    glove=Part('Gear_'+side)
    def leather(rows,count,thumb=False):
        prev=[]
        for y,rx,rz,dx,dz,v in rows:
            ring=[]
            for j in range(count+1):
                a=tau*(j/count-.5)
                def cushion(t):
                    return math.copysign(abs(t)**.77,t)
                x=dx+rx*cushion(sin(a))
                z=dz+rz*cushion(cos(a))
                if not thumb and y>35:
                    z-=9*max(0,-cos(a))*exp(-((y-124)/29)**2)
                ring.append(glove.add((s*x,y,z),side+'Hand',atlas(796+208*j/count,v)))
            if not prev:
                glove.faces.append(ring[:-1][::-s])
            glove.link(prev,ring,s<0,False)
            prev=ring
        glove.faces.append(prev[:-1][::s])
    leather([(-117,44,43,0,0,1008),(-113,47,45,0,0,1002),(-91,49,47,0,0,975),
             (-89,58,56,0,0,968),(-83,61,57,0,0,958),(-24,66,61,0,0,872),
             (-18,66,61,0,0,864),(-14,62,57,0,0,858),(4,63,54,0,-1,840),
             (34,69,57,-3,-5,800),(57,76,63,-5,-9,773),(75,81,69,-6,-7,752),
             (89,85,72,-6,0,737),(98,86,75,-6,3,726),(117,88,83,-6,5,706),
             (152,87,83,-5,7,665),(182,82,74,-4,8,632),(201,72,61,-4,6,611),
             (216,52,43,-3,6,590),(223,30,25,-2,6,577),(225,10,9,0,6,573)],24)
    leather([(15,13,16,44,17,820),(33,29,25,57,20,803),(60,35,32,69,23,778),
             (86,36,35,76,30,749),(110,32,33,74,40,720),(127,27,26,66,51,698),
             (140,19,17,54,60,679),(145,9,8,48,66,670)],14,True)

def braid(mesh, k):
    # A shallow ribbon with alternating plaits. Follow a meridian from
    # the recessed hairline, over the crown, down to the nape.
    prev=[]
    side=abs(k)/4
    for j in range(45):
        t=j/44
        a=mix(.48+.09*side,pi+.36-.20*side,t)
        u=k*.248*(.81+.19*sin(pi*t)-.22*t)+.009*sin(j*2.7)
        h=1652+102*cos(u)*sin(a)
        theta=math.atan2(sin(u),cos(u)*cos(a))
        p=dome(theta,h)
        normal=Vector((p.x*1.6,h-1652,p.z+9)).normalized()
        across=Vector((cos(u),-sin(u)*sin(a),-sin(u)*cos(a))).normalized()
        taper=min(1,.17+j*.31,(44-j)*.23)
        ring=[]
        for i in range(-2,3):
            v=i/2
            r=(6.25+.76*cos(j*2.8+v*2))*taper
            q=p+across*(v*r)+normal*(r*(.72-1.0*v*v)-.18)
            ring.append(mesh.add(q,'Head',(.5+v*.45,4)))
        mesh.link(prev,ring,False,False)
        prev=ring


# Landmark heights in the six 232 x 336 concept crops, followed by
# cheek, jaw, nose width, projection, lip, chin and ear parameters.
faces = [(116,130,183,213,274,1.00,.96,24,11,1.37,1,33),
         (116,116,161,188,259,1.04,1.13,23,11,1.12,5,36),
         (116,98,137,162,247,1.08,1.19,22,17,.83,7,35),
         (116,127,178,205,269,.98,1.02,25,10,1.27,2,34),
         (116,129,186,212,274,1.06,1.03,20,13,.83,-2,32),
         (116,124,180,206,278,.99,1.11,19,16,1.05,4,36)]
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
    # Parietal breadth just above the ears, vertex over the ear canal.
    up = max(0,(h-1652)/102)
    arc = sqrt(max(.0002,1-up*up))
    f = ease(1632,1678,h)
    rx = mix(rx,82*arc,f)
    center = -9+2*up
    back = mix(back,center-106*arc,ease(1610,1652,h))
    front = mix(front,center+103*arc,f)
    return Vector((rx*sin(a)*(1-.055*cos(a)*ramp(1600,1660,h)),h,mix(back,front,(1+cos(a))*.5)))


angles = [math.copysign(pi*(abs(j)/16)**1.39,j) for j in range(-16,16)]
for n, (cx,eye,nose,mouth,chin,cheek,jaw,bridge,tip,lip,chin_z,ear) in enumerate(faces):
    face = Part('Body_Head'+str(n))

    def tile(u,v):
        return ((n%3+u/232)/3,(n//3+v/336)/2)

    # Common weighted neck seam. The upper throat moves with the mandible.
    prev = []
    for i in neck[12:]+neck[:12]:
        k = face.seam(body,i)
        face.points[k].y += 13
        prev.append(k)
    ring = []
    for a in angles:
        c = cos(a)
        ridge=2*exp(-((c+.21)/.25)**2)
        ridge+=4*exp(-((abs(sin(a))-.43)/.23)**2)*max(0,-c)
        ring.append(face.add(((57+ridge)*sin(a),1549-13*c-10*max(0,c),-12+(56+ridge)*c),
                             cervical(1536-13*c-10*max(0,c),c),tile(cx,chin)))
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
            z += (6+chin_z*.44)*bulge(31,1664,24,9)-9*bulge(34,1646,19,10)+6*bulge(49,1626,18,13)
            if y in nose_profile:
                height, spread, wing = nose_profile[y]
                z += (tip+3)*height*exp(-(x/(bridge*spread*1.11))**2)*c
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
            # Keep successive mandibular loops outside the neck on both
            # wide and narrow faces. Curve the occiput into the nuchal line.
            h-=(8 if n in (2,5) else 0)*low
            turn=ease(.66,-.05,cos(a))
            height=1558-13*cos(a)+.78*(y-1530)
            h=mix(h,height,turn*(1-ease(1545,1632,y)))
            r=ease(1530,1627,y)
            width0=59+18*r+3*sin(pi*r)
            x=mix(x,width0*sin(a),turn*(1-ease(1570,1636,y)))
            depth=59+46*ease(1561,1652,h)
            depth+=3*exp(-((abs(sin(a))-.44)/.21)**2)*(1-r)
            z=mix(z,-10+depth*cos(a),turn*(1-ease(1645,1687,y)))
            if n==0 and y>=1627:
                # The dense curl grid starts lower over the occiput.
                drop=52*ease(.62,-.89,cos(a))
                h-=drop*((y-1627)/60)**1.4
                x,_,z=dome(a,h).lerp(Vector((x,h,z)),1-ease(1627,1687,y))
            # Keep the projection inside the face, including under the jaw.
            u = cx + x * 1.20 / width * (1-.12*(1-c))
            if y>=1645:
                v = eye-(y-1645)*1.26
            elif y>=1604:
                v = mix(nose,eye,(y-1604)/41)
            elif y>=1581:
                v = mix(mouth,nose,(y-1581)/23)
            else:
                v = mix(chin,mouth,(y-1530)/51)
            w=cervical(h-13,cos(a))
            fixed=ease(.0,.68,cos(a))
            w['Neck']*=1-fixed
            w['Head']=1-w['Neck']
            ring.append(face.add((x,h,z),w,tile(u,v)))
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
                if n==1 and s>0:
                    depth_offset = 6*exp(-((v-9)/13)**2)+3*sin(j*2.7)*inner
                    u *= 1.17
                x = 75*cheek + .29*u + .16*h + depth + (depth_offset if n==1 and s>0 else 0)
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


    style=['Curls','Fade','Shaved','Rows','Buzz','Crop'][n]
    prev=[]
    rng=Random(81+n)
    # Dense scalloped surface for the curls, with the same boundary
    # ring as the forehead. Smaller styles need only twelve rows.
    steps=29 if n==0 else 12
    for i in range(steps+1):
        t=i/steps
        ring=[]
        grid=angles if not i or n!=0 else [j*tau/96 for j in range(-48,48)]
        for a in grid:
            start=1687-(52*ease(.62,-.89,cos(a)) if n==0 else 0)
            p=dome(a,mix(start,1754,sin(t*pi/2)))
            normal=Vector((p.x*1.55,p.y-1652,p.z+9)).normalized()
            pad=[18,5,0,0,1.2,7][n]*ease(0,.39,t)
            if n==0:
                curl=sin(21*a+sin(7*a+t*19))*cos(31*t+sin(17*a))
                pad+=(6*curl+rng.uniform(-3,4))*ease(0,.12,t)*ease(1,.77,t)
                p.x*=1+.04*sin(pi*t)
            if n in (1,5):
                pad+=sin(pi*t)*(.44*sin(9*a+t*8)+rng.uniform(-.74,.74))
            ring.append(face.add(p+normal*pad,'Head',(.5,3)))
        if i==1 and n==0:
            k=j=0
            while k<32 or j<96:
                tri=[prev[k%32],ring[j%96]]
                if (angles[k+1] if k<31 else pi if k==31 else 2*pi)<=(j+1)*tau/96-pi:
                    k+=1
                    face.faces.append([tri[0],prev[k%32],tri[1]])
                else:
                    j+=1
                    face.faces.append([tri[0],ring[j%96],tri[1]])
        else:
            face.link(prev,ring)
        prev=ring
    face.faces.append(prev)
    if style=='Curls':
        # Character height is normalised from the bounds of all six heads.
        # Keep the original highest curl (mm, before the 13 mm head offset).
        lift=1767.9175+13-max(p.y for p in face.points)
        for p in face.points:
            p.y+=lift*ease(1700,1758,p.y)
    if style=='Rows':
        for k in range(-4,5):
            braid(face,k)

# Relax the transition from the flat clavicle panel to the radial arm
# sections across UV cuts. Leave the neck seam and lower pec fold fixed.
def smooth_shoulders():
    weld={}
    keys=[weld.setdefault(tuple(round(c,3) for c in p),i) for i,p in enumerate(body.points)]
    adjacent=[set() for _ in keys]
    for face in body.faces:
        for i,j in zip(face,face[1:]+face[:1]):
            adjacent[keys[i]].add(keys[j])
            adjacent[keys[j]].add(keys[i])
    for points in [body.points,*body.shapes.values()]:
        blend_region=[]
        for i,(x,y,z) in enumerate(points):
            outer=ease(74,146,abs(x))*ease(315,227,abs(x))
            join=outer*ease(1230,1310,y)*ease(1519,1490,y)
            if points is not body.points:
                join=max(join,ease(1425,1485,y)*ease(1528,1503,y)*ease(133,75,abs(x)))
            if join and i not in neck and keys[i] not in neck:
                blend_region.append((i,adjacent[keys[i]],join*.61))
        for _ in range(6):
            old=points.copy()
            for i,neighbors,k in blend_region:
                center=sum((old[j] for j in neighbors),Vector())/len(neighbors)
                points[i]=old[i].lerp(center,k)


smooth_shoulders()
bpy.ops.object.select_all(action='DESELECT')
rig.select_set(True)
for part in parts:
    if part.name.startswith('Body_Head'):
        for p in part.points:
            p.y -= 13
    part.export()
bpy.context.view_layer.objects.active = rig
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_animations=False,
                          export_skins=True, export_materials='NONE', export_normals=True, export_yup=True)
print('exported', out)
