import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';
import { TRADER } from '../shared/trade.js';

const PORT = process.env.PETLYA_TEST_PORT ? Number(process.env.PETLYA_TEST_PORT) + 11 : 3191;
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
      env: { ...process.env, HOST: '127.0.0.1', PUBLIC_DEBUG: '0', PLAYGROUND: '1', PORT, SAVES: saves },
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

const token = 'veteran'.repeat(3);
const other = 'settler'.repeat(3);
const goods = { ash: 13, hide: 5, bone: 6, brand: 2 };
const zero = { ash: 0, hide: 0, bone: 0, brand: 0 };

// Freeze the old wire and disk shapes independently of today's generator.
function weapon(id, type) {
  const blade = type === 'sabre';
  return {
    id, type, el: 'fire', rank: 3, rules: [{ id: blade ? 'hook' : 'veins', k: 1.23 }],
    curse: blade ? 'glass' : 'nine', aura: 'embers', power: 1.24, nick: 'Пепел', make: 'Старая сталь',
    parts: { barrel: 3, drum: 2, grip: 1, hammer: 4, extra: 6, stock: 5, blade: 8, guard: 11 },
    metal: 'iron', wear: 0.32, story: { from: 'Холм', past: 'Пережил пожар.', kills: 19, owners: ['Лис', 'Вера'] },
  };
}
const old = {
  name: 'Вера', body: 'f', x: 82, z: 115, scar: 25,
  own: {
    blade: weapon('steel', 'sabre'), gun: weapon('lead', 'musket'), goods,
    bag: Array.from({ length: 12 }, (_, i) => weapon('old' + i, ['pistols', 'sawnoff', 'revolver'][i % 3])),
    streak: 2, kills: 43, opened: { chest: Date.now() },
  },
};
const veteran = { ...old, own: { ...old.own, coins: 16, raccoon: true, mount: 'raccoon', grabReady: 1234, dry: 5 } };
const defaults = { coins: 0, raccoon: false, panther: false, job: null, jobbed: { day: 0, done: [] }, mount: 'horse', grabReady: 0, dry: 8, xp: 0, perks: [] };
const grave = { id: 'stone', owner: key(token), name: old.name, x: old.x, z: old.z, goods, items: [weapon('relic', 'pistols')] };
const write = (name, data) => writeFile(name, JSON.stringify(data));

async function join(id) {
  const p = await connect(id);
  p.say({ t: 'join', token: id });
  p.hero = await p.until('hello');
  p.bag = await p.until('bag');
  p.growth = await p.until('growth');
  return p;
}

function check(p, save) {
  const { name, body, x, z, scar, own } = save;
  assert.equal(p.hero.name, name);
  assert.equal(p.hero.body, body);
  assert.deepEqual(p.hero.s.slice(0, 2), [x, z]);
  assert.deepEqual(p.hero.s.slice(11, 13), [100 - scar, scar]);
  assert.deepEqual(p.hero.build, { blade: own.blade, gun: own.gun });
  for (const k of ['blade', 'gun', 'bag', 'goods', 'coins', 'mount', 'raccoon']) assert.deepEqual(p.bag[k], own[k], k);
  assert.deepEqual(p.growth, { t: 'growth', xp: own.xp, perks: own.perks });
}

test('pre-wallet and HEAD saves keep every field through restart, including full bags and graves', () =>
  withServer(async ({ file, saves, read, restart }) => {
    for (let pass = 0; pass < 2; pass++) {
      for (const [id, save] of [[token, veteran], [other, old]]) {
        const p = await join(id);
        const expected = { ...save, own: { ...defaults, ...save.own } };
        check(p, expected);
        const loot = await p.until('loot');
        assert.deepEqual(loot.opened, ['chest']);
        assert.deepEqual(loot.graves, [{ id: grave.id, name: old.name, x: old.x, z: old.z, own: id === token, rich: true }]);
        if (pass) assert.deepEqual(await read(file(id)), expected);
      }
      if (!pass) await restart();
    }
    assert.deepEqual(await read(path.join(saves, 'graves.json')), [grave]);
  }, async ({ file, saves }) => {
    await write(file(token), veteran);
    await write(file(other), old);
    await write(path.join(saves, 'graves.json'), [grave]);
  }));

test('legacy gun wounds a foe, third death buries the bag, shopping and recovery survive restart', () =>
  withServer(async ({ file, read, restart, saves }) => {
    const p = await join(token);
    const s = [...p.hero.s];
    s[0]++;
    p.say({ t: 's', s });
    await p.until('w', m => m.p.some(row => row[0] === p.hero.id && row[1] === s[0]));
    p.say({ t: 'summon', kind: 'brute', x: s[0], z: s[1], n: 1, awake: true });
    const target = row => row[1] === 4 && Math.hypot(row[2] - s[0], row[3] - s[1]) < 6;
    const [f] = (await p.until('w', m => m.f.some(target))).f.find(target);
    p.say({ t: 'hit', f, h: { by: 'gun', aimed: true }, dx: 0, dz: 1 });
    await p.until('hurt', m => m.f === f && m.by === p.hero.id && m.hp < 1);
    s[11] = 0;
    p.say({ t: 's', s });
    p.say({ t: 'died' });
    const stone = await p.until('grave', m => m.own && m.rich);
    await p.until('lost');
    assert.deepEqual((await p.until('bag', m => !m.bag.length)).goods, zero);
    await restart();
    const [buried] = await read(path.join(saves, 'graves.json'));
    assert.equal(buried.id, stone.id);
    assert.deepEqual(buried.items, old.own.bag);
    assert.deepEqual(buried.goods, goods);
    assert.equal((await read(file(token))).own.streak, 3);

    const q = await join(token);
    q.say({ t: 'dig', id: stone.id });
    await q.until('dug', m => m.id === stone.id);
    const recovered = await q.until('bag', m => m.bag.length === 12);
    assert.deepEqual(recovered.bag, old.own.bag);
    assert.deepEqual(recovered.goods, goods);
    q.say({ t: 's', s: [TRADER.x, TRADER.z, ...q.hero.s.slice(2)] });
    const who = 'trader';
    q.say({ t: 'sell', who, id: recovered.bag[0].id });
    const sold = await q.until('bag', m => m.bag.length === 11);
    const [offer] = (await q.until('wares')).list;
    const cursor = q.seen.length;
    q.say({ t: 'buy', who, id: offer.item.id });
    const bought = await q.until('bag', m => m.coins === sold.coins - offer.price && m.bag.length === 12, cursor);
    const item = bought.bag.at(-1);
    assert.deepEqual(item, { ...offer.item, id: item.id, story: { ...offer.item.story, owners: [old.name] } });
    await restart();
    const r = await join(token);
    assert.deepEqual(r.bag, bought);
    assert.deepEqual((await r.until('loot')).graves, []);
  }, ({ file }) => write(file(token), veteran)));

const broken = new Map([
  ['empty'.repeat(4), ''],
  ['truncated'.repeat(2), '{"own":'],
  ['invalid'.repeat(3), '{"scar":NaN}'],
  ['null'.repeat(5), 'null'],
]);

test('unreadable files stay untouched and another player can still rejoin', () =>
  withServer(async ({ file, restart }) => {
    const expected = { ...old, own: { ...defaults, ...old.own } };
    const good = await join(other);
    for (const id of broken.keys()) {
      const p = await connect(id);
      const closed = once(p.ws, 'close', { signal: AbortSignal.timeout(8000) });
      p.say({ t: 'join', token: id });
      assert.equal((await closed)[0], 4004);
    }
    good.say({ t: 'ping', n: 42 });
    await good.until('pong', m => m.n === 42);
    await restart();
    for (const [id, raw] of broken) assert.equal(await readFile(file(id), 'utf8'), raw);
    check(await join(other), expected);
  }, async ({ file }) => {
    for (const [id, raw] of broken) await writeFile(file(id), raw);
    await write(file(other), old);
  }));

for (const [label, fields] of [
  ['unknown perks and negative XP', { xp: -10, perks: ['missing', '__proto__'] }],
  ['null optional fields', { xp: null, perks: null, grabReady: null }],
  ['negative inventory', { coins: -5, goods: { ...goods, ash: -1 } }],
  ['unknown weapon', { bag: [weapon('lost', 'unknown')] }],
  ['null gear', { blade: null }],
  ['null opened', { opened: null }],
]) {
  test(label + ' cannot break another session', () =>
    withServer(async ({ file, restart }) => {
      const good = await join(other);
      const p = await connect(token);
      p.say({ t: 'join', token });
      const result = await Promise.race([
        p.until('growth').then(() => 'loaded'),
        once(p.ws, 'close').then(([code]) => code),
      ]);
      if (result !== 'loaded') assert.equal(result, 4004);
      good.say({ t: 'ping', n: 42 });
      await good.until('pong', m => m.n === 42);
      await restart();
      check(await join(other), { ...old, own: { ...defaults, ...old.own } });
      if (result !== 'loaded') return;
      const bag = await p.until('bag');
      assert.ok(bag.coins >= 0 && Object.values(bag.goods).every(n => n >= 0));
      assert.ok(!bag.bag.some(item => item.type === 'unknown'));
      assert.deepEqual(await p.until('growth'), { t: 'growth', xp: 0, perks: [] });
    }, async ({ file }) => {
      await write(file(other), old);
      await write(file(token), { ...veteran, own: { ...veteran.own, ...fields } });
    }));
}

test('one malformed grave cannot block unrelated players or erase valid graves', () => withServer(async ({ saves, read, restart }) => {
  const p = await join(other);
  await p.until('loot', m => m.graves.some(g => g.id === grave.id && g.rich));
  await restart();
  const stones = await read(path.join(saves, 'graves.json'));
  assert.deepEqual(stones.find(g => g.id === grave.id), grave);
  check(await join(other), { ...old, own: { ...defaults, ...old.own } });
}, async ({ file, saves }) => {
  await write(file(other), old);
  await write(path.join(saves, 'graves.json'), [{ ...grave, id: 'bad', items: null }, grave]);
}));
