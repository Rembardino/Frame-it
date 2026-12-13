/**
 * Runs INSIDE the game page (injected by record.mjs). It never changes the rules of the game: it replaces the clock,
 * the dice and the sound card with repeatable ones, and drives the camera like a player (or like the in-game drone) would.
 *
 * window.__F: boot(shot) -> seek(shot) -> startAudio() -> frame(k) ... -> audio()
 */
window.__stage = ({ seed, seconds, lang }) => {
  localStorage.setItem('frameit.mode', 'expert');
  localStorage.setItem('frameit.tutorial.v2', 'done');
  localStorage.setItem('frameit.sound.v2', 'on');
  localStorage.setItem('frameit.language', lang);

  const STEP = 16.666; // ms: one simulation step per frame, always the same size, so a seed always plays the same match
  const F = (window.__F = { now: 0, speed: 1, log: [], results: [] });

  // Seeded dice.
  let state = seed;
  F.reseed = () => { state = seed; };
  Math.random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let x = Math.imul(state ^ (state >>> 15), 1 | state);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };

  // Virtual clock: requestAnimationFrame callbacks wait for tick().
  let queue = [];
  window.requestAnimationFrame = (cb) => queue.push(cb);
  window.cancelAnimationFrame = () => {};
  performance.now = () => F.now;
  const seen = new WeakMap();
  F.tick = () => {
    F.now += STEP * F.speed;
    const q = queue;
    queue = [];
    for (const cb of q) cb(F.now);
  };
  /** CSS animations and transitions of the game's interface follow the virtual clock too. */
  F.syncCss = () => {
    for (const a of document.getAnimations()) {
      if (!seen.has(a)) { seen.set(a, F.now); a.pause(); }
      const end = a.effect.getComputedTiming().endTime, t = F.now - seen.get(a);
      if (t >= end) a.finish(); else a.currentTime = t;
    }
  };

  // Sound card: the game's own synthesizer plays into an offline context that stops at every video frame.
  let ctx = null, ready = null;
  const RATE = 48000;
  window.AudioContext = function () { ctx = new OfflineAudioContext(2, Math.ceil((seconds + 1) * RATE), RATE); return ctx; };
  F.startAudio = () => {
    if (!ctx) new window.AudioContext(); // menus: the game has not started its sound yet
    window.frameit.audio.setMuted(false); // not only the flag: the game built its mixer with the volume at zero
    F.gate = ctx.suspend(0).catch(() => ctx.suspend(128 / RATE));
    ready = ctx.startRendering();
  };
  F.frame = async (k, fps) => {
    await F.gate;
    F.advance();
    F.syncCss();
    F.gate = ctx.suspend((k + 1) / fps);
    ctx.resume();
    return F.info();
  };
  /** 16-bit PCM, base64. */
  F.audio = async (length) => {
    await F.gate;
    ctx.resume();
    const buf = await ready, n = Math.round(length * RATE), out = new Int16Array(n * 2);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < n; i++) out[i * 2 + c] = Math.max(-1, Math.min(1, d[i] ?? 0)) * 32767;
    }
    const bytes = new Uint8Array(out.buffer);
    let s = '';
    for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return btoa(s);
  };

  /** Called once the models are loaded. */
  F.boot = async (shot) => {
    const { CONFIG } = await import('/src/config.ts');
    const road = await import('/src/sim/sports/cyclingRoute.ts');
    const g = window.frameit, { director, secrets, cam, stage, drone, match: m, hud } = g;
    const V = stage.camera.position.constructor, sim = m.sportSimulation, sport = shot.sport;
    if (!shot.replay) CONFIG.replay.enabled = false;
    F.g = g;
    const showResult = hud.showResult;
    hud.showResult = function (r) {
      F.results.push({ t: m.time, id: r.id, label: r.label, category: r.category, stars: r.result?.stars, score: Math.round(r.result?.score ?? 0), points: r.points });
      return showResult.call(this, r);
    };
    g.audio.muted = true; // silent while the match is fast-forwarded

    // Drawing only when needed: the rest is fast simulation.
    const { renderer } = stage, render = renderer.render.bind(renderer);
    let drawing = false;
    renderer.render = (scene, camera) => {
      if (rig) placeCamera(camera);
      if (drawing) render(scene, camera);
      else { scene.updateMatrixWorld(); camera.updateMatrixWorld(); }
    };
    F.draw = (on) => { drawing = on; };

    // ------------------------------------------------------------ events
    const wants = (id) => !shot.events || shot.events.some((p) => id.startsWith(p));
    const known = new Map();
    const current = () => (shot.secret ? secrets.active.find((s) => s.plan.id === shot.secret)
      : director.active.find((e) => (shot.events ? wants(e.def.id) : e.def.category === 'main')));
    function track() {
      for (const e of [...director.active, ...secrets.active]) {
        if (!known.has(e)) {
          const item = { id: e.def?.id ?? e.plan.id, start: m.time, score0: [...m.score], n: F.log.length };
          known.set(e, item);
          F.log.push(item);
        }
        const item = known.get(e);
        item.decisive = e.tracker.moment.decisive;
        item.label = e.label ?? e.plan?.label;
        item.end = m.time;
        item.score1 = [...m.score];
      }
    }

    // ------------------------------------------------------------ who the camera looks at
    const center = (list) => list.reduce((v, a) => v.add(a.pos), new V()).divideScalar(list.length);
    const live = () => m.actors.filter((a) => a.active);
    function focusPoint(name) {
      const e = F.event ?? current();
      if (name === 'secret') { const a = secrets.active[0]?.actors ?? F.lastSecret; if (secrets.active[0]) F.lastSecret = a; if (secrets.active[0] || !F.lastFocus) F.lastFocus = a?.length ? center(a).add(new V(0, 0.9, 0)) : m.ball.pos.clone(); return F.lastFocus.clone(); }
      if (name === 'pair') return center([m.actors[0], m.actors[1]]).setY(1.15);
      if (name === 'peloton') { const r = [...sim.riders].sort((a, b) => b.s - a.s)[0], p = road.roadAt(r.s - 1.5); return p.setY(p.y + 1); }
      if (name === 'golfer') { const a = live().sort((a, b) => a.pos.distanceTo(m.ball.pos) - b.pos.distanceTo(m.ball.pos))[0]; return a.pos.clone().setY(a.pos.y + 1); }
      if (name === 'animal') { const x = m.fauna.list.findLast((a) => !shot.rig?.species || a.species === shot.rig.species), p = x && m.fauna.at(x, 0, m.time); if (p?.visible) F.lastAnimal = p.pos.clone().setY(p.pos.y + 0.7); if (F.lastAnimal) return F.lastAnimal.clone(); }
      const actor = e?.roles?.get(name);
      if (actor) return actor.pos.clone().setY(actor.pos.y + 1.1);
      const b = m.ball.pos.clone();
      return b.setY(Math.max(b.y, 0.6));
    }
    const attackDir = () => { const e = F.event; return e?.attack === 1 ? -1 : 1; };

    // ------------------------------------------------------------ cinematic rig: what the in-game drone can do, flown perfectly
    // az: degrees around the subject (0 = from the player's side of the field, 90 = from the goal being attacked), el: height angle, dist: metres.
    let rig = null, focus = null, t0 = 0, span = 1;
    const ease = (u) => u * u * (3 - 2 * u);
    const key = (v, u) => {
      if (!Array.isArray(v)) return v;
      const x = Math.min(0.99999, Math.max(0, u)) * (v.length - 1), i = Math.floor(x);
      return v[i] + (v[i + 1] - v[i]) * ease(x - i);
    };
    F.useRig = (on) => { rig = on && shot.rig && !shot.pilot ? shot.rig : null; if (!shot.pilot) focus = null; t0 = F.out; span = shot.seconds; };
    const rigPos = new V();
    function placeCamera(camera) {
      const u = (F.out - t0) / span;
      const want = focusPoint(rig.focus ?? 'ball');
      if (rig.mix) want.lerp(focusPoint(rig.mix[0]), rig.mix[1]);
      if (rig.lockY !== undefined) want.y = rig.lockY;
      focus = focus ? focus.lerp(want, 1 - Math.exp(-(STEP / 1000) * F.speed * (rig.follow ?? 7))) : want.clone();
      const dir = attackDir();
      if (rig.at) {
        // Fixed spot, like a photographer: [x towards the attacked goal, height, z towards the player's side].
        camera.position.set(rig.at[0] * dir, rig.at[1], rig.at[2]);
      } else {
        const az = key(rig.az ?? 0, u) * Math.PI / 180, el = key(rig.el ?? 12, u) * Math.PI / 180, dist = key(rig.dist ?? 8, u);
        let base = 0;
        if (rig.behind) {
          // Golf: 0 = behind the player on the line of the shot. Cycling: 0 = in front of the riders.
          const d = sport === 'golf' ? new V(sim.pin.x - m.ball.pos.x, 0, sim.pin.z - m.ball.pos.z) : road.roadDir(Math.max(...sim.riders.map((r) => r.s)));
          F.heading = F.heading === undefined || !sim.shot ? Math.atan2(d.x, d.z) : F.heading;
          base = F.heading + (sport === 'golf' ? Math.PI : 0);
        }
        if (rig.facing) { const a = (secrets.active[0]?.actors ?? F.lastSecret ?? [])[0]; if (a && F.facing === undefined) F.facing = Math.atan2(Math.cos(a.heading), Math.sin(a.heading)); base = F.facing ?? 0; }
        if (rig.inward) base = F.inward ??= Math.atan2(-focus.x, -focus.z); // from the middle of the ring towards the ropes
        const a = rig.behind || rig.facing || rig.inward ? base + az : az * dir;
        camera.position.set(focus.x + Math.sin(a) * Math.cos(el) * dist, focus.y + Math.sin(el) * dist, focus.z + Math.cos(a) * Math.cos(el) * dist);
        if (!rig.behind && !rig.free) drone.box.clampPoint(camera.position, camera.position);
      }
      if (sport === 'ciclismo') camera.position.y = Math.max(camera.position.y, road.terrainHeight(camera.position.x, camera.position.z) + 0.7);
      camera.position.y = Math.max(camera.position.y, 0.25);
      camera.up.set(Math.sin((key(rig.roll ?? 0, u) * Math.PI) / 180), 1, 0);
      camera.lookAt(focus.x, focus.y + key(rig.lift ?? 0, u), focus.z);
      camera.up.set(0, 1, 0);
      camera.fov = key(rig.fov ?? 35, u);
      camera.updateProjectionMatrix();
    }

    // ------------------------------------------------------------ the pilot: flies the game's real drone with its two sticks
    const inverseExpo = (v) => Math.sign(v) * (Math.abs(v) < 0.02 ? 0 : 0.08 + 0.92 * Math.min(1, Math.abs(v)) ** 0.62);
    const ghost = stage.camera.clone(), lastWant = new V();
    let flying = false;
    function pilot(dt) {
      if (!flying) {
        if (!drone.active) drone.toggle();
        drone.speedMode = 'sport'; drone.paint();
        document.querySelectorAll('.dzone').forEach((z) => z.classList.add('on'));
        flying = true;
      }
      const keep = rig;
      rig = shot.rig;
      ghost.position.copy(stage.camera.position);
      placeCamera(ghost);
      rig = keep;
      const want = ghost.position, pos = stage.camera.position;
      const v = want.clone().sub(pos).multiplyScalar(shot.grip ?? 2.2);
      if (lastWant.lengthSq()) v.add(want.clone().sub(lastWant).divideScalar(Math.max(dt, 1e-4)).clampLength(0, 40));
      lastWant.copy(want);
      const W = CONFIG.pitch.length, top = (DRONE ? CONFIG.camera.droneSpeed : CONFIG.camera.droneSpeed * Math.max(0.35, W / 60)) * 1.7, climb = DRONE ? 0.35 : 0.7;
      v.divideScalar(top);
      const y = cam.yaw * Math.PI / 180, clamp = (x) => inverseExpo(Math.max(-1, Math.min(1, x)));
      drone.right.x = clamp(v.x * Math.cos(y) + v.z * Math.sin(y));
      drone.right.y = clamp(v.x * Math.sin(y) - v.z * Math.cos(y));
      drone.left.y = clamp(v.y / climb);
      const a = cam.anglesTo(focus.clone().add(new V(0, key(shot.rig.lift ?? 0, (F.out - t0) / span), 0)));
      const dyaw = wrap(a.yaw - cam.yaw);
      drone.left.x = 0;
      const k = 1 - Math.exp(-dt * (shot.rate ?? 6));
      cam.setView({ yaw: cam.yaw + dyaw * k, pitch: cam.pitch + (a.pitch - cam.pitch) * k, fov: key(shot.rig.fov ?? 42, (F.out - t0) / span) });
      const knobs = document.querySelectorAll('.dzone .dbase span'), turn = Math.max(-1, Math.min(1, dyaw / 12));
      if (knobs.length === 2) {
        knobs[0].style.transform = `translate(${turn * 30}px, ${-drone.left.y * 30}px)`;
        knobs[1].style.transform = `translate(${drone.right.x * 30}px, ${-drone.right.y * 30}px)`;
      }
    }
    const DRONE = sport === 'golf' || sport === 'ciclismo';

    // ------------------------------------------------------------ the robot player: pans and zooms with the game's own camera
    const wrap = (a) => ((a % 360) + 540) % 360 - 180;
    if (shot.fly || sport === 'golf' || sport === 'ciclismo') { drone.box.min.set(-5000, 0.3, -5000); drone.box.max.set(5000, 3000, 5000); }
    function player(dt) {
      const e = current(), pos = stage.camera.position, b = m.ball.pos;
      let ideal = e?.tracker.last?.ideal ?? director.focusTracker()?.last?.ideal, rate = shot.rate ?? 5;
      if (ideal) ideal = { ...ideal, fov: ideal.fov * (shot.wide ?? 1) };
      if (sport === 'golf') {
        const d = new V(sim.pin.x - b.x, 0, sim.pin.z - b.z).normalize();
        if (sim.shot) pos.set(b.x - d.x * 9 + d.z * 3, b.y + 2.2, b.z - d.z * 9 - d.x * 3);
        else pos.set(b.x - d.x * 7 + d.z * 2.6, 2.6, b.z - d.z * 7 - d.x * 2.6);
        ideal = { ...cam.anglesTo(b.clone().addScaledVector(d, 30).setY(sim.shot ? b.y - 5 : 3.6)), fov: 50 }; rate = 60;
      } else if (sport === 'ciclismo') {
        const s = Math.max(...sim.riders.map((r) => r.s)), p = road.roadAt(s + 9), d = road.roadDir(s + 9), lead = road.roadAt(s - 2);
        pos.set(p.x - d.z * 2.4, 0, p.z + d.x * 2.4).setY(Math.max(p.y, road.terrainHeight(pos.x, pos.z)) + 1.7);
        ideal = { ...cam.anglesTo(lead.setY(lead.y + 0.9)), fov: 30 }; rate = 60;
      }
      if (shot.miss) { // a beginner's framing, for before/after videos
        ideal = { yaw: cam.yaw + Math.sin(F.now / 420) * 0.5 + 0.04, pitch: -9 + Math.sin(F.now / 700) * 3, fov: 46 }; rate = 4;
      }
      if (!ideal) { const a = cam.autoTarget?.(); if (a) ideal = { ...cam.anglesTo(a), fov: cam.fov }; }
      const k = 1 - Math.exp(-dt * rate);
      if (ideal) cam.setView({ yaw: cam.yaw + wrap(ideal.yaw - cam.yaw) * k, pitch: cam.pitch + (ideal.pitch - cam.pitch) * k, fov: cam.fov * (ideal.fov / cam.fov) ** k });
    }

    const project = (p) => { const q = p.clone().project(stage.camera); return [+(q.x * 0.5 + 0.5).toFixed(4), +(0.5 - q.y * 0.5).toFixed(4), q.z < 1 ? 1 : 0]; };
    F.out = 0;
    F.info = () => ({
      t: +m.time.toFixed(3), rel: F.event ? +(m.time - F.event.tracker.moment.decisive).toFixed(3) : null, speed: F.speed,
      ball: project(m.ball.pos), focus: project(focusPoint(shot.rig?.focus ?? (shot.secret ? 'secret' : 'ball'))),
      score: [...m.score], cut: m.cuts,
    });
    const speedAt = (rel) => {
      const r = shot.ramp;
      if (!r) return 1;
      if (rel <= r[0][0]) return r[0][1];
      for (let i = 1; i < r.length; i++) if (rel < r[i][0]) { const u = ease((rel - r[i - 1][0]) / (r[i][0] - r[i - 1][0])); return r[i - 1][1] + (r[i][1] - r[i - 1][1]) * u; }
      return r[r.length - 1][1];
    };
    /** One video frame. */
    F.advance = () => {
      if (F.event) F.speed = speedAt(m.time - F.event.tracker.moment.decisive);
      F.out += 1 / 60;
      F.ui?.();
      F.step();
    };
    let forced = false;
    const near = () => { const e = current(); return shot.at !== undefined ? m.time > shot.at - 6 : e && m.time > e.tracker.moment.decisive - (shot.takeoff ?? 7); };
    F.step = () => {
      const dt = (STEP / 1000) * F.speed;
      if (shot.force && !forced && m.time >= (shot.force.after ?? 6) && m.phase === 'play' && !director.active.length) { forced = true; m.startSetPiece(shot.force.kind, shot.force.team ?? 0); }
      if (shot.pilot && (flying || DRONE || near())) pilot(dt); else player(dt);
      F.tick();
      track();
    };

    // The wanted events come first when their moment is right (they are all part of the normal game).
    if (shot.events && !shot.natural) for (const d of director.library) if (wants(d.id) && d.weight > 0) d.weight = 1000;

    // Menus: a script of taps, with a visible fingertip.
    if (shot.ui) {
      const css = document.createElement('style');
      css.textContent = `.f-tap{position:fixed;z-index:99999;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;background:rgba(255,255,255,.4);border:2px solid #fff;box-shadow:0 4px 18px rgba(0,0,0,.5);pointer-events:none;animation:f-tap .55s both}
        @keyframes f-tap{0%{transform:scale(1.9);opacity:0}45%{transform:scale(1);opacity:1}60%{transform:scale(.72);opacity:1}100%{transform:scale(1.5);opacity:0}}`;
      document.head.append(css);
      const todo = shot.ui.map((x) => ({ ...x }));
      F.ui = () => {
        for (const x of todo) {
          const el = x.done ? null : document.querySelector(x.tap ?? x.scroll);
          if (!el) continue;
          if (x.tap) {
            if (!x.shown && F.out >= x.t - 0.3) {
              x.shown = true;
              const r = el.getBoundingClientRect(), d = document.createElement('div');
              d.className = 'f-tap'; d.style.left = `${r.left + r.width / 2}px`; d.style.top = `${r.top + r.height / 2}px`;
              document.body.append(d);
            }
            if (F.out >= x.t) { x.done = true; el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); el.click(); }
          } else if (F.out >= x.t) {
            x.from ??= el.scrollTop;
            const u = Math.min(1, (F.out - x.t) / x.dur);
            el.scrollTop = x.from + x.by * ease(u);
            if (u === 1) x.done = true;
          }
        }
      };
    }

    if (shot.toFinish) for (let i = 0; i < 400 * 60 && sim.toFinish > shot.toFinish; i++) m.update(1 / 60);
    if (shot.droneBattery) { CONFIG.camera.droneBattery = shot.droneBattery; drone.battery = shot.droneBattery; }
    F.sim = { m, sim, director, secrets, current };
  };

  /** Fast-forward to `before` seconds ahead of the decisive instant of the wanted event (or to a match time). */
  F.seek = (shot, limit = 170) => {
    const { m, current } = F.sim;
    let skip = shot.nth ?? 0, last = null;
    F.draw(false);
    for (let i = 0; i < limit * 60; i++) {
      F.step();
      if (shot.ui) { if (i > 30) return { t: 0, id: 'menu' }; continue; }
      if (shot.at !== undefined) { if (m.time >= shot.at) return { t: m.time }; continue; }
      const e = current();
      if (e && e !== last) { last = e; if (skip-- > 0) { last.skip = true; } }
      if (e && !e.skip && m.time >= e.tracker.moment.decisive - (shot.before ?? 2)) {
        F.event = e;
        return { t: m.time, decisive: e.tracker.moment.decisive, rel: m.time - e.tracker.moment.decisive, id: e.def?.id ?? e.plan.id };
      }
    }
    return null;
  };
};
