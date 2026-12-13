/**
 * The edit suite: a page that can draw any frame of a video. frame(n) is a pure function of the timeline, so frames can be
 * rendered in any order by several pages. Footage goes through a WebGL shader (moves, blurs, flashes); type and graphics are
 * HTML with CSS animations whose clock is set by hand.
 */
const T = await (await fetch('/timeline.json')).json();
const $ = (html) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild; };
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (u) => 1 - (1 - clamp(u)) ** 3;
const smooth = (u) => { const x = clamp(u); return x * x * (3 - 2 * x); };
const root = document.getElementById('stage');
await Promise.all([...document.fonts].map((f) => f.load())); // the width of the titles is measured below

// ---------------------------------------------------------------- images (recorded frames and 3D sequences)
const cache = new Map();
async function image(url) {
  // A picture just used goes back to the end of the queue: closing one that this frame still needs stops the render.
  if (cache.has(url)) { const p = cache.get(url); cache.delete(url); cache.set(url, p); return p; }
  const p = fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: ${r.status}`); return r.blob(); }).then((b) => createImageBitmap(b));
  cache.set(url, p);
  if (cache.size > 24) { const [old, bmp] = cache.entries().next().value; cache.delete(old); bmp.then((x) => x.close()).catch(() => {}); }
  return p;
}

// ---------------------------------------------------------------- footage shader
const FRAG = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
uniform sampler2D tex; uniform vec2 size, texSize, center; uniform float scale, rot, zoomBlur, split, gain, sat, vig, slice, seed; uniform vec2 dirBlur, shift;
float hash(float x){ return fract(sin(x * 91.7 + seed) * 43758.5453); }
vec2 map(vec2 p){
  // p: canvas 0..1 -> texture 0..1, cover fit, zoomed around center
  float ca = size.x / size.y, ta = texSize.x / texSize.y;
  vec2 fit = ca > ta ? vec2(1., ta / ca) : vec2(ca / ta, 1.);
  vec2 q = p - .5 + shift;
  float c = cos(rot), s = sin(rot);
  q = vec2(q.x * c - q.y * s * size.y / size.x, q.x * s * size.x / size.y + q.y * c);
  vec2 half_ = fit / scale * .5;
  vec2 mid = clamp(center, half_, 1. - half_);
  vec2 t = mid + q * fit / scale;
  return 1. - abs(1. - abs(t)); // mirror outside the picture: no black edges in shakes and whips
}
vec3 pick(vec2 p){ return texture(tex, map(p)).rgb; }
void main(){
  vec2 p = uv;
  if (slice > 0.) { float row = floor(p.y * 22.); if (hash(row) < slice) p.x += (hash(row + 7.) - .5) * .22 * slice; }
  vec3 c = vec3(0.);
  float amount = length(dirBlur) + zoomBlur;
  if (amount > .0005) {
    const int N = 20;
    for (int i = 0; i < N; i++) { float k = (float(i) + .5) / float(N) - .5; c += pick(p + dirBlur * k + (p - .5) * zoomBlur * k); }
    c /= float(N);
  } else if (split > 0.) { vec2 d = vec2(split, 0.); c = vec3(pick(p + d).r, pick(p).g, pick(p - d).b); }
  else c = pick(p);
  float l = dot(c, vec3(.2126, .7152, .0722));
  c = mix(vec3(l), c, sat);
  c = mix(c, c * c * (3. - 2. * c), .28); // gentle contrast curve
  vec2 v = (uv - .5) * vec2(1., 1.15);
  c *= 1. - vig * smoothstep(.28, .85, length(v));
  o = vec4(c * gain, 1.);
}`;
const VERT = `#version 300 es
in vec2 a; out vec2 uv; void main(){ uv = vec2(a.x, 1. - a.y); gl_Position = vec4(a * 2. - 1., 0., 1.); }`;

class Footage {
  constructor(w, h) {
    this.el = document.createElement('canvas');
    this.el.width = w; this.el.height = h;
    const gl = (this.gl = this.el.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, alpha: false }));
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
    const p = (this.p = gl.createProgram());
    gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(p); gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.bindAttribLocation(p, 0, 'a'); gl.vertexAttribPointer(gl.getAttribLocation(p, 'a'), 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const ext = gl.getExtension('EXT_texture_filter_anisotropic');
    if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    this.u = new Proxy({}, { get: (c, k) => (c[k] ??= gl.getUniformLocation(p, k)) });
  }
  draw(img, f) {
    const { gl, u } = this;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.viewport(0, 0, this.el.width, this.el.height);
    gl.uniform2f(u.size, this.el.width, this.el.height); gl.uniform2f(u.texSize, img.width, img.height);
    gl.uniform2f(u.center, f.cx ?? 0.5, f.cy ?? 0.5); gl.uniform2f(u.shift, f.sx ?? 0, f.sy ?? 0); gl.uniform2f(u.dirBlur, f.bx ?? 0, f.by ?? 0);
    for (const [k, d] of [['scale', 1], ['rot', 0], ['zoomBlur', 0], ['split', 0], ['gain', 1], ['sat', 1.1], ['vig', 0.35], ['slice', 0], ['seed', 0]]) gl.uniform1f(u[k], f[k] ?? d);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}

// ---------------------------------------------------------------- type and graphics
const anim = (name, dur, delay, easing = 'cubic-bezier(.2,.9,.25,1)') => `animation:${name} ${dur}s ${easing} ${delay.toFixed(3)}s both;`;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** A line of a headline never wraps: the type gets smaller until the widest line fits. */
function fit(head, room = 940) {
  if (!head) return;
  const wide = Math.max(...[...head.querySelectorAll('.line')].map((l) => { l.style.cssText += 'display:inline-block;white-space:nowrap'; const w = l.offsetWidth; l.style.display = ''; return w; }));
  if (wide > room) head.style.fontSize = `${Math.floor(parseFloat(getComputedStyle(head).fontSize) * room / wide)}px`;
}

function headline(s) {
  const size = s.headSize ?? (s.head.length > 2 ? 150 : 176);
  let k = 0;
  const step = s.headStep ?? 0.085;
  const lines = s.head.map((line) => `<div class="line">${line.map((x) => `<span class="word ${x.k ?? ''}" style="${anim('slam', 0.34, s.headAt + step * k++)}"><span>${esc(x.w)}</span></span>`).join(' ')}</div>`).join('');
  const out = s.headOut ? `animation:leave .22s ease-in ${(s.t0 + s.headOut * s.beat).toFixed(3)}s both;` : '';
  return `<div class="head" data-text style="top:${s.headY ?? 300}px;font-size:${size}px;${out}">${lines}</div>`;
}
const lower = (s) => `<div class="lower" data-text style="top:${s.lower.y ?? 1130}px"><i style="${anim('bar', 0.3, s.t0 + (s.lower.at ?? 0) * s.beat)}"></i><b style="${anim('plate', 0.42, s.t0 + (s.lower.at ?? 0) * s.beat + 0.08)}"><em>${esc(s.lower.small)}</em><span>${esc(s.lower.text)}</span></b></div>`;
const list = (s) => `<div class="list" style="top:${s.listY ?? 620}px">${s.list.map((l) => `<div data-text class="${l.bad ? 'bad' : ''}" style="${anim('plate', 0.36, s.t0 + l.at * s.beat)}"><i>${l.icon ?? '✓'}</i><span>${esc(l.text)}</span>${l.value ? `<b>${esc(l.value)}</b>` : ''}</div>`).join('')}</div>`;
const tags = (s) => s.tags.map((g, i) => `<div class="tag ${g.bad ? 'bad' : ''}" data-text style="left:${g.x ?? 70}px;top:${g.y}px;${anim('slam', 0.34, s.t0 + (g.at ?? 0.5) * s.beat + i * 0.06)}">${esc(g.text)}${g.small ? `<small>${esc(g.small)}</small>` : ''}</div>`).join('');

function finder(s) {
  const f = s.finder === true ? {} : s.finder;
  return `<div class="finder" style="${anim('finder', 0.45, s.t0)}"><i class="tl"></i><i class="tr"></i><i class="bl"></i><i class="br"></i><div class="rec"><u></u>${esc(f.text ?? 'REC')}</div><div class="code" data-code></div></div>`;
}

function endCard(s) {
  const c = s.end;
  return `<div class="end">
    <canvas class="seq" data-seq="logo" data-at="${s.t0}" width="1080" height="1920" style="top:-236px;transform:scale(.8);transform-origin:50% 0;mask-image:linear-gradient(90deg,transparent,#000 9%,#000 91%,transparent)"></canvas>
    <div class="ask" data-text>${c.ask.map((l, i) => `<div style="${anim('slam', 0.36, s.t0 + 0.75 + i * 0.1)}">${l.map((x) => (x.k ? `<y>${esc(x.w)}</y>` : esc(x.w))).join(' ')}</div>`).join('')}</div>
    <div class="store" data-text style="${anim('plate', 0.4, s.t0 + 1.15)}"><svg viewBox="0 0 60 66"><path d="M4 3 56 33 4 63Z"/></svg><span><small>${esc(c.small ?? 'PLAY IT NOW')}</small>${esc(c.store ?? 'Free on Google Play')}</span></div>
    ${c.next ? `<div class="next" data-text style="${anim('rise', 0.4, s.t0 + 1.5)}">${esc(c.next)}</div>` : ''}
  </div>`;
}

// ---------------------------------------------------------------- scenes
const scenes = T.scenes.map((s) => {
  const el = $(`<section class="scene ${s.layout ?? 'full'}"></section>`);
  const foot = [];
  const add = (w, h, cls) => { const f = new Footage(w, h); f.el.className = cls; el.append(f.el); foot.push(f); return f; };
  const layout = s.layout ?? 'full';
  if (layout === 'full' || layout === 'end') add(1080, 1920, layout === 'end' ? 'foot dim' : 'foot');
  if (layout === 'phone') {
    const bg = add(270, 480, 'foot back');
    bg.back = true;
    el.append($('<div class="streaks"></div>'));
    const screen = add(1404, 648, 'screen');
    screen.phone = true;
    el.append($(`<canvas class="seq" data-seq="phone_gloss" data-at="${s.phoneFrom ?? s.t0}" data-phone width="1080" height="1920"></canvas>`));
    el.append($(`<canvas class="seq" data-seq="phone" data-at="${s.phoneFrom ?? s.t0}" data-phone width="1080" height="1920"></canvas>`));
  }
  if (layout === 'split') { add(1080, 960, 'half top'); add(1080, 960, 'half low'); el.append($(`<div class="divider" style="${anim('divider', 0.4, s.t0)}"></div>`)); }
  if (layout === 'trio') for (let i = 0; i < 3; i++) { const f = add(480, 1920, `col c${i}`); f.el.style.cssText += anim(i % 2 ? 'colUp' : 'colDown', 0.5, s.t0 + i * 0.07); }
  if (s.shade !== 0 && layout !== 'end') el.append($(`<div class="shade ${s.shade ?? ''}"></div>`));
  if (s.finder) el.append($(finder(s)));
  if (s.focus) el.append($(`<div class="focus" data-focus><i></i><i></i><i></i><i></i><b data-text>${esc(s.focus.text ?? '')}</b></div>`));
  if (s.callout) el.append($(`<div class="callout" data-callout><svg viewBox="0 0 1080 1920"><path/><circle r="13"/></svg><b data-text>${esc(s.callout.text)}</b></div>`));
  if (s.stars) el.append($(`<canvas class="seq" data-seq="${(s.stars.n ?? 5) === 4 ? 'stars_4' : 'stars'}" data-at="${s.t0 + (s.stars.at ?? 0) * s.beat}" width="1080" height="1920" style="top:${(s.stars.y ?? 960) - 960}px"></canvas>`));
  // A 3D element flying over the footage must not pass for something that is in the game.
  if (s.seq) el.append($(`<canvas class="seq" data-seq="${s.seq.name}" data-at="${s.t0 + (s.seq.at ?? 0) * s.beat}" data-rate="${s.seq.rate ?? 1}" width="1080" height="1920" style="top:${s.seq.dy ?? 0}px;transform:scale(${s.seq.scale ?? 1})"></canvas>`));
  if (s.seq) el.append($('<div class="note" data-text>3D graphic, not gameplay</div>'));
  if (s.count) el.append($(`<div class="count" data-text data-count style="top:${s.count.y ?? 900}px"><b>0</b><small>${esc(s.count.unit ?? '/100')}</small></div>`));
  if (s.list) el.append($(list(s)));
  if (s.tags) el.append($(`<div>${tags(s)}</div>`));
  if (s.lower) el.append($(lower(s)));
  if (s.head.length) el.append($(headline(s)));
  if (s.end) el.append($(endCard(s)));
  root.append(el);
  return { s, el, foot, seqs: [...el.querySelectorAll('canvas.seq')] };
});

for (const { el } of scenes) fit(el.querySelector('.head'));

// Above every scene: transition graphics, captions, the series badge.
const bars = $('<div class="bars"><i></i><i></i><i></i></div>');
const iris = $('<canvas class="seq iris" width="1080" height="1920"></canvas>');
const flash = $('<div class="flash"></div>');
const badge = $(`<div class="badge" data-text><b>DAY ${T.day}</b><span>ONE DAY. ONE FEATURE.</span></div>`);
const cap = $('<div class="caption" data-text></div>');
root.append(cap, badge, bars, iris, flash);
const capNodes = T.captions.map((c) => {
  const n = $(`<div class="chunk" style="top:${c.y ?? 1290}px">${c.words.map((w) => `<span>${esc(w.w)}</span>`).join(' ')}</div>`);
  n.hidden = true;
  cap.append(n);
  return n;
});

const seqInfo = Object.fromEntries((T.elements ?? []).map((e) => [e.folder, e]));
const screenPins = T.elements?.some((e) => e.folder === 'phone') ? await (await fetch('/3d/phone/screen.json')).json() : null;
const pinOf = (i) => { const f = (screenPins.frames ?? screenPins)[i]; return { pts: f.corners ?? f.points ?? f, visible: f.visible !== false }; };

/** Places a w×h element on four points (homography as a CSS matrix). */
function pin(el, w, h, p) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = p;
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / det, k = (dx1 * sy - sx * dy1) / det;
  const a = x1 - x0 + g * x1, b = x3 - x0 + k * x3, d = y1 - y0 + g * y1, e = y3 - y0 + k * y3;
  el.style.transform = `matrix3d(${a / w},${d / w},0,${g / w},${b / h},${e / h},0,${k / h},0,0,1,0,${x0},${y0},0,1)`;
}

async function drawSeq(c, t) {
  const name = c.dataset.seq, info = seqInfo[name], g = (c.g ??= c.getContext('2d'));
  if (!info) return -1; // element not rendered yet
  const n = Math.floor((t - Number(c.dataset.at)) * info.fps * Number(c.dataset.rate ?? 1) + 1e-4);
  g.clearRect(0, 0, 1080, 1920);
  if (n < 0) return -1;
  // After the last frame the element breathes back and forth over its final part.
  const tail = Math.min(info.loopFrom ?? info.frames - 40, info.frames - 2), span = info.frames - 1 - tail;
  let i = n;
  if (n >= info.frames) { const q = (n - info.frames) % (span * 2); i = q < span ? info.frames - 1 - q : tail + q - span; }
  g.drawImage(await image(`/3d/${name}/${String(i).padStart(4, '0')}.webp`), 0, 0, 1080, 1920);
  return i;
}

// ---------------------------------------------------------------- one frame
const at = (track, f) => { // smoothed position of the subject
  let x = 0, y = 0, n = 0, on = 1;
  for (let k = -6; k <= 6; k++) { const p = track[clamp(Math.round(f) + k, 0, track.length - 1)]; x += p[0]; y += p[1]; on &= p[2]; n++; }
  return [x / n, y / n, on];
};
const IN = 10 / 60, OUT = 8 / 60;

window.frame = async (n) => {
  const t = n / T.fps, beatLen = 60 / T.bpm;
  const jobs = [];
  for (const [i, sc] of scenes.entries()) {
    const { s, el, foot, seqs } = sc, on = t >= s.t0 - 1e-6 && (t < s.t1 - 1e-6 || (i === scenes.length - 1));
    el.style.display = on ? '' : 'none';
    if (!on) continue;
    const local = t - s.t0, left = s.t1 - t, u = local / (s.t1 - s.t0), next = scenes[i + 1]?.s;
    // ---- camera of the edit
    const z = s.zoom ?? [1, 1.06];
    const base = { scale: z[0] + (z[1] - z[0]) * (s.zoomEase === 'out' ? ease(u) : smooth(u)), seed: n };
    if (s.pulse) { const b = (local / beatLen) % 1; base.scale *= 1 + 0.045 * Math.exp(-b * 7); }
    for (const b of s.shake ?? []) { const d = local - b * s.beat; if (d >= 0 && d < 0.5) { const k = Math.exp(-d * 9); base.sx = (base.sx ?? 0) + Math.sin(d * 95) * 0.016 * k; base.sy = (base.sy ?? 0) + Math.cos(d * 80) * 0.012 * k; base.scale *= 1 + 0.06 * k; base.split = 0.006 * k; } }
    // ---- transitions: the first frames of this scene and the last ones before the next
    const enter = i ? s.enter ?? 'cut' : 'none', leave = next ? next.enter ?? 'cut' : T.loop ?? 'zoom';
    const a = 1 - ease(local / IN), z1 = left < OUT ? (1 - left / OUT) ** 2 : 0;
    if (enter === 'whip' && local < IN) { const d = s.i % 2 ? 1 : -1; base.sx = (base.sx ?? 0) - d * 0.5 * a; base.bx = 0.45 * a; }
    if (enter === 'zoom' && local < IN) { base.scale *= 1 + 0.7 * a; base.zoomBlur = 0.6 * a; }
    if (enter === 'glitch' && local < 0.22) { const k = 1 - local / 0.22; base.slice = 0.75 * k; base.split = 0.022 * k; }
    if (enter === 'flash' && local < IN) base.scale *= 1 + 0.12 * a;
    if (leave === 'whip' && z1) { const d = next.i % 2 ? 1 : -1; base.sx = (base.sx ?? 0) + d * 0.4 * z1; base.bx = 0.45 * z1; }
    if (leave === 'zoom' && z1) { base.scale *= 1 + 0.35 * z1; base.zoomBlur = 0.5 * z1; }
    if (leave === 'glitch' && z1) { base.slice = 0.4 * z1; base.split = 0.012 * z1; }
    // ---- footage
    for (const [k, f] of foot.entries()) {
      const c = s.clips[Math.min(f.back || f.phone ? 0 : k, s.clips.length - 1)];
      const pos = clamp((c.start + local * c.rate) * 60, 0, c.frames - 1), src = Math.floor(pos + 1e-3);
      const look = { ...base };
      if (s.zoomTo && !f.back && !f.phone) {
        const [x, y, ok] = at(s.track, pos), k2 = smooth((local - (s.zoomTo.at ?? 0) * s.beat) / (s.zoomTo.dur ?? 0.7));
        if (ok) { look.scale *= 1 + (s.zoomTo.scale - 1) * k2; look.cx = 0.5 + (x - 0.5) * k2; look.cy = 0.5 + (y - 0.5) * k2; }
      } else if (s.center) { [look.cx, look.cy] = Array.isArray(s.center[0]) ? s.center[k] : s.center; }
      if (s.scales && !f.back) look.scale *= s.scales[k];
      if (f.back) { look.scale = 1.3; look.vig = 0; look.sat = 1.35; look.gain = 0.62; look.bx = look.by = 0; }
      if (f.phone) { look.sx = look.sy = 0; look.rot = 0; look.vig = 0; look.sat = 1.04; look.scale = s.phoneZoom ? 1 + (s.phoneZoom.scale - 1) * smooth((local - s.phoneZoom.at * s.beat) / 0.6) : 1; look.bx = 0; look.zoomBlur = 0; if (s.phoneZoom) [look.cx, look.cy] = s.phoneZoom.center; }
      if (s.layout === 'end') { look.gain = 0.27; look.sat = 0.9; }
      if (s.bw && (s.bw === true || s.bw.includes(k))) { look.sat = 0; look.gain = 1.05; }
      jobs.push(image(`/clip/${c.id}/${src}.jpg`).then((img) => f.draw(img, look)));
    }
    // ---- 3D sequences
    for (const c of seqs) jobs.push(drawSeq(c, t).then((idx) => {
      if (c.dataset.seq !== 'phone') return;
      const screen = foot.find((f) => f.phone).el, p = idx >= 0 ? pinOf(idx) : null;
      screen.style.visibility = p?.visible ? '' : 'hidden';
      if (p) pin(screen, 1404, 648, p.pts);
    }));
    // ---- graphics that follow the picture
    const c0 = s.clips[0], pos = c0 ? (c0.start + local * c0.rate) * 60 : 0;
    const onScreen = (p) => { // position in the source picture -> position in the video, with the zoom of the edit
      const k2 = s.zoomTo ? smooth((local - (s.zoomTo.at ?? 0) * s.beat) / (s.zoomTo.dur ?? 0.7)) : 0, q = s.zoomTo ? at(s.track, pos) : [0.5, 0.5];
      const sc2 = base.scale * (s.zoomTo ? 1 + (s.zoomTo.scale - 1) * k2 : 1), h = 0.5 / sc2;
      const mx = clamp(0.5 + (q[0] - 0.5) * k2, h, 1 - h), my = clamp(0.5 + (q[1] - 0.5) * k2, h, 1 - h);
      return [((p[0] - mx) * sc2 + 0.5) * 1080, ((p[1] - my) * sc2 + 0.5) * 1920];
    };
    const box = el.querySelector('[data-focus]');
    if (box) {
      const d = local - (s.focus.at ?? 1) * s.beat, p = at(s.track, pos), [x, y] = onScreen(p), size = (s.focus.size ?? 260) * (1 + 1.4 * (1 - ease(d / 0.35)));
      const until = s.focus.until ? local < s.focus.until * s.beat : true;
      box.style.display = d >= 0 && p[2] && until ? '' : 'none';
      box.style.cssText += `left:${clamp(x, 160, 920)}px;top:${clamp(y, 300, 1500)}px;width:${size}px;height:${size * (s.focus.tall ?? 1.25)}px;`;
      box.classList.toggle('locked', d > 0.35);
    }
    const call = el.querySelector('[data-callout]');
    if (call) {
      const d = local - (s.callout.at ?? 1) * s.beat, [x, y] = onScreen(at(s.track, pos)), [bx, by] = s.callout.to, k = ease(d / 0.3);
      call.style.display = d >= 0 ? '' : 'none';
      call.querySelector('path').setAttribute('d', `M${x} ${y} L${x + (bx - x) * k} ${y + (by - y) * k}`);
      call.querySelector('circle').setAttribute('cx', x); call.querySelector('circle').setAttribute('cy', y);
      const b = call.querySelector('b'); b.style.left = `${bx}px`; b.style.top = `${by}px`; b.style.opacity = clamp((d - 0.2) / 0.12);
    }
    const num = el.querySelector('[data-count]');
    if (num) { const d = (local - (s.count.at ?? 0) * s.beat) / (s.count.dur ?? 0.9); num.style.display = d >= 0 ? '' : 'none'; num.firstElementChild.textContent = Math.round((s.count.from ?? 0) + (s.count.to - (s.count.from ?? 0)) * ease(d)); num.style.transform = `translateX(-50%) scale(${1 + 0.18 * Math.max(0, 1 - Math.abs(d - 1) * 5)})`; }
    const code = el.querySelector('[data-code]');
    if (code) { const f = n % 60; code.textContent = `00:00:${String(Math.floor(t)).padStart(2, '0')}:${String(f).padStart(2, '0')}`; }
  }
  // ---- over the scenes
  flash.style.opacity = 0; bars.style.display = 'none';
  let wantIris = -1;
  for (const { s } of scenes) {
    if (!s.i) continue;
    const d = t - s.t0;
    if (s.enter === 'flash' && d >= -0.02 && d < 0.2) flash.style.opacity = 0.9 * (1 - d / 0.2) ** 2;
    if (s.enter === 'bars' && Math.abs(d) < 0.3) {
      bars.style.display = '';
      [...bars.children].forEach((b, k) => { b.style.transform = `translateX(${(clamp((d + 0.3) / 0.6 - k * 0.05) * 2 - 1) * -190}%) skewX(-14deg)`; });
    }
    if (s.enter === 'iris' && d > -20 / 60 - 1e-6 && d < 19 / 60) wantIris = Math.round((d + 20 / 60) * 60);
  }
  iris.style.display = wantIris >= 0 ? '' : 'none';
  if (wantIris >= 0) { iris.dataset.seq = 'iris'; iris.dataset.at = 0; jobs.push(drawSeq(iris, wantIris / 60)); }
  // ---- captions
  T.captions.forEach((c, i) => {
    const show = t >= c.t0 - 0.02 && t < c.t1 - 0.02;
    capNodes[i].hidden = !show;
    if (!show) return;
    const k = ease((t - c.t0 + 0.02) / 0.12);
    capNodes[i].style.transform = `translateX(-50%) scale(${0.82 + 0.18 * k})`;
    [...capNodes[i].children].forEach((w, j) => { w.className = t >= c.words[j].t0 - 0.02 && t < (c.words[j + 1]?.t0 ?? c.t1) - 0.02 ? 'now' : t >= c.words[j].t0 ? 'said' : ''; });
  });
  const last = scenes.at(-1).s;
  badge.style.display = last.end && t >= last.t0 ? 'none' : '';
  await Promise.all(jobs);
  for (const x of document.getAnimations()) { x.pause(); x.currentTime = t * 1000; }
  return true;
};

/** Boxes of everything written on screen, for the safe-area and overlap checks. */
window.texts = () => [...document.querySelectorAll('[data-text]')].flatMap((e) => {
  if (!e.offsetParent && getComputedStyle(e).position !== 'fixed') return [];
  const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), boxes = [], fonts = [], text = [];
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    let seen = 1;
    for (let p = n.parentElement; p && e.contains(p); p = p.parentElement) seen *= Number(getComputedStyle(p).opacity);
    const r = document.createRange();
    r.selectNodeContents(n);
    const q = [...r.getClientRects()].filter((x) => x.width > 1 && x.height > 1)
      .map((x) => ({ left: x.left, right: x.right, top: x.top + x.height * 0.2, bottom: x.bottom - x.height * 0.13 })); // the capital letters, not the line
    if (!n.data.trim() || seen < 0.5 || !q.length) continue;
    boxes.push(...q); fonts.push(parseFloat(getComputedStyle(n.parentElement).fontSize)); text.push(n.data.trim());
  }
  if (!boxes.length) return [];
  // A word that is still flying in or out is not measured: only where it rests counts.
  const moving = e.getAnimations({ subtree: true }).some((a) => { const c = a.effect.getComputedTiming(); return c.endTime !== Infinity && c.localTime >= c.delay && c.localTime < c.endTime; });
  const edge = (f, k) => Math.round(f(...boxes.map((x) => x[k])));
  return [{ kind: e.className.split(' ')[0] || e.parentElement.className, text: text.join(' ').slice(0, 60), x0: edge(Math.min, 'left'), y0: edge(Math.min, 'top'), x1: edge(Math.max, 'right'), y1: edge(Math.max, 'bottom'), font: Math.min(...fonts), moving }];
});

/** Cover picture: one frame of a clip, a short title, the series badge. */
window.cover = async () => {
  for (const { el } of scenes) el.style.display = 'none';
  for (const e of [cap, badge, bars, iris, flash]) e.style.display = 'none';
  const c = T.cover, f = new Footage(1080, 1920);
  f.el.className = 'foot';
  const lines = c.lines.map((l) => `<div class="line">${l.map((x) => `<span class="word ${x.k ?? ''}"><span>${esc(x.w)}</span></span>`).join(' ')}</div>`).join('');
  const el = $(`<section class="scene cover"><div class="shade ${(c.y ?? 1010) < 700 ? '' : 'cover'}"></div><div class="finder"><i class="tl"></i><i class="tr"></i><i class="bl"></i><i class="br"></i><div class="rec"><u></u>REC</div></div><div class="head" style="top:${c.y ?? 1010}px;font-size:${c.size ?? 190}px">${lines}</div><div class="cover-day"><b>DAY ${T.day}</b><span>FRAME IT · LIVE SPORTS TV</span></div></section>`);
  el.prepend(f.el);
  root.append(el);
  fit(el.querySelector('.head'), 960);
  f.draw(await image(`/clip/${c.clip}/${c.frame}.jpg`), { scale: c.scale ?? 1.04, cx: c.center?.[0], cy: c.center?.[1], sat: 1.2, gain: 1.08, vig: 0.45 });
};
window.ready = true;
