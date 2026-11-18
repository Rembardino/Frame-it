import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const loaderSource = await readFile(new URL('../mobile/services/gameLoader.js', import.meta.url), 'utf8');
const { createGameLoader, GAME_CHUNK_SIZE } = await import('data:text/javascript;base64,' + Buffer.from(loaderSource).toString('base64'));

// Larger than the released 1.0.15 document, with Unicode and script delimiters.
const html = '<!doctype html><head></head><body>' + 'é🏀</script>\\"'.repeat(1500000) + '</body>';
let injected = [], messages = [], written = '', ready = 0, failures = [], timers = new Map(), serial = 0;
const options = {
  html, session: 7, inject: script => injected.push(script), onReady: () => ready++, onFailure: error => failures.push(error),
  schedule: callback => { timers.set(++serial, callback); return serial; }, cancel: id => timers.delete(id),
};
const loader = createGameLoader(options);
const sandbox = { window: { ReactNativeWebView: { postMessage: json => messages.push(JSON.parse(json)) } },
  document: { open() {}, write(text) { written += text; }, close() {} } };
assert(loader.bootstrap.length < 4096);
assert(html.length > 19000000);
runInNewContext(loader.bootstrap.match(/<script>([\s\S]*)<\/script>/)[1], sandbox);
loader.setActive(true);
loader.handle({ type: 'boot-ready', bootSession: 6 });
assert.equal(injected.length, 0, 'Stale WebViews cannot drive the current load');
while (messages.length) {
  const message = messages.shift();
  loader.handle(message);
  const count = injected.length;
  loader.handle(message);
  assert.equal(injected.length, count, 'Duplicate acknowledgements must not skip a chunk');
  while (injected.length) {
    const script = injected.shift();
    assert(script.length <= GAME_CHUNK_SIZE * 6 + 100, 'Every native injection stays bounded');
    runInNewContext(script, sandbox);
  }
}
assert.equal(written, html, 'Reassembly must preserve every character without an HTML prop');
assert.equal(ready, 0, 'Document transfer alone is not game readiness');
loader.handle({ type: 'game-ready', bootSession: 6 });
assert.equal(ready, 0);
loader.handle({ type: 'game-ready', bootSession: 7 });
loader.handle({ type: 'game-ready', bootSession: 7 });
assert.equal(ready, 1);
assert.equal(timers.size, 0);
loader.fail('Renderer exited');
assert.deepEqual(failures, ['Renderer exited'], 'Renderer crashes remain recoverable after startup');
loader.dispose();

// A stalled or empty document yields Retry; background time never triggers it.
failures = [];
const stalled = createGameLoader({ ...options, html: 'small' });
stalled.setActive(true);
stalled.setActive(false);
assert.equal(timers.size, 0);
stalled.setActive(true);
assert.equal(timers.size, 1);
[...timers.values()][0]();
assert.deepEqual(failures, ['Game startup timed out']);
stalled.dispose();
const retry = createGameLoader({ ...options, html: 'small', session: 8 });
retry.setActive(true);
retry.handle({ type: 'game-error', bootSession: 7 });
assert.equal(failures.length, 1, 'Old failures cannot dismiss Retry in a new session');
retry.dispose();
assert.equal(timers.size, 0);
console.log('Native loader: large offline document, acknowledgements, readiness, timeout, background, Retry and renderer failure pass');
