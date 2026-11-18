// Android can silently load an empty document when source.html contains the whole
// game (19 MB in 1.0.15). Only this small bootstrap crosses loadDataWithBaseURL;
// acknowledged chunks assemble the offline document inside the WebView instead.
export const GAME_CHUNK_SIZE = 64 * 1024;
// Cold shader compilation can take over a minute on software-rendered devices.
export const GAME_STARTUP_TIMEOUT = 120000;

export function gameBootstrap(session) {
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;background:#07112b}</style></head><body><script>
(function(){
  var session=${JSON.stringify(session)}, chunks=[], finished=false;
  function post(type,extra){window.ReactNativeWebView.postMessage(JSON.stringify(Object.assign({type:type,bootSession:session},extra)));}
  window.__frameitBoot={
    start:function(){if(!finished)post('boot-ready');},
    push:function(index,text,last){
      if(finished||index!==chunks.length)return;
      chunks.push(text);
      if(!last){post('boot-chunk',{next:chunks.length});return;}
      finished=true;
      try{
        var html=chunks.join('');chunks.length=0;
        window.__frameitBootSession=session;
        delete window.__frameitBoot;
        document.open();document.write(html);document.close();
      }catch(error){post('game-error',{message:String(error)});}
    }
  };
  window.__frameitBoot.start();
})();
</script></body></html>`;
}

export function createGameLoader({ html, session, inject, onReady, onFailure,
  schedule = setTimeout, cancel = clearTimeout }) {
  let next = 0, started = false, done = false, failed = false, disposed = false, active = true, timer;
  const chunks = Math.max(1, Math.ceil(html.length / GAME_CHUNK_SIZE));
  const clear = () => { if (timer !== undefined) cancel(timer); timer = undefined; };
  const fail = reason => {
    if (failed || disposed) return;
    failed = true; done = true; clear(); onFailure(reason);
  };
  const arm = () => {
    clear();
    if (active && !done && !disposed) timer = schedule(() => fail('Game startup timed out'), GAME_STARTUP_TIMEOUT);
  };
  const send = index => {
    const text = html.slice(index * GAME_CHUNK_SIZE, (index + 1) * GAME_CHUNK_SIZE);
    next = index + 1;
    arm();
    inject(`window.__frameitBoot?.push(${index},${JSON.stringify(text)},${next === chunks});true;`);
  };
  return {
    bootstrap: gameBootstrap(session),
    setActive(value) { active = value; arm(); },
    handle(message) {
      if (!['boot-ready', 'boot-chunk', 'game-ready', 'game-error'].includes(message.type)) return false;
      if (disposed || message.bootSession !== session) return true;
      if (message.type === 'game-error') fail(message.message || 'Game script failed');
      else if (done) return true;
      else if (message.type === 'game-ready') {
        if (!started || next !== chunks) return true;
        done = true; clear(); onReady();
      } else if (message.type === 'boot-ready') {
        if (!started) { started = true; send(0); }
      } else if (message.next === next && next < chunks) send(next);
      return true;
    },
    fail,
    dispose() { disposed = true; clear(); },
  };
}
