// Shared paths, tools and helpers of the content factory.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ROOT = fileURLToPath(new URL('../', import.meta.url)); // social-content/
export const REPO = join(ROOT, '..');
export const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
export const save = (file, data) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n'); };
export const CONFIG = json(join(ROOT, 'config/factory.json'));
export const BRAND = json(join(ROOT, 'config/brand.json'));

// Heavy things (dependencies, models, game snapshot, temporary files) live outside OneDrive.
export const RUNTIME = join(process.env.LOCALAPPDATA ?? join(process.env.HOME, '.cache'), 'frame-it-factory');
export const TMP = join(RUNTIME, 'tmp');
export const PYTHON = join(RUNTIME, 'venv/Scripts/python.exe');
export const BLENDER = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe';
export const rec = (id) => join(ROOT, 'gameplay-recordings', id);
export const dayDir = (day) => join(ROOT, 'output', `day-${String(day).padStart(3, '0')}`);

const runtimeRequire = () => createRequire(pathToFileURL(join(RUNTIME, 'package.json')));
/** A package installed in the runtime folder (playwright, vite). */
export const dep = async (name) => { const m = await import(pathToFileURL(runtimeRequire().resolve(name))); return m.chromium || m.createServer ? m : m.default; };

let ffmpegPath;
export function ffmpeg() {
  return ffmpegPath ??= execFileSync(PYTHON, ['-c', 'import imageio_ffmpeg as f; print(f.get_ffmpeg_exe())'], { encoding: 'utf8' }).trim();
}

export function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], ...opts });
    let out = '', err = '';
    p.stdout?.on('data', (d) => { out += d; });
    p.stderr?.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => (code ? reject(new Error(`${cmd} exited with ${code}\n${(err || out).slice(-1500)}`)) : resolve(out + err)));
  });
}
export const python = (script, ...args) => run(PYTHON, [join(ROOT, 'automation', script), ...args.map(String)], { env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });

/** ffmpeg fed with images on stdin; write(buffer) respects back-pressure. */
export function encoder(args) {
  const p = spawn(ffmpeg(), ['-y', '-loglevel', 'error', ...args], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
  let err = '';
  p.stderr.on('data', (d) => { err += d; });
  p.stdin.on('error', () => {}); // the exit code below tells the story
  const done = new Promise((res, rej) => p.on('close', (c) => (c ? rej(new Error(`ffmpeg ${c}: ${err.slice(-800)}`)) : res())));
  done.catch(() => {});
  return { write: (buf) => new Promise((res) => (p.stdin.write(buf) ? res() : p.stdin.once('drain', res))), end: () => { p.stdin.end(); return done; }, kill: () => p.kill() };
}

/** The game, exactly as in the Git reference of config/factory.json ("worktree" = the files on disk now). */
export function gameDir(ref = CONFIG.gameRef) {
  if (ref === 'worktree') return REPO;
  const sha = execFileSync('git', ['rev-parse', '--short', ref], { cwd: REPO, encoding: 'utf8' }).trim();
  const dir = join(RUNTIME, `game-${sha}`);
  if (!existsSync(join(dir, 'index.html'))) {
    mkdirSync(dir, { recursive: true });
    const tar = join(TMP, `${sha}.tar`);
    mkdirSync(TMP, { recursive: true });
    execFileSync('git', ['archive', '-o', tar, ref, '--', 'src', 'index.html', 'package.json', 'tsconfig.json', 'vite.config.ts', 'public'], { cwd: REPO });
    execFileSync('C:/Windows/System32/tar.exe', ['-xf', tar, '-C', dir]);
    rmSync(tar);
  }
  return dir;
}

/** The repo's own node_modules may be cloud-only files of OneDrive: the live code uses the three.js of the runtime folder. */
export const ownThree = (root) => (root === REPO ? { resolve: { alias: [
  { find: /^three$/, replacement: join(RUNTIME, 'node_modules/three/build/three.module.js') },
  { find: /^three\/addons\//, replacement: `${join(RUNTIME, 'node_modules/three/examples/jsm')}/` },
  { find: /^three\/examples\/jsm\//, replacement: `${join(RUNTIME, 'node_modules/three/examples/jsm')}/` },
] } } : {});

/** Vite dev server on the game folder (nothing is written there). */
export async function serveGame(ref) {
  const { createServer } = await dep('vite');
  const root = gameDir(ref);
  const server = await createServer({
    root, configFile: false, base: './', logLevel: 'error', cacheDir: join(RUNTIME, 'vite-cache'),
    // three.js draws random ids while it renders: they must not consume the match's dice, or filming would change the match.
    optimizeDeps: { exclude: ['three'] },
    ...ownThree(root),
    plugins: [{ name: 'three-own-dice', transform: (code, id) => (id.includes('three.core') ? code.replaceAll('Math.random() * 0xffffffff', '(globalThis.__uuid = (Math.imul(globalThis.__uuid ?? 1, 1664525) + 1013904223) >>> 0)') : null) }],
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null, fs: { strict: false } },
  });
  await server.listen();
  return { url: `http://127.0.0.1:${server.httpServer.address().port}/`, close: () => server.close() };
}

/** Headless Chrome with the real GPU. */
export async function browser() {
  const { chromium } = await dep('playwright');
  return chromium.launch({ headless: true, channel: CONFIG.browser, args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--force-color-profile=srgb', '--disable-background-timer-throttling', '--autoplay-policy=no-user-gesture-required'] });
}

export function log(...parts) {
  const line = `${new Date().toISOString().slice(0, 19)} ${parts.join(' ')}`;
  console.log(parts.join(' '));
  mkdirSync(join(ROOT, 'logs'), { recursive: true });
  appendFileSync(join(ROOT, 'logs/factory.log'), line + '\n');
}
