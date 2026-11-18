import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const mobile = resolve(root, 'mobile');
const require = createRequire(resolve(mobile, 'package.json'));
const { AndroidConfig } = require('expo/config-plugins');
const out = resolve(root, 'artifacts/android-features');
await mkdir(out, { recursive: true });

let manifest;
if (process.argv[2]) {
  const xml = execFileSync('java', ['-jar', resolve(root, 'artifacts/local-build/bundletool-all-1.18.3.jar'),
    'dump', 'manifest', '--bundle', resolve(process.argv[2]), '--module', 'base'], { encoding: 'utf8', windowsHide: true });
  const path = resolve(out, 'bundle-manifest.xml');
  await writeFile(path, xml);
  manifest = await AndroidConfig.Manifest.readAndroidManifestAsync(path);
} else {
  // Exercise Expo's actual plugin chain and orientation defaults, without writing
  // native project files or requiring an Android SDK/WSL build.
  const json = execFileSync(process.execPath, [resolve(mobile, 'node_modules/expo/bin/cli'),
    'config', '--type', 'introspect', '--json'], { cwd: mobile, encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
  const config = JSON.parse(json);
  assert.equal(config.orientation, 'landscape');
  manifest = config._internal.modResults.android.manifest;
  await AndroidConfig.Manifest.writeAndroidManifestAsync(resolve(out, 'expo-manifest.xml'), manifest);
}

const features = (manifest.manifest['uses-feature'] ?? []).filter(feature => feature.$?.['android:name'] === 'android.hardware.screen.landscape');
assert.equal(features.length, 1, 'Declare landscape hardware explicitly once to override Google Play orientation inference');
assert.equal(features[0].$['android:required'], 'false', 'Landscape hardware must be optional for Google Play');
const activity = manifest.manifest.application?.[0]?.activity?.find(activity => activity.$?.['android:name']?.endsWith('.MainActivity'));
assert(activity, 'MainActivity missing');
assert(['landscape', '0'].includes(activity.$['android:screenOrientation']), 'Keep the game in landscape');
console.log(`${process.argv[2] ? 'Signed AAB' : 'Expo prebuild'}: landscape layout retained, landscape hardware explicitly optional`);
