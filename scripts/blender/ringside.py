"""Boxe. Quote in metri dal piano della tela, pavimento a -1."""
from math import cos, sin, tau
from kit import Prop


def corner():
    # +z verso il centro del ring. Il rivestimento stampato si colora nel gioco.
    p = Prop('corner', ao=.42, ground=False, ao_distance=.22)
    p.box((0, .89, 0), (.42, 1.18, .19), 0xffffff, 'cover', bevel=.075, seg=5)
    for side in (-1, 1):
        p.cyl((side*.17, .375, .084), (side*.17, 1.405, .084), .005, 0xe9bd81, n=6)
    p.cyl((0, 0, -.54), (0, 1.51, -.54), .066, 0x8792a3)
    p.cyl((0, .005, -.54), (0, .035, -.54), .118, 0x525870)
    p.sphere((0, 1.514, -.54), (.069, .026, .069), 0xc2bdb2, u=12, v=4)
    for y in (.45, .75, 1.05, 1.35):
        p.cyl((0, y, -.53), (0, y, -.09), .022, 0xc1b7a7, n=8)
        p.cyl((0, y, -.41), (0, y, -.14), .055, 0x202234, n=10)
        for z in (-.41, -.18):
            p.cyl((0, y, z), (0, y, z+.026), .059, 0xb9a57c, n=10)
        p.cyl((0, y-.048, -.54), (0, y+.048, -.54), .077, 0x171929)
        p.box((0, y, -.102), (.345, .077, .035), 0x221f28, bevel=.012, seg=1)
    return p.build()


def platform():
    p = Prop('platform', ao=.5, ao_distance=.7)
    p.box((0, -.084, 0), (7.2, .15, 7.2), 0x202e49, bevel=.035)
    p.box((0, -.57, 0), (7.15, .84, 7.15), 0x0d1122)
    for s in (-1, 1):
        for k in range(3):
            y = -.25*(k+1)
            x, z = s*(3.74+.28*k), -s*2.39
            p.box((x, (y-1)/2, z), (.28, y+1, .95), 0x30364b)
            p.box((x, y, z), (.29, .017, .95), 0x828695)
        x, z = s*4.08, -s*3.23
        for dx in (-.12, .12):
            for dz in (-.12, .12):
                p.cyl((x+dx, -1, z+dz), (x+.8*dx, -.55, z+.8*dz), .017, 0xa39ea1, n=6)
        p.lathe([(0, .41), (.17, .41), (.19, .43), (.19, .49), (.17, .5), (0, .5)],
                0xc42542 if s < 0 else 0x2556b7, c=(x, -1, z))
        p.lathe([(.12, 0), (.16, .32), (.168, .33), (.15, .34), (.11, .04), (0, .04)],
                0x979eac, c=(x+s*.43, -1, z))
        # Giuria e telecronaca. Il bordo interno resta libero per il passaggio.
        p.box((s*4.76, -.62, 0), (.63, .76, 3.25), 0x23283d, cell=.52)
        p.box((s*4.76, -.23, 0), (.72, .045, 3.27), 0x555463)
        for i in (-1, 0, 1):
            p.box((s*5.45, -.59, i), (.47, .08, .46), 0x282e40)
            p.box((s*5.68, -.52, i), (.07, .96, .46), 0x313347)
            p.box((s*5.3, -.81, i), (.045, .38, .4), 0x363b4b)
            p.box((s*4.96, -.2, i+.1), (.22, .009, .31), 0xe8ddc1)
            p.box((s*4.96, -.192, i+.19), (.15, .008, .015), 0x17222d)
            p.cyl((s*4.83, -.2, i-.29), (s*5.02, .101, i-.24), .009, 0x232532, n=6)
            p.sphere((s*5.02, .101, i-.24), .037, 0x45495b, u=8, v=4)
            if s > 0:
                p.box((4.63, -.14, i), (.06, .13, .085), 0x1d1c24)
                p.box((4.63, .044, i), (.053, .31, .49), 0x101018, bevel=.012, seg=1)
                p.box((4.658, .044, i), (.005, .264, .45), 0x5683a6, 'glow')
        p.tube([(s*4.52, -.24, 1.57), (s*4.5, -.28, 1.72), (s*4.5, -.93, 1.8),
                (s*4.66, -.986, 1.93), (s*5.66, -.986, 2.4), (s*5.9, -.986, 3.7)], .014, 0x101019)
        for j in range(3):
            p.tube([(s*4.86+(.22+.035*j)*cos(k*tau/16), -.98, 1.97+(.22+.035*j)*sin(k*tau/16))
                    for k in range(16)], .012, 0x101019, n=5, closed=True)
    p.lathe([(0, 0), (.15, 0), (.15, .034), (.1, .04), (.14, .065), (.123, .135), (.09, .169),
             (.025, .188), (.018, .22), (0, .22)], 0xf2ba50, 'brass', n=20, c=(-4.69, -.21, 1.33))
    # Ottiche sul bordo del ring e sgabelli da fotografo.
    for x, side in ((-2.25, -1), (2.26, -1), (.92, 1), (-1.84, 1)):
        z = side*3.89
        p.cyl((x, -1, z), (x, -.55, z), .055, 0x303443, n=8)
        p.cyl((x, -.58, z), (x, -.49, z), .185, 0x313442)
        p.box((x, .24, side*3.565), (.218, .156, .117), 0x181821, bevel=.018, seg=1)
        p.box((x, .33, side*3.56), (.122, .06, .066), 0x20232b)
        for a,b,r,c in ((3.52,3.44,.073,0x15151b), (3.44,3.32,.068,0xcac1ae),
                        (3.32,3.25,.079,0x11151e), (3.25,3.245,.062,0x345384)):
            p.cyl((x, .245, side*a), (x, .245, side*b), r, c, n=12)
    obj = p.build()
    obj['floor'] = -1
    return obj


def build():
    return [platform(), corner()]
