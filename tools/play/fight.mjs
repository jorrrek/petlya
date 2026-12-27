// node tools/play/fight.mjs <part> [args]   - a scripted player that fights through real input and measures.
//   soak [fights=5] [first=0] | two | net [0|80|150] | death [1|2] | touch [844|667] | speed [desk|phone] | looks [kind]
// Starts its own server (PLAYGROUND=1, free port) and Chrome, stops both. PLAY_ROOT picks the built project to test.
// Test cheats: teleport via {t:'wake'}, hero health refilled where noted, a silent second socket ("reaper") that
// finishes long fights and watches the server's view of the enemies.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import WebSocket from 'ws';
import { ROOT, WORK, launch, sleep, startServer } from './harness.mjs';

process.env.PLAYGROUND = '1';
const from = (f) => import(path.join(ROOT, f));
const { FOES, KINDS, strikeTouches } = await from('shared/foes.js');
const { collide } = await from('shared/world.js');

const OUT = path.join(WORK, 'out');
fs.mkdirSync(OUT, { recursive: true });
export const ARENA = { x: 230, z: 230 }; // no wild packs within 100 m, some rocks and trees 6-18 m around
const DESK = { width: 1280, height: 720 };
const PHONE = { 844: { width: 844, height: 390, dpr: 3, touch: true }, 667: { width: 667, height: 375, dpr: 2, touch: true } };
const save = (name, data) => fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify(data, null, 1));
const say = (...a) => console.log(...a);
const pct = (list, q) => { const s = [...list].sort((a, b) => a - b); return s.length ? +s[Math.floor((s.length - 1) * q)].toFixed(3) : null; };
const stat = (l) => ({ n: l.length, median: pct(l, 0.5), p95: pct(l, 0.95), max: pct(l, 1) });

// ---------- what runs inside the page ----------

const BOOT = `(() => {
  // Every sound source that was started and has not ended.
  window.__snd = { live: 0, loops: 0, total: 0 };
  const P = window.AudioScheduledSourceNode?.prototype, start = P?.start;
  if (start) P.start = function (...a) { const loop = this.loop; __snd.total++; loop ? __snd.loops++ : __snd.live++; this.addEventListener('ended', () => loop ? __snd.loops-- : __snd.live--); return start.apply(this, a); };
})()`;

const TOOLS = `(() => {
  const g = window.game, p = g.player, V = g.hero.group.position.constructor;
  const alive = (o) => o.track.length && !o.hidden && !o.dead && o.act !== 4;
  const T = window.T = {
    alive,
    screen(x, z, y) { const s = g.eye.screen(new V(x, y ?? g.eye.focus.y, z)); return [s.x, s.y]; },
    snap() {
      const f = p.fighter, me = g.me, b = document.querySelector('.death button:not(:disabled)'), r = b?.getBoundingClientRect();
      return {
        t: performance.now() / 1000, mode: g.mode, x: me.x, z: me.z, face: me.face, hp: f.hp, scar: f.scar, act: f.act, hand: f.hand, drum: f.drum.length, roll: me.roll, heals: f.heals,
        foes: [...g.foes.all.values()].filter(alive).map((o) => ({ id: o.id, kind: o.kind, x: o.x, z: o.z, r: o.k.r, act: o.act, t: o.t, wind: o.wind, hp: o.hp, scr: T.screen(o.x, o.z) })),
        bullets: p.danger.bullets.filter((b) => !b.passed).map((b) => ({ x: b.x + b.dx * b.gone, z: b.z + b.dz * b.gone, dx: b.dx, dz: b.dz })),
        steed: { x: g.steed.x, z: g.steed.z }, death: r ? [r.x + r.width / 2, r.y + r.height / 2] : null, online: g.net.online,
      };
    },
    go(x, z) {
      g.net.send({ t: 'wake' });
      Object.assign(g.me, { x, z, vx: 0, vz: 0, roll: 0 });
      Object.assign(g.steed, { x: x + 3, z, v: 0 });
      g.eye.jump(x, z);
    },
    summon(kind, n, x, z) { g.net.send({ t: 'summon', kind, n, x, z, awake: true }); },
    heal() { const f = p.fighter; if (f.act !== 'down') { f.hp = 100; f.scar = 0; f.heals = 3; } },
    clean() {
      let objects = 0; g.scene.traverse(() => objects++);
      const m = g.renderer.info.memory;
      return { heap: +(performance.memory.usedJSHeapSize / 1048576).toFixed(1), geometries: m.geometries, textures: m.textures, programs: g.renderer.info.programs.length, objects, dom: document.getElementsByTagName('*').length, bars: document.querySelectorAll('.foe').length, foes: g.foes.all.size, trails: T.openTrails.size, sounds: __snd.live, loops: __snd.loops, bullets: p.danger.bullets.length };
    },
    openTrails: new Set(),
    lastBack: 0,
  };
  const back = p.back.bind(p);
  p.back = (s) => { T.lastBack = performance.now(); back(s); };
  const trail = g.fx.trail.bind(g.fx);
  g.fx.trail = (o) => { const t = trail(o), end = t.end.bind(t); T.openTrails.add(t); t.end = () => { T.openTrails.delete(t); end(); }; return t; };
})()`;

/** Watches every frame for things that should never happen. */
const MONITOR = `(() => {
  const g = window.game, T = window.T;
  const M = window.M = { frames: 0, nan: [], stuck: [], frozen: [], slide: {}, air: [], overlap: 0, overlapHero: 0, foeFrames: 0, jumps: [], walls: [], long: [] };
  const seen = new Map();
  let last = performance.now() / 1000, actName = null, actAt = 0, actSaid = false, wallAt = 0;
  const gaitWeight = (o) => {
    const b = o.body.anim.base;
    const names = o.kind === 'coyote' ? ['Walk', 'Gallop'] : [...new Set([o.body.names.walk, o.body.names.jog, o.body.names.sprint])];
    return names.reduce((s, n) => s + (b[n]?.parts.at(-1).getEffectiveWeight() ?? 0), 0);
  };
  const bad = (...v) => v.some((x) => !Number.isFinite(x));
  const tick = () => {
    requestAnimationFrame(tick);
    const now = performance.now() / 1000, dt = now - last, me = g.me, f = g.player.fighter, c = g.eye.camera.position;
    last = now;
    M.frames++;
    if (bad(me.x, me.z, me.vx, me.vz, me.face, f.hp, c.x, c.y, c.z) && M.nan.length < 20) M.nan.push({ who: 'hero/camera', x: me.x, z: me.z, hp: f.hp });
    if (f.act !== actName || f.act === 'down') { actName = f.act; actAt = now; actSaid = false; }
    else if (actName && !actSaid && now - actAt > 2.2) { actSaid = true; M.stuck.push({ act: actName, t: f.t, stop: f.stop, mode: g.mode }); }
    const list = [...g.foes.all.values()].filter(T.alive);
    for (const o of list) {
      M.foeFrames++;
      if (bad(o.x, o.z, o.face, o.hp, o.body.group.position.y)) { if (M.nan.length < 20) M.nan.push({ who: o.kind, x: o.x, z: o.z }); continue; }
      let s = seen.get(o.id);
      if (!s) seen.set(o.id, (s = { x: o.x, z: o.z, stillAt: now, t: 0, act: o.act, said: false }));
      const d = Math.hypot(o.x - s.x, o.z - s.z), gap = Math.hypot(o.x - me.x, o.z - me.z);
      if (d > 0.6) M.jumps.push({ kind: o.kind, d: +d.toFixed(2), dt: +(dt * 1000).toFixed(0), act: o.act });
      if (d > 0.01 || o.act !== 0 || !o.awake || gap > 20) { s.stillAt = now; s.said = false; }
      else if (now - s.stillAt > 4 && !s.said) { s.said = true; M.frozen.push({ kind: o.kind, gap: +gap.toFixed(1), x: o.x, z: o.z }); }
      // Moving over the ground while the legs do not walk.
      if (dt < 0.06 && d / dt > 1.2 && d < 0.6 && o.act !== 3) {
        const strike = o.act >= 10 ? o.k.strikes[o.act - 10] : null;
        const covered = o.body.anim.stack.reduce((c, l) => c * (1 - l.k * (l.legs ?? 1)), 1);
        if (gaitWeight(o) < 0.3 || (o.kind !== 'coyote' && covered < 0.3)) {
          const key = o.kind + ':' + (strike ? strike.move + (o.t < o.wind ? ':windup' : ':after') : 'act' + o.act);
          const e = (M.slide[key] ??= { frames: 0, metres: 0, top: 0 });
          e.frames++; e.metres += d; e.top = Math.max(e.top, d / dt);
        }
      }
      // A blow swung where nobody is.
      if (o.act >= 10 && s.t < o.wind && o.t >= o.wind && s.act === o.act) {
        const st = o.k.strikes[o.act - 10];
        if (st.shape !== 'gun') {
          const who = [me, ...[...g.crowd.values()].map((c) => c.hero.group.position)];
          const near = Math.min(...who.map((w) => Math.hypot(o.x - w.x, o.z - w.z)));
          M.air.push({ kind: o.kind, move: st.move, near: +near.toFixed(2), reach: +(st.reach + Math.abs(st.go[1]) * st.cut).toFixed(2) });
        }
      }
      for (const q of list) if (q.id > o.id && Math.hypot(o.x - q.x, o.z - q.z) < (o.k.r + q.k.r) * 0.75) M.overlap++;
      if (gap < o.k.r + 0.1) M.overlapHero++;
      Object.assign(s, { x: o.x, z: o.z, t: o.t, act: o.act });
    }
    if (now - wallAt > 0.25) { wallAt = now; for (const o of list) M.walls.push([o.kind, +o.x.toFixed(2), +o.z.toFixed(2)]); }
  };
  requestAnimationFrame(tick);
})()`;

// ---------- a world of our own ----------

async function world(name, { pages = [DESK], delay = 0, jitter = 0, stall = 0, uncapped = false, names = ['Ада', 'Борис'] } = {}) {
  const saves = path.join(WORK, `saves-${name}`);
  fs.rmSync(saves, { recursive: true, force: true });
  const server = await startServer({ saves });
  const link = delay ? await proxy(server.port, delay, jitter, stall) : null;
  const url = link?.url ?? server.url;
  const browsers = [], list = [], reapers = [];
  const w = {
    server, link, url, pages: list,
    async reaper() { const r = await makeReaper(server.port); reapers.push(r); return r; },
    async close() {
      for (const r of reapers) r.close();
      for (const b of browsers) await b.close();
      link?.close();
      await server.stop();
    },
  };
  try {
    for (const [i, size] of pages.entries()) {
      const b = await launch({ profile: `${name}-${i}`, uncapped });
      browsers.push(b);
      const page = await b.page(size);
      await page.send('Page.addScriptToEvaluateOnNewDocument', { source: BOOT });
      await page.join(url, { name: names[i], body: i ? 'm' : 'f' });
      await page.evaluate(TOOLS);
      list.push(page);
    }
  } catch (e) { await w.close(); throw e; }
  return w;
}

/** TCP proxy that holds every chunk for delay +- jitter each way, keeping order; `stall` of them 400 ms more. */
async function proxy(port, delay, jitter, stall) {
  const socks = new Set();
  let dead = false;
  const pipe = (a, b) => {
    const q = [];
    let last = 0, timer = null;
    const pump = () => {
      timer = null;
      while (q.length && q[0].at <= performance.now() + 0.5) { const { d } = q.shift(); if (!b.destroyed) b.write(d); }
      if (q.length) timer = setTimeout(pump, q[0].at - performance.now());
    };
    a.on('data', (d) => {
      let at = performance.now() + delay + (Math.random() * 2 - 1) * jitter + (Math.random() < stall ? 400 : 0);
      at = last = Math.max(at, last);
      q.push({ at, d });
      timer ??= setTimeout(pump, at - performance.now());
    });
    a.on('close', () => setTimeout(() => b.destroy(), delay));
    a.on('error', () => {});
  };
  const srv = net.createServer((c) => {
    if (dead) return c.destroy();
    const s = net.connect(port, '127.0.0.1');
    for (const x of [c, s]) { socks.add(x); x.on('close', () => socks.delete(x)); }
    pipe(c, s); pipe(s, c);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${srv.address().port}/`,
    cut() { dead = true; for (const s of socks) s.destroy(); },
    mend() { dead = false; },
    close() { this.cut(); srv.close(); },
  };
}

/** A second player lying down: nobody hunts him, but he sees every enemy and may strike them from 30 m. */
async function makeReaper(port) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
  let at = { x: ARENA.x, z: ARENA.z + 150 }, foes = [];
  const state = () => [at.x, at.z, 0, 1, at.x, at.z, 0, 0, 0, 0, 0, 0, 0, 0];
  ws.on('message', (raw) => { const m = JSON.parse(raw); if (m.t === 'w') foes = m.f.map(([id, k, x, z, , act, , , hp, , , awake]) => ({ id, kind: KINDS[k], x, z, act, hp, hunting: !!awake })); });
  const out = (m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
  out({ t: 'join', token: 'reaper-' + 'x'.repeat(20), name: 'Жнец', body: 'm' });
  const beat = setInterval(() => out({ t: 's', s: state() }), 100);
  return {
    get foes() { return foes; },
    move(x, z) { at = { x, z }; out({ t: 'wake' }); out({ t: 's', s: state() }); },
    strike(f) { const dx = f.x - at.x, dz = f.z - at.z, d = Math.hypot(dx, dz) || 1; out({ t: 'hit', f: f.id, h: { by: 'blade', step: 3, charge: 1, back: true, ride: 1 }, dx: dx / d, dz: dz / d }); },
    close() { clearInterval(beat); ws.close(); },
  };
}

/** Teleports, then waits until the server stops refusing our steps: it charges every jump (also a death) against the speed budget. */
async function go(page, x, z) {
  await page.evaluate(`T.go(${x}, ${z})`);
  await settle(page);
}
const settle = async (page) => { await sleep(700); await page.waitFor('performance.now() - T.lastBack > 500', 90000); };

// ---------- the scripted player ----------
export { world, hands, go };

const CODES = { KeyW: ['w', 87], KeyA: ['a', 65], KeyS: ['s', 83], KeyD: ['d', 68], KeyQ: ['q', 81], KeyF: ['f', 70], KeyH: ['h', 72], Digit1: ['1', 49], Space: [' ', 32], ShiftLeft: ['Shift', 16] };

function hands(page) {
  const held = new Set();
  let mouse = { x: 640, y: 360, down: false };
  const key = (code, down) => { const [k, vk] = CODES[code]; return page.send('Input.dispatchKeyEvent', { type: down ? 'rawKeyDown' : 'keyUp', code, key: k, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk }); };
  const m = (type, x, y, buttons, button = 'none') => page.send('Input.dispatchMouseEvent', { type, x, y, buttons, button, clickCount: button === 'none' ? 0 : 1 });
  const h = {
    async tap(code, ms = 50) { await key(code, true); await sleep(ms); await key(code, false); },
    async walk(dx, dz) {
      const want = new Set(), l = Math.hypot(dx, dz);
      if (l > 0.01) { if (dx / l > 0.38) want.add('KeyD'); if (dx / l < -0.38) want.add('KeyA'); if (dz / l > 0.38) want.add('KeyS'); if (dz / l < -0.38) want.add('KeyW'); }
      for (const k of [...held]) if (!want.has(k)) { held.delete(k); await key(k, false); }
      for (const k of want) if (!held.has(k)) { held.add(k); await key(k, true); }
    },
    async aim([x, y]) { mouse.x = Math.max(2, Math.min(1278, x)); mouse.y = Math.max(2, Math.min(718, y)); await m('mouseMoved', mouse.x, mouse.y, mouse.down ? 1 : 0); },
    async press() { if (mouse.down) return; mouse.down = true; await m('mousePressed', mouse.x, mouse.y, 1, 'left'); },
    async release() { if (!mouse.down) return; mouse.down = false; await m('mouseReleased', mouse.x, mouse.y, 0, 'left'); },
    async click(ms = 50) { await h.press(); await sleep(ms); await h.release(); },
    async rest() { await h.walk(0, 0); await h.release(); },
  };
  return h;
}

const reachOf = (f) => FOES[f.kind].strikes[f.act - 10];
/** A strike or bullet about to arrive. */
function threat(s) {
  for (const f of s.foes) {
    if (f.act < 10) continue;
    const st = reachOf(f), d = Math.hypot(f.x - s.x, f.z - s.z), left = f.wind - f.t;
    if (st && st.shape !== 'gun' && left > -0.02 && left < 0.2 && d < st.reach + st.go[1] * st.cut + 0.4) return f;
  }
  for (const b of s.bullets) {
    const along = (s.x - b.x) * b.dx + (s.z - b.z) * b.dz, side = Math.abs((s.x - b.x) * b.dz - (s.z - b.z) * b.dx);
    if (along > 0 && along < 6 && side < 0.8) return { x: s.x - b.dz, z: s.z + b.dx };
  }
  return null;
}

/** A keyboard-and-mouse player. opts: roll (dodge), guns, heavy. */
function fighterBot(page, { roll = true, guns = true, heavy = true } = {}) {
  const h = hands(page);
  let target = null, swings = 0, holdUntil = 0, rolledAt = 0, swappedAt = 0, gunAt = 0;
  return {
    hands: h,
    async step() {
      const s = await page.evaluate('T.snap()'), now = Date.now();
      if (s.act === 'down' || !s.foes.length) { await h.rest(); return s; }
      const dist = (f) => Math.hypot(f.x - s.x, f.z - s.z);
      let f = s.foes.find((o) => o.id === target);
      const nearest = s.foes.reduce((a, b) => (dist(b) < dist(a) ? b : a));
      if (!f || dist(nearest) < dist(f) - 2) { f = nearest; target = f.id; }
      const d = dist(f), dx = f.x - s.x, dz = f.z - s.z, danger = roll && threat(s);
      if (danger && now - rolledAt > 700 && s.mode === 'foot') {
        rolledAt = now;
        await h.release(); holdUntil = 0;
        const ax = s.x - danger.x, az = s.z - danger.z;
        await h.walk(ax - az * 0.8, az + ax * 0.8);
        await h.tap('Space', 30);
        return s;
      }
      await h.aim(f.scr);
      if (holdUntil) { if (now > holdUntil) { holdUntil = 0; await h.release(); } await h.walk(d > 2 ? dx : 0, d > 2 ? dz : 0); return s; }
      if (s.hp < 45 && s.heals > 0 && d > 4 && !s.act) await h.tap('Digit1');
      if (s.hand === 'gun') {
        if (!s.drum || (d < 1.8 && now - gunAt > 900)) { await h.tap('KeyQ'); swappedAt = now; }
        else { await h.walk(d > 9 ? dx : 0, d > 9 ? dz : 0); if (now - gunAt > 420 && s.foes.length) { gunAt = now; await h.click(); } }
        return s;
      }
      if (guns && s.drum >= 3 && now - swappedAt > 2500 && d > 1.2) { await h.tap('KeyQ'); swappedAt = now; gunAt = 0; return s; }
      if (d - f.r > 2.6) await h.walk(dx, dz);
      else {
        await h.walk(0, 0);
        swings++;
        if (heavy && swings % 6 === 0) { await h.press(); holdUntil = now + 750; } else await h.click(40);
      }
      return s;
    },
    async run(ms, until) {
      const end = Date.now() + ms;
      let s;
      while (Date.now() < end) { s = await this.step(); if (until?.(s)) break; await sleep(35); }
      await h.rest();
      return s;
    },
  };
}

const PACK = { coyote: 4, gunman: 2, cutter: 2, dead: 5, brute: 1 };
const ORDER = Object.keys(PACK);
const gc = async (page) => { await page.send('HeapProfiler.enable'); await page.send('HeapProfiler.collectGarbage'); };

// ---------- 1. soak ----------

export async function soak(count = 5, first = 0) {
  const w = await world(`soak${first}`), [page] = w.pages;
  const reaper = await w.reaper(), fights = [], walls = [];
  try {
    await go(page, ARENA.x, ARENA.z);
    await sleep(1500);
    await page.evaluate(MONITOR);
    const bot = fighterBot(page);
    await gc(page);
    const before = await page.evaluate('T.clean()');
    for (let i = 0; i < count; i++) {
      const kind = ORDER[(first + i) % ORDER.length], a = (first + i) * 2.1, started = Date.now();
      await page.evaluate('T.heal()');
      await go(page, ARENA.x + Math.sin(a) * 4, ARENA.z + Math.cos(a) * 4);
      await sleep(300);
      await page.evaluate(`T.summon('${kind}', ${PACK[kind]}, ${ARENA.x + Math.sin(a) * 4}, ${ARENA.z + Math.cos(a) * 4 - 9})`);
      await sleep(500);
      let s, came = false, reaped = false, deaths = 0, lastHit = 0, minHp = 100, whistled = false;
      while (Date.now() - started < 60000) {
        s = await bot.step();
        minHp = Math.min(minHp, s.hp);
        if (s.hp < 40 && s.act !== 'down') await page.evaluate('T.heal()');
        if (s.death) { deaths++; await bot.hands.aim(s.death); await bot.hands.click(); await sleep(1500); await go(page, ARENA.x, ARENA.z); }
        came ||= s.foes.length > 0;
        if (came && !s.foes.length) break;
        if (!came && Date.now() - started > 4000) break;
        // Every sixth fight goes to the saddle for a while.
        if (i % 6 === 3 && !whistled && came) { whistled = true; await saddle(page, bot); }
        if (Date.now() - started > (kind === 'brute' ? 14000 : 18000) && Date.now() - lastHit > 250) {
          if (!reaped) { reaped = true; reaper.move(ARENA.x, ARENA.z + 27); await sleep(200); }
          lastHit = Date.now();
          for (const f of reaper.foes) if (f.act !== 4) reaper.strike(f);
        }
        await sleep(35);
      }
      await bot.hands.rest();
      if (reaped) reaper.move(ARENA.x, ARENA.z + 150);
      await sleep(900);
      await gc(page);
      const c = await page.evaluate('T.clean()');
      const row = { fight: first + i, kind, came, secs: +((Date.now() - started) / 1000).toFixed(1), reaped, deaths, minHp: Math.round(minHp), left: s.foes.length, ...c };
      fights.push(row);
      say(`soak ${row.fight} ${kind} ${row.secs}s${reaped ? ' reaped' : ''} left=${row.left} heap=${c.heap} geo=${c.geometries} tex=${c.textures} obj=${c.objects} dom=${c.dom} bars=${c.bars} foes=${c.foes} trails=${c.trails} snd=${c.sounds}`);
    }
    await go(page, ARENA.x, ARENA.z + 40);
    await sleep(29000); // bodies are kept 25 s
    await gc(page);
    const after = await page.evaluate('T.clean()');
    const M = await page.evaluate('M');
    for (const [kind, x, z] of M.walls) { const p = { x, z }; if (collide(p, FOES[kind].r - 0.12)) walls.push({ kind, x, z, depth: +Math.hypot(p.x - x, p.z - z).toFixed(2) }); }
    const air = {};
    for (const a of M.air) { const e = (air[`${a.kind}:${a.move}`] ??= { swings: 0, inAir: 0, worst: 0 }); e.swings++; if (a.near > a.reach + 0.8) { e.inAir++; e.worst = Math.max(e.worst, +(a.near - a.reach).toFixed(1)); } }
    for (const e of Object.values(M.slide)) { e.metres = +e.metres.toFixed(1); e.top = +e.top.toFixed(1); }
    const result = { fights, before, after, errors: page.errors, frames: M.frames, foeFrames: M.foeFrames, nan: M.nan, stuck: M.stuck, frozen: M.frozen, slide: M.slide, air, overlapFoes: M.overlap, overlapHero: M.overlapHero, jumps: M.jumps.length, jumpMax: Math.max(0, ...M.jumps.map((j) => j.d)), wallSamples: M.walls.length, inWall: walls.length, wallExamples: walls.slice(0, 5), serverLog: w.server.log.slice(0, 800) };
    save(`soak${first}`, result);
    say(JSON.stringify({ ...result, fights: fights.length }));
    return result;
  } finally { await w.close(); }
}

/** Whistle, walk to the horse, mount, ride through the pack swinging, dismount. */
async function saddle(page, bot) {
  const h = bot.hands;
  await h.rest();
  await h.tap('KeyH');
  let s;
  for (let i = 0; i < 100; i++) {
    s = await page.evaluate('T.snap()');
    if (Math.hypot(s.steed.x - s.x, s.steed.z - s.z) < 2.8) break;
    await h.walk(s.steed.x - s.x, s.steed.z - s.z);
    await sleep(50);
  }
  await h.walk(0, 0);
  await h.tap('KeyF');
  await sleep(600);
  for (let i = 0; i < 60; i++) {
    s = await page.evaluate('T.snap()');
    if (s.mode !== 'riding' || !s.foes.length) break;
    const f = s.foes[0];
    await h.walk(f.x - s.x, f.z - s.z);
    await h.aim(f.scr);
    if (Math.hypot(f.x - s.x, f.z - s.z) < 3.5) await h.click(40);
    if (s.hp < 40) await page.evaluate('T.heal()');
    await sleep(60);
  }
  await h.rest();
  if ((await page.evaluate('T.snap()')).mode !== 'foot') await h.tap('KeyF');
}

// ---------- 2. two players ----------

const WITNESS = `(() => {
  const g = window.game, T = window.T, now = () => performance.timeOrigin + performance.now();
  const W = window.W = { hp: [], dead: [], sent: [], got: [], strikes: [], hits: [], own: [] };
  const last = new Map(), acts = new Map();
  const send = g.net.send.bind(g.net), deed = g.net.deed.bind(g.net);
  g.net.send = (m) => { if (m.t === 'hit') W.hits.push({ t: now(), f: m.f }); send(m); };
  g.net.deed = (...d) => { W.sent.push({ t: now(), name: d[0] }); deed(...d); };
  const o = [...g.crowd.values()][0];
  const wrap = (m, name) => { const f = o.hero[m].bind(o.hero); o.hero[m] = (...a) => { const n = name(...a); if (n) W.got.push({ t: now(), name: n }); return f(...a); }; };
  wrap('strike', () => 'swing'); wrap('roll', () => 'roll'); wrap('fall', () => 'down'); wrap('hold', () => 'charge'); wrap('flinch', () => 'hurt'); wrap('thrown', () => 'hurt'); wrap('mount', () => 'mount');
  wrap('play', (clip) => (clip === 'Pistol_Shoot' ? 'shot' : clip === 'Consume' ? 'heal' : null));
  let ownAct = null, held = 0;
  const tick = () => {
    requestAnimationFrame(tick);
    const f = g.player.fighter;
    if (f.act !== ownAct) { ownAct = f.act; W.own.push({ t: now(), act: f.act }); }
    for (const e of g.foes.all.values()) {
      const dead = !!e.dead || e.act === 4, was = last.get(e.id) ?? { hp: 1, dead: false };
      if (Math.abs(e.hp - was.hp) > 0.001) W.hp.push({ t: now(), id: e.id, hp: e.hp });
      if (dead && !was.dead) W.dead.push({ t: now(), id: e.id });
      last.set(e.id, { hp: e.hp, dead });
      if (e.act >= 10 && acts.get(e.id) !== e.act && !dead) {
        const off = (p) => Math.abs(Math.atan2(Math.sin(Math.atan2(p.x - e.x, p.z - e.z) - e.face), Math.cos(Math.atan2(p.x - e.x, p.z - e.z) - e.face)));
        const a = off(g.me), b = off(o.hero.group.position);
        if (Math.abs(a - b) > 0.35) W.strikes.push({ t: now(), id: e.id, me: a < b });
      }
      acts.set(e.id, e.act);
    }
  };
  requestAnimationFrame(tick);
  // The remote body: is a raised weapon left hanging after its owner has put it away?
  W.remoteRaised = () => !!(o.hero.raised && o.hero.anim.stack.includes(o.hero.raised) && !o.hero.raised.leaving);
})()`;

export async function two() {
  const w = await world('two', { pages: [DESK, DESK] }), [a, b] = w.pages;
  try {
    await Promise.all(w.pages.map((p, i) => go(p, ARENA.x + (i ? 3 : -3), ARENA.z)));
    await sleep(1500);
    for (const p of w.pages) await p.evaluate(WITNESS);
    const bots = w.pages.map((p) => fighterBot(p));
    await a.evaluate(`T.summon('cutter', 2, ${ARENA.x}, ${ARENA.z - 9}); T.summon('coyote', 3, ${ARENA.x - 4}, ${ARENA.z - 10}); T.summon('gunman', 2, ${ARENA.x + 4}, ${ARENA.z - 11})`);
    await sleep(600);
    const run = (bot, page, ms) => (async () => {
      const end = Date.now() + ms;
      while (Date.now() < end) { const s = await bot.step(); if (s.hp < 40) await page.evaluate('T.heal()'); await sleep(35); }
      await bot.hands.rest();
    })();
    await Promise.all(bots.map((bot, i) => run(bot, w.pages[i], 22000)));
    await sleep(1500);
    const [A, B] = await Promise.all(w.pages.map((p) => p.evaluate('W')));
    await a.screenshot(path.join(OUT, 'two-a.jpg'));
    await b.screenshot(path.join(OUT, 'two-b.jpg'));
    const lag = (X, Y) => X.hp.map((e) => { const y = Y.hp.find((o) => o.id === e.id && o.hp <= e.hp + 0.011); return y ? Math.abs(y.t - e.t) / 1000 : null; });
    const lags = [...lag(A, B), ...lag(B, A)];
    const dead = A.dead.map((e) => { const y = B.dead.find((o) => o.id === e.id); return y ? (y.t - e.t) / 1000 : null; });
    const count = (l) => l.reduce((m, e) => ((m[e.name] = (m[e.name] ?? 0) + 1), m), {});
    const late = (sent, got) => {
      const out = {};
      for (const name of new Set(sent.map((e) => e.name))) {
        const s = sent.filter((e) => e.name === name), g = got.filter((e) => e.name === name), l = [];
        for (const e of s) { const m = g.find((o) => o.t >= e.t - 20 && o.t < e.t + 800 && !o.used); if (m) { m.used = 1; l.push((m.t - e.t) / 1000); } }
        out[name] = { sent: s.length, seen: g.length, matched: l.length, lag: pct(l, 0.5) };
      }
      return out;
    };
    const result = {
      hp: { changes: lags.length, neverSeen: lags.filter((v) => v === null).length, lag: stat(lags.filter((v) => v !== null)), over500ms: lags.filter((v) => v > 0.5).length },
      deaths: { a: A.dead.length, b: B.dead.length, lag: dead },
      aSeenByB: late(A.sent, B.got), bSeenByA: late(B.sent, A.got), gotA: count(A.got), gotB: count(B.got),
      enemiesStrikeAt: { a: A.strikes.filter((s) => s.me).length, b: A.strikes.filter((s) => !s.me).length },
    };
    // B stands still while A fights: nothing of A's may show up as B's.
    await a.evaluate('T.heal()');
    await b.evaluate('T.heal()');
    await go(a, ARENA.x - 3, ARENA.z);
    await go(b, ARENA.x + 25, ARENA.z + 5);
    await sleep(600);
    await a.evaluate(`T.summon('dead', 2, ${ARENA.x - 3}, ${ARENA.z - 4})`);
    await sleep(500);
    const mark = await b.evaluate('({ own: W.own.length, hits: W.hits.length, sent: W.sent.length })');
    await run(bots[0], a, 7000);
    result.idleB = await b.evaluate((m) => ({ ownActs: W.own.slice(m.own).map((e) => e.act), ownHits: W.hits.length - m.hits, ownDeeds: W.sent.slice(m.sent).map((e) => e.name) }), mark);
    // A charges a heavy blow and puts the blade away; what does the other one see afterwards?
    await a.evaluate('T.heal()');
    await go(a, ARENA.x - 3, ARENA.z + 30);
    await go(b, ARENA.x + 1, ARENA.z + 30);
    await sleep(2500);
    await a.evaluate(`game.player.fighter.hand === 'gun'`) && await bots[0].hands.tap('KeyQ');
    await sleep(600);
    await bots[0].hands.aim([900, 360]);
    await bots[0].hands.press();
    await sleep(700);
    await bots[0].hands.tap('KeyQ');
    await bots[0].hands.release();
    await sleep(2500);
    result.stuckRaised = {
      own: await a.evaluate(`({ act: game.player.fighter.act, hand: game.player.fighter.hand, raisedStillPosing: !!(game.hero.raised && game.hero.anim.stack.includes(game.hero.raised) && !game.hero.raised.leaving) })`),
      seenByOther: await b.evaluate('W.remoteRaised()'),
    };
    await a.screenshot(path.join(OUT, 'two-raised-own.jpg'));
    await b.screenshot(path.join(OUT, 'two-raised-other.jpg'));
    result.errors = [...a.errors, ...b.errors];
    save('two', result);
    say(JSON.stringify(result));
    return result;
  } finally { await w.close(); }
}

// ---------- 3. a bad network ----------

const PROBE = `(() => {
  const g = window.game, T = window.T, now = () => performance.now() / 1000;
  const N = window.N = { strikes: [], results: [], bullets: [], latency: [], unanswered: 0, sent: 0, drift: [] };
  const pend = new Map();
  const send = g.net.send.bind(g.net);
  g.net.send = (m) => { if (m.t === 'hit') { N.sent++; if (!pend.has(m.f)) pend.set(m.f, { t: now(), hp: g.foes.get(m.f)?.hp }); } send(m); };
  const bar = g.foes.world.bar;
  g.foes.world.bar = (id, point, hp, seen) => {
    const p = pend.get(id);
    if (p && hp < p.hp - 0.001) { N.latency.push(now() - p.t); pend.delete(id); }
    else if (p && now() - p.t > 2.5) { if (!g.foes.get(id)?.dead) N.unanswered++; pend.delete(id); }
    bar(id, point, hp, seen);
  };
  // Where the drawn weapon (or the beast's body) is relative to the hero, on the ground plane.
  const seg = (px, pz, ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz, t = l ? Math.min(1, Math.max(0, ((px - ax) * dx + (pz - az) * dz) / l)) : 0; return Math.hypot(px - ax - dx * t, pz - az - dz * t); };
  const drawn = (o) => {
    const me = g.me;
    if (o.kind === 'coyote') { const q = o.body.root.getWorldPosition(o.body.group.position.clone()); return Math.hypot(q.x - me.x, q.z - me.z) - 0.55; }
    const b = o.body.bones;
    const at = (n) => b[n].getWorldPosition(o.body.group.position.clone());
    let a, c;
    if (o.body.held.blade && o.body.tipAt) { a = o.body.held.blade.mesh.getWorldPosition(o.body.group.position.clone()); c = o.body.tip('blade', o.body.tipAt, o.body.group.position.clone()); }
    else { a = at('lowerarm_r'); c = at('hand_r'); }
    const d = seg(me.x, me.z, a.x, a.z, c.x, c.z);
    return o.body.held.blade ? d : Math.min(d, Math.hypot(at('hand_l').x - me.x, at('hand_l').z - me.z));
  };
  const meet = g.foes.meet.bind(g.foes);
  const hook = (o) => { const s = o.body.strike.bind(o.body); o.body.strike = (name, wind, cut, rest, opt) => { o.since0 = opt?.since ?? 0; return s(name, wind, cut, rest, opt); }; };
  g.foes.meet = (id, kind) => { const o = meet(id, kind); hook(o); return o; };
  for (const o of g.foes.all.values()) hook(o);
  const d = g.player.danger, strike = d.strike.bind(d), shoot = d.shoot.bind(d), fly = d.fly.bind(d);
  d.strike = (v, dt, f, me, tall, emit) => {
    const r = strike(v, dt, f, me, tall, emit);
    if (v.act >= 10 && v.k.strikes[v.act - 10].shape !== 'gun' && v.t >= v.wind - 0.1 && v.t <= v.wind + v.k.strikes[v.act - 10].cut + 0.15) {
      const s = v.k.strikes[v.act - 10];
      N.strikes.push({ key: v.id + ':' + v.act + ':' + v.wind, kind: v.kind, i: v.act - 10, wind: v.wind, t: v.t, x: v.x, z: v.z, face: v.face, mx: me.x, mz: me.z, r: r ?? null, seen: drawn(v), gap: Math.hypot(me.x - v.x, me.z - v.z), safe: f.safe > 0 || f.mercy > 0 });
      if (v.t >= v.wind && v.t <= v.wind + s.cut && v.body.cutting && v.since0 !== undefined) N.drift.push(v.body.cutting.t + v.since0 - v.t);
    }
    return r;
  };
  d.shoot = (b) => {
    const e = { f: b.f, x: b.x, z: b.z, dx: b.dx, dz: b.dz, min: 99, hit: false, safe: false, muzzle: null };
    const o = g.foes.get(b.f);
    if (o) { const m = o.body.tip('gun', o.body.tipAt, o.body.group.position.clone()); e.muzzle = Math.abs((m.x - b.x) * b.dz - (m.z - b.z) * b.dx); e.shooter = Math.hypot(o.x - (b.x - b.dx * 0.7), o.z - (b.z - b.dz * 0.7)); }
    N.bullets.push(e);
    const stop = b.stop;
    shoot({ ...b, e, stop: () => { e.hit = true; stop?.(); } });
  };
  d.fly = (dt, f, me, emit) => {
    for (const b of d.bullets) {
      const from = b.gone, to = Math.min(b.gone + b.v * dt, b.far);
      const s = Math.max(from, Math.min(to, (me.x - b.x) * b.dx + (me.z - b.z) * b.dz));
      const gap = Math.hypot(me.x - b.x - b.dx * s, me.z - b.z - b.dz * s);
      if (gap < b.e.min) { b.e.min = gap; b.e.safe = f.safe > 0 || f.mercy > 0; }
    }
    fly(dt, f, me, emit);
  };
})()`;

export async function network(delay = 0) {
  const w = await world(`net${delay}`, delay ? { delay, jitter: delay === 80 ? 40 : 30, stall: delay === 150 ? 0.01 : 0 } : {}), [page] = w.pages;
  try {
    await go(page, ARENA.x, ARENA.z);
    await sleep(2000);
    await page.evaluate(PROBE);
    await page.evaluate(MONITOR);
    const bot = fighterBot(page, { roll: false });
    const end = Date.now() + 36000;
    let next = 0, side = 1, moveAt = 0;
    while (Date.now() < end) {
      let s = await page.evaluate('T.snap()');
      if (s.foes.length < 3 && Date.now() > next) { next = Date.now() + 2500; await page.evaluate(`T.summon('cutter', 2, ${ARENA.x}, ${ARENA.z - 8}); T.summon('coyote', 2, ${ARENA.x - 5}, ${ARENA.z - 7}); T.summon('gunman', 2, ${ARENA.x + 6}, ${ARENA.z - 10}); T.summon('dead', 1, ${ARENA.x}, ${ARENA.z + 7})`); }
      if (s.hp < 60) await page.evaluate('T.heal()');
      // Half the time it fights, half the time it walks about under fire: that is where reach is judged.
      if (Math.floor(Date.now() / 2500) % 2) s = await bot.step();
      else {
        if (Date.now() > moveAt) { moveAt = Date.now() + 500 + Math.random() * 600; side = Math.random() * 6.28; }
        await bot.hands.release();
        const back = Math.hypot(ARENA.x - s.x, ARENA.z - s.z) > 9;
        await bot.hands.walk(back ? ARENA.x - s.x : Math.sin(side), back ? ARENA.z - s.z : Math.cos(side));
      }
      await sleep(35);
    }
    await bot.hands.rest();
    await sleep(1500);
    const N = await page.evaluate('N'), M = await page.evaluate('M');
    const by = new Map();
    for (const e of N.strikes) (by.get(e.key) ?? by.set(e.key, []).get(e.key)).push(e);
    let n = 0, hurt = 0, dodged = 0, missedStood = 0, hurtOutOfReach = 0, hurtBladeFar = 0, noHitBladeThrough = 0;
    const farBy = [];
    for (const list of by.values()) {
      const s = FOES[list[0].kind].strikes[list[0].i], inCut = list.filter((e) => e.t >= e.wind && e.t <= e.wind + s.cut + 0.05);
      if (!inCut.length) continue;
      n++;
      const res = list.find((e) => e.r);
      // Stood in it on screen: the rule's own test over every displayed frame, without the 0.1 s cap.
      let prev = list[0].t, stood = false;
      for (const e of list) { stood ||= strikeTouches(e.kind, s, e.wind, prev, e.t, e, e.mx, e.mz, 0.42); prev = e.t; }
      const near = Math.min(...inCut.map((e) => e.seen));
      if (res?.r === 'hurt' || res?.r === 'down') {
        hurt++;
        const over = res.gap - s.reach;
        if (over > 0.3) { hurtOutOfReach++; farBy.push(+over.toFixed(2)); }
        if (near > 0.8) hurtBladeFar++;
      } else if (res) dodged++;
      else {
        if (stood) missedStood++;
        if (near < 0.3 && !inCut.some((e) => e.safe)) noHitBladeThrough++;
      }
    }
    const b = N.bullets;
    const result = {
      delay, jumps: M.jumps.length, jumpMax: Math.max(0, ...M.jumps.map((j) => j.d)), jumpsPerMin: +((M.jumps.length / M.frames) * 3600).toFixed(1), frames: M.frames,
      barLatency: stat(N.latency), hitsSent: N.sent, hitsUnanswered: N.unanswered,
      strikes: { seen: n, hurt, dodged, hurtOutOfReach, farBy: pct(farBy, 1), hurtBladeOver08m: hurtBladeFar, missedThoughStood: missedStood, noHitThoughDrawnBladeThrough: noHitBladeThrough },
      animMinusRules: { ...stat(N.drift.map(Math.abs)), signed: pct(N.drift, 0.5) },
      bullets: { n: b.length, hit: b.filter((e) => e.hit).length, passedThroughNoDamage: b.filter((e) => !e.hit && e.min < 0.4 && !e.safe).length, hitButMissedOnScreen: b.filter((e) => e.hit && e.min > 0.65).length, muzzleOffLine: stat(b.filter((e) => e.muzzle !== null).map((e) => e.muzzle)), shooterOffset: stat(b.filter((e) => e.shooter !== undefined).map((e) => e.shooter)) },
      slide: Object.fromEntries(Object.entries(M.slide).map(([k, v]) => [k, +v.metres.toFixed(1)])), errors: page.errors,
    };
    save(`net${delay}`, result);
    say(JSON.stringify(result));
    return result;
  } finally { await w.close(); }
}

// ---------- 4. death and return ----------

const aliveState = `(() => { const s = T.snap(), f = game.player.fighter; return { x: +s.x.toFixed(1), z: +s.z.toFixed(1), hp: s.hp, scar: s.scar, act: s.act, mode: s.mode, hand: s.hand, heals: s.heals, drum: s.drum, foes: s.foes.length, bullets: s.bullets.length, deathScreen: !!document.querySelector('.death'), mount: T.alive && undefined, status: document.querySelector('.status')?.textContent ?? '', steedGap: +Math.hypot(game.steed.x - s.x, game.steed.z - s.z).toFixed(1), fallen: !!game.hero.fallen, online: s.online }; })()`;

/** half: 1 = dying in four ways, 2 = lost connection, 0 = both. */
export async function death(half = 0) {
  const w = await world(`death${half}`, { delay: 5 }), [page] = w.pages;
  const reaper = await w.reaper(), result = {};
  const h = hands(page);
  const home = async () => { await page.evaluate('T.heal()'); await go(page, ARENA.x, ARENA.z); };
  /** Waits for the death, presses the button, reports how it went and what the server thinks of the pack. */
  const finish = async (name, during, scarBefore, shot) => {
    const out = (result[name] = { during });
    const t0 = Date.now();
    try {
      await page.waitFor(`document.querySelector('.death button:not(:disabled)')`, 9000);
    } catch { out.noDeathScreen = await page.evaluate(aliveState); return out; }
    out.screenAfter = +((Date.now() - t0) / 1000).toFixed(1);
    if (shot) await page.screenshot(path.join(OUT, `death-${name}.jpg`));
    await h.rest();
    const s = await page.evaluate('T.snap()');
    await h.aim(s.death); await h.click();
    await sleep(1800);
    out.woke = await page.evaluate(aliveState);
    out.log = await page.evaluate('__log.splice(0)');
    out.scarBefore = scarBefore;
    // Can he walk at once?
    const a = await page.evaluate('T.snap()');
    await h.walk(-1, 0); await sleep(1500); await h.walk(0, 0);
    const b = await page.evaluate('T.snap()');
    out.walkedAfterWaking = { metres: +Math.hypot(b.x - a.x, b.z - a.z).toFixed(1), pulledBack: await page.evaluate("__log.filter((e) => e.back).length"), heldFor: null };
    if (out.walkedAfterWaking.metres < 3) {
      const t = Date.now();
      let at = b;
      await h.walk(-1, 0);
      while (Date.now() - t < 16000) { await sleep(250); const s = await page.evaluate('T.snap()'); if (Math.hypot(s.x - at.x, s.z - at.z) > 1) break; }
      await h.walk(0, 0);
      out.walkedAfterWaking.heldFor = +((Date.now() - t) / 1000 + 3.3).toFixed(1);
      await h.walk(0, 1);
      await page.evaluate("window.__k = []; addEventListener('keydown', (e) => __k.push(e.code + ':' + e.target.tagName + ':' + e.defaultPrevented)); 0");
      await h.walk(0, 0); await h.walk(-1, 0); await sleep(400);
      out.stuckInfo = await page.evaluate("({ keys: __k, focus: document.activeElement.tagName + '.' + document.activeElement.className, act: game.player.fighter.act, stop: game.player.fighter.stop, t: game.player.fighter.t, roll: game.me.roll, v: [game.me.vx, game.me.vz], mode: game.mode, screens: document.querySelectorAll('.death').length, veil: document.querySelector('.veil').className })");
      await h.walk(0, 0);
      await page.screenshot(path.join(OUT, `death-${name}-stuck.jpg`));
    }
    await settle(page);
    reaper.move(ARENA.x, ARENA.z + 40);
    await sleep(5000);
    out.packAfter = reaper.foes.map((f) => `${f.kind} hp=${f.hp}${f.hunting ? ' HUNTING' : ''}${f.act === 4 ? ' dead' : ''}`);
    reaper.move(ARENA.x, ARENA.z + 150);
    return out;
  };
  let d, s;
  const downNow = (ms = 14000) => page.waitFor(`game.player.fighter.act === 'down'`, ms).then(() => page.evaluate(`({ roll: game.me.roll > 0, mode: game.mode })`), () => null);
  const low = (hp, scar = 30) => page.evaluate(`Object.assign(game.player.fighter, { hp: ${hp}, scar: ${scar}, calm: 0 })`);
  // Every time the server pulled the hero back, and every "wake" we sent.
  await page.evaluate(`(() => { window.__log = []; const b = game.player.back; game.player.back = (s) => { __log.push({ back: [Math.round(s[0]), Math.round(s[1])], from: [Math.round(game.me.x), Math.round(game.me.z)], t: Math.round(performance.now()) }); b(s); }; const send = game.net.send.bind(game.net); game.net.send = (m) => { if (m.t === 'wake') __log.push({ wake: [Math.round(game.me.x), Math.round(game.me.z)], t: Math.round(performance.now()) }); send(m); }; })()`);
  try {
    if (half !== 2) {
    // on foot
    await home();
    await page.evaluate(`T.summon('cutter', 2, ${ARENA.x}, ${ARENA.z - 5})`);
    await low(6);
    d = await downNow();
    await finish('foot', d, 30, true);
    // in the saddle
    await home();
    await h.tap('KeyH'); await sleep(1800);
    s = await page.evaluate('T.snap()');
    for (let i = 0; i < 60 && Math.hypot(s.steed.x - s.x, s.steed.z - s.z) > 2.8; i++) { await h.walk(s.steed.x - s.x, s.steed.z - s.z); await sleep(60); s = await page.evaluate('T.snap()'); }
    await h.walk(0, 0); await h.tap('KeyF'); await sleep(900);
    const mounted = await page.evaluate('game.mode');
    await low(2);
    await page.evaluate(`T.summon('coyote', 4, game.me.x, game.me.z - 5)`);
    d = await downNow();
    (await finish('saddle', d, 30, true)).mounted = mounted;
    // during a roll
    await home();
    await page.evaluate(`T.summon('dead', 5, ${ARENA.x}, ${ARENA.z - 4})`);
    await sleep(1200);
    await low(1);
    d = null;
    const until = Date.now() + 16000;
    let dir = 0;
    while (Date.now() < until) {
      s = await page.evaluate('T.snap()');
      if (s.act === 'down') { d = await page.evaluate(`({ roll: game.me.roll > 0, mode: game.mode })`); break; }
      const f = s.foes[0];
      if (f) { await h.walk(f.x - s.x, f.z - s.z); if (s.roll <= 0 && Date.now() - dir > 650) { dir = Date.now(); await h.tap('Space', 30); } }
      await sleep(30);
    }
    await finish('roll', d, 30, false);
    // during a charge
    await home();
    await page.evaluate(`T.summon('cutter', 2, ${ARENA.x + 2}, ${ARENA.z - 5})`);
    await sleep(500);
    await h.aim([900, 360]); await h.press(); await sleep(400);
    const charging = await page.evaluate('game.player.fighter.act');
    await low(1);
    d = await downNow();
    const c = await finish('charge', d, 30, false);
    c.actBefore = charging;
    c.raisedAfterWake = await page.evaluate(`!!(game.hero.raised && game.hero.anim.stack.includes(game.hero.raised) && !game.hero.raised.leaving)`);
    }
    if (half !== 1) {
    // reconnecting in the middle of a fight, with a body on the ground
    await home();
    await page.evaluate(`T.summon('dead', 3, ${ARENA.x}, ${ARENA.z - 4})`);
    await sleep(1500);
    reaper.move(ARENA.x, ARENA.z + 27); await sleep(300);
    const victim = reaper.foes.find((f) => f.kind === 'dead' && f.act !== 4 && Math.hypot(f.x - ARENA.x, f.z - ARENA.z) < 20);
    for (let i = 0; i < 8 && victim; i++) { reaper.strike(victim); await sleep(150); }
    reaper.move(ARENA.x, ARENA.z + 150);
    await sleep(1800);
    await page.evaluate(`(() => { const meet = game.foes.meet.bind(game.foes); window.__falls = 0; game.foes.meet = (id, k) => { const o = meet(id, k), fall = o.body.fall.bind(o.body); o.body.fall = () => { __falls++; fall(); }; return o; }; })()`);
    const before = await page.evaluate(aliveState);
    w.link.cut();
    await sleep(700);
    const lost = await page.evaluate(aliveState);
    await h.walk(0, 1); await sleep(1200); await h.walk(0, 0);
    await page.screenshot(path.join(OUT, 'death-lost.jpg'));
    const walked = await page.evaluate(aliveState);
    w.link.mend();
    await page.waitFor('game.net.online', 15000).catch(() => {});
    await sleep(1500);
    result.reconnect = { before, lost, walkedOffline: walked, after: await page.evaluate(aliveState), corpsesDiedAgain: await page.evaluate('__falls'), pack: reaper.foes.length };
    // connection lost at the moment of death
    await home();
    await page.evaluate(`T.summon('cutter', 2, ${ARENA.x}, ${ARENA.z - 3})`);
    await low(1);
    d = await downNow();
    w.link.cut();
    await sleep(3200);
    const offlineScreen = await page.evaluate(aliveState);
    w.link.mend();
    result.lostWhileDead = { during: d, offlineScreen };
    await page.waitFor('game.net.online', 15000).catch(() => {});
    await sleep(500);
    await finish('lost', d, 30, false).then((r) => Object.assign(result.lostWhileDead, r));
    delete result.lost;
    // press the button while still offline
    await home();
    await page.evaluate(`T.summon('cutter', 2, ${ARENA.x}, ${ARENA.z - 3})`);
    await low(1);
    await downNow();
    w.link.cut();
    await page.waitFor(`document.querySelector('.death button:not(:disabled)')`, 9000).catch(() => {});
    s = await page.evaluate('T.snap()');
    if (s.death) { await h.aim(s.death); await h.click(); }
    await sleep(1800);
    const offlineWoke = await page.evaluate(aliveState);
    w.link.mend();
    await page.waitFor('game.net.online', 15000).catch(() => {});
    await sleep(2500);
    result.wokeOffline = { offlineWoke, online: await page.evaluate(aliveState) };
    }
    result.errors = page.errors.filter((e) => !e.includes('WebSocket connection')); // the cut link itself
    save(`death${half}`, result);
    say(JSON.stringify(result));
    return result;
  } finally { await w.close(); }
}

// ---------- 5. thumbs ----------

function thumbs(page) {
  const down = new Map();
  const send = (type) => page.send('Input.dispatchTouchEvent', { type, touchPoints: [...down].map(([id, p]) => ({ id, x: p.x, y: p.y })) });
  return {
    down,
    async put(id, x, y) { down.set(id, { x, y }); await send('touchStart'); },
    async move(id, x, y) { if (!down.has(id)) return; down.set(id, { x, y }); await send('touchMove'); },
    async lift(id) { if (!down.delete(id)) return; await page.send('Input.dispatchTouchEvent', { type: down.size ? 'touchMove' : 'touchEnd', touchPoints: [...down].map(([id, p]) => ({ id, x: p.x, y: p.y })) }); },
  };
}

export async function touch(width = 844) {
  const size = PHONE[width], w = await world(`touch${width}`, { pages: [size] }), [page] = w.pages;
  const result = { size: `${size.width}x${size.height}`, checks: {} };
  const t = thumbs(page), check = (name, ok, extra) => { result.checks[name] = ok ? 'ok' : `FAIL ${JSON.stringify(extra ?? '')}`; };
  const stick = { x: 130, y: size.height - 95 };
  const walk = async (dx, dz) => {
    const l = Math.hypot(dx, dz);
    if (l < 0.01) return t.lift(1);
    if (!t.down.has(1)) await t.put(1, stick.x, stick.y);
    await t.move(1, stick.x + (dx / l) * 56, stick.y + (dz / l) * 56);
  };
  let rects = {};
  const pads = async () => (rects = await page.evaluate(`Object.fromEntries([...document.querySelectorAll('.pad')].filter((e) => e.offsetParent !== null && !e.hidden).map((e) => { const r = e.getBoundingClientRect(); return [e.dataset.act, { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }]; }))`));
  const tap = async (act, ms = 60) => { const r = rects[act]; if (!r) return false; await t.put(2, r.x, r.y); await sleep(ms); await t.lift(2); return true; };
  const state = () => page.evaluate('T.snap()');
  try {
    await go(page, ARENA.x, ARENA.z);
    await sleep(1500);
    await t.put(1, stick.x, stick.y); await t.lift(1); // the first touch turns the pads on
    await sleep(300);
    await pads();
    await page.screenshot(path.join(OUT, `touch${width}-idle.jpg`));
    await page.evaluate(`(() => { const g = game, W = window.TW = { deeds: [] }; const d = g.net.deed.bind(g.net); g.net.deed = (...a) => { W.deeds.push([a[0], g.me.face, performance.now()]); d(...a); }; })()`);
    const deeds = () => page.evaluate('TW.deeds.map((d) => d[0])');
    let a = await state();
    await walk(1, 0); await sleep(700);
    let b = await state();
    check('stick walks', b.x - a.x > 2, b.x - a.x);
    const before = (await deeds()).length;
    await tap('attack');
    await sleep(500);
    check('attack while the other thumb walks', (await deeds()).slice(before).includes('swing'));
    await walk(0, 0);
    await sleep(500);
    let n = (await deeds()).length;
    await tap('attack', 800); await sleep(600);
    check('hold = heavy', (await deeds()).slice(n).includes('charge'), (await deeds()).slice(n));
    // drag to aim: swipe the thumb down-left off the attack button
    await sleep(400);
    n = (await deeds()).length;
    const r = rects.attack;
    await t.put(2, r.x, r.y);
    for (let i = 1; i <= 6; i++) { await sleep(20); await t.move(2, r.x - i * 8, r.y + i * 8); }
    await sleep(500);
    await t.lift(2);
    await sleep(500);
    const face = await page.evaluate('game.me.face');
    check('drag aims', Math.abs(Math.atan2(Math.sin(face + Math.PI / 4), Math.cos(face + Math.PI / 4))) < 0.3, { face, want: -0.785 });
    await walk(0, -1); await sleep(100); await tap('roll'); await sleep(80);
    check('roll', (await state()).roll > 0);
    await walk(0, 0); await sleep(700);
    await tap('swap'); await sleep(400);
    check('swap', (await state()).hand === 'gun');
    await tap('swap'); await sleep(400);
    await page.evaluate('game.player.fighter.hp = 50');
    await tap('heal'); await sleep(300);
    check('heal', (await state()).act === 'heal', (await state()).act);
    await sleep(1500);
    result.healCountVisible = await page.evaluate(`[...document.querySelectorAll('.heals, .pad-heal .pad-count')].some((e) => e.getClientRects().length)`);
    result.deadPads = [];
    for (const act of ['skill1', 'skill2']) if (rects[act]) {
      const was = await page.evaluate(`JSON.stringify([TW.deeds.length, game.player.fighter.act, game.player.fighter.hand])`);
      await tap(act); await sleep(350);
      if (was === await page.evaluate(`JSON.stringify([TW.deeds.length, game.player.fighter.act, game.player.fighter.hand])`)) result.deadPads.push(act);
    }
    n = (await deeds()).length;
    await tap('whistle'); await sleep(400);
    check('whistle', (await deeds()).slice(n).includes('whistle'));
    for (let i = 0; i < 80; i++) { a = await state(); if (Math.hypot(a.steed.x - a.x, a.steed.z - a.z) < 2.8) break; await walk(a.steed.x - a.x, a.steed.z - a.z); await sleep(60); }
    await walk(0, 0); await sleep(300);
    await pads();
    check('mount button shown', !!rects.use, Object.keys(rects));
    await page.screenshot(path.join(OUT, `touch${width}-horse.jpg`));
    await tap('use'); await sleep(900);
    check('mounted', (await state()).mode === 'riding');
    await walk(1, 0); await sleep(500);
    n = (await deeds()).length;
    await tap('attack'); await sleep(400);
    check('strike from saddle', (await deeds()).slice(n).includes('swing'));
    // run: roll button held in the saddle
    await walk(-1, 0); await sleep(400);
    await pads();
    check('spur/roll pad visible in saddle', !!rects.roll);
    await walk(0, 0); await pads(); await tap('use'); await sleep(900);
    check('dismounted', (await state()).mode === 'foot');

    // the fight, thumbs only; watch what is under fingers and interface
    await page.evaluate(`T.heal(); T.go(${ARENA.x}, ${ARENA.z})`);
    await sleep(600);
    await pads();
    const boxes = await page.evaluate(`(() => { const out = []; for (const e of document.querySelectorAll('.pad, .health, .gun, .online, .party, .goods, .place, .hint, .status')) { const s = getComputedStyle(e), r = e.getBoundingClientRect(); if (s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity > 0.1 && !e.hidden && r.width > 4 && r.height > 4) out.push({ name: e.dataset.act ?? e.className, x: r.x, y: r.y, w: r.width, h: r.height }); } return out; })()`);
    result.boxes = boxes.map((o) => ({ ...o, x: Math.round(o.x), y: Math.round(o.y), w: Math.round(o.w), h: Math.round(o.h) }));
    result.overlaps = [];
    for (const [i, p] of boxes.entries()) for (const q of boxes.slice(i + 1)) {
      const ox = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x), oy = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y);
      if (ox > 2 && oy > 2) result.overlaps.push(`${p.name} / ${q.name} ${Math.round(ox)}x${Math.round(oy)}`);
    }
    await page.evaluate(`T.summon('cutter', 2, ${ARENA.x + 5}, ${ARENA.z + 5}); T.summon('coyote', 2, ${ARENA.x - 6}, ${ARENA.z + 5}); T.summon('gunman', 2, ${ARENA.x + 9}, ${ARENA.z - 3})`);
    await sleep(700);
    const cover = { samples: 0, foeSamples: 0, underPad: 0, underThumb: 0, underHud: 0, offScreen: 0, heroUnder: 0, by: {} };
    const rightThumb = () => (t.down.has(2) ? t.down.get(2) : null);
    const inBox = (p, [x, y], pad = 0) => x > p.x - pad && x < p.x + p.w + pad && y > p.y - pad && y < p.y + p.h + pad;
    const end = Date.now() + 22000;
    let shots = 0, rolledAt = 0, k = 0, swapAt = 0;
    while (Date.now() < end) {
      a = await state();
      if (a.hp < 40) await page.evaluate('T.heal()');
      const hero = await page.evaluate('T.screen(game.me.x, game.me.z, game.hero.group.position.y + 1)');
      if (boxes.some((p) => inBox(p, hero))) cover.heroUnder++;
      cover.samples++;
      for (const f of a.foes) {
        cover.foeSamples++;
        const [x, y] = f.scr;
        if (x < 0 || y < 0 || x > size.width || y > size.height) { cover.offScreen++; continue; }
        const box = boxes.find((p) => inBox(p, f.scr));
        if (box) { cover[box.name in rects ? 'underPad' : 'underHud']++; cover.by[box.name] = (cover.by[box.name] ?? 0) + 1; }
        if ([t.down.get(1), rightThumb()].some((p) => p && Math.hypot(p.x - x, p.y - y) < 45)) cover.underThumb++;
      }
      const f = a.foes.sort((p, q) => Math.hypot(p.x - a.x, p.z - a.z) - Math.hypot(q.x - a.x, q.z - a.z))[0];
      if (!f) { await walk(0, 0); await sleep(100); continue; }
      const d = Math.hypot(f.x - a.x, f.z - a.z), danger = threat(a);
      if (danger && Date.now() - rolledAt > 700) { rolledAt = Date.now(); await walk(a.z - danger.z, danger.x - a.x); await tap('roll', 30); continue; }
      await walk(d > 2.4 ? f.x - a.x : 0, d > 2.4 ? f.z - a.z : 0);
      if (a.hand === 'gun') { if (!a.drum) await tap('swap', 30); else await tap('attack', 40); await sleep(150); }
      else if (a.drum >= 4 && d > 2 && Date.now() - swapAt > 3000) { swapAt = Date.now(); await tap('swap', 30); }
      else if (d < 3) await tap('attack', ++k % 6 === 0 ? 650 : 40);
      if (shots < 3 && Date.now() > end - 22000 + 4000 + shots * 6000) await page.screenshot(path.join(OUT, `touch${width}-fight${++shots}.jpg`));
      await sleep(40);
    }
    await t.lift(2); await walk(0, 0);
    result.cover = cover;
    result.errors = page.errors;
    save(`touch${width}`, result);
    say(JSON.stringify({ ...result, boxes: undefined }));
    return result;
  } finally { await w.close(); }
}

// ---------- 6. speed ----------

const FRAMES = `(() => {
  const g = window.game, F = window.F = { list: [], marks: [] };
  let last = performance.now();
  const render = g.renderer.render.bind(g.renderer);
  let drawMs = 0;
  g.renderer.render = (s, c) => { const t = performance.now(); render(s, c); drawMs = performance.now() - t; };
  const tick = () => {
    requestAnimationFrame(tick);
    const now = performance.now(), i = g.renderer.info;
    F.list.push({ t: now, dt: now - last, draw: drawMs, programs: i.programs.length, geo: i.memory.geometries, tex: i.memory.textures, calls: i.render.calls, tris: i.render.triangles });
    last = now;
  };
  requestAnimationFrame(tick);
  F.mark = (name) => F.marks.push({ t: performance.now(), name });
})()`;

export async function speed(mode = 'desk') {
  const phone = mode === 'phone', size = phone ? PHONE[844] : DESK;
  const result = { mode };
  let w = await world(`speed-${mode}`, { pages: [size] }), [page] = w.pages;
  try {
    if (phone) await page.cpu(4);
    await go(page, ARENA.x, ARENA.z);
    await sleep(2500);
    result.gpu = await page.gpu();
    await page.evaluate(FRAMES);
    await sleep(1500);
    const mark = (n) => page.evaluate(`F.mark(${JSON.stringify(n)})`);
    const h = hands(page);
    await mark('first enemy (coyote)'); await page.evaluate(`T.summon('coyote', 2, ${ARENA.x}, ${ARENA.z - 9})`); await sleep(1500);
    await mark('first men'); await page.evaluate(`T.summon('gunman', 2, ${ARENA.x + 6}, ${ARENA.z - 9}); T.summon('cutter', 2, ${ARENA.x - 6}, ${ARENA.z - 9})`); await sleep(1200);
    await mark('dead and brute'); await page.evaluate(`T.summon('dead', 3, ${ARENA.x}, ${ARENA.z + 9}); T.summon('brute', 1, ${ARENA.x}, ${ARENA.z - 12})`); await sleep(1200);
    const bot = fighterBot(page, { guns: false, heavy: false });
    const drive = async (ms) => { const end = Date.now() + ms; while (Date.now() < end) { const s = await bot.step(); if (s.hp < 60) await page.evaluate('T.heal()'); await sleep(30); } await bot.hands.rest(); };
    await mark('first blows'); await drive(6000);
    await mark('first shot');
    if (!phone) { await page.evaluate(`game.player.fighter.drum.push('plain','plain','plain','plain','plain','plain')`); await h.tap('KeyQ'); await sleep(400); await h.aim([900, 300]); for (let i = 0; i < 5; i++) { await h.click(); await sleep(400); } await h.tap('KeyQ'); }
    await sleep(500);
    for (const kind of ['explosion', 'spread', 'cauterize', 'collapse', 'wither', 'rupture']) { await mark(`burst ${kind} (forced)`); await page.evaluate(`game.fx.burst('${kind}', { x: game.me.x + 3, y: 1.2, z: game.me.z, r: 3 })`); await sleep(350); }
    await page.evaluate('T.heal()');
    await mark('steady fight'); await drive(5000);
    await mark('end');
    const F = await page.evaluate('F');
    const span = (a, b) => F.list.filter((f) => f.t >= a && f.t < b);
    result.events = F.marks.slice(0, -1).map((m, i) => { const l = span(m.t, F.marks[i + 1].t), first = l.slice(0, 8), worst = l.reduce((a, b) => (b.dt > a.dt ? b : a), l[0] ?? { dt: 0 }); return { name: m.name, frames: l.length, median: pct(l.map((f) => f.dt), 0.5), worst: Math.round(worst.dt), worstAt: Math.round(worst.t - m.t), worstFirst8: Math.round(Math.max(0, ...first.map((f) => f.dt))), over25: l.filter((f) => f.dt > 25).length }; });
    result.long = F.list.map((f, i) => ({ f, p: F.list[i - 1] })).filter(({ f, p }) => p && f.dt > 33).map(({ f, p }) => ({ ms: Math.round(f.dt), draw: Math.round(p.draw), during: F.marks.filter((m) => m.t <= f.t).at(-1)?.name, newPrograms: f.programs - p.programs, newGeometries: f.geo - p.geo, newTextures: f.tex - p.tex })).slice(0, 25);
    const steady = span(F.marks.at(-2).t, F.marks.at(-1).t);
    result.steady = { frame: stat(steady.map((f) => f.dt)), draw: stat(steady.map((f) => f.draw)), calls: pct(steady.map((f) => f.calls), 0.5), triangles: pct(steady.map((f) => f.tris), 0.5), foes: (await page.evaluate('T.snap()')).foes.length };
    // where the processor's time goes during a fight
    await page.evaluate('T.heal()');
    await page.send('Profiler.enable');
    await page.send('Profiler.setSamplingInterval', { interval: 300 });
    await page.send('Profiler.start');
    await drive(5000);
    const { profile } = await page.send('Profiler.stop');
    const self = new Map(), by = new Map(profile.nodes.map((n) => [n.id, n]));
    for (let i = 0; i < profile.samples.length; i++) { const n = by.get(profile.samples[i]); const k = n.callFrame.functionName || '(anon)'; self.set(k, (self.get(k) ?? 0) + (profile.timeDeltas[i] ?? 0)); }
    const total = [...self.values()].reduce((a, b) => a + b, 0);
    result.cpu = [...self].sort((a, b) => b[1] - a[1]).slice(0, 16).map(([k, v]) => `${k} ${((v / total) * 100).toFixed(1)}%`);
    result.errors = page.errors;
  } finally { await w.close(); }
  // switching things off one by one, without vsync, with the pack frozen around the hero
  w = await world(`speed-off-${mode}`, { pages: [size], uncapped: true });
  [page] = w.pages;
  try {
    if (phone) await page.cpu(4);
    await go(page, ARENA.x, ARENA.z);
    await sleep(2000);
    await page.evaluate(`T.summon('coyote', 3, ${ARENA.x - 4}, ${ARENA.z - 5}); T.summon('cutter', 3, ${ARENA.x + 4}, ${ARENA.z - 5}); T.summon('dead', 4, ${ARENA.x}, ${ARENA.z + 5})`);
    await page.evaluate('setInterval(() => T.heal(), 200)');
    await sleep(3000);
    const measure = async () => { await sleep(500); const f = await page.frames(1800); return f.median; };
    const off = (result.off = { all: await measure() });
    const trials = {
      'shadows': [`game.scene.traverse((o) => { if (o.isDirectionalLight && o.castShadow) { o.userData.was = 1; o.castShadow = false; } })`, `game.scene.traverse((o) => { if (o.userData.was) o.castShadow = true; })`],
      'enemy bodies (not drawn)': [`window.__b = [...game.foes.all.values()].map((f) => f.body.group); __b.forEach((g) => game.scene.remove(g))`, `__b.forEach((g) => game.scene.add(g))`],
      'enemy animation': [`window.__u = [...game.foes.all.values()].map((f) => [f.body, f.body.update]); __u.forEach(([b]) => b.update = () => {})`, `__u.forEach(([b, u]) => b.update = u)`],
      'particles, blood, trails': [`window.__fx = [game.fx.update]; game.fx.update = () => {}; window.__m = game.scene.children.slice()`, `game.fx.update = __fx[0]`],
      'instanced grass and props': [`window.__i = []; game.scene.traverse((o) => { if (o.isInstancedMesh && o.visible) { __i.push(o); o.visible = false; } })`, `__i.forEach((o) => o.visible = true)`],
      'health bars and HUD': [`document.getElementById('ui').style.display = 'none'`, `document.getElementById('ui').style.display = ''`],
      'resolution to 1x': [`window.__r = game.renderer.getPixelRatio(); game.renderer.setPixelRatio(0.75)`, `game.renderer.setPixelRatio(__r)`],
      'whole 3D picture': [`window.__rr = game.renderer.render; game.renderer.render = () => {}`, `game.renderer.render = __rr`],
    };
    for (const [name, [on, back]] of Object.entries(trials)) { await page.evaluate(on); off[name] = await measure(); await page.evaluate(back); }
    off.allAgain = await measure();
    result.quality = await page.evaluate('game.quality');
  } finally { await w.close(); }
  save(`speed-${mode}`, result);
  say(JSON.stringify(result));
  return result;
}

// ---------- 7. looks ----------

/** 16 frames, 100 ms apart, the middle of each picture, on one sheet. */
export async function looks(kind = 'all') {
  const kinds = kind === 'all' ? ORDER : [kind];
  const w = await world(`looks-${kind}`), [page] = w.pages;
  try {
    const sheetPage = await (async () => { const b = await launch({ profile: `sheet-${kind}` }); const p = await b.page({ width: 1920, height: 1200 }); return { p, b }; })();
    try {
      for (const [i, k] of kinds.entries()) {
        const at = { x: ARENA.x - i * 14, z: ARENA.z - (i % 2) * 14 };
        await page.evaluate('T.heal()');
        await go(page, at.x, at.z);
        await sleep(600);
        await page.evaluate(`T.summon('${k}', ${k === 'gunman' ? 2 : PACK[k]}, ${at.x}, ${at.z - 7})`);
        const bot = fighterBot(page, { guns: k !== 'brute' });
        await bot.run(k === 'dead' ? 6000 : 4000, (s) => s.foes.some((f) => Math.hypot(f.x - s.x, f.z - s.z) < 3.2));
        const shots = [];
        let on = true;
        const play = (async () => { while (on) { const s = await bot.step(); if (s.hp < 50) await page.evaluate('T.heal()'); await sleep(35); } })();
        let next = Date.now();
        for (let n = 0; n < 32; n++) {
          await sleep(Math.max(0, next - Date.now()));
          next = Date.now() + 100;
          const { data } = await page.send('Page.captureScreenshot', { format: 'jpeg', quality: 90 });
          shots.push(data);
        }
        on = false;
        await play;
        await bot.hands.rest();
        for (const half of [0, 1]) {
          await sheetPage.p.evaluate(async (list) => {
            document.body.innerHTML = '';
            document.body.style.cssText = 'margin:0;background:#000';
            const c = document.body.appendChild(document.createElement('canvas'));
            c.width = 1920; c.height = 1200;
            const g = c.getContext('2d');
            for (const [i, data] of list.entries()) {
              const img = new Image();
              img.src = 'data:image/jpeg;base64,' + data;
              await img.decode();
              g.drawImage(img, 320, 160, 640, 400, (i % 4) * 480, Math.floor(i / 4) * 300, 480, 300);
              g.fillStyle = '#ff0'; g.font = '16px sans-serif'; g.fillText(String(i), (i % 4) * 480 + 6, Math.floor(i / 4) * 300 + 18);
            }
          }, shots.slice(half * 16, half * 16 + 16));
          say(await sheetPage.p.screenshot(path.join(OUT, `looks-${k}-${half}.jpg`)));
        }
        fs.writeFileSync(path.join(OUT, `looks-${k}-full.jpg`), Buffer.from(shots[10], 'base64'));
        // the pack is done with: walk away from it
        await go(page, ARENA.x, ARENA.z + 62);
      }
      say('errors', JSON.stringify(page.errors));
    } finally { await sheetPage.b.close(); }
  } finally { await w.close(); }
}

// ---------- command line ----------

if (process.argv[1]?.endsWith('fight.mjs')) {
  const [part, ...args] = process.argv.slice(2);
  const parts = { soak: () => soak(...args.map(Number)), two, net: () => network(Number(args[0] ?? 0)), death: () => death(Number(args[0] ?? 0)), touch: () => touch(Number(args[0] ?? 844)), speed: () => speed(args[0]), looks: () => looks(args[0]) };
  if (!parts[part]) { say('parts:', Object.keys(parts).join(' ')); process.exit(2); }
  const t0 = Date.now();
  let code = 0;
  try { await parts[part](); } catch (e) { console.error(e); code = 1; }
  say(`${part} took ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  process.exit(code);
}
