import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';
import { rng } from '../shared/world.js';
import { TRADER } from '../shared/trade.js';

const PORT = process.env.PETLYA_TEST_PORT ? Number(process.env.PETLYA_TEST_PORT) + 12 : 3192;
assert.ok(Number.isInteger(PORT) && PORT > 0 && PORT <= 65535 && PORT !== 3000);
const key = token => createHash('sha256').update(token).digest('hex').slice(0, 32);

async function withServer(run, prepare = async () => {}) {
  const saves = await mkdtemp(path.join(tmpdir(), 'petlya-'));
  const file = token => path.join(saves, key(token) + '.json');
  const read = async name => JSON.parse(await readFile(name, 'utf8'));
  let child;
  async function stop(signal = 'SIGTERM') {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const done = once(child, 'exit');
    child.kill(signal);
    const timer = setTimeout(() => child.kill('SIGKILL'), 1500);
    const [code] = await done;
    clearTimeout(timer);
    if (signal === 'SIGTERM') assert.equal(code, 0);
  }
  async function restart() {
    await stop();
    child = spawn(process.execPath, ['server/index.js'], {
      env: { ...process.env, HOST: '127.0.0.1', PUBLIC_DEBUG: '0', PLAYGROUND: '', PORT, SAVES: saves },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    await once(child.stdout, 'data', { signal: AbortSignal.timeout(12000) });
  }
  try {
    await prepare({ saves, file });
    await restart();
    await run({ saves, file, read, restart, stop });
  } finally {
    await stop('SIGKILL');
    await rm(saves, { recursive: true, force: true });
  }
}

async function connect(token) {
  const ws = new WebSocket('ws://127.0.0.1:' + PORT + '/ws');
  const seen = [];
  ws.on('message', raw => seen.push(JSON.parse(raw)));
  await once(ws, 'open');
  const say = m => ws.send(JSON.stringify(m));
  async function until(t, match = () => true, start = 0) {
    const end = Date.now() + 8000;
    while (Date.now() < end) {
      for (; start < seen.length; start++) {
        const m = seen[start];
        if (m.t === t && match(m)) return m;
      }
      assert.equal(ws.readyState, WebSocket.OPEN, 'socket closed waiting for ' + t);
      await delay(5);
    }
    assert.fail('timeout waiting for ' + t);
  }
  return { ws, token, say, seen, until };
}

const types = `join s cargo wake knell hit strike caught loose do chat team pick open dig equip throw reforge graft
  ask offer accept undeal died pay cancelPay switchMount toss grab board takeJob leaveJob payJob debug letgo raise tie untie wares buy
  sell barter ping gift boss learn summon hello enter leave back w foe bullet rope hurt dead gear loot drop
  taken opened grave dug lost asked bag paid mountKind note pong struck pool down raised growth roamer chatSlow`.split(/\s+/);

function messages(seed) {
  const random = rng(seed);
  const pick = list => list[Math.floor(random() * list.length)];
  const junk = [null, false, true, -1, 1e200, [], [[{ id: 'x' }]], { value: { n: [] } },
    'x'.repeat(900), '__proto__', 'constructor', 'rust-gun', 1, 2, 3, 4];
  let deck = [];
  return (pre, fallen) => {
    // Shuffle complete decks so rare commands are covered even in short phases.
    if (!deck.length) deck = types.filter(t => !(pre && t === 'join') && !(fallen && t === 'letgo'));
    const [t] = deck.splice(Math.floor(random() * deck.length), 1);
    if (random() < 0.18) return { t };
    const v = pick(junk);
    const m = { t, [pick(['id', 'n', 'h', 'token', 's', 'who', 'text'])]: v,
      ['__proto__']: { coins: 20, xp: 999 }, coins: 20, xp: 999 };
    if (random() < 0.5) return m;
    Object.assign(m, { id: pick(junk.slice(9)), action: pick(['coins', 'sword', 'accept', 'invite', 'cancel']),
      who: pick(['trader', 'roamer', '__proto__']), what: pick(['hide', 'bone', 'constructor']),
      h: { by: pick(['gun', 'blade', 'charm']), k: v, id: 'unknown' }, f: -1, dx: 1, dz: 0,
      channel: 'global', d: ['shot', v], sees: pick(['', null, ['x']]), to: 'rust-blade' });
    if (t === 's') m.s = Array(13).fill(0).concat(null);
    return m;
  };
}

function empty(own) {
  assert.equal(own.coins, 0);
  assert.deepEqual(own.goods, { ash: 0, hide: 0, bone: 0, brand: 0 });
  assert.deepEqual(own.bag, []);
  assert.equal(own.blade.id, 'rust-blade');
  assert.equal(own.gun.id, 'rust-gun');
  assert.equal(own.raccoon, false);
}

test('seeded protocol traffic before join, alive, buried and awaiting help', { timeout: 60000 }, () =>
  withServer(async ({ file, read, stop }) => {
    const honest = await connect('observer'.repeat(3));
    honest.say({ t: 'join', token: honest.token });
    const observer = await honest.until('hello');
    const peers = await Promise.all([1, 2, 3].map(i => connect('wanderer'.repeat(2) + i)));
    const start = performance.now();
    const next = peers.map((_, i) => messages(71931 + i));
    for (const [i, p] of peers.entries()) {
      for (let j = 0; j < 80; j++) p.say(next[i](true, false));
      p.say({ t: 'join', token: p.token });
      next[i] = messages(171931 + i);
      p.hero = await p.until('hello');
      assert.equal(p.hero.debug, false);
    }
    const [alive, dead, fallen] = peers;
    alive.say({ t: 's', s: [TRADER.x, TRADER.z, ...alive.hero.s.slice(2)] });
    fallen.say({ t: 'team', action: 'invite', id: observer.id });
    await honest.until('team', m => m.from === fallen.hero.id);
    honest.say({ t: 'team', action: 'accept', id: fallen.hero.id });
    await fallen.until('team', m => m.allies.includes(observer.id));
    for (const p of [dead, fallen]) {
      const s = [...p.hero.s];
      s[3] = 1;
      s[11] = 0;
      p.say({ t: 's', s });
      p.say({ t: 'died' });
      await p.until(p === dead ? 'lost' : 'down');
    }
    // Leave room for setup and a unique barrier under the 160 + 90/s budget.
    for (let round = 0; round <= 21; round++) {
      if (round) await delay(start + round * 1000 + 100 - performance.now());
      const n = 80001 + round;
      await Promise.all([...peers, honest].map(async (p, i) => {
        const cursor = p.seen.length;
        if (p !== honest) {
          for (let j = 0; j < (round ? 87 : 63); j++) p.say(next[i](false, p === fallen));
        }
        p.say({ t: 'ping', n });
        // On a busy machine the refill may come late and the budget swallows the ping, so it is asked again.
        const again = setInterval(() => p.say({ t: 'ping', n }), 1000);
        try { await p.until('pong', m => m.n === n, cursor); } finally { clearInterval(again); }
      }));
    }
    assert.ok(!fallen.seen.some(m => ['lost', 'raised'].includes(m.t)));
    await delay(1100); // a fresh share of the budget, or this one could be swallowed too
    fallen.say({ t: 'letgo' });
    await fallen.until('lost');
    const w = await honest.until('w', () => true, honest.seen.length);
    await honest.until('w', m => m.n > w.n && m.c !== w.c && m.p.length === 4);
    await stop();
    for (const p of [...peers, honest]) {
      for (const m of p.seen) {
        if (m.t === 'bag') empty(m);
        if (m.t === 'growth') assert.equal(m.xp, 0);
        assert.ok(!['drop', 'grave'].includes(m.t), m.t);
      }
      const { own } = await read(file(p.token));
      empty(own);
      assert.equal(own.xp, 0);
      assert.deepEqual(own.perks, []);
    }
  }));
