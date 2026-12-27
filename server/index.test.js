import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import WebSocket from 'ws';
import { once } from 'node:events';
import { DEN, PAY_MS, PRICE_RACCOON } from '../shared/market.js';
import { STASHES } from '../shared/trails.js';
import { BUILDINGS, EDGE, GRAVES, PLACES, PROPS, collide, height, nightness, placeAt } from '../shared/world.js';

const PORT = Number(process.env.PETLYA_TEST_PORT ?? 3917);

async function withServer(run, debug = undefined) {
  const saves = await mkdtemp(path.join(tmpdir(), 'petlya-'));
  let child;
  async function stop() {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const gone = once(child, 'exit');
    child.kill('SIGKILL');
    await gone;
  }
  async function restart() {
    await stop();
    child = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PUBLIC_DEBUG: debug, PORT, SAVES: saves }, stdio: ['ignore', 'pipe', 'inherit'] });
    await once(child.stdout, 'data');
  }
  try {
    await restart();
    await run(saves, restart);
  } finally {
    await stop();
    await rm(saves, { recursive: true, force: true });
  }
}

function join(token, name) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`), seen = [], waiting = [];
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    seen.push(m);
    for (const w of [...waiting]) if (w.want(m)) { waiting.splice(waiting.indexOf(w), 1); w.ok(m); }
  });
  ws.on('open', () => ws.send(JSON.stringify({ t: 'join', token, name })));
  const until = (want) => new Promise((ok, no) => {
    const old = seen.find(want);
    if (old) return ok(old);
    waiting.push({ want, ok });
    setTimeout(() => no(new Error('timed out')), 3000).unref();
  });
  return { ws, seen, until, say: (m) => ws.send(JSON.stringify(m)) };
}

test('two players see each other, move, and cannot teleport', () => withServer(async (saves) => {
  const a = join('a'.repeat(20), 'Жора'), b = join('b'.repeat(20), '<b>Друг</b>');
  const ha = await a.until((m) => m.t === 'hello'), hb = await b.until((m) => m.t === 'hello');
  assert.equal(ha.name, 'Жора');
  assert.equal(hb.name, 'bДругb', 'markup is stripped from names');

  const near = [...ha.s];
  near[0] += 1;
  a.say({ t: 's', s: near });
  await b.until((m) => m.t === 'w' && m.p.some((p) => p[0] === ha.id && Math.abs(p[1] - near[0]) < 0.02));

  const far = [...near];
  far[0] += 200;
  a.say({ t: 's', s: far });
  const back = await a.until((m) => m.t === 'back');
  assert.ok(Math.abs(back.s[0] - near[0]) < 0.02);

  a.say({ t: 'do', d: ['whistle'] });
  assert.deepEqual((({ id, d }) => ({ id, d }))(await b.until((m) => m.t === 'do')), { id: ha.id, d: ['whistle'] });

  b.ws.send('not json');
  a.ws.close();
  await b.until((m) => m.t === 'leave' && m.id === ha.id);
  await new Promise((r) => setTimeout(r, 150));
  assert.equal((await readdir(saves)).length, 1, 'the character is saved on exit');
  b.ws.close();
}));

async function collectLoot(token) {
  const a = join(token, 'Лис');
  const { s } = await a.until((m) => m.t === 'hello');
  const stash = STASHES.find((o) => o.rank === 3);
  s[0] = stash.x;
  s[1] = stash.z;
  a.say({ t: 's', s });
  a.say({ t: 'open', id: stash.id });
  const weapon = await a.until((m) => m.t === 'drop' && m.item);
  const goods = await a.until((m) => m.t === 'drop' && m.goods);
  a.say({ t: 'pick', id: weapon.id });
  a.say({ t: 'pick', id: goods.id });
  const bag = await a.until((m) => m.t === 'bag' && m.goods.ash > 0);
  assert.ok([bag.blade, bag.gun].some((item) => item.id === weapon.item.id));
  return { a, bag };
}

test('rejoining while the previous socket is open keeps the latest loot', () => withServer(async () => {
  const token = 'fox'.repeat(8);
  const { a, bag } = await collectLoot(token);
  const b = join(token, 'Лис');
  assert.deepEqual(await b.until((m) => m.t === 'bag'), bag);
  a.ws.close();
  b.ws.close();
  const c = join(token, 'Лис');
  assert.deepEqual(await c.until((m) => m.t === 'bag'), bag);
  c.ws.close();
}));

test('confirmed loot survives a hard restart before the periodic save', () => withServer(async (_, restart) => {
  const token = 'fox'.repeat(8);
  const { bag } = await collectLoot(token);
  await restart();
  const b = join(token, 'Лис');
  assert.deepEqual(await b.until((m) => m.t === 'bag'), bag);
  const stranger = join('other'.repeat(5), 'Лис');
  assert.equal((await stranger.until((m) => m.t === 'bag')).goods.ash, 0);
  stranger.ws.close();
  b.ws.close();
}));

test('an unreadable save is never replaced with starter gear', () => withServer(async (saves, restart) => {
  const token = 'fox'.repeat(8);
  await collectLoot(token);
  await restart();
  const [file] = (await readdir(saves)).filter((name) => name.endsWith('.json'));
  const save = path.join(saves, file);
  await writeFile(save, '{broken');
  const b = join(token, 'Лис');
  const [code] = await once(b.ws, 'close');
  assert.equal(code, 4004);
  assert.equal(await readFile(save, 'utf8'), '{broken');
}));

test('public playtest enables F8 for every player and drops shared coins', () => withServer(async () => {
  const a = join('a'.repeat(20), 'Лис'), b = join('b'.repeat(20), 'Ворон');
  for (const peer of [a, b]) {
    const hello = await peer.until((m) => m.t === 'hello');
    assert.equal(hello.debug, true);
    assert.equal(hello.sandbox, false);
  }
  b.say({ t: 'debug', action: 'coins' });
  const drop = await a.until((m) => m.t === 'drop' && m.coin);
  await b.until((m) => m.t === 'drop' && m.id === drop.id);
  a.ws.close();
  b.ws.close();
}));

test('PUBLIC_DEBUG=0 rejects debug commands and persists a purchased mount for other players', () => withServer(async (saves, restart) => {
  const token = 'stable'.repeat(4);
  const a = join(token, 'Лис');
  const hello = await a.until((m) => m.t === 'hello');
  assert.equal(hello.debug, false);
  a.say({ t: 'debug', action: 'coins' });
  a.say({ t: 'ping', n: 9 });
  await a.until((m) => m.t === 'pong' && m.n === 9);
  assert.ok(!a.seen.some((m) => m.t === 'drop'));

  const chest = STASHES.find((s) => s.rank === 3);
  hello.s[0] = chest.x;
  hello.s[1] = chest.z;
  a.say({ t: 's', s: hello.s });
  a.say({ t: 'open', id: chest.id });
  const drop = await a.until((m) => m.t === 'drop' && m.coin);
  a.say({ t: 'pick', id: drop.id });
  await a.until((m) => m.t === 'bag' && m.coins === 1);
  await restart();

  // Set up a returning player with the full price at the village stand.
  const file = path.join(saves, (await readdir(saves)).find((name) => name.endsWith('.json')));
  const data = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(data.own.coins, 1);
  data.own.coins = PRICE_RACCOON;
  await writeFile(file, JSON.stringify({ ...data, x: DEN.x, z: DEN.z }));
  const buyer = join(token, 'Лис');
  await buyer.until((m) => m.t === 'bag');
  for (let i = 0; i < PRICE_RACCOON; i++) {
    if (i) await new Promise((resolve) => setTimeout(resolve, PAY_MS));
    buyer.say({ t: 'pay' });
  }
  await buyer.until((m) => m.t === 'bag' && m.mount === 'raccoon' && m.coins === 0);
  await restart();
  const back = join(token, 'Лис');
  await back.until((m) => m.t === 'bag' && m.raccoon && m.coins === 0);
  const friend = join('friend'.repeat(4), 'Друг');
  const info = await friend.until((m) => m.t === 'hello');
  assert.equal(info.players.find((p) => p.name === 'Лис').mount, 'raccoon');
  back.ws.close();
  friend.ws.close();
}, '0'));

test('local chat stops at 30 m, global reaches everyone, and only the server sets the sender', () => withServer(async () => {
  const a = join('a'.repeat(20), 'Жора'), b = join('b'.repeat(20), 'Друг'), c = join('c'.repeat(20), 'Вдали');
  const [ha, hb, hc] = await Promise.all([a, b, c].map((p) => p.until((m) => m.t === 'hello')));
  // Each player's first position after joining is accepted by the server.
  hb.s[0] += 30;
  hc.s[1] += 31;
  b.say({ t: 's', s: hb.s });
  c.say({ t: 's', s: hc.s });
  await a.until((m) => m.t === 'w' && m.p.some(([id, x]) => id === hb.id && x === hb.s[0])
    && m.p.some(([id, , z]) => id === hc.id && z === hc.s[1]));

  const local = { t: 'chat', channel: 'local' };
  for (const text of [null, 42, '  ', 'a'.repeat(201)]) a.say({ ...local, text });
  a.say({ t: 'chat', channel: 'other', text: 'нет' });
  a.say({ ...local, id: hc.id, name: 'Подмена', text: ' Привет!\n Как дела? ' });
  const expected = { ...local, id: ha.id, name: ha.name, text: 'Привет! Как дела?' };
  for (const p of [a, b]) assert.deepEqual(await p.until((m) => m.t === 'chat'), expected);
  a.say({ t: 'chat', channel: 'global', text: 'повтор' });
  await a.until((m) => m.t === 'chatSlow');

  c.say({ t: 'chat', channel: 'global', text: 'Всем привет' });
  for (const p of [a, b, c]) {
    const msg = await p.until((m) => m.t === 'chat' && m.channel === 'global');
    assert.equal(msg.text, 'Всем привет');
    assert.equal(p.seen.filter((m) => m.t === 'chat').length, p === c ? 1 : 2);
    p.ws.close();
  }
}));

test('files outside the build are not served', () => withServer(async () => {
  for (const url of ['/../package.json', '/%2e%2e/package.json', '/..%2fserver%2findex.js']) {
    const res = await fetch(`http://127.0.0.1:${PORT}${url}`);
    assert.ok([403, 404].includes(res.status), `${url} -> ${res.status}`);
  }
}));

test('the county is walkable', () => {
  assert.ok(PROPS.length > 500 && GRAVES.length > 25);
  for (const p of Object.values(PLACES)) {
    const at = { x: p.x, z: p.z };
    collide(at, 0.4);
    assert.ok(Math.hypot(at.x - p.x, at.z - p.z) < 3, `${p.name} is blocked`);
  }
  for (const b of BUILDINGS) {
    const at = { x: b.x + 0.5, z: b.z + 0.5 };
    collide(at, 0.4);
    assert.ok(Math.hypot(at.x - b.x, at.z - b.z) >= Math.min(b.w, b.d) / 2, `${b.id} can be walked through`);
  }
  // No step of a metre may be a wall, except at the rim.
  for (let x = -EDGE + 20; x < EDGE - 20; x += 7) {
    for (let z = -EDGE + 20; z < EDGE - 20; z += 7) assert.ok(Math.abs(height(x + 1, z) - height(x, z)) < 0.9, `cliff at ${x},${z}`);
  }
  assert.equal(placeAt(0, -250), 'Проклятые земли');
  assert.equal(nightness(0.3), 0);
  assert.equal(nightness(0.85), 1);
});

test('teams require nearby consent, support a third player and clear on leave/disconnect', () => withServer(async () => {
  const a = join('a'.repeat(20), 'Лис'), b = join('b'.repeat(20), 'Волк'), c = join('c'.repeat(20), 'Сова');
  const [A, B, C] = await Promise.all([a,b,c].map(x => x.until(m => m.t === 'hello')));
  const act = (x, action, id) => x.say({ t: 'team', action, id });
  const state = (x, check) => x.until(m => m.t === 'team' && check(m));
  act(a, 'invite', B.id);
  await state(b, m => m.from === A.id);
  act(c, 'accept', A.id);
  act(b, 'cancel', A.id);
  b.say({ t: 'ping', n: 1 });
  await b.until(m => m.t === 'pong');
  assert.ok(b.seen.filter(m => m.t === 'team').every(m => !m.allies.length));
  act(b, 'invite', A.id);
  await state(a, m => m.from === B.id);
  act(a, 'accept', B.id);
  await state(a, m => m.allies.includes(B.id));
  await state(b, m => m.allies.includes(A.id));
  await state(c, m => m.grouped.length === 2);
  assert.ok(c.seen.filter(m => m.t === 'team').every(m => !m.allies.length));
  act(c, 'invite', A.id);
  await state(a, m => m.from === C.id);
  act(a, 'accept', C.id);
  await Promise.all([a,b,c].map(x => state(x, m => m.allies.length === 2)));
  act(b, 'leave');
  await state(a, m => m.allies.length === 1 && m.allies.includes(C.id));
  await state(b, m => !m.allies.length && m.grouped.includes(C.id));
  c.ws.close();
  await a.until(m => m.t === 'leave' && m.id === C.id);
  assert.deepEqual(a.seen.filter(m => m.t === 'team').at(-1).allies, []);
  a.ws.close();
  b.ws.close();
}));

test('moving away invalidates team invitations and blocks remote invites', () => withServer(async () => {
  const a = join('a'.repeat(20), 'Лис'), b = join('b'.repeat(20), 'Волк');
  const A = await a.until(m => m.t === 'hello'), B = await b.until(m => m.t === 'hello');
  a.say({ t: 'team', action: 'invite', id: B.id });
  await b.until(m => m.t === 'team' && m.from === A.id);
  const s = [...B.s];
  s[0] += 12;
  b.say({ t: 's', s });
  b.say({ t: 'team', action: 'accept', id: A.id });
  b.say({ t: 'team', action: 'invite', id: A.id });
  b.say({ t: 'ping' });
  await b.until(m => m.t === 'pong');
  const last = b.seen.filter(m => m.t === 'team').at(-1);
  assert.deepEqual(last.busy, []);
  assert.deepEqual(last.allies, []);
  a.ws.close();
  b.ws.close();
}));

test('a distant spawn or wake does not consume the next movement allowance', () => withServer(async () => {
  const a = join('walker'.repeat(4), 'Странник');
  const { s } = await a.until(m => m.t === 'hello');
  for (const z of [-80, s[1]]) {
    if (z === s[1]) {
      const dead = [...s];
      dead[1] = -80;
      dead[11] = 0;
      a.say({ t: 's', s: dead });
      a.say({ t: 'died' });
      const lost = await a.until(m => m.t === 'lost');
      assert.deepEqual(lost.wake, { x: s[0], z });
      a.say({ t: 'wake' });
    }
    const state = [...s];
    state[1] = z;
    a.say({ t: 's', s: state });
    state[0] += 0.25;
    a.say({ t: 's', s: state });
    a.say({ t: 'ping', n: z });
    await a.until(m => m.t === 'pong' && m.n === z);
    assert.equal(a.seen.some(m => m.t === 'back'), false, 'walking immediately after spawn');
    state[0] += 100;
    a.say({ t: 's', s: state });
    await a.until(m => m.t === 'back' && m.s[1] === z);
    a.seen.length = 0;
  }
  a.ws.close();
}));

test('horse jump time reaches observers alongside riding state', () => withServer(async () => {
  const rider = join('rider'.repeat(4), 'Всадник'), observer = join('watch'.repeat(4), 'Свидетель');
  const { id, s } = await rider.until(m => m.t === 'hello');
  await observer.until(m => m.t === 'hello');
  s[8] = 1;
  rider.say({ t: 's', s: [...s, 0.52] });
  await observer.until(m => m.t === 'w' && m.p.some(row => row[0] === id && row[9] === 1 && row[15] === 0.52));
  rider.say({ t: 's', s: [...s, 0] });
  await observer.until(m => m.t === 'w' && m.p.some(row => row[0] === id && row[15] === 0));
  rider.ws.close();
  observer.ws.close();
}));
