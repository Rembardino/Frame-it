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


floor = lowest()
result = []
for clip_name, clip in CLIPS.items():
    frames = max(2, round(clip['seconds'] * RATE) + 1)
    action = bpy.data.actions.new(clip_name)
    rig.animation_data_create()
    rig.animation_data.action = action
    hips = rig.pose.bones['Hips']
    previous = {}
    # 1. Key poses. World rotation of a bone = (its parents' turns) x (its own turn) x rest; Blender wants it relative to the posed parent.
    for u, key in clip['keys']:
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
    result.append(dict(id=clip_name, group=clip['group'], since=clip.get('since', 5), retired=clip.get('retired'), hits=clip.get('hits'), replaces=clip.get('replaces', False), duration=clip['seconds'], contact=clip['contact'] * clip['seconds'], frames=frames, bones=names, quats=quats, hip=hip_track))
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
