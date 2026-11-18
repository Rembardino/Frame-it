import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import gameHtml from '../mobile/generated/game.js';

const { createGameLoader } = await import('data:text/javascript;base64,' + Buffer.from(await readFile(new URL('../mobile/services/gameLoader.js', import.meta.url), 'utf8')).toString('base64'));
const browser = await chromium.launch({ headless: true, ...(existsSync(chromium.executablePath()) ? {} : { channel: 'msedge' }) });
const context = await browser.newContext({ viewport: { width: 960, height: 540 } });
try {
  for (const [session, sport, language] of [[0, 'calcio', 'it'], [1, 'basket', null]]) {
    const page = await context.newPage(), errors = [], unexpected = [];
    page.on('pageerror', error => errors.push(error.message));
    const query = `?sport=${sport}${language ? '&lang=' + language : ''}`;
    let success, failure;
    const ready = new Promise((resolve, reject) => { success = resolve; failure = reject; });
    const loader = createGameLoader({
      session, html: gameHtml.replace('<head>', () => `<head><script>history.replaceState(null,'',${JSON.stringify(query)});</script>`),
      inject: script => { page.evaluate(script).catch(failure); }, onReady: success, onFailure: failure,
    });
    await page.exposeFunction('nativeMessage', data => loader.handle(JSON.parse(data)));
    await page.addInitScript(() => { window.ReactNativeWebView = { postMessage: data => { void window.nativeMessage(data); } }; });
    await page.route('**/*', route => {
      if (route.request().url() === 'https://frameit.local/') return route.fulfill({ contentType: 'text/html', body: loader.bootstrap });
      unexpected.push(route.request().url());
      return route.abort();
    });
    try {
      loader.setActive(true);
      await page.goto('https://frameit.local/');
      await ready;
      const state = await page.evaluate(() => ({
        sport: new URLSearchParams(location.search).get('sport'),
        language: document.documentElement.lang, savedLanguage: localStorage.getItem('frameit.language'),
        origin: location.origin, canvas: document.querySelectorAll('canvas').length,
        canStart: !document.getElementById('start-btn').disabled,
        storage: localStorage.getItem('startup-test-save'),
      }));
      assert.equal(state.sport, sport);
      assert.equal(state.language, 'it');
      assert.equal(state.savedLanguage, 'it');
      assert.equal(state.origin, 'https://frameit.local');
      assert(state.canStart && state.canvas > 0, 'Game-ready requires the loaded game and rendered scene');
      if (session) assert.equal(state.storage, 'preserved', 'Reloading sports must keep existing saves');
      await page.evaluate(() => localStorage.setItem('startup-test-save', 'preserved'));
      assert.deepEqual(unexpected, [], 'Startup must stay offline');
      assert.deepEqual(errors, []);
      console.log(`${sport}: chunked startup, first frame, language and saved origin pass (${gameHtml.length} characters)`);
    } finally { loader.dispose(); await page.close(); }
  }
} finally { await browser.close(); }
