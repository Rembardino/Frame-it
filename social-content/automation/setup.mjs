// Prepares this computer: dependencies, voice model, fonts and tools. Safe to run again: it only adds what is missing.   npm run setup
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BLENDER, PYTHON, ROOT, RUNTIME, browser, ffmpeg, gameDir, log } from './common.mjs';

const MODELS = [
  ['kokoro.onnx', 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX-timestamped/resolve/main/onnx/model.onnx', '651ea8291843a92276a4a003581a215cb07d15e47dde6fcfb1b768f9a1682054'],
  ['voices.npz', 'https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin', 'bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d'],
];
const sh = (cmd, args, cwd = RUNTIME) => execFileSync(cmd, args, { cwd, stdio: 'inherit', shell: cmd === 'npm' });
const sha = (file) => new Promise((ok, no) => { const h = createHash('sha256'); createReadStream(file).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', no); });

mkdirSync(join(RUNTIME, 'models'), { recursive: true });
if (!existsSync(join(RUNTIME, 'node_modules/playwright'))) {
  writeFileSync(join(RUNTIME, 'package.json'), JSON.stringify({ name: 'frame-it-factory-runtime', private: true, type: 'module', dependencies: { playwright: '1.63.0', three: '0.186.1', vite: '8.3.3' } }));
  sh('npm', ['install', '--no-audit', '--no-fund']);
}
if (!existsSync(PYTHON)) sh('python', ['-m', 'venv', join(RUNTIME, 'venv')]);
try { execFileSync(PYTHON, ['-c', 'import onnxruntime, kokoro_onnx, imageio_ffmpeg, cv2, numpy, scipy, PIL'], { stdio: 'ignore' }); } catch { sh(PYTHON, ['-m', 'pip', 'install', 'onnxruntime', 'kokoro-onnx', 'imageio-ffmpeg', 'opencv-python', 'numpy', 'scipy', 'pillow']); }
for (const [name, url, sum] of MODELS) {
  const file = join(RUNTIME, 'models', name);
  if (!existsSync(file)) {
    log(`downloading ${name}...`);
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    writeFileSync(`${file}.part`, Buffer.from(await r.arrayBuffer()));
    if (await sha(`${file}.part`) !== sum) throw new Error(`${name}: wrong checksum`);
    renameSync(`${file}.part`, file);
  }
}
if (!existsSync(join(ROOT, 'sound-effects/whoosh_fast.wav'))) sh(PYTHON, [join(ROOT, 'automation/sfx.py'), join(ROOT, 'sound-effects')], ROOT);
gameDir();
const chrome = await browser();
log(`ready: ${ffmpeg() ? 'ffmpeg' : ''}, Chrome ${chrome.version()}, ${existsSync(BLENDER) ? 'Blender' : 'no Blender (needed only to render the 3D elements again; set BLENDER=path)'}`);
await chrome.close();
