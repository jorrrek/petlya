// Serves the built game and runs the shared world. One process, one port:
// point the "Игровая" app at this port to let a friend in.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { CHAT_LIMIT, CHAT_RADIUS } from '../shared/chat.js';
import { ELEMENTS } from '../shared/arsenal.js';
import { RULES, mostOf } from '../shared/charms.js';
import { makeItem } from '../shared/forge.js';
import { ACT, KINDS } from '../shared/foes.js';
import { BELL, PARTS } from '../shared/hangman.js';
import { Realm } from '../shared/realm.js';
import { SNEAK_SPEED } from '../shared/stealth.js';
import { DAY_LENGTH, EDGE, PLACES, clamp, nightness } from '../shared/world.js';
import { fileServer } from './files.js';
import { Convoy } from './convoy.js';
import { strike } from './duel.js';
import { Growth } from './growth.js';
import { Jobs } from './jobs.js';
import { Loot } from './loot.js';
import { Duels } from './duels.js';
import { Market, scatter } from './market.js';
import { Mercy } from './mercy.js';
import { createTeams } from './teams.js';
import { Traders } from './traders.js';
import { Wild } from './wild.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sandbox = process.argv.includes('--sandbox');
const SAVES = sandbox ? path.join(ROOT, 'data', 'sandbox') : process.env.SAVES ?? path.join(ROOT, 'data', 'players');
const PORT = Number(process.env.PORT ?? (sandbox ? 3011 : 3000));
const HOST = sandbox ? '127.0.0.1' : process.env.HOST ?? '127.0.0.1';
const TICK = 50; // ms between snapshots
const MAX_PLAYERS = 32;
const MAX_SPEED = 19; // m/s, a little above a full gallop
const SIGHT = 80; // how far around a player enemies are told about
const SHELTER = 42; // enemies do not follow into the town

const server = http.createServer(fileServer(path.join(ROOT, 'dist')));

// ---------- players ----------

const players = new Map(); // id -> player
let nextId = 1;
let clock = DAY_LENGTH * 0.3; // start in the grey of the morning

/** What a token is called in files: the token itself is a password and is never written down. */
const keyOf = (token) => createHash('sha256').update(token).digest('hex').slice(0, 32);
const saveFile = (token) => path.join(SAVES, `${keyOf(token)}.json`);

// A token can outlive several sockets. Serialize writes across all of them.
const writes = new Map();
const sessions = new Map(); // token -> latest socket, including connections still loading

async function load(token) {
  try {
    const data = JSON.parse(await fs.readFile(saveFile(token), 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid character save');
    return data;
  } catch (e) {
    if (e.code === 'ENOENT') return {};
    throw e; // Never replace an unreadable save with a starter character.
  }
}

function save(p) {
  const file = saveFile(p.token), tmp = `${file}.${p.id}.tmp`;
  const data = JSON.stringify({ name: p.name, body: p.body, x: p.s[0], z: p.s[1], scar: p.s[12], own: p.own });
  const writing = (writes.get(p.token) ?? Promise.resolve()).then(async () => {
    await fs.mkdir(SAVES, { recursive: true });
    await fs.writeFile(tmp, data);
    await fs.rename(tmp, file);
    return true;
  }).catch((e) => {
    console.error('save failed:', e.message);
    send(p.ws, { t: 'note', text: 'Не удалось сохранить персонажа. Не выходи из игры.' });
    return false;
  }).finally(() => {
    if (writes.get(p.token) === writing) writes.delete(p.token);
  });
  writes.set(p.token, writing);
  return writing;
}

// A bag update can also be just a trade preview. Only persist real inventory changes.
// Freeze the reply before waiting, as another pickup may already be on its way.
async function sendLoot(p, m) {
  if (m.t !== 'bag') return send(p.ws, m);
  const own = JSON.stringify(p.own);
  if (own !== p.lastOwn) {
    p.lastOwn = own;
    save(p);
  }
  const reply = JSON.stringify(m);
  const pending = writes.get(p.token);
  if (pending && !(await pending)) p.lastOwn = null;
  if (p.ws.readyState === 1) p.ws.send(reply);
}

const send = (ws, msg) => ws.readyState === 1 && ws.send(JSON.stringify(msg));
const broadcast = (msg, except) => {
  const text = JSON.stringify(msg);
  for (const p of players.values()) if (p !== except && p.ws.readyState === 1) p.ws.send(text);
};
const teams = createTeams(players, send);
const card = (p) => ({ id: p.id, name: p.name, body: p.body, build: p.build, mount: p.own.mount });
const cleanName = (v) => String(v ?? '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 16) || 'Бродяга';

// ---------- the wild ----------

const round = (v) => Math.round(v * 100) / 100;
let news = []; // what happened to enemies since the last snapshot
/** Wounds are felt at once, so they do not wait for the next snapshot. */
const realm = new Realm({
  say(m) {
    if (m.t !== 'hurt' && m.t !== 'dead') return news.push(m);
    const f = realm.foes.get(m.f), text = JSON.stringify({ ...m, dx: round(m.dx), dz: round(m.dz), n: Date.now() });
    for (const p of players.values()) if (f && Math.hypot(f.x - p.s[0], f.z - p.s[1]) < SIGHT && p.ws.readyState === 1) p.ws.send(text);
  },
});
const wild = new Wild(realm);
const tell = (p, m) => send(p.ws, m);
const mercy = new Mercy({ players, send: tell, bury: (p) => loot.died(p) });
const loot = new Loot({
  players, realm, send: sendLoot, all: broadcast, clock: () => clock, file: path.join(SAVES, 'graves.json'),
  waits: (p) => mercy.fell(p, Date.now()),
  friends: (p, key) => [...(p.team ?? [])].some((q) => q.key === key),
});
const growth = new Growth({ players, send: tell, changed(p) { place(p); save(p); } }), traders = new Traders(loot), jobs = new Jobs({ loot, growth, send: tell });
teams.bound = (p) => mercy.bound(p);
const market = new Market(loot);
const duels = new Duels(players, send);
const convoy = new Convoy({ realm, loot, growth, players, all: broadcast, send: tell });
await loot.restore();
realm.fallen = (f, by) => { convoy.fallen(f, by); growth.fallen(f, by); jobs.fallen(f, by); loot.fallen(f, by); };

/** Keeps the realm's idea of a player next to what he reports. */
function place(p) {
  const s = p.s, riding = s[8] > 0;
  const q = realm.players.get(p.id) ?? { id: p.id };
  Object.assign(q, { x: s[0], z: s[1], vx: riding ? Math.sin(s[6]) * s[7] : s[9], vz: riding ? Math.cos(s[6]) * s[7] : s[10], face: s[2], build: p.build, perks: p.own.perks, down: s[3] === 1 || s[11] <= 0 });
  q.sneaking = s[15] === 1 && (!riding || p.own.mount === 'panther') && !q.down && s[3] !== 4;
  if (s.length > STATE + 1) s[15] = q.sneaking ? 1 : 0;
  q.riding = riding;
  q.sheltered = Math.hypot(q.x - PLACES.town.x, q.z - PLACES.town.z) < SHELTER;
  const wears = (curse) => p.build.blade.curse === curse || p.build.gun.curse === curse;
  q.beacon = wears('beacon') && nightness((clock / DAY_LENGTH) % 1) > 0.5;
  q.hunted = wears('hunted');
  realm.players.set(p.id, q);
}

const unit = (v) => clamp(Number(v) || 0, 0, 1);
/** Only what a hit may honestly contain, whatever arrived over the wire. */
function cleanHit(h, build, perks) {
  if (h?.by === 'charm') return Object.hasOwn(RULES, h.id) ? { by: 'charm', id: h.id, el: ELEMENTS.includes(h.el) ? h.el : null } : null;
  const hit = plainHit(h);
  if (hit) hit.k = clamp(Number(h.k) || 1, 0.3, mostOf(build, hit.by, perks));
  return hit;
}
function plainHit(h) {
  if (h?.by === 'blade' && h.parry) return { by: 'blade', parry: true, step: 0, charge: null, back: false, ride: 0, skill: false };
  if (h?.by === 'blade') return { by: 'blade', step: clamp(h.step | 0, 0, 3), charge: h.charge == null ? null : unit(h.charge), back: !!h.back, ride: unit(h.ride), skill: !!h.skill };
  if (h?.by === 'gun') return { by: 'gun', hot: h.hot ? 1 : 0, aimed: !!h.aimed, drawn: !!h.drawn, far: unit(h.far), pierced: !!h.pierced, skill: !!h.skill };
  return null;
}

// ---------- the wire ----------

// A player's state: x, z, facing, stance, horse x, horse z, horse facing, horse speed, riding, vx, vz, hp, scar, hand, optional horse jump time remaining and stealth flag
const STATE = 14;

function leave(p) {
  if (!players.has(p.id)) return;
  if (p.fallen) mercy.end(p); // walking out does not save anybody
  duels.leave(p);
  loot.leave(p);
  teams.leave(p);
  players.delete(p.id);
  teams.sync();
  realm.players.delete(p.id);
  broadcast({ t: 'leave', id: p.id });
  save(p);
}

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
wss.on('connection', (ws, req) => {
  const local = req.socket.remoteAddress === '127.0.0.1' &&
    req.headers.host === '127.0.0.1:' + server.address().port && req.headers.origin === 'http://' + req.headers.host;
  if (sandbox && !local) return ws.close(4001, 'local only');
  // Temporary public playtest. Keep the local sandbox's origin check independent.
  const debug = sandbox || (process.env.PUBLIC_DEBUG ?? '1') === '1';
  let nextDebug = 0;
  let nextChat = 0;
  let p = null, budget = 160, token = null;
  const refill = setInterval(() => (budget = Math.min(160, budget + 90)), 1000);

  ws.on('message', async (raw) => {
    if (budget-- <= 0) return;
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;

    if (m.t === 'join' && !token) {
      if (typeof m.token !== 'string' || !/^[\w-]{16,64}$/.test(m.token)) return ws.close(4001, 'token');
      token = m.token;
      // Claim the slot before I/O. A reload can beat the old socket's close event.
      const previous = sessions.get(token);
      if (!previous && sessions.size >= MAX_PLAYERS) return ws.close(4002, 'full');
      sessions.set(token, ws);
      if (previous) {
        const player = [...players.values()].find((q) => q.ws === previous);
        if (player) leave(player);
        previous.close(4003, 'elsewhere');
      }
      let old;
      try {
        const pending = writes.get(token);
        if (pending && !(await pending)) throw new Error('Previous session was not saved');
        old = await load(token);
      } catch (e) {
        console.error('load failed:', e.message);
        return ws.close(4004, 'save unavailable');
      }
      if (ws.readyState !== 1 || sessions.get(token) !== ws || closing) return;
      const spot = { x: old.x ?? PLACES.town.x + 2, z: old.z ?? PLACES.town.z + 6 }, scar = clamp(Number(old.scar) || 0, 0, 75);
      p = {
        id: nextId++, ws, token, at: Date.now(), slack: 6, key: keyOf(token),
        name: cleanName(m.name ?? old.name), body: (m.body ?? old.body) === 'f' ? 'f' : 'm',
        s: [spot.x, spot.z, 0, 0, spot.x + 3, spot.z, 0, 0, 0, 0, 0, 100 - scar, scar, 0],
      };
      loot.arrive(p, old);
      growth.arrive(p);
      jobs.arrive(p);
      p.lastOwn = JSON.stringify(p.own);
      p.waking = true; // the first word about where he stands is believed: he may be back after a lost connection
      players.set(p.id, p);
      place(p);
      send(ws, { t: 'hello', id: p.id, debug, sandbox, stealth: true, duels: true, clock, s: p.s, name: p.name, body: p.body, build: p.build, players: [...players.values()].map(card) });
      broadcast({ t: 'enter', ...card(p) }, p);
      loot.greet(p);
      growth.tell(p);
      jobs.tell(p);
      send(ws, traders.where());
      convoy.greet(p);
      teams.sync();
      return;
    }
    if (!p || !players.has(p.id) || closing) return;

    if (m.t === 's' && Array.isArray(m.s) && (m.s.length === STATE || m.s.length === STATE + 1 || m.s.length === STATE + 2) && m.s.every(Number.isFinite)) {
      const now = Date.now(), dt = Math.min(1, (now - p.at) / 1000);
      p.at = now;
      // Players own their movement so that dodging never waits for the network.
      // The server only refuses teleports.
      p.slack = Math.min(8, p.slack + MAX_SPEED * dt);
      const step = Math.hypot(m.s[0] - p.s[0], m.s[1] - p.s[1]);
      if (step > p.slack && !p.waking) return send(ws, { t: 'back', s: p.s });
      // Spawn and reconnect establish a new origin, not a distance travelled this tick.
      p.slack = p.waking ? 6 : p.slack - step;
      // Budget for quiet movement, allowing a short lunge and packets arriving in bursts.
      p.quiet = Math.min(1.35, (p.quiet ?? 1.35) + (SNEAK_SPEED + .25) * dt);
      if (m.s[15] === 1) {
        if (!p.waking) p.quiet -= step;
        if (p.quiet < 0) { m.s[15] = 0; p.quiet = 0; }
      }
      p.waking = false;
      p.s = m.s;
      for (const i of [0, 1, 4, 5]) p.s[i] = clamp(p.s[i], -EDGE, EDGE);
      place(p);
    } else if (m.t === 'team') {
      teams.act(p, m);
    } else if (m.t === 'duel') {
      duels.hear(p, m);
    } else if (m.t === 'chat') {
      if (m.channel !== 'local' && m.channel !== 'global') return;
      if (typeof m.text !== 'string' || m.text.length > CHAT_LIMIT) return;
      const text = m.text.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/g, ' ').trim();
      if (!text) return;
      const now = Date.now();
      if (now < nextChat) return send(ws, { t: 'chatSlow' });
      nextChat = now + 1000;
      const msg = { t: 'chat', channel: m.channel, id: p.id, name: p.name, text };
      if (m.channel === 'global') return broadcast(msg);
      for (const q of players.values()) {
        if (Math.hypot(q.s[0] - p.s[0], q.s[1] - p.s[1]) <= CHAT_RADIUS) send(q.ws, msg);
      }
    } else if (m.t === 'hit') {
      const hit = cleanHit(m.h, p.build, p.own.perks), f = realm.foes.get(m.f), d = Math.hypot(m.dx, m.dz);
      if (!hit || !f || !(d > 0.5 && d < 1.5) || Math.hypot(f.x - p.s[0], f.z - p.s[1]) > 32) return;
      realm.hit(realm.players.get(p.id), f.id, hit, m.dx / d, m.dz / d, Object.hasOwn(PARTS, m.p) ? m.p : null);
    } else if (m.t === 'strike') {
      const hit = cleanHit(m.h, p.build, p.own.perks), d = Math.hypot(m.dx, m.dz), q = players.get(m.id);
      const blow = hit && d > 0.5 && d < 1.5 && strike(p, q, hit, m.dx / d, m.dz / d);
      if (blow) send(q.ws, blow);
    } else if (m.t === 'do' && Array.isArray(m.d) && m.d.length < 12 && typeof m.d[0] === 'string') {
      // What others should see and hear: swings, shots, rolls, whistles.
      if (m.d.some((v) => typeof v === 'string' ? v.length > 24 : typeof v === 'object' && v !== null)) return;
      broadcast({ t: 'do', id: p.id, d: m.d, n: Date.now() }, p);
      const actor = realm.players.get(p.id);
      if (m.d[0] === 'shot') realm.noise(actor, 27);
      if (m.d[0] === 'whistle') realm.noise(actor, 19);
      if (m.d[0] === 'roll') {
        realm.noise(actor, 7);
        const now = Date.now();
        if (!(now < p.nextEvade)) { p.evadeUntil = now + 250; p.nextEvade = now + 720; }
      }
    } else if (m.t === 'wake') {
      p.waking = true; // the dead get up somewhere else
      p.buried = false;
    } else if (m.t === 'caught') {
      realm.foes.get(m.f)?.mind?.caught(realm.players.get(p.id));
    } else if (m.t === 'loose') {
      const mind = realm.foes.get(m.f)?.mind;
      if (mind?.hung === p.id) mind.free(m.how === 'shot');
    } else if (m.t === 'knell' && Math.hypot(p.s[0] - BELL.x, p.s[1] - BELL.z) < BELL.reach + 2) {
      const heard = wild.call();
      broadcast({ t: 'do', id: p.id, d: ['knell'], n: Date.now() }, p);
      if (!heard) send(ws, { t: 'note', text: wild.boss ? 'Он уже здесь.' : `Холм молчит. Палач встанет через ${wild.bossIn} с.` });
    } else if (debug && m.t === 'debug' && Date.now() >= nextDebug) {
      nextDebug = Date.now() + 300;
      if (m.action === 'coins' && loot.drops.size < 180) scatter(loot, loot.at(p), 8, 1.6);
      if (m.action === 'cache' && loot.drops.size < 180) loot.lay({ goods: { ash: 12, bone: 8, hide: 4, brand: 1 } }, loot.at(p));
      if (m.action === 'sword' && loot.drops.size < 180) loot.lay({ item: loot.weapon('chest', loot.at(p), 2, 'blade', 3) }, loot.at(p));
      if (m.action === 'ready') { p.own.grabReady = 0; loot.tell(p); }
      if (m.action === 'test' && !p.s[8]) {
        p.paid = 0;
        Object.assign(p.own, { mount: 'horse', raccoon: false, coins: 0, grabReady: 0 });
        broadcast({ t: 'mountKind', id: p.id, kind: 'horse' });
        loot.tell(p, 'Тест покупки сброшен.');
      }
    } else if (mercy.hear(p, m, Date.now()) || growth.hear(p, m) || jobs.hear(p, m) || convoy.hear(p, m) || traders.hear(p, m) || market.hear(p, m) || loot.hear(p, m)) {
      // friends on the ground, knots, the notice board, the wagon's load, merchants, finds, graves, the smith, trades
    } else if (m.t === 'ping') send(ws, { t: 'pong', n: Number(m.n) || 0 });
  });

  ws.on('close', () => {
    clearInterval(refill);
    if (sessions.get(token) === ws) sessions.delete(token);
    if (p) leave(p);
  });
  ws.on('error', () => ws.terminate());
});

// ---------- world tick ----------

const foeRow = (f) => [f.id, KINDS.indexOf(f.kind), round(f.x), round(f.z), round(f.face), f.hidden ? -1 : f.act, round(f.t), round(f.wind), round(f.hp / f.max), f.mark ? ELEMENTS.indexOf(f.mark.el) : -1, f.mark?.n ?? 0, f.target === null ? 0 : 1, f.elite ? 1 : 0, ...(f.k.mounted ? [round(f.way)] : [])];
let last = performance.now();
setInterval(() => {
  const now = performance.now(), dt = Math.min(0.25, (now - last) / 1000);
  clock = (clock + dt) % DAY_LENGTH;
  last = now;
  if (!players.size) return;
  teams.tick(Date.now());
  mercy.tick(Date.now());
  realm.step(dt, nightness(clock / DAY_LENGTH));
  wild.step(dt, clock);
  convoy.step(dt);
  const base = { t: 'w', n: Date.now(), c: round(clock), p: [...players.values()].map((p) => [p.id, ...p.s.map(round)]) };
  const foes = [...realm.foes.values()], told = news, boss = wild.boss?.act !== ACT.dead ? wild.boss : null, b = boss?.mind.news();
  news = [];
  for (const p of players.values()) {
    market.tick(p, base.n);
    duels.tick(p, base.n);
    const [x, z] = p.s, near = (o) => Math.hypot(o.x - x, o.z - z) < SIGHT;
    const f = foes.filter(near).map(foeRow), e = told.filter((m) => (m.t === 'bullet' ? near(m) : realm.foes.has(m.f) && near(realm.foes.get(m.f))));
    const actor = realm.players.get(p.id);
    const awareness = actor.sneaking ? { alert: Math.floor(actor.alert * 100), searching: actor.searching } : {};
    send(p.ws, { ...base, ...awareness, f, ...(e.length ? { e } : {}), ...(boss && near(boss) ? { b } : {}) });
  }
}, TICK);

setInterval(() => { loot.tick(); if (traders.dawn()) broadcast(traders.where()); }, 1000);
setInterval(() => players.forEach(save), 30_000);

let closing = false;
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, async () => {
    if (closing) return;
    closing = true;
    players.forEach(save);
    await Promise.allSettled([...writes.values(), loot.keep()]);
    process.exit(0);
  });
}

server.listen(PORT, HOST, () => console.log(`Петля: http://${HOST}:${server.address().port}/`));

/** For the playground only: a pack on demand. */
if (process.env.PLAYGROUND) wss.on('connection', (ws) => ws.on('message', (raw) => {
  const m = JSON.parse(raw);
  if (m.t === 'gift') return loot.lay({ item: { ...makeItem(Math.random, { id: loot.id(), rank: 3, from: 'chest', place: 'Полигон', day: 1, type: m.type }), ...m.with } }, m);
  if (m.t === 'boss') return void (wild.call(), wild.boss && Object.assign(wild.boss, m.with));
  if (m.t === 'learn') { const p = [...players.values()].find((q) => q.ws === ws); if (p) growth.earn(p, m.xp | 0); return; }
  if (m.t === 'wagon') { if (convoy.now) convoy.end(); return void convoy.start(m.route | 0, Number(m.s) || 0); }
  if (m.t !== 'summon' || !KINDS.includes(m.kind)) return;
  const pack = { members: [] };
  for (let i = 0; i < clamp(m.n | 0, 1, 12); i++) { const f = realm.spawn(m.kind, m.x + Math.sin(i * 2.4) * 2, m.z + Math.cos(i * 2.4) * 2, pack); if (m.awake) { f.hidden = false; f.act = ACT.none; } }
}));
