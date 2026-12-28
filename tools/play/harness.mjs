// Drives a real headless Chrome against the game over the DevTools protocol. No dependencies beyond `ws`.
// Everything started here (server, Chrome) is stopped by pid in close(), and again if node exits.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

export const ROOT = process.env.PLAY_ROOT ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const WORK = process.env.PLAY_DIR ?? path.join(os.tmpdir(), 'petlya-play');
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const children = new Set();
const killAll = () => { for (const c of children) { try { c.kill('SIGKILL'); } catch {} } };
process.on('exit', killAll);
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(130));

function start(cmd, args, opts) {
  const c = spawn(cmd, args, opts);
  children.add(c);
  c.on('exit', () => children.delete(c));
  return c;
}
async function stopChild(c, signal = 'SIGTERM') {
  if (c.exitCode !== null || c.signalCode !== null) return;
  const gone = new Promise((r) => c.once('exit', r));
  c.kill(signal);
  const t = setTimeout(() => c.kill('SIGKILL'), 4000);
  await gone;
  clearTimeout(t);
}

export function build(root = ROOT) {
  const r = spawnSync(path.join(root, 'node_modules/.bin/vite'), ['build'], { cwd: root, encoding: 'utf8' });
  if (r.status) throw new Error(r.stdout + r.stderr);
}

/** Starts server/index.js. port 0 picks a free one; pass the old port to restart. */
export async function startServer({ root = ROOT, port = 0, saves = path.join(WORK, 'saves') } = {}) {
  if (Number(port) === 3000) throw new Error('port 3000 is reserved');
  const child = start(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, PORT: String(port), SAVES: saves }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  const url = await new Promise((resolve, reject) => {
    const read = (d) => { log += d; const m = log.match(/http:\/\/[\d.]+:(\d+)\//); if (m) resolve(m[0]); };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.once('exit', () => reject(new Error('server exited: ' + log)));
  });
  return { url, port: Number(new URL(url).port), pid: child.pid, get log() { return log; }, stop: (signal) => stopChild(child, signal) };
}

/** One Chrome process with its own profile. uncapped: no vsync, so frame intervals show real cost. */
export async function launch({ profile = 'a', uncapped = false, keepProfile = false, args = [] } = {}) {
  const dir = path.join(WORK, 'chrome', profile);
  if (!keepProfile) fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.rmSync(path.join(dir, 'DevToolsActivePort'), { force: true });
  const child = start(CHROME, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`,
    '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--enable-precise-memory-info',
    ...(uncapped ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : []), ...args, 'about:blank',
  ], { stdio: 'ignore' });
  let lines;
  for (let i = 0; i < 200; i++) {
    try { lines = fs.readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n'); if (lines[1]) break; } catch {}
    await sleep(50);
  }
  if (!lines?.[1]) { await stopChild(child); throw new Error('Chrome did not open a debugging port'); }
  const ws = new WebSocket(`ws://127.0.0.1:${lines[0]}${lines[1]}`, { maxPayload: 256 * 1024 * 1024 });
  await new Promise((r, j) => { ws.once('open', r); ws.once('error', j); });
  let next = 1;
  const waiting = new Map(), sinks = new Map();
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w?.reject(new Error(`${w.method}: ${m.error.message}`)); else w?.resolve(m.result); }
    else sinks.get(m.sessionId)?.(m.method, m.params);
  });
  ws.on('close', () => { for (const w of waiting.values()) w.reject(new Error('browser closed')); });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const id = next++;
    waiting.set(id, { resolve, reject, method });
    ws.send(JSON.stringify({ id, method, params, sessionId }));
  });
  return {
    pid: child.pid,
    async page(opts) {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      return makePage((m, p) => send(m, p, sessionId), (fn) => sinks.set(sessionId, fn), opts);
    },
    async close() {
      try { await Promise.race([send('Browser.close'), sleep(1500)]); } catch {}
      ws.terminate();
      await stopChild(child, 'SIGKILL');
    },
  };
}

const KEYS = { Space: [' ', 32], ShiftLeft: ['Shift', 16], Enter: ['Enter', 13], KeyW: ['w', 87], KeyA: ['a', 65], KeyS: ['s', 83], KeyD: ['d', 68], KeyF: ['f', 70], KeyH: ['h', 72] };

async function makePage(send, listen, { width = 1280, height = 720, dpr = 1, touch = false, cpu = 1 } = {}) {
  const errors = [], logs = [], requests = new Map();
  listen((method, p) => {
    if (method === 'Runtime.exceptionThrown') errors.push('exception: ' + (p.exceptionDetails.exception?.description ?? p.exceptionDetails.text));
    else if (method === 'Runtime.consoleAPICalled') {
      const line = `${p.type}: ${p.args.map((a) => a.value ?? a.description).join(' ')}`;
      (p.type === 'error' || p.type === 'warning' ? errors : logs).push(line);
    } else if (method === 'Log.entryAdded') { if (p.entry.level !== 'verbose' && !p.entry.url?.endsWith('/favicon.ico')) errors.push(`${p.entry.level}: ${p.entry.text} ${p.entry.url ?? ''}`); }
    else if (method === 'Network.requestWillBeSent') requests.set(p.requestId, { url: p.request.url });
    else if (method === 'Network.responseReceived') Object.assign(requests.get(p.requestId) ?? {}, { status: p.response.status });
    else if (method === 'Network.loadingFinished') Object.assign(requests.get(p.requestId) ?? {}, { bytes: p.encodedDataLength });
  });
  for (const d of ['Page', 'Runtime', 'Log', 'Network', 'Performance']) await send(`${d}.enable`);

  const page = {
    errors, logs, requests, send,
    async size(w, h, ratio = 1, isTouch = false) {
      await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: ratio, mobile: isTouch, screenOrientation: { type: w > h ? 'landscapePrimary' : 'portraitPrimary', angle: w > h ? 90 : 0 } });
      await send('Emulation.setTouchEmulationEnabled', { enabled: isTouch, maxTouchPoints: isTouch ? 5 : 1 });
    },
    cpu: (rate) => send('Emulation.setCPUThrottlingRate', { rate }),
    async evaluate(fn, ...args) {
      const expression = typeof fn === 'function' ? `(${fn})(...${JSON.stringify(args)})` : fn;
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    },
    async waitFor(expr, timeout = 20000) {
      const end = Date.now() + timeout;
      while (Date.now() < end) { if (await page.evaluate(`!!(${expr})`).catch(() => false)) return; await sleep(50); }
      throw new Error('timeout waiting for ' + expr);
    },
    goto: (url) => send('Page.navigate', { url }),
    /** Opens the game, passes the title screen and waits for window.game. */
    async join(url, { name = 'Тест', body = 'm' } = {}) {
      await page.goto(url + '#dev');
      await page.waitFor(`document.querySelector('.title form button') && !document.querySelector('.title form button').disabled`, 40000);
      await page.evaluate((n, b) => { const f = document.querySelector('.title form'); f.elements.name.value = n; f.elements.body.value = b; f.requestSubmit(); }, name, body);
      await page.waitFor('window.game', 20000);
      await sleep(1200);
    },
    async keyDown(code) {
      const [key, vk] = KEYS[code];
      await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    },
    async keyUp(code) {
      const [key, vk] = KEYS[code];
      await send('Input.dispatchKeyEvent', { type: 'keyUp', code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    },
    async tapKey(code, ms = 60) { await page.keyDown(code); await sleep(ms); await page.keyUp(code); },
    /** Raw touch events. points: [{x, y, id}] in CSS pixels. */
    touch: (type, points = []) => send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id ?? 0 })) }),
    async tap(x, y, ms = 60) { await page.touch('touchStart', [{ x, y }]); await sleep(ms); await page.touch('touchEnd'); },
    async drag(from, to, ms = 300, hold = 0) {
      await page.touch('touchStart', [from]);
      for (let i = 1; i <= 10; i++) { await sleep(ms / 10); await page.touch('touchMove', [{ x: from.x + (to.x - from.x) * i / 10, y: from.y + (to.y - from.y) * i / 10 }]); }
      await sleep(hold);
      await page.touch('touchEnd');
    },
    async screenshot(file) {
      const { data } = await send('Page.captureScreenshot', { format: file.endsWith('.png') ? 'png' : 'jpeg', ...(file.endsWith('.png') ? {} : { quality: 85 }) });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(data, 'base64'));
      return file;
    },
    /** Real intervals between animation frames, in ms. */
    frames: (ms = 3000) => page.evaluate((ms) => new Promise((resolve) => {
      const out = [];
      let last = 0, start = 0;
      const tick = (t) => {
        if (last) out.push(t - last); else start = t;
        last = t;
        if (t - start < ms) requestAnimationFrame(tick);
        else { const s = [...out].sort((a, b) => a - b); const q = (k) => +s[Math.floor((s.length - 1) * k)].toFixed(2); resolve({ n: s.length, median: q(0.5), p95: q(0.95), max: q(1) }); }
      };
      requestAnimationFrame(tick);
    }), ms),
    gpu: () => page.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'), e = g?.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'no webgl2'; }),
  };
  await page.size(width, height, dpr, touch);
  if (cpu > 1) await page.cpu(cpu);
  return page;
}

/** Test-only hooks inside the game: teleport without the server pulling back, forced day or night, state recorder. */
export const HOOKS = `(() => {
  const g = window.game;
  if (window.play) return;
  const send = g.net.tick.bind(g.net);
  const air = g.air.update.bind(g.air), night = g.town.setNight;
  let forced = null;
  g.air.update = (dt, f, n) => air(dt, f, forced ?? n);
  g.town.setNight = (n) => night(forced ?? n);
  window.play = {
    night(v) { forced = v; },
    offline(on) { g.net.tick = on ? () => {} : send; },
    /** Puts hero and horse somewhere. Stops sending state, or the server would pull the hero back. */
    place(x, z, { horse = [3, 0], face = 0 } = {}) {
      this.offline(true);
      Object.assign(g.me, { x, z, vx: 0, vz: 0, face, roll: 0, rest: 0 });
      if (horse) Object.assign(g.steed, { x: x + horse[0], z: z + horse[1], v: 0, face, skid: false });
      g.cam.focus.set(x, g.camera.position.y * 0, z);
      g.cam.lead.set(0, 0);
    },
    record() {
      const rows = this.rows = []; this.on = true;
      const tick = () => {
        if (!this.on) return;
        const { me, steed: s } = g;
        rows.push({ t: performance.now() / 1000, mode: g.mode, x: me.x, z: me.z, v: Math.hypot(me.vx, me.vz), face: me.face, roll: me.roll, hx: s.x, hz: s.z, hv: s.v, hface: s.face, skid: s.skid });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    stop() { this.on = false; return this.rows; },
  };
})()`;
