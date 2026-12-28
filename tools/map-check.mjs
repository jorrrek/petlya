import { registerHooks } from 'node:module';
import { createServer } from 'vite';
import WebSocket from 'ws';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { POIS } from '../shared/layout.js';
import { PLACES, roadDistance } from '../shared/world.js';

const project = fileURLToPath(new URL('../', import.meta.url));
const output = process.argv[2];
const root = await mkdtemp(join(tmpdir(), 'map-check-'));
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
let server, child, socket;
async function cleanup() {
  socket?.terminate();
  if (child?.pid && child.exitCode === null && !child.signalCode) {
    const done = once(child, 'exit');
    child.kill();
    const timeout = setTimeout(() => child.kill('SIGKILL'), 2000);
    await done;
    clearTimeout(timeout);
  }
  await server?.close();
  await rm(root, {recursive: true, force: true, maxRetries: 3});
}
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => {
  await cleanup();
  process.exit(1);
});

async function connect() {
  child = spawn(chrome, ['--headless=new', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--remote-debugging-port=0', '--user-data-dir='+join(root, 'profile'), 'about:blank'],
    {stdio: ['ignore', 'ignore', 'pipe']});
  const port = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', code => reject(Error('Chrome exited '+code)));
    child.stderr.on('data', chunk => {
      const match = /DevTools listening on ws:\/\/[^:]+:(\d+)/.exec(chunk);
      if (match) resolve(match[1]);
    });
    setTimeout(() => reject(Error('Chrome startup timed out')), 15000).unref();
  });
  const pages = await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
  socket = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl);
  await once(socket, 'open');
  let id = 0;
  const pending = new Map();
  socket.on('message', data => {
    const msg = JSON.parse(data);
    pending.get(msg.id)?.(msg);
    pending.delete(msg.id);
  });
  return (method, params = {}) => new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error(method+' timed out')), 15000);
    pending.set(++id, msg => {
      clearTimeout(timeout);
      if (msg.error) reject(Error(msg.error.message));
      else resolve(msg.result);
    });
    socket.send(JSON.stringify({id, method, params}));
  });
}

const base = '/@fs/'+project;
const html = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{background: #383839;margin: 0}</style><div id="ui"></div>
<script type="module">
import '${base}client/src/style.css';
import {createMap} from '${base}client/src/map.js';
import {POIS} from '${base}shared/layout.js';
await Promise.all(['', 'italic '].map(style => document.fonts.load(style+'16px "Old Standard TT"', 'Округ')));
const map = window.map = createMap(document.querySelector('#ui'));
const state = {me: {x: 0, z: 0, face: 2.5}, friends: [{name: 'Яков', x: -95, z: 80}], graves: [{x: 80, z: 45}]};
window.show = n => map.update({...state, known: new Set(POIS.slice(0, n).map(p => p.id))});
show(3);
const start = performance.now();
map.open();
// Flush deferred canvas commands before stopping the clock.
document.querySelector('canvas').getContext('2d').getImageData(0, 0, 1, 1);
window.elapsed = performance.now()-start;
window.scale = () => new DOMMatrix(getComputedStyle(document.querySelector('section')).transform).a;
</script>`;

function checkBoxes(boxes) {
  const names = [...Object.values(PLACES).map(p => p.name.toUpperCase()), ...POIS.map(p => p.name).filter(Boolean)];
  assert.deepEqual(boxes.map(b => b.text).sort(), names.sort());
  for (const [i, a] of boxes.entries()) {
    assert(Math.abs(a.x)+a.w<304 && Math.abs(a.y)+a.h<304, a.text);
    for (const b of boxes.slice(i+1)) {
      assert(Math.abs(a.x-b.x)>=a.w+b.w || Math.abs(a.y-b.y)>=a.h+b.h, a.text+' / '+b.text);
    }
    for (let x = -a.w; x <= a.w; x++) for (let y = -a.h; y <= a.h; y++) {
      assert(roadDistance(a.x+x, a.y+y)>3, a.text+' on road');
    }
  }
}

// Use the actual label placement code even on machines without a browser.
// Test several approximate font widths. Only the Chrome run measures real glyphs.
async function geometry() {
  const url = new URL('../client/src/map.js', import.meta.url).href;
  const hooks = registerHooks({
    load(id, context, next) {
      const result = next(id, context);
      if (id !== url) return result;
      return { ...result, source: String(result.source).replace(/^import .*\.css';$/gm, '') + '\nexport { layout };' };
    },
  });
  try {
    const { layout } = await import(url);
    for (const em of [.5, .55, .6]) {
      const boxes = layout({ measureText(text) { return {width: parseFloat(this.font.replace('italic ',''))*em*text.length}; } });
      checkBoxes([...boxes.values()]);
      console.log(boxes.size, 'names, estimated width', em, 'em');
    }
  } finally {
    hooks.deregister();
  }
}

async function browser() {
  if (output) await mkdir(output, {recursive: true});
  await writeFile(join(root, 'index.html'), html);
  server = await createServer({
    root, configFile: false, cacheDir: join(root, 'cache'), publicDir: false,
    optimizeDeps: {noDiscovery: true}, server: {host: '127.0.0.1', port: 0, ws: false, watch: null, hmr: false, fs: {allow: [root, ...['client/src','shared','node_modules'].map(dir => join(project,dir))]}},
    plugins: [{name: 'survey-test', enforce: 'pre', transform(code, id) {
      if (id === project+'client/src/map.js') return code.replace('return boxes;', 'window.boxes = [...boxes.values()]; return boxes;');
    }}],
  });
  await server.listen();
  const send = await connect();
  async function evaluate(expression) {
    const r = await send('Runtime.evaluate', {expression, returnByValue: true, awaitPromise: true});
    if (r.exceptionDetails) throw Error(r.exceptionDetails.exception?.description || expression);
    return r.result.value;
  }
  const times = [];
  for (const [width, height, mobile] of [[1280, 720, false], [844, 390, true]]) {
    await send('Emulation.setDeviceMetricsOverride', {width, height, mobile, deviceScaleFactor: 1});
    await send('Emulation.setTouchEmulationEnabled', {enabled: mobile, maxTouchPoints: 5});
    await send('Page.navigate', {url: server.resolvedUrls.local[0]+'?w='+width});
    for (let i=0;i<100;i++) {
      if (await evaluate('location.search === "?w='+width+'" && !!window.boxes')) break;
      await delay(80);
    }
    await delay(300);
    const [boxes, ms, res] = await evaluate('[boxes,elapsed,document.querySelector("canvas").width]');
    console.log(width, height, res, ms.toFixed(1)+' ms', boxes.length+' names');
    times.push(ms);
    assert.equal(res, mobile ? 1200 : 2048);
    checkBoxes(boxes);
    if (output) for (const n of [3, POIS.length]) {
      await evaluate('show('+n+')');
      const shot = await send('Page.captureScreenshot');
      await writeFile(join(output, width+'x'+height+'-'+(n===3?'three': 'all')+'.png'), Buffer.from(shot.data, 'base64'));
    }
    const x = width/2, y = height/2;
    if (mobile) {
      const touch = (type, d) => send('Input.dispatchTouchEvent', {type, touchPoints: d ? [{x: x-d, y, id: 1}, {x: x+d, y, id: 2}] : []});
      await touch('touchStart', 30);
      await touch('touchMove', 65);
      await touch('touchEnd');
    } else {
      await send('Input.dispatchMouseEvent', {type: 'mouseWheel', x, y, deltaX: 0, deltaY: -400});
    }
    await delay(100);
    const zoom = await evaluate('scale()');
    assert(zoom>1 && zoom<=3, 'zoom');
    const left = () => evaluate('document.querySelector("section").getBoundingClientRect().left');
    const before = await left();
    for (const type of ['mousePressed', 'mouseMoved', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', {type, x: type==='mousePressed'?x: x+40, y, button: 'left', clickCount: 1});
    }
    assert(Math.abs(await left()-before)>30, 'drag');
    await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'Escape', code: 'Escape'});
    assert.equal(await evaluate('map.isOpen'), false);
    await evaluate('map.open()');
    await send('Input.dispatchKeyEvent', {type: 'keyDown', key: 'm', code: 'KeyM'});
    assert.equal(await evaluate('map.isOpen'), false);
    await evaluate('map.open()');
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', {type, x: 10, y: 10, button: 'left', clickCount: 1});
    }
    assert.equal(await evaluate('map.isOpen'), false);
  }
  assert(times.every(t => t<250), 'Drawing exceeded 250 ms');
  console.log('Passed', output ?? '');
}

try {
  await geometry();
  try {
    await browser();
  } catch (err) {
    if (output || !['EPERM','EACCES','ENOENT'].includes(err.code)) throw err;
    console.warn('Geometry passed. Browser checks skipped:', err.code, err.syscall);
  }
} finally {
  await cleanup();
}
