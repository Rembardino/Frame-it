"""Paesaggio del ciclismo. Dalla radice del progetto: blender -b -t 2 -P scripts/blender/july.py"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from kit import Prop, bake, export

stone, trim, tile, slate, dark = 0xe9bd87, 0xffe6af, 0xbd5133, 0x404963, 0x322933
white, blue, red = 0xfff8e6, 0x16568a, 0xd83928
models = []


def tower(p, x, z, w, h, round=False, roof=tile):
    if round:
        p.cyl((x, -5, z), (x, h, z), w * .57, stone, n=12, r2=w * .51)
        p.cyl((x, h - 2, z), (x, h, z), w * .53, trim, n=12, r2=w * .6)
        for k in range(12):
            a = k * math.pi / 6
            p.box((x + w * .52 * math.cos(a), h + .8, z + w * .52 * math.sin(a)), (1.7, 1.7, 1.7), stone)
    else:
        p.box((x, h/2 - 3, z), (w, h + 6, w), stone)
        p.box((x, h - 1, z), (w + .8, 1, w + .8), trim)
        p.cyl((x, h, z), (x, h + w * (.88 if roof == slate else .58), z), w * .81, roof, n=4, r2=.04, smooth=False)
    for k in range(4):
        for i in [-.17, .17]:
            a, b = i * w, w * .511
            if round:
                b = w * .49
            for y in [h - 4, h - 10]:
                u, v = [(a, b), (-a, -b), (b, a), (-b, -a)][k]
                p.box((x + u, y, z + v), (.95, 2.4, .95), dark)


def fort(coastal):
    p = Prop('fort' if coastal else 'castle')
    for s in [-1, 1]:
        p.box((0, 3, 20*s), (62, 18, 4), stone)
        p.box((30*s, 3, 0), (4, 18, 40), stone)
        for k in range(-6, 7):
            p.box((k*4, 12.8, 20*s), (2, 1.7, 3.8), trim)
            if abs(k) <= 4:
                p.box((30*s, 12.8, k*4), (3.8, 1.7, 2), trim)
        for t in [-1, 1]:
            tower(p, 30*s, 20*t, 11, 20 + s*2 + t, coastal)
    tower(p, 6, -4, 18, 33, coastal)
    tower(p, -13, 6, 10, 25, coastal)
    p.box((-32, 3.6, 0), (1, 8, 6), dark)
    models.append(p.build())


fort(False)
fort(True)
p = Prop('chapel')
p.box((0, 4, 0), (10, 11, 17), 0xffe3b2)
p.prism([(-6, 9), (6, 9), (0, 14)], -9.5, 9.5, slate)
tower(p, -4, -5, 5, 20, roof=slate)
p.box((0, 2, 8.6), (3, 5, .5), dark)
for s in [-1, 1]:
    for k in [-5, 0, 5]:
        p.box((s*5, 6, k), (.3, 3, 1.4), dark)
p.box((-4, 25, -5), (.18, 3, .18), dark)
p.box((-4, 26, -5), (1.7, .2, .2), dark)
models.append(p.build())

# La chiave degli archi è sotto l'impalcato. Asse locale x lungo la strada.
p = Prop('span')
for s in [-1, 1]:
    p.box((0, .39, 5.12*s), (10, .82, .64), 0xc3a485)
    p.box((0, .86, 5.12*s), (10, .2, .79), trim)
    for k in range(5):
        p.box((2*k-4, .4, 5.12*s), (.25, 1.05, .83), 0x998370)
for i in range(12):
    def arch(j):
        a = j * math.pi/12
        return 4.3*math.cos(a), -4 + 3.25*math.sin(a)
    x, y = arch(i)
    u, v = arch(i+1)
    p.prism([(x, y), (x, 0), (u, 0), (u, v)], -5.33, 5.33, 0xb9a087 if i % 2 else 0xd3b69a)
for s in [-1, 1]:
    p.box((s*4.65, -2.5, 0), (.7, 5, 10.66), 0xa69282)
    p.box((s*4.65, -4, 0), (1, 1.2, 11.1), trim)
models.append(p.build())

p = Prop('skiff')
p.cyl((0, -.2, 0), (0, .65, 0), .88, white, n=6, r2=1.2)
p.prism([(-3, .65), (3, .65), (2, 0), (-2, 0)], -1, 1, blue)
p.box((0, 3.2, 0), (.09, 6, .09), dark)
for sign, color in [(1, white), (-1, 0xf0a42a)]:
    p.prism([(0, 1), (2.4*sign, 1), (0, 6 if sign > 0 else 4)], -.04, .04, color)
models.append(p.build())

for name, length, color in [('camper', 6, 0xe59836), ('bus', 12, blue), ('tv', 8, red)]:
    p = Prop(name)
    p.box((0, 1.8, 0), (length, 2.6, 2.6), white)
    p.box((0, 1.3, 0), (length+.02, .38, 2.69), color)
    p.box((0, 2.36, 0), (length+.08, .95, 2.65), 0x243650)
    p.box((0, 3.12, 0), (length, .22, 2.7), color)
    for s in [-1, 1]:
        for t in [-.31, .31]:
            x = length*t
            p.cyl((x, .55, 1*s), (x, .55, 1.4*s), .54, dark, n=8)
            p.box((x, 2.3, 1.33*s), (.2, 1.2, .09), white)
    if name == 'tv':
        p.cyl((0, 3, 0), (0, 4.6, 0), .12, dark)
        p.cyl((0, 4.3, 0), (0, 5.1, .7), .24, white, r2=1.35, n=10)
    models.append(p.build())

p = Prop('tent')
p.prism([(-2, 0), (2, 0), (0, 2.6)], -1.7, 1.7, 0xf19131)
p.prism([(-1, 0), (1, 0), (0, 1.9)], 1.7, 1.75, dark)
models.append(p.build())
p = Prop('flag')
p.cyl((0, 0, 0), (0, 5, 0), .055, dark, n=4)
for i, color in enumerate([red, white, blue]):
    p.box((.42 + i*.8, 4.25, 0), (.81, 1.45, .05), color)
models.append(p.build())
# Zona tecnica. Colori delle squadre sostituibili sullo stesso modello.
p = Prop('marquee')
for x in [-3.35, 3.35]:
    for z in [-2.4, 2.4]:
        p.box((x, 1.4, z), (.10, 2.8, .10), white)
p.prism([(-3.65, 2.84), (3.65, 2.84), (0, 4.12)], -2.7, 2.7, white)
p.box((0, 2.66, 0), (7.28, .4, 5.4), white, 'roof')
p.box((0, 1.32, 2.42), (6.7, 2.64, .08), white, 'roof')
p.box((0, .49, -.8), (4.8, .98, 1.06), white)
p.box((0, 1, -.8), (4.94, .08, 1.15), white, 'roof')
models.append(p.build())

p = Prop('teamcar')
p.box((0, .63, 0), (4.65, .71, 1.9), white, 'roof')
p.prism([(-2.16, .91), (1.51, .91), (.64, 1.58), (-1.88, 1.58)], -.87, .87, 0x243650)
p.box((-.61, 1.57, 0), (2.65, .1, 1.79), white)
for s in [-1, 1]:
    p.box((0, .78, .956*s), (4.63, .14, .02), white)
    p.box((-.45, 1.23, .876*s), (.1, .61, .04), dark)
    p.box((2.32, .8, s*.6), (.04, .2, .54), white)
    p.box((-2.32, .75, .65*s), (.05, .34, .44), red)
    p.box((.82*s-.66, 1.71, 0), (.1, .16, 1.92), dark)
    for x in [-1.46, 1.46]:
        p.cyl((x, .38, .79*s), (x, .38, 1.01*s), .38, dark, n=8)
        p.cyl((x, .38, 1.01*s), (x, .38, 1.04*s), .22, 0xadbac8, n=6)
models.append(p.build())

p = Prop('generator')
p.box((0, .62, 0), (2.38, 1.24, 1.35), 0xf6a42a)
p.box((0, .18, 0), (2.45, .26, 1.41), dark)
for k in range(6):
    p.box((.18+k*.15, .81, -.68), (.085, .54, .04), dark)
for i in [-1, 1]:
    p.tube([(0, .23, .4*i), (-1.8, .06, i), (-3.4, .06, i*.7),
            (-5, .06, i*1.35), (-6.7, .06, i*1.76), (-9, .06, i*.96)], .048, dark, n=4)
models.append(p.build())

p = Prop('podium')
for k, height in [(-1, .72), (0, 1.05), (1, .48)]:
    p.box((2*k, height/2, 0), (2, height, 2), white)
    p.box((2*k, height, 0), (2, .16, 2), red)
p.box((0, 2.35, -1.1), (9, 4.7, .2), blue)
p.box((0, .07, 0), (9.5, .14, 4), blue)
for s in [-1, 1]:
    p.box((4.32*s, 2.45, 0), (.28, 4.9, .3), red)
p.box((0, 4.72, 0), (9, .32, .34), red)
models.append(p.build())
p = Prop('arch')
p.tube([(-5.65, 0, 0), (-5.65, 5, 0), (-4, 6.7, 0), (4, 6.7, 0), (5.65, 5, 0), (5.65, 0, 0)], .71, red, n=10)
for x in [-5.65, 5.65]:
    p.cyl((x, 1, 0), (x, 1.6, 0), .73, white, n=10)
models.append(p.build())
p = Prop('hamlet')
p.box((0, 1, 0), (9, 10, 7), 0xfde0b5, 'wall')
p.prism([(-5, 6), (5, 6), (0, 9)], -4, 4, tile, 'roof')
models.append(p.build())
p = Prop('boulder')
p.blob((0, 0, 0), (1, 1, 1), 0xb3a99c, sub=1, noise=.27, seed=136)
models.append(p.build())
p = Prop('bale')
p.cyl((0, .83, -.75), (0, .83, .75), .87, 0xe4ae4f, n=8)
models.append(p.build())
bake(models, samples=16)
export(models, os.path.abspath('src/assets/props/july.glb'))
