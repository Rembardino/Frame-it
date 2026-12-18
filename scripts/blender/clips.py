"""
Sport gestures keyed by hand in Blender on the game's own athlete rig, for the moves no supplied clip covers.

  blender --background --factory-startup --python scripts/blender/clips.py -- <athlete.glb> <out.json> [previewDir]

Each clip is a list of key poses in plain joint angles (degrees). Blender interpolates them with Bezier curves,
finds the hip height that keeps the lowest foot on the floor (or follows the jump), and the script samples the
result in the game's clip format: per bone, the rotation relative to its parent in rest-pose axes, plus the hip
height. scripts/prepare-blender-clips.mjs appends the output to src/assets/characters/animations.*.
"""
import json
import math
import os
import sys
import bpy
from mathutils import Quaternion, Vector

args = sys.argv[sys.argv.index('--') + 1:]
source, out, preview_dir = args[0], args[1], (args + [None])[2]
RATE = 48  # samples per second of gesture
# Character axes: x = its left, y = up, z = forward. In Blender the imported rig looks towards -Y, z up.
AXIS = {'x': Vector((1, 0, 0)), 'y': Vector((0, 0, 1)), 'z': Vector((0, -1, 0))}
BONES = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand',
         'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase']


def turn(*steps):
    """Rotations applied one after the other, each around a character axis: ('x', 20), ('y', -10)..."""
    q = Quaternion()
    for axis, degrees in steps:
        q = Quaternion(AXIS[axis], math.radians(degrees)) @ q
    return q


def pose(lean=0, twist=0, side=0, head=0, look=0, hips=0, thigh=(0, 0), knee=(0, 0), foot=(0, 0), spread=(3, 3),
         arm_l=(0, 8), elbow_l=10, wrist_l=0, arm_r=(0, 8), elbow_r=10, wrist_r=0, roll_l=0, roll_r=0, pelvis=0):
    """
    One key pose. lean = trunk forwards, twist = trunk to its left, side = trunk tilted to its left, head = nod down, look = head to its left.
    thigh = knee raised forwards, knee = bend, foot = toes down (added to the angle that keeps the sole flat), spread = leg out to the side.
    arm = (raised forwards from hanging, away from the body), elbow = bend, wrist = bent palm-wards. Pairs are (left, right).
    roll = upper arm turned about its own length, so the elbow folds towards the middle of the body instead of straight ahead.
    pelvis = hips turned to their left about the vertical (the legs turn with them: the feet pivot on the floor).
    """
    p = {'Hips': turn(('x', hips), ('y', pelvis))}
    for bone in ('Spine', 'Spine1', 'Spine2'):
        p[bone] = turn(('x', lean / 3), ('y', twist / 3), ('z', -side / 3))
    for bone in ('Neck', 'Head'):
        p[bone] = turn(('x', head / 2), ('y', look / 2))
    for i, name in enumerate(('Left', 'Right')):
        s = 1 if i == 0 else -1
        p[name + 'UpLeg'] = turn(('z', s * spread[i]), ('x', -thigh[i] - hips))
        p[name + 'Leg'] = turn(('x', knee[i]))
        p[name + 'Foot'] = turn(('x', thigh[i] - knee[i] + foot[i]))
    for name, s, (flex, away), elbow, wrist, roll in (('Left', 1, arm_l, elbow_l, wrist_l, roll_l), ('Right', -1, arm_r, elbow_r, wrist_r, roll_r)):
        # The rig rests in a T: first the arm hangs down (palm towards the thigh), then it opens and swings forwards.
        p[name + 'Arm'] = turn(('x', roll), ('z', -90 * s), ('z', away * s), ('x', -flex))
        p[name + 'ForeArm'] = turn(('y', -elbow * s))
        p[name + 'Hand'] = turn(('z', -wrist * s))
    return p


def jump(height, land=0.09):
    """Hip path of a jump that fills the gesture (metres): the same arc the game gives the ball-handling hands."""
    def path(u):
        ease = max(0.0, min(1.0, (u - 0.6) / 0.4))
        return height * math.sin(math.pi * u) - land * ease * ease * (3 - 2 * ease)
    return path


def lift(*keys):
    """Hip path through (u, metres) points, eased like the game's own curve(): the dunk follows the jump the simulation gives the ball."""
    def path(u):
        for (u0, y0), (u1, y1) in zip(keys, keys[1:]):
            if u <= u1:
                t = max(0.0, min(1.0, (u - u0) / (u1 - u0)))
                return y0 + (y1 - y0) * t * t * (3 - 2 * t)
        return keys[-1][1]
    return path


def guard(**change):
    """Boxing guard, left foot forward, with the given angles changed: what stays out of a punch stays covered."""
    base = dict(lean=20, twist=-20, pelvis=-12, look=28, head=-12, thigh=(50, 16), knee=(72, 60), foot=(0, 14), spread=(11, 13),
                arm_l=(58, 14), elbow_l=122, wrist_l=8, roll_l=20, arm_r=(46, 12), elbow_r=134, wrist_r=10, roll_r=20)
    return pose(**{**base, **change})


# The punches of a combination. The trunk turns, so the arm opens by as much: the glove flies straight at the opponent.
JAB = dict(lean=25, twist=-36, pelvis=-14, look=44, head=-14, thigh=(60, 4), knee=(72, 44), foot=(0, 22), arm_l=(114, 44), elbow_l=5, wrist_l=0, roll_l=0, arm_r=(50, 10), elbow_r=138)
CROSS = dict(lean=27, twist=24, pelvis=16, side=4, look=-34, head=-14, thigh=(60, -6), knee=(72, 40), foot=(0, 38), arm_r=(116, 38), elbow_r=4, wrist_r=0, roll_r=0, arm_l=(54, 12), elbow_l=134)
LOAD = dict(lean=22, twist=-32, pelvis=-18, look=42, thigh=(54, 24), knee=(80, 74), arm_r=(38, 18), elbow_r=140)

# name -> group the game asks for, nominal seconds, contact (fraction), hip path (None = feet on the floor), key poses (u, pose).
# since = animation catalog that introduced the clip (older recordings never see it).
# hits = seconds and hand of each punch; replaces = from that catalog the supplied clips of the group are no longer drawn.
CLIPS = {
    # Bagher: low on the legs, arms joined into a platform, the legs (not the arms) send the ball up, then back to the ready position.
    'blender_volley_dig': dict(group='volleyDig', since=6, seconds=0.75, contact=0.32, hip=None, keys=[
        (0.00, pose(lean=26, head=-18, thigh=(56, 52), knee=(90, 84), spread=(13, 13), arm_l=(35, 0), elbow_l=25, arm_r=(35, 0), elbow_r=25)),
        (0.20, pose(lean=30, head=-18, thigh=(64, 60), knee=(104, 98), spread=(14, 14), arm_l=(46, -14), elbow_l=4, wrist_l=-25, arm_r=(46, -14), elbow_r=4, wrist_r=-25)),
        (0.32, pose(lean=24, head=-20, thigh=(54, 50), knee=(86, 80), spread=(14, 14), foot=(4, 4), arm_l=(58, -14), elbow_l=2, wrist_l=-28, arm_r=(58, -14), elbow_r=2, wrist_r=-28)),
        (0.50, pose(lean=14, head=-22, thigh=(34, 32), knee=(52, 48), spread=(12, 12), foot=(8, 8), arm_l=(76, -12), elbow_l=4, wrist_l=-20, arm_r=(76, -12), elbow_r=4, wrist_r=-20)),
        (0.75, pose(lean=8, head=-10, thigh=(22, 20), knee=(34, 30), spread=(10, 10), arm_l=(55, 2), elbow_l=20, arm_r=(55, 2), elbow_r=20)),
        (1.00, pose(lean=10, head=-4, thigh=(26, 24), knee=(44, 40), spread=(9, 9), arm_l=(25, 8), elbow_l=35, arm_r=(25, 8), elbow_r=35)),
    ]),
    # Alzata: under the ball with the hands above the forehead and the wrists back, legs and arms push up together, finish on the toes.
    'blender_volley_set': dict(group='volleySet', since=6, seconds=0.75, contact=0.32, hip=None, keys=[
        (0.00, pose(lean=-4, head=-22, thigh=(26, 22), knee=(46, 40), spread=(8, 8), arm_l=(72, 24), elbow_l=100, wrist_l=-30, roll_l=25, arm_r=(72, 24), elbow_r=100, wrist_r=-30, roll_r=25)),
        (0.20, pose(lean=-3, head=-26, thigh=(32, 28), knee=(56, 50), spread=(8, 8), arm_l=(70, 26), elbow_l=110, wrist_l=-45, roll_l=25, arm_r=(70, 26), elbow_r=110, wrist_r=-45, roll_r=25)),
        (0.32, pose(lean=-4, head=-28, thigh=(20, 18), knee=(36, 32), spread=(8, 8), foot=(8, 8), arm_l=(95, 20), elbow_l=80, wrist_l=-30, roll_l=20, arm_r=(95, 20), elbow_r=80, wrist_r=-30, roll_r=20)),
        (0.46, pose(lean=-6, head=-28, thigh=(4, 4), knee=(8, 8), spread=(7, 7), foot=(28, 28), arm_l=(152, 14), elbow_l=12, wrist_l=25, arm_r=(152, 14), elbow_r=12, wrist_r=25)),
        (0.70, pose(lean=-3, head=-18, thigh=(6, 6), knee=(10, 10), spread=(7, 7), foot=(12, 12), arm_l=(150, 16), elbow_l=10, wrist_l=35, arm_r=(150, 16), elbow_r=10, wrist_r=35)),
        (1.00, pose(lean=6, head=-4, thigh=(22, 20), knee=(38, 34), spread=(8, 8), arm_l=(40, 10), elbow_l=40, arm_r=(40, 10), elbow_r=40)),
    ]),
    # Muro: loaded crouch, both arms straight up, hands pressing over the net at the top, soft landing on both feet.
    'blender_volley_block': dict(group='volleyBlock', since=6, seconds=0.65, contact=0.32, hip=jump(0.98, 0.1), keys=[
        (0.00, pose(lean=14, head=-14, thigh=(40, 38), knee=(70, 66), spread=(8, 8), arm_l=(60, 12), elbow_l=85, arm_r=(60, 12), elbow_r=85)),
        (0.14, pose(lean=4, head=-16, thigh=(6, 6), knee=(12, 12), spread=(6, 6), foot=(38, 38), arm_l=(140, 10), elbow_l=30, arm_r=(140, 10), elbow_r=30)),
        (0.30, pose(lean=6, head=-8, thigh=(-4, -4), knee=(6, 6), spread=(5, 5), foot=(40, 40), arm_l=(168, 8), elbow_l=3, wrist_l=20, arm_r=(168, 8), elbow_r=3, wrist_r=20)),
        (0.50, pose(lean=10, head=-4, thigh=(6, 6), knee=(4, 4), spread=(5, 5), foot=(38, 38), arm_l=(160, 6), elbow_l=2, wrist_l=35, arm_r=(160, 6), elbow_r=2, wrist_r=35)),
        (0.72, pose(lean=4, head=-6, thigh=(8, 8), knee=(16, 16), spread=(6, 6), foot=(30, 30), arm_l=(150, 8), elbow_l=15, arm_r=(150, 8), elbow_r=15)),
        (0.90, pose(lean=10, head=0, thigh=(30, 28), knee=(54, 50), spread=(8, 8), arm_l=(80, 12), elbow_l=60, arm_r=(80, 12), elbow_r=60)),
        (1.00, pose(lean=12, head=0, thigh=(34, 32), knee=(58, 54), spread=(8, 8), arm_l=(50, 10), elbow_l=60, arm_r=(50, 10), elbow_r=60)),
    ]),
    # Battuta in salto (the game strikes with the rig's left hand): toss arm still up, hitting arm cocked behind the head, whip, landing inside the court.
    'blender_volley_serve': dict(group='volleyServe', since=6, seconds=0.75, contact=0.32, hip=jump(0.32, 0.05), keys=[
        (0.00, pose(lean=4, twist=18, head=-16, thigh=(20, 10), knee=(34, 26), arm_l=(140, 30), elbow_l=95, wrist_l=-20, arm_r=(140, 10), elbow_r=10)),
        (0.16, pose(lean=-10, twist=26, head=-18, thigh=(-4, 0), knee=(30, 20), foot=(30, 30), arm_l=(155, 34), elbow_l=105, wrist_l=-25, arm_r=(150, 8), elbow_r=8)),
        (0.32, pose(lean=4, twist=-6, head=-8, thigh=(6, 8), knee=(14, 12), foot=(30, 30), arm_l=(168, 8), elbow_l=4, wrist_l=0, arm_r=(70, 14), elbow_r=30)),
        (0.46, pose(lean=14, twist=-20, head=0, thigh=(14, 16), knee=(22, 22), foot=(18, 18), arm_l=(80, -4), elbow_l=15, wrist_l=30, arm_r=(20, 12), elbow_r=40)),
        (0.75, pose(lean=10, twist=-6, head=0, thigh=(26, 24), knee=(44, 40), arm_l=(30, 8), elbow_l=30, arm_r=(22, 10), elbow_r=30)),
        (1.00, pose(lean=8, head=0, thigh=(20, 18), knee=(32, 30), arm_l=(20, 10), elbow_l=30, arm_r=(20, 10), elbow_r=30)),
    ]),
    # Schiacciata a canestro a due mani: last step, knee drive, arch with the ball behind the head, slam at 55% (when the game lets the ball go), hang, landing.
    'blender_basket_dunk': dict(group='basketDunk', since=6, seconds=0.9, contact=0.55, hip=lift((0, 0), (0.2, 0.12), (0.52, 1.02), (0.62, 0.94), (1, -0.08)), keys=[
        (0.00, pose(lean=14, head=-10, thigh=(40, 30), knee=(64, 52), arm_l=(70, 8), elbow_l=100, arm_r=(70, 8), elbow_r=100)),
        (0.18, pose(lean=8, head=-14, thigh=(30, 46), knee=(40, 70), arm_l=(95, 8), elbow_l=95, arm_r=(95, 8), elbow_r=95)),
        (0.30, pose(lean=0, head=-18, thigh=(2, 50), knee=(6, 80), foot=(40, 10), arm_l=(135, 8), elbow_l=60, arm_r=(135, 8), elbow_r=60)),
        (0.46, pose(lean=-8, head=-20, thigh=(-8, 36), knee=(30, 70), foot=(35, 20), arm_l=(165, 6), elbow_l=25, wrist_l=-30, arm_r=(165, 6), elbow_r=25, wrist_r=-30)),
        (0.55, pose(lean=6, head=-8, thigh=(6, 26), knee=(40, 56), foot=(30, 20), arm_l=(150, 6), elbow_l=8, wrist_l=60, arm_r=(150, 6), elbow_r=8, wrist_r=60)),
        (0.64, pose(lean=10, head=-4, thigh=(20, 24), knee=(50, 50), foot=(25, 25), arm_l=(160, 8), elbow_l=10, wrist_l=40, arm_r=(160, 8), elbow_r=10, wrist_r=40)),
        (0.80, pose(lean=6, head=0, thigh=(14, 14), knee=(24, 24), foot=(25, 25), arm_l=(140, 12), elbow_l=30, arm_r=(140, 12), elbow_r=30)),
        (1.00, pose(lean=14, head=0, thigh=(36, 34), knee=(60, 56), arm_l=(50, 12), elbow_l=50, arm_r=(50, 12), elbow_r=50)),
    ]),
    # Passaggio a due mani dal petto: ball in at the chest with the elbows out, step, arms shoot forwards, thumbs down.
    'blender_basket_pass': dict(group='basketPass', since=6, seconds=0.42, contact=0.32, hip=None, keys=[
        (0.00, pose(lean=6, head=-4, thigh=(16, 14), knee=(26, 24), arm_l=(25, 16), elbow_l=105, wrist_l=-20, arm_r=(25, 16), elbow_r=105, wrist_r=-20)),
        (0.18, pose(lean=4, head=-4, thigh=(22, 10), knee=(30, 20), arm_l=(22, 18), elbow_l=112, wrist_l=-35, arm_r=(22, 18), elbow_r=112, wrist_r=-35)),
        (0.32, pose(lean=16, head=-8, thigh=(38, 2), knee=(40, 10), foot=(0, 18), arm_l=(82, 4), elbow_l=12, wrist_l=10, arm_r=(82, 4), elbow_r=12, wrist_r=10)),
        (0.48, pose(lean=20, head=-10, thigh=(40, 0), knee=(42, 10), foot=(0, 20), arm_l=(86, 2), elbow_l=4, wrist_l=55, arm_r=(86, 2), elbow_r=4, wrist_r=55)),
        (0.75, pose(lean=12, head=-4, thigh=(26, 8), knee=(30, 14), arm_l=(60, 8), elbow_l=30, arm_r=(60, 8), elbow_r=30)),
        (1.00, pose(lean=6, head=0, thigh=(16, 14), knee=(26, 24), arm_l=(25, 10), elbow_l=35, arm_r=(25, 10), elbow_r=35)),
    ]),
    # Ricezione del passaggio: hands out to meet the ball, then it is pulled in to the chest on bent legs.
    'blender_basket_catch': dict(group='basketCatch', since=6, seconds=0.4, contact=0.32, hip=None, keys=[
        (0.00, pose(lean=8, head=-4, thigh=(22, 20), knee=(36, 32), spread=(7, 7), arm_l=(78, 10), elbow_l=35, wrist_l=-30, arm_r=(78, 10), elbow_r=35, wrist_r=-30)),
        (0.32, pose(lean=6, head=-4, thigh=(24, 22), knee=(40, 36), spread=(7, 7), arm_l=(70, 10), elbow_l=60, wrist_l=-15, arm_r=(70, 10), elbow_r=60, wrist_r=-15)),
        (0.70, pose(lean=4, head=0, thigh=(26, 24), knee=(44, 40), spread=(7, 7), arm_l=(30, 12), elbow_l=100, arm_r=(30, 12), elbow_r=100)),
        (1.00, pose(lean=5, head=0, thigh=(24, 22), knee=(40, 36), spread=(7, 7), arm_l=(26, 14), elbow_l=105, arm_r=(26, 14), elbow_r=105)),
    ]),
    # Jump shot: push off the toes, ball released at the top with the shooting arm straight and the wrist snapped, guide hand falling away, soft landing.
    'blender_basket_shoot': dict(group='basketShoot', seconds=0.6, contact=0.32, hip=jump(0.42), keys=[
        (0.00, pose(lean=6, head=-6, thigh=(14, 12), knee=(24, 22), arm_r=(95, 6), elbow_r=95, wrist_r=-40, arm_l=(85, 12), elbow_l=100)),
        (0.12, pose(lean=2, head=-10, thigh=(4, 4), knee=(6, 6), foot=(30, 30), arm_r=(120, 6), elbow_r=70, wrist_r=-35, arm_l=(105, 12), elbow_l=80)),
        (0.32, pose(lean=-4, head=-14, thigh=(0, 2), knee=(4, 6), foot=(42, 42), arm_r=(160, 4), elbow_r=12, wrist_r=10, arm_l=(140, 14), elbow_l=45)),
        (0.42, pose(lean=-4, head=-14, thigh=(6, 10), knee=(14, 22), foot=(38, 38), arm_r=(166, 4), elbow_r=5, wrist_r=75, arm_l=(128, 16), elbow_l=42)),
        (0.62, pose(lean=-2, head=-10, thigh=(8, 13), knee=(16, 26), foot=(30, 30), arm_r=(160, 4), elbow_r=6, wrist_r=70, arm_l=(98, 14), elbow_l=45)),
        (0.85, pose(lean=3, head=-4, thigh=(12, 12), knee=(20, 20), foot=(10, 10), arm_r=(110, 8), elbow_r=25, wrist_r=35, arm_l=(60, 12), elbow_l=40)),
        (1.00, pose(lean=8, head=0, thigh=(26, 24), knee=(44, 42), arm_r=(45, 10), elbow_r=35, wrist_r=5, arm_l=(30, 10), elbow_l=35)),
    ]),
    # Volleyball spike (the game strikes with the rig's left hand): arms swing up, bow-and-arrow with the back arched and the heels up,
    # whip through the ball, follow-through across the body, landing on both feet.
    'blender_volley_spike': dict(group='volleySpike', retired={'volleySpike': 7}, seconds=0.72, contact=0.32, hip=jump(0.98, 0.1), keys=[
        (0.00, pose(lean=16, head=-12, thigh=(30, 26), knee=(48, 44), arm_l=(-40, 10), elbow_l=15, arm_r=(-40, 10), elbow_r=15)),
        (0.13, pose(lean=2, head=-16, thigh=(4, 2), knee=(10, 8), foot=(36, 36), arm_l=(115, 14), elbow_l=30, arm_r=(120, 12), elbow_r=20)),
        (0.23, pose(lean=-13, twist=24, head=-14, thigh=(-6, -2), knee=(58, 46), foot=(30, 30), arm_l=(150, 34), elbow_l=105, wrist_l=-25, arm_r=(150, 10), elbow_r=12)),
        (0.32, pose(lean=4, twist=-8, head=-6, thigh=(6, 10), knee=(34, 30), foot=(28, 28), arm_l=(166, 8), elbow_l=4, wrist_l=5, arm_r=(70, 14), elbow_r=30)),
        (0.44, pose(lean=16, twist=-26, head=2, thigh=(16, 18), knee=(26, 24), foot=(20, 20), arm_l=(64, -6), elbow_l=18, wrist_l=45, arm_r=(15, 14), elbow_r=40)),
        (0.70, pose(lean=9, twist=-8, head=0, thigh=(12, 12), knee=(18, 18), foot=(6, 6), arm_l=(28, 8), elbow_l=28, arm_r=(18, 10), elbow_r=30)),
        (1.00, pose(lean=12, head=2, thigh=(30, 28), knee=(50, 48), arm_l=(24, 10), elbow_l=34, arm_r=(22, 10), elbow_r=34)),
    ]),
    # Tennis (the rig's LEFT hand holds the racket, on the actor's -z side). Dritto: shoulders and hips coiled away, racket back and low,
    # weight on the back leg; the legs and the hips start the swing, contact in front of the body, follow-through over the opposite shoulder.
    'blender_tennis_forehand': dict(group='tennisForehand', since=7, seconds=0.55, contact=0.32, hip=None, keys=[
        (0.00, pose(lean=14, twist=48, pelvis=16, head=-6, look=-30, thigh=(34, 22), knee=(56, 38), spread=(12, 10), foot=(0, 6),
                    arm_l=(-12, 52), elbow_l=34, wrist_l=-20, roll_l=10, arm_r=(78, 16), elbow_r=24)),
        (0.16, pose(lean=16, twist=34, pelvis=8, head=-8, look=-22, thigh=(36, 26), knee=(60, 44), spread=(12, 10), foot=(0, 6),
                    arm_l=(-22, 46), elbow_l=26, wrist_l=-35, roll_l=14, arm_r=(70, 14), elbow_r=40)),
        (0.32, pose(lean=14, twist=-4, pelvis=-10, head=-10, look=-14, thigh=(20, 34), knee=(32, 50), spread=(12, 10), foot=(18, 0),
                    arm_l=(32, 44), elbow_l=14, wrist_l=-10, roll_l=-6, arm_r=(40, 18), elbow_r=80)),
        (0.50, pose(lean=12, twist=-40, pelvis=-22, head=-6, look=-4, thigh=(12, 30), knee=(22, 44), spread=(11, 10), foot=(32, 0),
                    arm_l=(78, -26), elbow_l=78, wrist_l=10, roll_l=-36, arm_r=(26, 22), elbow_r=95)),
        (0.68, pose(lean=10, twist=-46, pelvis=-20, head=-4, look=0, thigh=(14, 28), knee=(24, 42), spread=(11, 10), foot=(26, 0),
                    arm_l=(88, -44), elbow_l=118, wrist_l=20, roll_l=-50, arm_r=(22, 20), elbow_r=100)),
        (1.00, pose(lean=12, twist=-6, pelvis=-4, head=-4, thigh=(26, 24), knee=(42, 40), spread=(11, 11),
                    arm_l=(40, 14), elbow_l=60, arm_r=(36, 10), elbow_r=70)),
    ]),
    # Rovescio a una mano: shoulders turned the other way (the racket shoulder towards the ball), racket hand by the opposite hip with the
    # free hand on the throat, step in, the arm uncoils straight through the ball and finishes high; the free arm opens behind for balance.
    'blender_tennis_backhand': dict(group='tennisBackhand', since=7, seconds=0.55, contact=0.32, hip=None, keys=[
        (0.00, pose(lean=16, twist=-58, pelvis=-18, head=-8, look=34, thigh=(24, 36), knee=(40, 58), spread=(10, 12), foot=(6, 0),
                    arm_l=(34, -58), elbow_l=62, wrist_l=-10, roll_l=-20, arm_r=(22, -10), elbow_r=96, roll_r=10)),
        (0.16, pose(lean=18, twist=-50, pelvis=-12, head=-10, look=28, thigh=(28, 38), knee=(46, 62), spread=(10, 12), foot=(6, 0),
                    arm_l=(26, -60), elbow_l=50, wrist_l=-20, roll_l=-24, arm_r=(10, 2), elbow_r=70)),
        (0.32, pose(lean=14, twist=-12, pelvis=4, head=-10, look=16, thigh=(36, 18), knee=(54, 28), spread=(10, 12), foot=(0, 16),
                    arm_l=(56, -22), elbow_l=6, wrist_l=5, roll_l=-6, arm_r=(-20, 34), elbow_r=20)),
        (0.50, pose(lean=10, twist=12, pelvis=12, head=-6, look=6, thigh=(32, 14), knee=(48, 24), spread=(10, 12), foot=(0, 24),
                    arm_l=(118, 12), elbow_l=8, wrist_l=15, roll_l=10, arm_r=(-34, 48), elbow_r=14)),
        (0.68, pose(lean=8, twist=16, pelvis=12, head=-4, thigh=(30, 16), knee=(46, 26), spread=(10, 12), foot=(0, 20),
                    arm_l=(140, 22), elbow_l=14, wrist_l=20, roll_l=14, arm_r=(-30, 46), elbow_r=20)),
        (1.00, pose(lean=12, twist=4, pelvis=2, head=-4, thigh=(26, 24), knee=(42, 40), spread=(11, 11),
                    arm_l=(40, 14), elbow_l=60, arm_r=(36, 10), elbow_r=70)),
    ]),
    # Servizio: hands down together, the free arm tosses straight up while the racket swings back, trophy position on bent knees with the
    # back arched, racket drop behind the head, the legs drive up into contact at full stretch, then the racket crosses down past the body.
    'blender_tennis_serve': dict(group='tennisServe', since=7, seconds=1.5, contact=0.6, hip=lift((0, 0), (0.54, 0), (0.62, 0.16), (0.74, 0.02), (1, 0)), keys=[
        (0.00, pose(lean=6, twist=26, pelvis=14, head=-6, thigh=(16, 10), knee=(26, 18), spread=(9, 9), foot=(0, 4),
                    arm_l=(44, 12), elbow_l=40, arm_r=(46, 8), elbow_r=46)),
        (0.16, pose(lean=4, twist=30, pelvis=16, head=-8, thigh=(12, 8), knee=(20, 14), spread=(9, 9), foot=(0, 4),
                    arm_l=(12, 18), elbow_l=16, arm_r=(18, 8), elbow_r=10)),
        (0.34, pose(lean=-6, twist=40, pelvis=18, side=-6, head=-26, thigh=(24, 22), knee=(40, 38), spread=(9, 9), foot=(10, 10),
                    arm_l=(-24, 62), elbow_l=40, roll_l=20, arm_r=(150, 10), elbow_r=4, wrist_r=-10)),
        (0.47, pose(lean=-14, twist=42, pelvis=16, side=-10, head=-32, thigh=(34, 36), knee=(58, 62), spread=(9, 9), foot=(18, 18),
                    arm_l=(86, 82), elbow_l=104, wrist_l=-20, roll_l=40, arm_r=(162, 8), elbow_r=4)),
        (0.55, pose(lean=-16, twist=30, pelvis=10, side=-8, head=-34, thigh=(10, 12), knee=(18, 20), spread=(8, 8), foot=(36, 36),
                    arm_l=(118, 58), elbow_l=140, wrist_l=-30, roll_l=72, arm_r=(120, 8), elbow_r=20)),
        (0.60, pose(lean=0, twist=-4, pelvis=-4, side=-4, head=-30, thigh=(2, 4), knee=(6, 8), spread=(7, 7), foot=(42, 42),
                    arm_l=(176, 8), elbow_l=4, wrist_l=0, roll_l=10, arm_r=(70, 10), elbow_r=60)),
        (0.74, pose(lean=30, twist=-40, pelvis=-20, head=-10, thigh=(34, 4), knee=(40, 12), spread=(8, 8), foot=(0, 30),
                    arm_l=(30, -34), elbow_l=24, wrist_l=20, roll_l=-30, arm_r=(24, 12), elbow_r=70)),
        (0.88, pose(lean=18, twist=-16, pelvis=-8, head=-4, thigh=(30, 22), knee=(44, 34), spread=(10, 10), foot=(0, 6),
                    arm_l=(30, 4), elbow_l=40, arm_r=(30, 10), elbow_r=60)),
        (1.00, pose(lean=12, twist=-4, pelvis=0, head=-4, thigh=(26, 24), knee=(42, 40), spread=(11, 11),
                    arm_l=(40, 14), elbow_l=60, arm_r=(36, 10), elbow_r=70)),
    ]),
    # Schivata della boxe (slip), 0.45 s: from the guard the boxer dips on the knees and moves the head off the line, trunk tilted and
    # a little forward, gloves still up at the chin, then comes back into the guard. Two takes, to its left and to its right.
    'blender_boxing_slip_left': dict(group='boxingSlip', since=7, seconds=0.45, contact=0.32, hip=None, keys=[
        (0.00, pose(lean=10, twist=-8, head=-6, thigh=(30, 24), knee=(46, 40), spread=(17, 17), arm_l=(52, 16), elbow_l=128, wrist_l=12, roll_l=18, arm_r=(48, 14), elbow_r=132, wrist_r=12, roll_r=18)),
        (0.35, pose(lean=24, side=17, twist=10, head=-12, look=6, thigh=(52, 40), knee=(84, 66), spread=(18, 17), arm_l=(56, 12), elbow_l=134, wrist_l=12, roll_l=20, arm_r=(54, 12), elbow_r=136, wrist_r=12, roll_r=20)),
        (0.62, pose(lean=21, side=13, twist=8, head=-10, look=4, thigh=(48, 38), knee=(76, 62), spread=(18, 17), arm_l=(55, 13), elbow_l=132, wrist_l=12, roll_l=20, arm_r=(52, 13), elbow_r=134, wrist_r=12, roll_r=20)),
        (1.00, pose(lean=10, twist=-8, head=-6, thigh=(30, 24), knee=(46, 40), spread=(17, 17), arm_l=(52, 16), elbow_l=128, wrist_l=12, roll_l=18, arm_r=(48, 14), elbow_r=132, wrist_r=12, roll_r=18)),
    ]),
    'blender_boxing_slip_right': dict(group='boxingSlip', since=7, seconds=0.45, contact=0.32, hip=None, keys=[
        (0.00, pose(lean=10, twist=-8, head=-6, thigh=(30, 24), knee=(46, 40), spread=(17, 17), arm_l=(52, 16), elbow_l=128, wrist_l=12, roll_l=18, arm_r=(48, 14), elbow_r=132, wrist_r=12, roll_r=18)),
        (0.35, pose(lean=24, side=-17, twist=-22, head=-12, look=-6, thigh=(40, 52), knee=(66, 84), spread=(17, 18), arm_l=(54, 12), elbow_l=136, wrist_l=12, roll_l=20, arm_r=(56, 12), elbow_r=134, wrist_r=12, roll_r=20)),
        (0.62, pose(lean=21, side=-13, twist=-18, head=-10, look=-4, thigh=(38, 48), knee=(62, 76), spread=(17, 18), arm_l=(52, 13), elbow_l=134, wrist_l=12, roll_l=20, arm_r=(55, 13), elbow_r=132, wrist_r=12, roll_r=20)),
        (1.00, pose(lean=10, twist=-8, head=-6, thigh=(30, 24), knee=(46, 40), spread=(17, 17), arm_l=(52, 16), elbow_l=128, wrist_l=12, roll_l=18, arm_r=(48, 14), elbow_r=132, wrist_r=12, roll_r=18)),
    ]),
    # Combinazioni (catalogo 8): the simulation lands the punches at 0.45, 0.95 and 1.55 s (BoxingSimulation), so the gloves arrive there.
    'blender_boxing_combo_112': dict(group='boxingCombo', since=8, replaces=True, seconds=2.2, contact=0.2045, hits=[(0.45, 'Left'), (0.95, 'Left'), (1.55, 'Right')], hip=None, keys=[
        (0.00, guard()),
        (0.135, guard(lean=23, twist=-10, look=20, thigh=(56, 21), knee=(82, 70))),
        (0.2045, guard(**JAB)),
        (0.222, guard(**JAB)),
        (0.30, guard(lean=21, twist=-16, arm_l=(66, 16), elbow_l=104)),
        (0.37, guard(lean=23, twist=-10, look=20, thigh=(56, 20), knee=(82, 68))),
        (0.4318, guard(**{**JAB, 'lean': 28, 'thigh': (65, 2), 'knee': (78, 44)})),
        (0.45, guard(**{**JAB, 'lean': 28, 'thigh': (65, 2), 'knee': (78, 44)})),
        (0.53, guard(lean=21, twist=-18, arm_l=(66, 16), elbow_l=106)),
        (0.625, guard(**LOAD)),
        (0.7045, guard(**CROSS)),
        (0.725, guard(**CROSS)),
        (0.82, guard(twist=-6, pelvis=-4, look=10, arm_r=(58, 16), elbow_r=112)),
        (0.91, guard(lean=22)),
        (1.00, guard()),
    ]),
    'blender_boxing_combo_121': dict(group='boxingCombo', since=8, replaces=True, seconds=2.2, contact=0.2045, hits=[(0.45, 'Left'), (0.95, 'Right'), (1.55, 'Left')], hip=None, keys=[
        (0.00, guard()),
        (0.13, guard(lean=23, twist=-10, look=20, thigh=(56, 21), knee=(82, 70))),
        (0.2045, guard(**JAB)),
        (0.222, guard(**JAB)),
        (0.33, guard(**LOAD)),
        (0.4318, guard(**CROSS)),
        (0.452, guard(**CROSS)),
        (0.55, guard(lean=25, twist=-2, pelvis=-2, look=6, side=-8, thigh=(60, 28), knee=(92, 82), arm_r=(58, 14), elbow_r=116)),
        (0.63, guard(lean=23, twist=-8, look=16, side=-3, thigh=(56, 21), knee=(82, 70))),
        (0.7045, guard(**JAB)),
        (0.722, guard(**JAB)),
        (0.81, guard(lean=19, twist=-18, thigh=(46, 20), knee=(68, 62), arm_l=(64, 14), elbow_l=110)),
        (1.00, guard()),
    ]),
    # Caricamento del tiro (calcio, catalogo 8), right-footed like every kick in the game: last long stride onto the left foot, the trunk
    # opens to its right, left arm out and forward for balance, heel up behind; it ends as the leg starts down, where the kick clip takes over.
    'blender_football_windup': dict(group='footballWindUp', since=8, seconds=0.5, contact=1.0, hip=None, keys=[
        (0.00, pose(lean=9, twist=6, head=6, thigh=(30, -10), knee=(38, 34), foot=(0, 16), spread=(3, 4), arm_l=(-16, 16), elbow_l=48, arm_r=(24, 12), elbow_r=56)),
        (0.36, pose(lean=4, twist=-9, pelvis=-6, head=12, thigh=(36, -18), knee=(30, 50), foot=(-6, 32), spread=(3, 7), arm_l=(24, 42), elbow_l=28, arm_r=(-18, 24), elbow_r=36)),
        (0.74, pose(lean=6, twist=-17, side=8, pelvis=-15, head=20, look=10, thigh=(32, -34), knee=(46, 98), foot=(0, 36), spread=(2, 12), arm_l=(40, 74), elbow_l=14, arm_r=(-44, 30), elbow_r=28)),
        (1.00, pose(lean=12, twist=-6, side=10, pelvis=-8, head=24, look=4, thigh=(26, -12), knee=(40, 88), foot=(0, 40), spread=(2, 12), arm_l=(24, 70), elbow_l=14, arm_r=(-26, 32), elbow_r=26)),
    ]),
    # Schiacciata in salto (catalogo 7): the last step loads the legs with both arms swung back, the arms drive up at take-off, bow and
    # arrow in the air, contact at the top of the jump (50%: the gesture now lasts 0.95 s), follow-through across the body, soft landing.
    'blender_volley_spike_jump': dict(group='volleySpike', since=7, seconds=0.95, contact=0.5, hip=lift((0, 0), (0.3, 0), (0.5, 0.98), (0.8, 0.02), (1, 0)), keys=[
        (0.00, pose(lean=18, head=-8, thigh=(34, 28), knee=(50, 44), spread=(9, 9), arm_l=(-28, 12), elbow_l=16, arm_r=(-28, 12), elbow_r=16)),
        (0.18, pose(lean=30, head=-12, thigh=(56, 50), knee=(96, 90), spread=(10, 10), arm_l=(-58, 18), elbow_l=10, arm_r=(-58, 18), elbow_r=10)),
        (0.30, pose(lean=8, head=-16, thigh=(8, 6), knee=(14, 12), foot=(36, 36), arm_l=(112, 12), elbow_l=24, arm_r=(118, 10), elbow_r=18)),
        (0.42, pose(lean=-14, twist=26, head=-16, thigh=(-6, -2), knee=(56, 46), foot=(30, 30), arm_l=(150, 34), elbow_l=105, wrist_l=-25, arm_r=(150, 10), elbow_r=12)),
        (0.50, pose(lean=4, twist=-8, head=-6, thigh=(6, 10), knee=(34, 30), foot=(28, 28), arm_l=(166, 8), elbow_l=4, wrist_l=5, arm_r=(70, 14), elbow_r=30)),
        (0.62, pose(lean=16, twist=-26, head=2, thigh=(16, 18), knee=(26, 24), foot=(20, 20), arm_l=(64, -6), elbow_l=18, wrist_l=45, arm_r=(15, 14), elbow_r=40)),
        (0.82, pose(lean=14, head=0, thigh=(40, 38), knee=(70, 66), spread=(9, 9), arm_l=(26, 10), elbow_l=30, arm_r=(20, 10), elbow_r=30)),
        (1.00, pose(lean=10, head=2, thigh=(26, 24), knee=(42, 40), arm_l=(24, 10), elbow_l=34, arm_r=(22, 10), elbow_r=34)),
    ]),
}


# Basketball. Distances are for the unscaled rig. The first and last
# keys coincide. Only a travelling loop has a cycle length in metres.
def court(group, keys, seconds=.8, cycle=None, hip=None, contact=.32, replaces=False, suffix=''):
    CLIPS['blender_' + group + suffix] = dict(group=group, since=9, seconds=seconds,
        contact=contact, hip=hip, keys=keys, cycle=cycle, replaces=replaces)


def defence(kind, direction=1):
    keys = []
    for i in range(17):
        u = i/16
        wave = math.sin(math.tau*u)
        swing = math.asin(.9*math.cos(math.tau*u))/math.asin(.9)
        slide = kind == 'slide'
        retreat = kind == 'retreat'
        # Push from the trailing shoe, open the lead foot, recover without
        # ever closing the base. Alternate knee flexion on the recovery.
        legs = []
        for s in (1, -1):
            lift = max(0, wave*s*(direction if slide else 1))
            width = 17-13*swing if slide else 10 if retreat else 17
            k = 56+14*lift-17*(width-17)/13 if slide else 43+24*lift if retreat else 60+4*wave
            reach = 25*s*swing if retreat else s*4
            legs.append((k*.53+reach,k,width,6*lift))
        thigh,knee,spread,foot = zip(*legs)
        keys.append((u,pose(lean=17+wave*2,head=-13,twist=7*swing,side=3*wave,
            thigh=thigh,knee=knee,spread=spread,foot=foot,
            arm_l=(104+wave*14,39),elbow_l=31+swing*10,wrist_l=-12,
            arm_r=(24+swing*12,56+wave*6),elbow_r=17+wave*8,wrist_r=-8)))
        # Undo the roll of the spread thigh at the ankle. A loaded shoe
        # lands flat even at the widest point of a lateral step.
        key = keys[-1][1]
        for j, leg in enumerate(('Left','Right')):
            key[leg+'Foot'] = (key[leg+'UpLeg'] @ key[leg+'Leg']).inverted() @ turn(('x', foot[j]))
    return keys


court('basketGuard',defence('set'),1.8)
court('basketSlideLeft',defence('slide',1),cycle=1.02)
court('basketSlideRight',defence('slide',-1),cycle=1.02)
court('basketRetreat',defence('retreat'),cycle=1.77)



# Lead foot from strike through support and toe-off, then recover with
# the heel up under the shorts. The trailing foot is half a cycle behind.
def court_step(u, pace):
    if not pace:
        bend = 55+4*math.sin(math.tau*u)
        return (bend*.5, bend, 0)
    drive = (pace-1)*.5
    i = round(u*8)%8
    thigh, knee, toe = [
        (32,24,0),(26,36,0),(13,29,1),(-1,21,10),(-6,31,22),
        (8,58,27),(35,70,19),(45,51,6)
    ][i]
    return (thigh+drive*[13,3,-12,-23,-10,11,26,21][i],
            knee+drive*[2,0,-8,8,35,51,32,8][i],
            toe+drive*[0,0,9,24,25,13,5,0][i])


def drive_posture(key, pitch, yaw):
    # Pitch from the pelvis, counter-rotate the legs so foot plants keep
    # their world-space path. The shoulders turn against the hips.
    delta = turn(('y', yaw), ('x', pitch))
    key['Hips'] = delta @ key['Hips']
    for leg in ('LeftUpLeg','RightUpLeg'):
        key[leg] = delta.inverted() @ key[leg]


def handle(pace):
    keys = []
    for i in range(9):
        u = i/8
        w = math.cos(math.tau*u)
        left,right = court_step(u,pace), court_step(u+.5,pace)
        thigh,knee,foot = zip(left,right)
        if not pace:
            thigh = (thigh[0]+12,thigh[1]-10)
        lean = [21,18,18,20][pace]
        pitch = [14,10,15,19][pace]
        keys.append((u,pose(lean=lean, head=-lean*.91-pitch, side=-4, twist=-20+w*(4+pace*5), pelvis=8,
            thigh=thigh, knee=knee, foot=foot, spread=(13,10) if not pace else (4,1),
            arm_l=(56-pace*10-w*pace*10,31-pace*3), elbow_l=67-w*9, roll_l=57-pace*11, wrist_l=12,
            arm_r=(39+w*5,13), elbow_r=28-w*7, wrist_r=-17)))
        drive_posture(keys[-1][1],pitch,-2*pace*w)
    return keys


for pace, (name, cycle) in enumerate(zip(('Set','Walk','Jog','Drive'), (None,1.34,2.06,2.78))):
    court('basketHandle'+name, handle(pace), cycle=cycle)



def offer(pace, cut=0):
    keys = []
    for i in range(9):
        u = i/8
        w = math.cos(math.tau*u)
        swing = w*(6+pace*10)
        lean = 14+pace*3
        pitch = [0,8,14,18][pace] if not cut else 0
        thigh,knee,foot = zip(court_step(u,pace), court_step(u+.5,pace))
        if not pace:
            thigh,knee = (32,9),(43,38)
        keys.append((u,pose(lean=lean,head=-lean*.87-pitch,look=9*w,twist=(10+pitch*.45)*w+cut*18,
            thigh=thigh,knee=knee,foot=foot,spread=(11,10) if not pace else (4,4),
            arm_l=(36-pace*10-swing,18),elbow_l=78-7*w,roll_l=18,wrist_l=-12,
            arm_r=(36-pace*10+swing,18),elbow_r=78+7*w,roll_r=18,wrist_r=-12)))
        if pitch:
            drive_posture(keys[-1][1],pitch,-.33*pitch*w)
        if cut:
            key=keys[-1][1]
            # Open the chest to the passer while stepping into the cut.
            for leg in ('Left','Right'):
                key[leg+'UpLeg']=turn(('y',cut*64)) @ key[leg+'UpLeg']
    return keys


for pace, (name, cycle) in enumerate(zip(('Ready','Walk','Jog','Burst'), (None,1.34,2.06,2.78))):
    court('basket'+name,offer(pace),cycle=cycle)
court('basketCutLeft',offer(2,1),cycle=2.06)
court('basketCutRight',offer(2,-1),cycle=2.06)



# Release is fixed by the match at .32. Bring the support arm away first,
# then keep the shooting wrist relaxed until after the landing starts.
def jumper(fade=False, free=False):
    keys = []
    # phase, knee, toe, lean, shooting arm/elbow/wrist, guide arm/elbow
    for u,k,toe,lean,arm,elbow,wrist,guide,bend in [
        (0,49,0,17,41,90,-15,47,83),(.12,83,0,24,52,105,-32,59,103),
        (.22,39,4,9,92,98,-43,99,81),(.28,10,19,0,123,59,-40,118,53),
        (.32,5,26,-3,149,18,8,121,37),(.41,9,29,-4,159,5,77,109,33),
        (.62,14,24,-2,156,6,74,72,37),(.76,19,9,1,152,8,69,51,43),
        (.89,57,0,14,127,23,46,26,60),(1,34,0,10,61,44,13,22,51)]:
        back = math.sin(math.pi*max(0,(u-.21)/.79)) if fade else 0
        if free:
            # Roll onto the forefoot without leaving the floor.
            toe = min(32,toe*1.35)
            k = min(k,51) if u<.32 else min(k,18)
        keys.append((u,pose(lean=lean-12*back,head=-lean*.75-10,thigh=(k*.52+12*back,k*.52+3+8*back),
            knee=(k,k),foot=(toe,toe),spread=(7,7),arm_r=(arm,5),elbow_r=elbow,wrist_r=wrist,
            arm_l=(guide,12+max(0,u-.25)*20),elbow_l=bend,roll_l=16)))
        if free:
            # Elevate the clavicles on extension, keeping the arm angles
            # in court space while the shoulders rise.
            for side, sign in [('Left',1),('Right',-1)]:
                up = 22*max(0,min(1,(u-.13)/.14,(.72-u)/.28))
                clavicle = turn(('z',sign*up))
                key = keys[-1][1]
                key[side+'Shoulder'] = clavicle
                key[side+'Arm'] = clavicle.inverted() @ key[side+'Arm']
    return keys


for style in ('Normal','Fade','Free'):
    free = style=='Free'
    court('basketFree' if free else 'basketShoot',jumper(style=='Fade',free),seconds=.6,
          hip=None if free else lift((0,0),(.18,0),(.32,.33),(.48,.408),(.62,.34),(.82,0),(1,0)),
          replaces=not free,suffix=style if not free else '')



def finish(single):
    keys = []
    # Left foot plants, opposite knee drives. The free arm counterbalances
    # the wind-up. Recoil precedes a two-foot landing.
    for u,thigh,knee,toe,lean,arm,elbow,wrist,free in [
        (0,(42,0),(51,56),(0,25),22,42,76,-14,42),
        (.13,(42,30),(74,95),(0,29),18,38,92,-20,33),
        (.23,(13,69),(21,108),(19,21),5,75,84,-20,16),
        (.34,(-12,96),(17,92),(37,14),-10,108,66,-28,-12),
        (.46,(-17,82),(41,86),(44,21),-14,151,35,-22,-26),
        (.55,(-18,65),(48,73),(41,25),-8,157,19,4,-21),
        (.68,(-15,36),(61,56),(38,21),2,155,12,22,-9),
        (.81,(7,32),(48,51),(25,18),10,148,4,60,8),
        (.86,(24,37),(37,46),(15,12),6,152,6,73,28),
        (.915,(27,34),(39,45),(8,6),4,121,15,51,44),
        (.966,(46,44),(79,76),(0,0),19,59,32,12,35),
        (1,(36,34),(60,58),(0,0),17,21,55,0,28)]:
        keys.append((u,pose(lean=lean,twist=(-13 if single else 0)*math.sin(math.pi*u),
            head=-lean*.7-13,thigh=thigh,knee=knee,foot=toe,spread=(8,10),
            arm_r=(arm,7),elbow_r=elbow,wrist_r=wrist,
            arm_l=(free,38) if single else (arm,7),elbow_l=24 if single else elbow,wrist_l=0 if single else wrist)))
    return keys


for single in (True,False):
    court('basketDunk',finish(single),seconds=.9,contact=.55,replaces=True,suffix='One' if single else 'Two',
          hip=lift((0,0),(.18,0),(.27,.22),(.42,.72),(.56,.91),(.68,.84),(.81,.59),(.865,.46),(.97,-.08),(1,0)))



# Both passes finish at the match's chest-pass target. The high outlet
# loads deeper and opens the elbows, the quick pass steps through.
for high in (False,True):
    keys = []
    for u,k,stride,arm,bend in [
        (0,40,0,45,91),(.14,64,13,51,106),(.27,55,18,81,39),(.32,48,18,90,12),
        (.44,41,17,94,5),(.68,43,11,69,27),(1,37,5,28,69)]:
        load = math.sin(math.pi*min(1,u/.68))
        knee = k + (39*load if high else 0)
        keys.append((u,pose(lean=9+load*8,head=-11,twist=8*load,spread=(9,10),
            thigh=(knee*.53+stride,knee*.5-stride*.84),knee=(knee,knee),
            foot=(0,12*load),arm_l=(arm+35*high*load,13),arm_r=(arm+35*high*load,13),
            elbow_l=bend,elbow_r=bend,roll_l=18,roll_r=18,wrist_l=18*load,wrist_r=18*load)))
    court('basketPass',keys,seconds=.42,suffix='High' if high else 'Chest',replaces=True)


court('basketCatch',[
    (0,pose(lean=14,head=-10,thigh=(28,15),knee=(40,36),spread=(11,11),arm_l=(43,12),arm_r=(43,12),elbow_l=70,elbow_r=70)),
    (.32,pose(lean=9,head=-8,thigh=(17,21),knee=(28,36),spread=(10,11),arm_l=(77,8),arm_r=(77,8),elbow_l=23,elbow_r=23)),
    (.63,pose(lean=7,head=-6,twist=-9,thigh=(21,12),knee=(32,28),spread=(12,13),arm_l=(47,16),arm_r=(42,11),elbow_l=73,elbow_r=80)),
    (1,pose(lean=5,head=-4,twist=-14,thigh=(24,12),knee=(34,28),spread=(13,11),arm_l=(45,17),arm_r=(32,15),elbow_l=88,elbow_r=95))
],seconds=.4,replaces=True)



# Scorer, nearby teammates and the disappointed opponents. Keys are
# relative to the actual celebration duration in the saved pose.
def react(style):
    keys = []
    for u,amount in [(0,0),(.18,.62),(.33,1),(.52,1),(.76,.88),(1,0)]:
        k = 26-15*amount
        high = 18+amount*111
        l,r = (18,14),(18,14)
        el,er = 45,45
        turn_body,look,nod = 0,0,0
        if style=='Pump':
            pull = 1 if u==.52 else .6 if u==.76 else 0
            r = (high-109*pull,18+12*amount)
            er = 47+54*pull
            turn_body,k = 19*pull, k+28*pull
        elif style=='Point':
            r,er = (18+81*amount,14+31*amount),45-40*amount
            turn_body,look = -22*amount,-14*amount
        elif style=='Flex':
            r = l = (18+43*amount,14+54*amount)
            el = er = 45+76*amount
            nod = 12*amount
        else:
            l = r = (high,15+33*amount)
            el = er = 45+55*amount
            nod = 22*amount
        keys.append((u,pose(lean=8-8*amount,head=nod,look=look,twist=turn_body,
            thigh=(k*.6,k*.42),knee=(k,k),spread=(10,10),
            arm_l=l,elbow_l=el,arm_r=r,elbow_r=er)))
    return keys


for reaction in ('Pump','Point','Flex','Regret'):
    court('basket'+reaction,react(reaction),seconds=1.35)


# Football, catalog 9. In the support phase the ankle travels backwards
# by cycle * elapsed phase. Solve for thigh pitch given the knee bend
# and the two segments measured on the player (405 and 377 mm).
def pitch_at(z, knee):
    k = math.radians(knee)
    x, y = .405 + .377*math.cos(k), .377*math.sin(k)
    return math.degrees(math.atan2(y, x) + math.asin(z/math.hypot(x, y)))


def football_wait(kind):
    keys = []
    for i in range(17):
        t = math.tau*i/16
        sway, breath = math.sin(t), math.cos(2*t)
        low = kind == 'Mark'
        scan = kind == 'Scan'
        b = dict(Idle=10, Alert=28, Mark=50, Scan=17, Set=48)[kind] + (1 if kind=='Idle' else 3)*breath
        tilt = dict(Idle=3, Alert=12, Mark=23, Scan=6, Set=24)[kind]
        width = dict(Idle=6, Alert=11, Mark=20, Scan=7, Set=18)[kind]
        a = dict(Idle=9, Alert=16, Mark=31, Scan=10, Set=35)[kind]
        elbow = dict(Idle=13, Alert=34, Mark=30, Scan=21, Set=56)[kind]
        step = 23 if scan else 0
        l, r = b+step*max(0,sway), b+step*max(0,-sway)
        yaw = 32 if low else -9
        keys.append((i/16, pose(lean=tilt+breath, side=3*sway, pelvis=yaw, twist=-yaw*.55-4*sway,
            head=-tilt*.72+2*breath, look=-yaw*.45+(39 if scan else 8)*sway,
            thigh=(l*.54+5,r*.54-5), knee=(l,r), spread=(width,width),
            arm_l=(-9+5*sway,a+2*sway), arm_r=(-12-5*sway,a-2*sway), elbow_l=elbow, elbow_r=elbow+5)))
    return keys


for stance in ('Idle','Alert','Mark','Scan','Set'):
    court('football'+stance, football_wait(stance), 1.5, replaces=stance=='Idle')


def boot_step(i, pace, cycle):
    # Heel strike, absorb, pass under the pelvis, toe off, fold, drive.
    j = i % 8
    knee = [17,30,26,20,19,51,60,37][j]+pace*[4,3,-2,4,16,24,14,1][j]
    toe = [0,0,2,7,17,26,13,0][j]+pace*[0,0,3,7,10,9,5,0][j]
    if j <= 4-pace*.5:
        # The visible rig scales the raw segments by 1.09. As the
        # heel lifts, the toe rolls back a further 2.6 mm per degree.
        z = (cycle*(.223-.031*pace-j/8) + .0026*toe)/1.09
        thigh = pitch_at(z, knee)
    else:
        thigh = [0,0,0,-13,-11,7,32,39][j]+pace*[0,0,0,-5,0,5,10,10][j]
    return thigh,knee,toe


def sprint_step(phase):
    # Periodic cubic B-spline. Control angles, not joint limits:
    # the knee peaks at 144 degrees. Smooth acceleration matters most
    # as the foot changes direction just before striking the ground.
    i = math.floor(phase)
    t = phase-i
    weights = ((1-t)**3, 4-6*t*t+3*t**3, 1+3*t+3*t*t-3*t**3, t**3)
    def angle(values):
        return sum(w*values[(i+j-1)%8] for j,w in enumerate(weights))/6
    return (angle([46,18,-15,-35,-6,39,110,66]),
            angle([24,43,25,4,89,162,125,54]),
            angle([0,-3,14,45,61,67,34,6]))


def football_run(pace, cycle, style=''):
    keys = []
    steps = 36 if pace == 3 else 8
    for i in range(steps+1):
        t = math.tau*i/steps
        swing = math.cos(t+.43)
        if pace == 3:
            left,right = sprint_step(8*i/steps),sprint_step(8*i/steps+4)
        else:
            left,right = [boot_step(j,pace,cycle) for j in (i,i+4)]
        if style=='Back':
            left,right = [(k-f,k,toe*.34) for f,k,toe in (left,right)]
        lean = 5+pace*6.4 if style!='Back' else 8
        amp, bend, away = 15+pace*10, 26+pace*20, 10+pace*2
        if style=='Ref':
            amp,bend = 24,72
        if style=='Carry':
            lean += 6
            away += 10
            amp *= .7
            bend *= .76
        cut = 1 if style=='CutLeft' else -1 if style=='CutRight' else 0
        arm_l,arm_r = (-bend*.34-amp*swing,away),(-bend*.34+amp*swing,away)
        if pace == 3:
            lean,bend = 27,92
            swing = math.cos(t+1.05)
            arm_l,arm_r = (18-61*swing,10),(18+61*swing,10)
        if style=='Wings':
            arm_l,arm_r,bend = (-12,89+9*swing),(-12,89-9*swing),13
        key = pose(lean=lean*.45+math.cos(2*t)*1.5, head=-lean*.7+(8 if style=='Carry' else 0),
            twist=(6+pace*3)*swing+cut*14, side=2*swing+cut*12,
            thigh=(left[0],right[0]),knee=(left[1],right[1]),foot=(left[2],right[2]),
            spread=(2+max(0,-cut)*16,2+max(0,cut)*16),arm_l=arm_l,arm_r=arm_r,
            elbow_l=bend-(6 if pace==3 else pace*6)*swing,
            elbow_r=bend+(6 if pace==3 else pace*6)*swing,roll_l=9,roll_r=-9)
        drive_posture(key,lean*.55,-(4+pace)*swing)
        keys.append((i/steps,key))
    return keys


for name, pace, metres, style in [
    ('Walk',0,1.26,''),('Jog',1,1.91,''),('Run',2,2.77,''),('Sprint',3,3.54,''),
    ('Back',.55,1.48,'Back'),('CutLeft',1.55,2.22,'CutLeft'),('CutRight',1.55,2.22,'CutRight'),
    ('Close',.15,1.21,'Carry'),('Dribble',1.75,2.54,'Carry'),('Wings',2,2.77,'Wings'),('Ref',1,1.91,'Ref')]:
    court('football'+name, football_run(pace,metres,style), .75, cycle=metres, replaces=name=='Dribble')


def shuffle(sign, keeper):
    keys = []
    for i in range(17):
        t = math.tau*i/16
        # Both ankles stay on their own side. During support they move
        # 32 cm relative to the hips over half the cycle.
        legs = []
        for s in (1,-1):
            u = (i/16 + (.5 if sign!=s else 0))%1
            x = .16-.64*u if u<=.5 else -.16*math.cos(math.tau*(u-.5))
            bend = 45+19*max(0,-math.sin(math.tau*u))
            legs.append((bend, math.degrees(math.asin((.20+x*sign*s)/.74))))
        l,r = legs
        keys.append((i/16,pose(lean=22 if keeper else 15, side=sign*5+2*math.cos(t),head=-14,
            thigh=(l[0]*.5,r[0]*.5),knee=(l[0],r[0]),spread=(l[1],r[1]),
            arm_l=(-5,32),arm_r=(-5,32),elbow_l=54 if keeper else 32,elbow_r=54 if keeper else 32)))
    return keys


for direction, sign in [('Left',1),('Right',-1)]:
    court('footballStep'+direction,shuffle(sign,False),.65,cycle=.64)
    court('footballKeeper'+direction,shuffle(sign,True),.65,cycle=.64)

# The last stride and the strike share the same key. The match starts
# the flight on the pose boundary, so the instep is already behind
# the ball there. The ankle stays firm through the .045 s contact.
def strike_key(thigh, knee, yaw, lean, arc, bend, toe=0, open_boot=0, plant=32):
    key = pose(lean=lean, head=15-lean*.55, side=7, twist=-yaw*.55, pelvis=yaw,
        thigh=(plant,thigh), knee=(bend,knee), foot=(0,toe), spread=(6,1),
        arm_l=(8,arc), arm_r=(-23,arc*.71), elbow_l=22, elbow_r=31)
    key['LeftUpLeg'] = turn(('y',-yaw)) @ key['LeftUpLeg']
    key['RightFoot'] = turn(('y',-open_boot)) @ key['RightFoot']
    return key


def instep(thigh, knee, yaw, lean, tilt, arc, plant, bend, toe, opened=0, trail=0):
    # The left stud stays on line as the right hip sweeps through.
    key = pose(lean=lean, head=14-lean*.77, side=tilt, twist=-yaw*1.35, pelvis=yaw,
        thigh=(plant,thigh), knee=(bend,knee), foot=(trail,toe), spread=(6,2),
        arm_l=(12-yaw,arc), arm_r=(-27+yaw,arc*.78), elbow_l=24, elbow_r=35)
    key['LeftUpLeg'] = turn(('y',-yaw)) @ key['LeftUpLeg']
    key['RightFoot'] = turn(('y',-opened)) @ key['RightFoot']
    return key


approach = instep(26,23,6,16,12,76,26,27,9)
court('footballWindUp', [
    (0,pose(lean=12,thigh=(15,35),knee=(56,32),arm_l=(23,19),elbow_l=65,arm_r=(-39,18),elbow_r=61)),
    (.34,instep(2,43,-9,10,5,45,50,45,21)),
    (.62,instep(-29,112,-20,5,13,82,39,24,49)),
    (.76,instep(-14,120,-16,8,15,88,31,22,47)),
    (.89,instep(19,80,-4,13,14,83,27,25,32)),(1,approach)
],.5,contact=1,replaces=True)

ready = pose(lean=11,thigh=(16,18),knee=(29,31),spread=(9,9),arm_l=(-10,17),arm_r=(-15,19),elbow_l=34,elbow_r=41)
court('footballPass',[(0,approach),
    (.1,instep(30,25,7,14,10,63,23,32,0,49)),
    (.36,instep(66,21,12,10,6,52,16,24,-6,54)),
    (.62,instep(51,32,9,12,4,36,11,21,0,36)),
    (1,ready)],.45,contact=.1,replaces=True,suffix='Inside')

for group, kind, opened, height, across, fold, arc in [
    ('footballPass','Long',8,115,13,-8,86),
    ('footballShot','Drive',0,116,31,44,65),
    ('footballShot','Placed',38,110,39,29,79)]:
    court(group,[(0,approach),
        (.045/.6,instep(29,19,10,17,10,72,23,28,7,opened)),
        (.19,instep(72,20,across*.7,fold*.65,8,arc,14,23,4,opened,6)),
        (.32,instep(height,13,across,fold,3,arc,-4,23,-7,opened,22)),
        (.46,instep(height-20,24,across*.85,fold*.93,-3,arc-15,-13,36,6,opened*.6,41)),
        (.64,instep(34,28,12,24,-6,39,-2,72,0,9,51)),
        (.8,pose(lean=21,thigh=(31,17),knee=(75,33),foot=(38,4),
                 arm_l=(-28,31),arm_r=(20,28),elbow_l=46,elbow_r=61)),
        (1,pose(lean=12,thigh=(33,-4),knee=(27,35),foot=(0,22),
                arm_l=(-34,17),arm_r=(19,15),elbow_l=52,elbow_r=64))
    ],.6,contact=.045/.6,replaces=True,suffix=kind,hip=lift((0,0),(.21,0),(.42,.085),(.56,.065),(.64,0)))

court('keeperPass',[(0,strike_key(40,57,-4,18,51,48,7)),
        (.1,strike_key(36,43,-9,17,58,51,4,9)),
        (.33,strike_key(72,19,-20,12,66,34,-8,9*.58,23)),
        (.55,strike_key(72*.86,31,-20,17,41,28,4,9*.36,15)),
        (.83,pose(lean=17,twist=10,thigh=(3,34),knee=(41,26),foot=(23,0),arm_l=(-19,23),arm_r=(27,25),elbow_r=44)),
        (1,pose(lean=12,thigh=(21,21),knee=(58,36),foot=(28,0),arm_l=(-22,15),arm_r=(23,14),elbow_r=50))
    ],.45,contact=.1,replaces=True,suffix='Clear')


for name, seconds, lift_leg, yaw, open_boot in [
    ('Receive',.45,44,12,46),('Knee',.7,92,9,6),('Turn',.85,49,61,23),('Trick',.85,77,-26,14)]:
    trap = strike_key(lift_leg,lift_leg*.87,-yaw*.3,14,42,39,6,open_boot)
    exit_key = strike_key(lift_leg*.72,lift_leg*.9,yaw,19,37,44,13,open_boot*.4)
    court('football'+name,[(0,ready),(.22 if name=='Receive' else .46,trap),(.72,exit_key),(1,ready)],seconds,replaces=True)

court('footballHeader',[(0,ready),
    (.2,pose(lean=25,head=-38,knee=(60,64),thigh=(30,32),arm_l=(-31,34),arm_r=(-31,34))),
    (.4,pose(lean=-16,head=-9,knee=(31,62),thigh=(11,53),arm_l=(32,60),arm_r=(44,60),elbow_l=53,elbow_r=54)),
    (.54,pose(lean=19,head=15,knee=(54,48),thigh=(16,50),arm_l=(-14,49),arm_r=(-16,47))),
    (.8,pose(lean=26,head=-14,knee=(58,48),thigh=(35,23),arm_l=(-20,25),arm_r=(-21,25))),(1,ready)],
    .9,hip=lift((0,0),(.22,0),(.48,.27),(.77,0)),replaces=True)
court('footballAcrobatic',[(0,ready),(.1,strike_key(109,16,-32,-11,75,37,-12)),
    (.29,strike_key(99,34,-57,0,66,30)),(.53,strike_key(44,52,-45,15,32,49)),(1,ready)],
    1.1,contact=.1,replaces=True)

# Ground work. The extended leg reaches full length at TACKLE_HIT.
kneel = pose(lean=13,thigh=(4,9),knee=(115,120),foot=(64,65),spread=(12,13),head=12)
brace = pose(hips=83,lean=19,head=-31,thigh=(10,21),knee=(114,126),foot=(57,68),spread=(12,17),
             arm_l=(90,10),arm_r=(89,10),elbow_l=25,elbow_r=25)
lunge = pose(lean=42,head=-24,thigh=(8,105),knee=(102,106),spread=(15,17),foot=(65,0),
             arm_l=(28,15),arm_r=(1,33),elbow_l=28,elbow_r=40)
def skid(bank, lean, twist, fold, knee, reach, bend, free):
    # Roll onto the outside of the left thigh. Its shin folds across
    # the turf while the right boot keeps pointing along the slide.
    key = pose(lean=lean*.6,side=22,twist=twist,head=15-lean*.55,
               thigh=(fold,reach),knee=(knee,bend),spread=(0,6),foot=(31,-39),
               arm_l=(lean-11,14),arm_r=(19,free),elbow_l=16,elbow_r=26)
    roll = turn(('z',-bank))
    key['Hips'] = roll
    key['RightUpLeg'] = roll.inverted() @ key['RightUpLeg']
    key['LeftUpLeg'] = turn(('z',-bank*3.55)) @ key['LeftUpLeg']
    drive_posture(key,lean*.4,0)
    return key


court('footballSlide',[(0,ready),
    (.07,pose(lean=12,side=9,thigh=(33,57),knee=(81,56),arm_l=(-32,32),arm_r=(28,48))),
    (.14,skid(11,-17,-8,73,125,72,36,73)),
    (.35/1.6,skid(21,-41,-17,122,142,96,7,44)),
    (.31,skid(22,-55,-25,132,147,99,12,27)),
    (.41,skid(21,-34,-12,128,144,106,27,18)),
    (.5,skid(20,-6,8,113,139,116,56,23)),
    (.61,skid(13,24,19,66,133,96,96,26)),
    (.72,pose(lean=42,head=-24,thigh=(8,79),knee=(102,99),spread=(15,17),foot=(65,0),
              arm_l=(28,15),arm_r=(1,33),elbow_l=28,elbow_r=40)),
    (.86,pose(lean=28,head=-13,thigh=(14,48),knee=(65,61),foot=(37,0),
              arm_l=(19,24),arm_r=(-26,18),elbow_l=56,elbow_r=41)),
    (1,ready)],1.6,contact=.35/1.6)

for rise in ('Push','Knee'):
    court('footballFall',[(0,ready),
        (.09,pose(lean=23,thigh=(47,8),knee=(87,53),arm_l=(37,83),arm_r=(29,102))),
        (.19,pose(hips=25,lean=32,thigh=(8,18),knee=(89,98),foot=(53,52),arm_l=(92,22),arm_r=(89,25))),
        (.28,brace),(.4,pose(hips=93,lean=17,side=10,twist=18,head=-19,thigh=(6,17),knee=(110,123),
            foot=(61,73),arm_l=(82,15),arm_r=(80,14),elbow_l=63,elbow_r=71)),
        (.56,brace),(.68,kneel if rise=='Knee' else pose(hips=61,lean=22,side=8,twist=11,
            head=-24,thigh=(6,48),knee=(118,130),spread=(14,16),foot=(63,45),
            arm_l=(74,15),arm_r=(66,21),elbow_l=24,elbow_r=39)),(.81,lunge),
        (.92,pose(lean=32,thigh=(21,61),knee=(69,66),arm_r=(3,27),arm_l=(7,32))),(1,ready)],
        2.8,contact=0,replaces=True,suffix=rise)


# Goalkeeper. Roll the whole skeleton about its forward axis. The top
# glove reaches over the head before the lower elbow takes the impact.
set_pose = football_wait('Set')[0][1]
def flight(roll, high, fold=0):
    key = pose(lean=6,head=-9,twist=9,thigh=(9+fold,25+fold),knee=(18+fold,38+fold),
        foot=(12,16),spread=(-4,8),arm_l=(16,184),arm_r=(9,high),
        elbow_l=16+fold*.27,elbow_r=8+fold*.5)
    key['Hips'] = turn(('z',-roll))
    return key


for group, angle, peak in [('keeperDive',194,.78),('keeperBlock',187,.63),('keeperMiss',181,.88),('footballHighSave',166,1.04)]:
    court(group,[(0,set_pose),(.1,pose(lean=19,side=21,thigh=(37,26),knee=(67,52),spread=(16,19),
        arm_l=(15,51),arm_r=(25,25),elbow_l=38,elbow_r=65)),
        (.23,flight(48,angle-21)),(.36,flight(76,angle)),(.48,flight(86,angle,9)),
        (.61,flight(87,162,37)),(.72,flight(74,133,52)),(.86,lunge),(1,set_pose)],
        1.4,replaces=True)
    CLIPS['blender_'+group]['altitude'] = lift((0,.81),(.11,.64),(.29,peak),(.48,.13),(.62,.12),(.73,.23),(.86,.46),(1,.81))

scoop = pose(lean=28,head=9,thigh=(36,45),knee=(72,81),spread=(17,17),arm_l=(36,12),arm_r=(36,12),elbow_l=43,elbow_r=43)
hold = pose(lean=5,head=7,thigh=(11,14),knee=(18,23),arm_l=(7,13),arm_r=(7,13),elbow_l=77,elbow_r=77)
court('keeperCatch',[(0,set_pose),(.32,scoop),(.56,scoop),(1,hold)],.65,replaces=True)
court('footballHold',[(0,hold),(.5,pose(lean=8,head=2,thigh=(14,16),knee=(23,26),
    arm_l=(6,13),arm_r=(6,13),elbow_l=76,elbow_r=76)),(1,hold)],1.3)
court('keeperThrow',[(0,hold),(.26,pose(twist=24,arm_l=(47,24),arm_r=(-26,101),elbow_r=42,thigh=(26,6),knee=(28,23))),
    (.5,pose(lean=12,twist=-21,arm_l=(-11,31),arm_r=(126,18),elbow_r=12,thigh=(33,4),knee=(37,21))),
    (.73,pose(lean=24,twist=-33,arm_r=(51,7),arm_l=(-36,24),thigh=(35,9),knee=(51,58))),(1,ready)],.7,replaces=True)
court('keeperKick',[(0,hold),(.17,pose(lean=6,arm_l=(33,19),arm_r=(39,11),elbow_r=28,thigh=(29,1),knee=(22,51))),
    (.36,strike_key(8,76,15,12,53,28,37)),(.54,strike_key(69,16,-14,-9,73,28,1)),
    (.68,strike_key(84,23,-29,-7,65,21)),(.91,strike_key(39,44,-13,13,31,43)),(1,ready)],.7,replaces=True)

# Goal reactions use a finite clock even when the match holds the pose
# until the restart. The run to the corner is a separate distance loop.
arms = pose(lean=-6,head=-13,arm_l=(9,92),arm_r=(9,92),elbow_l=16,elbow_r=16)
punch = pose(lean=-9,twist=-18,head=-15,arm_l=(-19,38),arm_r=(145,12),elbow_l=86,elbow_r=9,
             thigh=(22,73),knee=(67,91))
sky = pose(lean=-7,head=-36,arm_l=(5,41),arm_r=(152,17),elbow_r=11,spread=(11,9))
court('footballPunch',[(0,ready),(.17,scoop),(.41,punch),(.54,punch),(.76,ready),(1,arms)],1.42,
      hip=lift((0,0),(.18,0),(.44,.34),(.71,0)))
court('footballSky',[(0,ready),(.26,arms),(.54,sky),
    (.72,pose(lean=-11,side=5,twist=8,head=-27,look=9,arm_l=(15,47),arm_r=(143,22),spread=(11,9),
              elbow_l=14,elbow_r=21,wrist_l=9,wrist_r=-8)),(.9,sky),(1,arms)],1.86)
court('footballKnees',[(0,ready),(.23,pose(lean=-18,thigh=(21,12),knee=(99,98),foot=(63,65),
    arm_l=(12,81),arm_r=(13,85))),(.49,pose(lean=-22,head=-14,thigh=(4,4),knee=(116,116),
    foot=(66,66),arm_l=(13,101),arm_r=(12,109))),(.68,kneel),(.83,lunge),(1,arms)],2.14)
court('footballHug',[(0,arms),(.42,pose(lean=8,arm_l=(89,39),arm_r=(79,43),elbow_l=38,elbow_r=32)),
    (1,pose(lean=10,arm_l=(91,30),arm_r=(82,34),elbow_l=71,elbow_r=66))],.8)
despair = pose(lean=7,head=18,arm_l=(98,65),arm_r=(98,65),elbow_l=123,elbow_r=123,roll_l=43,roll_r=-43)
court('footballRegret',[(0,ready),(.3,despair),
    (.43,pose(lean=12,side=4,head=23,look=-12,thigh=(6,3),knee=(9,4),
              arm_l=(92,58),arm_r=(96,62),elbow_l=119,elbow_r=125,roll_l=43,roll_r=-43)),
    (.57,pose(lean=5,side=-3,head=14,look=9,thigh=(2,7),knee=(3,11),
              arm_l=(100,69),arm_r=(93,63),elbow_l=125,elbow_r=121,roll_l=43,roll_r=-43)),
    (.74,despair),(1,pose(lean=9,head=24))],2.42)
court('footballSink',[(0,ready),(.25,kneel),(.58,pose(lean=32,head=29,knee=(115,115),foot=(58,58))),
    (.81,lunge),(1,pose(head=19))],2.6)
court('footballAir',[(0,ready),(.23,strike_key(-12,63,14,12,25,26)),(.39,strike_key(52,11,-11,19,51,43)),(1,pose(head=20))],1.22)
court('footballProtest',[(0,ready),(.24,arms),(.59,pose(twist=23,head=-11,arm_l=(18,61),arm_r=(31,69),elbow_l=37,elbow_r=47)),
    (.78,arms),(1,ready)],1.7)
whistle = pose(arm_r=(36,12),elbow_r=123,roll_r=-19,head=9)
court('footballWhistle',[(0,ready),(.22,whistle),(.79,whistle),(1,ready)],2)
court('footballPoint',[(0,ready),(.2,whistle),(.44,pose(arm_l=(82,11),arm_r=(36,12),elbow_r=123,roll_r=-19)),
    (.84,pose(arm_l=(86,11),elbow_l=3)),(1,ready)],1.8)
# The yellow card prop is attached to the rig's left hand (driver wristR).
card = pose(arm_l=(165,12),elbow_l=5,arm_r=(-8,14),elbow_r=34,head=-4)
court('footballCard',[(0,ready),(.23,card),(.82,card),(1,ready)],1.8)

# First-time header from a corner. Unlike a juggling touch, the ball
# is already at head height when the kick pose starts. Nod through it
# immediately and absorb the momentum on the forward leg.
court('footballNod',[(0,pose(lean=-7,head=-15,arm_l=(9,43),arm_r=(19,45),elbow_l=35,elbow_r=39)),
    (.1,pose(hips=12,lean=14,head=11,thigh=(33,9),knee=(42,29),foot=(0,8),
             arm_l=(-7,58),arm_r=(1,52),elbow_l=22,elbow_r=24)),
    (.2,pose(hips=18,lean=21,head=14,twist=11,thigh=(41,12),knee=(58,59),foot=(0,31),
             arm_l=(-13,36),arm_r=(-21,33),elbow_l=41,elbow_r=29)),
    (.39,pose(lean=17,head=-11,thigh=(9,35),knee=(26,47),foot=(11,0),arm_l=(6,22),arm_r=(-13,21))),
    (.65,ready),(1,football_wait('Alert')[0][1])],1.1,contact=.1)

# ---------------------------------------------------------------- boxing, catalog 9
def ring(group, keys, seconds, cycle=None, hand=None, hits=None):
    name = 'blender_ring_' + group + '_' + str(sum(c['group'] == group for c in CLIPS.values()))
    CLIPS[name] = dict(group=group, since=9, seconds=seconds, contact=.32, hand=hand, hits=hits,
                       replaces=group in ('boxingJab','boxingHook','boxingBodyJab','boxingCombo','boxingSlip','boxingBlock'),
                       cycle=cycle, hip=None, keys=keys, rate=32 if cycle or seconds > 1 else RATE)


def xyz(x, y, z):
    return Vector((x, -z, y))


def boxing_arm(p, trunk, name, sign, goal, pole, reach, shrug=0):
    # Wrist and elbow guide in metres relative to the hips, on boxing-player.
    # Rotate the clavicle first so a cross carries the shoulder up to the jaw.
    clavicle = turn(('y', -sign*(10+reach*15)), ('z', sign*(3+reach*10+shrug)))
    shoulder = xyz(0, .103, -.01)
    q = p['Hips']
    for bone, length in [('Spine', .121), ('Spine1', .139), ('Spine2', .137)]:
        q = q @ p[bone]
        shoulder += q @ xyz(0, length, -.012)
    shoulder += trunk @ (xyz(sign*.063, 0, -.005) + clavicle @ xyz(sign*.129, -.035, 0))
    line = goal - shoulder
    d = min(.502, max(.135, line.length))
    line.normalize()
    bend = (pole - line * pole.dot(line)).normalized()
    along = (d*d + .274**2 - .231**2)/(2*d)
    upper = line*along + bend*math.sqrt(max(0, .274**2-along**2))
    lower = line*d - upper
    # In the T pose the humerus points out and the elbow bends towards +z.
    arm = xyz(sign, 0, 0).rotation_difference(upper)
    hinge = (lower - upper*lower.dot(upper)/upper.length_squared).normalized()
    axis = upper.normalized()
    forward = arm @ AXIS['z']
    arm = Quaternion(axis, math.atan2(axis.dot(forward.cross(hinge)), forward.dot(hinge))) @ arm
    p[name+'Shoulder'] = clavicle
    p[name+'Arm'] = (trunk @ clavicle).inverted() @ arm
    p[name+'ForeArm'] = turn(('y', -sign*math.degrees(upper.angle(lower))))


def boxer(yaw=-24, hip=-14, pitch=14, bank=0, nod=7, gaze=0, sink=0, heel=11, shift=0,
          step=((0,0,0),(0,0,0)), lead=0, high=0, strike=None, cover=0, guard=None):
    p = pose(pelvis=hip, twist=yaw-hip, lean=pitch, side=bank, head=nod-pitch, look=gaze-yaw)
    if guard is not None:
        p['Spine2'] = turn(('x', 6)) @ p['Spine2']
        p['Head'] = turn(('x', -6)) @ p['Head']
    trunk = p['Hips'] @ p['Spine'] @ p['Spine1'] @ p['Spine2']
    for i, (name, s) in enumerate([('Left', 1), ('Right', -1)]):
        dx, dz, lift_foot = step[i]
        toe = 3 if i == 0 else heel
        # Keep each boot in its own lane as the pelvis turns above it.
        x = .09 + s*dx + .085*(1-math.cos(math.radians(hip)))
        z = s*.244 + dz - shift + s*.089*math.sin(math.radians(hip))
        h = .696 - sink - lift_foot - .0021*toe
        bend = math.degrees(math.acos(min(.996, math.hypot(x, z, h)/.784)))
        thigh = math.degrees(math.atan2(z, h)) + bend*.96 + 3
        spread = math.degrees(math.atan2(x, h)) - 4
        up = turn(('x', -thigh), ('z', s*spread))
        leg = turn(('x', 2*bend))
        p[name+'UpLeg'] = p['Hips'].inverted() @ up
        p[name+'Leg'] = leg
        p[name+'Foot'] = (up @ leg).inverted() @ turn(('x', toe), ('y', 3 if i == 0 else -22+toe*.45))
        extended = lead if i == 0 else 0
        chin = trunk @ xyz(0, .51, 0)
        goal = chin + xyz(s*(.139-.052*cover), -.024+high+.045*cover, .128+extended+.038*cover)
        if guard is not None:
            goal = chin + xyz(s*.143, -.038+high-.042*(extended>.01), .088+extended)
        pole = xyz(s*.21, -1, -.28)
        reach = 0
        if strike and strike[0] == name:
            _, goal, pole, reach = strike
        boxing_arm(p, trunk, name, s, goal, pole, reach, 9 if guard is not None else 0)
    return p


def ring_step(dx, dz, low):
    keys = []
    for i in range(17):
        u = i/16
        phase = 2*math.pi*u
        wave = math.sin(phase)
        feint = math.sin(2*phase+.4)
        feet = []
        for offset in (0, .5):
            v = (u+offset) % 1
            swing = min(1, v*2)
            move = (.5-.5*math.cos(math.pi*swing)-v-.25)*.64
            feet.append((dx*move, dz*move, .042*math.sin(math.pi*swing)*math.hypot(dx,dz)))
        keys.append((u, boxer(yaw=-25+5*wave, hip=-13+3*wave, pitch=21+low*5+2*feint,
                              bank=7+wave*(4+low*2), nod=15+feint*2, heel=13+6*wave,
                              sink=.085*low+.013*feint, shift=.025*wave, step=feet,
                              lead=(.12+.03*feint)*(1-low), high=.043*low, guard=low)))
    return keys


for direction, dx, dz in [('Guard',0,0), ('In',0,1), ('Out',0,-1), ('Left',1,0), ('Right',-1,0),
                          ('CircleLeft',.77,.64), ('CircleRight',-.77,.64)]:
    for low in (0,1):
        ring('boxingFoot'+direction, ring_step(dx, dz, low), .86 if low else 1, .82 if dx or dz else None)


def strike_keys(kind, s, power=0):
    name = 'Left' if s == 1 else 'Right'
    hook, upper, body = kind == 'Hook', kind == 'Upper', kind == 'Body'
    load = .075 if upper or body else .03
    yaw = -s*(42 + 8*power + 8*hook)
    pitch = 31 if body else 12 if upper else 18
    hip = -s*(22+power*6)
    low = .082 if body else .008
    pole = xyz(s*(1 if hook else .25), -.12 if hook else -1, -.28)
    wind = xyz(s*(.29 if hook else .19), .27 if upper or body else .47, .28)
    arc = xyz(s*(.32 if hook else .14), .33 if upper else .29 if body else .54, .49)
    end = xyz(s*(.223 if hook else .045), .285 if body else .464 if upper else .51 if hook else .565,
              .56 if hook else .55 if upper else .59 if body else .66)
    return [
        (-.208, boxer(lead=.048)),
        (-.14, boxer(yaw=-22+15*s, hip=-14+s*7, pitch=19+6*upper, sink=load, bank=s*6,
                     heel=17, shift=-.035, strike=(name,wind,xyz(s*.45,-1,-.28),.18))),
        (-.068, boxer(yaw=yaw*.54-9, hip=hip*.8, pitch=pitch+4, bank=-s*2, sink=(low+load)/2,
                      heel=25, shift=.024, strike=(name,arc,pole,.58))),
        (0, boxer(yaw=yaw, hip=hip, pitch=pitch, bank=-s*(5+power*3), nod=16, sink=low,
                  heel=30+power*9, shift=.062, high=.022, strike=(name,end,pole,1))),
        (.066, boxer(yaw=yaw*.78, hip=hip, pitch=pitch-2, bank=-s*5, sink=low*.7, heel=27, shift=.03,
                     strike=(name,xyz((.19 if hook else .03)*s,.41 if body else .51 if hook else .555,.48),pole,.58))),
        (.163, boxer(yaw=-18, hip=-11, pitch=15, bank=-s*4, heel=15, cover=.38, sink=.02)),
        (.26, boxer(yaw=-27, pitch=10, bank=s*4, shift=-.044, heel=6, lead=.045))]


for kind, group in [('Straight','boxingJab'), ('Hook','boxingHook'), ('Upper','boxingUpper'), ('Body','boxingBodyJab')]:
    for hand_side, hard in [(-1,1),(1,0),(1,1),(-1,0)]:
        keys = [((t+.208)/.65, k) for t,k in strike_keys(kind, hand_side, hard)]
        ring(group, keys+[(1, boxer(lead=.075))], .65, hand='LeftHand' if hand_side == 1 else 'RightHand')


# The match calls all three contacts jabs. Carry target and direction with the hand.
for sequence in [
        [('Straight',1), ('Straight',-1), ('Hook',1)],
        [('Body',1), ('Straight',-1), ('Upper',1)],
        [('Straight',1), ('Straight',1), ('Straight',-1)],
        [('Hook',-1), ('Body',1), ('Hook',-1)]]:
    keys = [(0, boxer()), (.065, boxer(lead=.12, bank=5))]
    hits = []
    for at, (kind, hand_side) in zip((.45,.95,1.55), sequence):
        hits.append((at, 'Left' if hand_side == 1 else 'Right', kind))
        keys.extend(((at+t)/2.2,k) for t,k in strike_keys(kind, hand_side, int(at == 1.55)))
    ring('boxingCombo', keys+[(.91, boxer(bank=-5, cover=.4)), (1, boxer(lead=.08))], 2.2, hits=hits)


for reaction in ('Light','Heavy','Side','Upper','Body','Kidney'):
    body = reaction in ('Body','Kidney')
    swing = reaction in ('Side','Kidney')
    small = reaction == 'Light'
    upper = reaction == 'Upper'
    back = 25 if body else 9 if small else 2
    stagger = .035 if small or body else .15
    ring('boxingCatch'+reaction, [
        (0, boxer()),
        (.145, boxer(pitch=back, nod=21 if body else -5 if upper else 1 if small else -3,
                     cover=.52 if body else 0 if small else -.88, sink=.045 if body else -.02 if upper else .004,
                     yaw=-24, heel=31 if upper else 9, step=((0,0,0),(0,-stagger*.32,.019)))),
        (.36, boxer(pitch=back+4, nod=17 if body else 4, cover=.65, yaw=-23, sink=.042,
                    shift=-.05, step=((0,0,0),(0,-stagger,.038)))),
        (.61, boxer(pitch=16, nod=11, bank=-5, cover=1, shift=-.035, sink=.042, step=((0,.05,.029),(0,-.065,0)))),
        (1, boxer(lead=.04))], .55)

ring('boxingBlock', [(0, boxer(cover=.25)), (.28, boxer(cover=1, high=.036, pitch=18)),
                     (.49, boxer(cover=1, high=.02, pitch=9, shift=-.04, heel=6)),
                     (.73, boxer(cover=.88, pitch=14, sink=.026)), (1, boxer())], .28)

for s in (1,-1):
    for roll in (0,1):
        ring('boxingSlip', [(0, boxer()), (.32, boxer(bank=s*14, pitch=20, yaw=-23+10*s, cover=.5, sink=.038)),
                           (.55, boxer(bank=s*(14-12*roll), pitch=21+4*roll, sink=.042+.05*roll, cover=.58)),
                           (.78, boxer(bank=s*(7-19*roll), pitch=18, yaw=-23-10*s, sink=.03, cover=.44)),
                           (1, boxer(lead=.05))], .45)


# A single landing key is shared by the fall, the breathing loop and the rise.
# Hips pitch in world space. Thigh angles in pose() are already absolute.
def canvas_pose(kind, bounce=0):
    if kind == 0:
        p = pose(hips=-91+bounce, lean=1, head=-2, look=37, thigh=(109,80), knee=(17,2), foot=(1,3),
                 arm_l=(-5,55), elbow_l=10+bounce, arm_r=(-5,33), elbow_r=10+bounce)
        p['RightUpLeg'] = turn(('y',-111),('x',10))
        p['RightLeg'] = turn(('x',49))
        p['RightFoot'] = turn(('x',-21))
        return p
    if kind == 1:
        p = pose(hips=8, lean=7, side=5, head=8, look=-18, thigh=(13,64), knee=(21,88), foot=(13,19),
                 spread=(2,-5), arm_l=(96,-7), elbow_l=14, arm_r=(20,6), elbow_r=42, roll_r=35)
        p['Hips'] = turn(('z', -90+bounce)) @ p['Hips']
        p['LeftShoulder'] = turn(('y',-47))
        p['LeftArm'] = p['LeftShoulder'].inverted() @ p['LeftArm']
        p['LeftLeg'] = turn(('z',-5)) @ p['LeftLeg']
        p['Neck'] = turn(('z',-24)) @ p['Neck']
        return p
    p = pose(hips=97-bounce, lean=-4, head=3, look=-79, thigh=(-78,-78), knee=(33,33), foot=(64,64), spread=(8,5))
    trunk = p['Hips'] @ p['Spine'] @ p['Spine1'] @ p['Spine2']
    for name,s in [('Left',1),('Right',-1)]:
        boxing_arm(p,trunk,name,s,xyz(s*.33,.13-bounce*.007,.65+s*.075),xyz(s,.24,-.26),0)
    return p


knees = pose(hips=18, lean=23, head=9, thigh=(6,12), knee=(119,125), foot=(49,49),
             arm_l=(31,17), elbow_l=51, arm_r=(23,21), elbow_r=58)
brace = pose(hips=57, lean=27, head=-29, thigh=(34,21), knee=(144,133), foot=(48,47),
             arm_l=(62,17), elbow_l=29, arm_r=(62,16), elbow_r=24)
sit = pose(hips=-48, lean=7, head=13, thigh=(130,128), knee=(75,64), foot=(31,17),
           arm_l=(47,41), elbow_l=41, arm_r=(53,35), elbow_r=24)
rock = pose(hips=-77, lean=7, head=24, thigh=(124,110), knee=(56,26), foot=(8,9),
            arm_l=(36,50), elbow_l=31, arm_r=(31,48), elbow_r=19)
side_fall = pose(hips=15, lean=9, thigh=(62,45), knee=(119,114), foot=(39,42),
                 arm_l=(68,28), elbow_l=39, arm_r=(32,18), elbow_r=96)
side_fall['Hips'] = turn(('z',-52)) @ side_fall['Hips']
roll_side = pose(hips=-29, lean=24, head=19, thigh=(62,91), knee=(78,104), foot=(37,38),
                 arm_l=(88,-11), elbow_l=26, arm_r=(74,9), elbow_r=78, roll_r=41)
roll_side['Hips'] = turn(('z',-76)) @ roll_side['Hips']
plant = pose(hips=22, lean=39, head=-11, thigh=(69,101), knee=(121,136), foot=(46,32),
             arm_l=(42,11), elbow_l=20, arm_r=(65,23), elbow_r=31)
plant['Hips'] = turn(('z',-38)) @ plant['Hips']
for kind in range(3):
    land = canvas_pose(kind)
    drop = [
        [(.14, pose(hips=-22, head=-9, thigh=(53,35), knee=(68,57), arm_l=(72,51), elbow_l=73,
                    arm_r=(40,36), elbow_r=67)), (.26, sit), (.355, rock)],
        [(.16, boxer(bank=23, sink=.135, pitch=19, heel=32)), (.31, side_fall)],
        [(.16, boxer(sink=.186, pitch=26, bank=7)), (.26, knees), (.34, brace)]
    ][kind]
    ring('boxingFall', [(0, boxer()), (.064, boxer(pitch=-9, nod=-23, bank=6, yaw=-9))] + drop +
         [(.44, land), (.486, canvas_pose(kind, .65)), (.56, land), (.62, land), (1, land)], 2.5)
    ring('boxingDown', [(0, land), (.48, canvas_pose(kind, .34)), (1, land)], .95)
    roll = [[(.215, roll_side), (.36, plant), (.45, brace)], [(.16, side_fall), (.34, brace)],
            [(.14, canvas_pose(kind, 18)), (.34, brace)]][kind]
    ring('boxingRise', [(0, land)] + roll + [
        (.51, pose(hips=31, lean=24, head=-24, thigh=(98,10), knee=(109,123), foot=(3,44),
                   arm_l=(21,22), elbow_l=39, arm_r=(35,16), elbow_r=21)),
        (.63, boxer(pitch=39, sink=.19, heel=43, nod=19, high=-.19, shift=.077)),
        (.79, boxer(pitch=21, sink=.063, heel=21, gaze=14, nod=12, high=-.073)),
        (.9, boxer(pitch=12, gaze=-12, nod=5, high=-.022)), (1, boxer(lead=.06))], 1.2)


# ---------------------------------------------------------------- the rig
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
bpy.ops.import_scene.gltf(filepath=source)
rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
scene = bpy.context.scene
scene.render.fps = RATE
names = [n for n in BONES if n in rig.data.bones]
rest = {n: rig.data.bones[n].matrix_local.to_quaternion() for n in names}  # armature space = world space (the object is not transformed)
feet = [rig.data.bones[n] for n in ('LeftFoot', 'LeftToeBase', 'LeftToe_End', 'RightFoot', 'RightToeBase', 'RightToe_End') if n in rig.data.bones]
height = max((rig.matrix_world @ rig.data.bones['HeadTop_End'].head_local).z, 1.0) * 1.03
hip_rest = rig.data.bones['Hips'].head_local.z
METRE = height / 1.92  # the game scales every athlete to 1.92 m
for name in names:
    rig.pose.bones[name].rotation_mode = 'QUATERNION'


def lowest():
    return min((rig.matrix_world @ rig.pose.bones[b.name].head).z for b in feet)


def football_shoulders(key):
    # Share elevation and forward reach with the clavicle. Counterrotate
    # the humerus so the wrist follows the original arc.
    key = key.copy()
    for side, sign in [('Left',1),('Right',-1)]:
        arm = key[side+'Arm']
        direction = arm @ Vector((sign,0,0))
        elevation = max(0, .8+direction.z)
        clavicle = turn(('y',sign*direction.y*17),('z',sign*elevation*10))
        key[side+'Shoulder'] = clavicle
        key[side+'Arm'] = clavicle.inverted() @ arm
    return key


def boxing_shoulders(p):
    for side, sign in [('Left',1),('Right',-1)]:
        arm = p[side+'Arm']
        direction = arm @ xyz(sign,0,0)
        elevation = math.degrees(math.asin(max(-1,min(1,direction.z))))
        lift = 7 + elevation*.18 + max(0,elevation)*.12
        clavicle = turn(('y', sign*direction.y*15), ('z', sign*lift))
        p[side+'Shoulder'] = clavicle
        p[side+'Arm'] = clavicle.inverted() @ arm
    return p


# Between bells. Low hands and uneven breaths on the way back to the stool.
for moving in (False, True):
    keys = []
    for u, p in ring_step(0, -1 if moving else 0, 0):
        wave = math.sin(2*math.pi*u)
        arms = pose(lean=8+wave*3, head=8, twist=6*wave, arm_l=(6+8*wave,12), elbow_l=22,
                    arm_r=(6-8*wave,11), elbow_r=25)
        for bone in ('LeftArm','LeftForeArm','RightArm','RightForeArm','Spine','Spine1','Spine2','Neck','Head'):
            p[bone] = arms[bone]
        keys.append((u,boxing_shoulders(p)))
    ring('boxingCornerWalk' if moving else 'boxingCorner', keys, 1.4, .82 if moving else None)

ring('boxingArrival', [(0, boxer(high=-.17)), (.24, boxer(yaw=-6, bank=7, high=-.085, heel=20)),
                       (.52, boxer(yaw=-38, bank=-6, lead=.13, sink=.046)),
                       (.77, boxer(yaw=-13, bank=4, high=.05)), (1, boxer(lead=.09))], 1.1)

# Each beat gives the reach of the two fists and the side facing the crowd.
# A negative reach brings the knuckles back to the chest.
def salute(left, right, sway, breath):
    def fist(h):
        return (51+115*h, 33+19*math.sin(math.pi*h)-13*h)
    l, r = max(0,left), max(0,right)
    p = pose(lean=5-6*(l+r)+breath*2, twist=29*sway, pelvis=6*sway, side=5*sway,
             head=-5-6*max(l,r), look=18*sway, thigh=(17-9*sway,17+9*sway),
             knee=(24-12*sway+breath*4,24+12*sway+breath*4), spread=(9,9),
             foot=(6-6*sway,6+6*sway), arm_l=fist(l), arm_r=fist(r),
             elbow_l=75-62*l, elbow_r=75-62*r)
    boxing_shoulders(p)
    trunk = p['Hips'] @ p['Spine'] @ p['Spine1'] @ p['Spine2']
    for name,s,h in [('Left',1,left),('Right',-1,right)]:
        if h < 0:
            boxing_arm(p,trunk,name,s,trunk @ xyz(.19*s,.34,.2),xyz(s*.55,-1,.3),0)
    return p


for beats in [
    [(0,1,-.6),(0,.48,-.4),(0,1,-.15),(-1,.74,.19),(.4,.25,.5),(1,0,.8),(.46,-1,.48),(1,0,.2),(.76,.67,-.2),(1,1,-.51)],
    [(.92,.9,.4),(.45,.32,.6),(1,1,.21),(.68,.72,-.3),(.22,.38,-.7),(.1,1,-.91),(-1,.65,-.42),(.18,1,.1),(1,.42,.55),(.8,.19,.8)],
    [(.96,0,.65),(.52,-1,.38),(.96,.04,.16),(.3,-1,-.08),(0,.62,-.48),(.34,1,-.78),(.76,.51,-.39),(1,.85,0),(.62,.44,.47),(.92,.96,.78)]
]:
    for seconds in (1.8, 3.5):
        keys = [(0,boxer(high=-.065))]
        for i,(l,r,sway) in enumerate(beats):
            t = (i+1)*.35
            if t > seconds: break
            keys.append((t/seconds,salute(l,r,sway,(-1)**i)))
        if seconds < 2:
            keys[-1] = (1,keys[-1][1])
        ring('boxingVictory' if seconds < 2 else 'boxingWin', keys, seconds)

ring('boxingLoss', [(u, boxing_shoulders(pose(lean=12+3*v, head=21, thigh=(14,6), knee=(22,19), spread=(7,9),
                              arm_l=(-11,19), elbow_l=56, roll_l=39, arm_r=(-12,21), elbow_r=58, roll_r=41)))
                    for u,v in [(0,0),(.3,1),(.62,-1),(1,0)]], 1.8)

floor = lowest()
result = []
for clip_name, clip in CLIPS.items():
    frames = max(2, round(clip['seconds'] * clip.get('rate', RATE)) + 1)
    action = bpy.data.actions.new(clip_name)
    rig.animation_data_create()
    rig.animation_data.action = action
    hips = rig.pose.bones['Hips']
    previous = {}
    # 1. Key poses. World rotation of a bone = (its parents' turns) x (its own turn) x rest; Blender wants it relative to the posed parent.
    keys = clip['keys']
    if clip.get('since') == 9 and clip['group'] in (
            'footballShot','footballPass','footballWindUp','footballSprint','footballSlide',
            'footballClose','footballDribble','footballCutLeft','footballCutRight','footballFall','footballRef',
            'footballSky','footballHug','footballRegret','footballCard','footballPoint','footballKnees'):
        keys = [(u,football_shoulders(key)) for u,key in keys]
    if clip.get('cycle') or (clip.get('since') == 9 and clip['group'] in
                             ('footballIdle','footballAlert','footballScan','footballMark','footballSet','footballHold')):
        # Give Blender neighbours on both sides of the wrap, so a foot
        # crossing the seam retains its velocity.
        keys = [(u-1,k) for u,k in keys[-3:-1]] + keys + [(u+1,k) for u,k in keys[1:3]]
    for u, key in keys:
        frame = 1 + u * (frames - 1)
        world = {}
        for name in names:
            bone = rig.data.bones[name]
            parent = bone.parent.name if bone.parent else None
            world[name] = (world[parent] if parent in world else Quaternion()) @ key.get(name, Quaternion())
            posed_parent = (world[parent] @ rest[parent]) if parent in world else Quaternion()
            rest_parent = rest[parent] if parent in world else Quaternion()
            local_rest = rest_parent.inverted() @ rest[name]
            basis = local_rest.inverted() @ posed_parent.inverted() @ world[name] @ rest[name]
            if name in previous and previous[name].dot(basis) < 0:
                basis.negate()
            previous[name] = basis
            rig.pose.bones[name].rotation_quaternion = basis
            rig.pose.bones[name].keyframe_insert('rotation_quaternion', frame=frame)
    # 2. Hip height, frame by frame: on the floor, or along the jump when that is higher.
    hips.location = (0, 0, 0)
    heights = []
    for f in range(frames):
        scene.frame_set(1 + f)
        hips.location = (0, 0, 0)
        bpy.context.view_layer.update()
        grounded = floor - lowest()
        u = f / (frames - 1)
        lift = grounded
        if clip['hip']:
            # Before take-off and after landing the hips sink with the knees; only well off the floor do they follow the jump alone
            # (they used to stay at standing height there, and a crouching spiker hovered over the court).
            rise = max(0.0, clip['hip'](u)) * METRE
            air = min(1.0, rise / (0.3 * METRE))
            lift = (grounded + rise) * (1 - air) + max(grounded, rise) * air
        if (clip.get('cycle') or 0) >= 2:
            # During flight neither shoe is planted. The pelvis carries
            # through toe-off instead of dipping to meet the next heel.
            lift = max(lift, METRE*(-.026+.024*math.cos(4*math.pi*(u-.4))))
        if 'altitude' in clip:
            # A diving keeper lands on his side. Neither boot is a
            # reliable reference for the distance of his hip to the turf.
            lift = clip['altitude'](u)*METRE - hip_rest + floor
        heights.append(lift)
    for f, lift in enumerate(heights):
        hips.location = rest['Hips'].inverted() @ Vector((0, 0, lift))
        hips.keyframe_insert('location', frame=1 + f)
    # 3. Sample in the game's format.
    quats, hip_track = [], []
    for f in range(frames):
        scene.frame_set(1 + f)
        bpy.context.view_layer.update()
        world = {}
        for name in names:
            bone = rig.data.bones[name]
            world[name] = rig.pose.bones[name].matrix.to_quaternion() @ rest[name].inverted()
            parent = bone.parent.name if bone.parent else None
            q = (world[parent].inverted() @ world[name]) if parent in world else world[name]
            q.normalize()
            if q.w < 0:
                q.negate()
            # Blender axes -> character axes (x, y up, z forward).
            quats += [round(q.x, 5), round(q.z, 5), round(-q.y, 5), round(q.w, 5)]
        hip_track.append(round(heights[f] / hip_rest, 5))
    result.append(dict(id=clip_name, cycle=clip.get("cycle"), group=clip['group'], since=clip.get('since', 5), retired=clip.get('retired'), hits=clip.get('hits'), hand=clip.get('hand'), replaces=clip.get('replaces', False), duration=clip['seconds'], contact=clip['contact'] * clip['seconds'], frames=frames, bones=names, quats=quats, hip=hip_track))
    print('clip', clip_name, frames, 'frames, hip', round(min(heights), 3), '..', round(max(heights), 3))
    if preview_dir and os.environ.get('PREVIEW') and os.environ['PREVIEW'] in clip_name:
        os.makedirs(preview_dir, exist_ok=True)
        scene.render.engine = 'CYCLES'
        scene.cycles.samples = 12
        scene.render.resolution_x, scene.render.resolution_y = 300, 420
        if scene.world is None:
            scene.world = bpy.data.worlds.new('w')
        scene.world.use_nodes = True
        scene.world.node_tree.nodes['Background'].inputs[0].default_value = (0.75, 0.8, 0.9, 1)
        if 'preview-cam' not in bpy.data.objects:
            cam = bpy.data.objects.new('preview-cam', bpy.data.cameras.new('preview-cam'))
            scene.collection.objects.link(cam)
            sun = bpy.data.objects.new('preview-sun', bpy.data.lights.new('preview-sun', 'SUN'))
            sun.data.energy = 2.5
            sun.rotation_euler = (math.radians(55), 0, math.radians(-40))
            scene.collection.objects.link(sun)
            ground = bpy.data.meshes.new('preview-ground')
            ground.from_pydata([(-4, -4, 0), (4, -4, 0), (4, 4, 0), (-4, 4, 0)], [], [(0, 1, 2, 3)])
            scene.collection.objects.link(bpy.data.objects.new('preview-ground', ground))
        cam = bpy.data.objects['preview-cam']
        scene.camera = cam
        direction = Vector((0.85, -0.6, 0.12)).normalized()  # from its front-left
        cam.location = Vector((0, 0, height * 0.72)) + direction * height * 2.3
        cam.rotation_euler = (-direction).to_track_quat('-Z', 'Y').to_euler()
        for i in range(8):
            scene.frame_set(1 + round(i / 7 * (frames - 1)))
            scene.render.filepath = f'{preview_dir}/{clip_name}-{i}.png'
            bpy.ops.render.render(write_still=True)

with open(out, 'w') as handle:
    json.dump(dict(rate=RATE, clips=result), handle)
print('written', out)
