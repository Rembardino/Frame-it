"""Single entry point for the 3D elements.

  blender --background --factory-startup --python social-content/blender/render.py -- <element> [--frames a-b] [--preview]

<element>: phone, phone_gloss, logo, stars, stars_4, iris, drone, tvcam, balls
--frames : 12, 10-40 or 0,8,21 (default: everything)
--preview: 40 % size PNGs in the temporary folder, nothing is written to the repo (--full: same at full size)
"""
import importlib
import os
import sys
import time

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
import kit

MODULE = {'phone_gloss': 'phone', 'stars_4': 'stars'}


def main(argv):
    name = argv[0]
    preview = '--preview' in argv
    t0 = time.time()
    module = importlib.import_module(MODULE.get(name, name))
    scene = module.build(name)
    frames = range(scene.frame_start, scene.frame_end + 1)
    if '--frames' in argv:
        spec = argv[argv.index('--frames') + 1]
        if '-' in spec:
            a, b = spec.split('-')
            frames = range(int(a), int(b) + 1)
        else:
            frames = [int(x) for x in spec.split(',')]
    r = scene.render
    if preview:
        out = os.path.join(kit.TMP, name)
        r.resolution_percentage = 100 if '--full' in argv else 40
        scene.eevee.taa_render_samples = 16
        r.image_settings.file_format, r.image_settings.compression = 'PNG', 15
    else:
        out = os.path.join(kit.OUT, name)
        os.makedirs(kit.SCENES, exist_ok=True)
        bpy.context.preferences.filepaths.save_version = 0
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(kit.SCENES, name + '.blend'), compress=True)
    os.makedirs(out, exist_ok=True)
    print(f'[{name}] built in {time.time() - t0:.1f} s', flush=True)
    t0 = time.time()
    for n, f in enumerate(frames):
        if hasattr(module, 'quality') and not preview:
            scene.eevee.taa_render_samples, scene.eevee.motion_blur_steps = module.quality(f)
        scene.frame_set(f)
        r.filepath = os.path.join(out, f'{f:04d}')
        bpy.ops.render.render(write_still=True)
        if n in (0, 4) or n % 50 == 49:
            print(f'[{name}] frame {f}: {(time.time() - t0) / (n + 1):.2f} s/frame on average', flush=True)
    print(f'[{name}] done: {len(frames)} frames, {(time.time() - t0) / len(frames):.2f} s/frame', flush=True)


main(sys.argv[sys.argv.index('--') + 1:])
