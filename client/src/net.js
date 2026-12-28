// The wire. Your own body never waits for it; everybody else is shown a tenth of a second in the past, smoothly.
import { wrap } from '../../shared/move.js';

const DELAY = 0.12, SEND = 1 / 20;
const clockNow = () => performance.now() / 1000;

function token() {
  let t = localStorage.getItem('petlya-token');
  if (!t) {
    t = Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('petlya-token', t);
  }
  return t;
}

/**
 * on: { hello, enter, leave, back, gear, other(m), deed(id, d), foes(rows, at), news(m), boss(b), link }
 * Deeds of others and news about enemies wait until the picture has caught up with them.
 */
export function createNet(who, on) {
  const key = token(), others = new Map(), later = [];
  let stealth = false, alert = null, searching = false;
  let ws, tries = 0, me = 0, clock = 0, wait = 0, over = false;

  // The server's time in ours: the fastest message of the last ten seconds had the least delay in it.
  let best = Infinity, spare = Infinity, turned = 0;
  function local(ms) {
    const now = clockNow(), gap = now - ms / 1000;
    if (now - turned > 5) { best = spare; spare = Infinity; turned = now; }
    spare = Math.min(spare, gap);
    best = Math.min(best, gap);
    return ms / 1000 + best;
  }

  const open = () => {
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    ws.onopen = () => ws.send(JSON.stringify({ t: 'join', token: key, ...who }));
    ws.onmessage = (e) => receive(JSON.parse(e.data));
    ws.onclose = (e) => {
      for (const id of [...others.keys()]) drop(id);
      me = 0;
      alert = null;
      stealth = searching = false;
      best = spare = Infinity;
      later.length = 0;
      const reason = { 4002: 'full', 4003: 'elsewhere', 4004: 'saveError' }[e.code];
      over = Boolean(reason);
      on.link(reason ?? 'lost');
      if (!over) setTimeout(open, Math.min(8000, 500 * 2 ** tries++));
    };
  };
  const drop = (id) => { if (others.delete(id)) on.leave(id); };
  const meet = (p) => { if (p.id !== me && !others.has(p.id)) { others.set(p.id, { ...p, track: [] }); on.enter(p); } };
  const send = (m) => { if (me && ws.readyState === 1) ws.send(JSON.stringify(m)); };

  function receive(m) {
    if (m.t === 'hello') {
      const again = tries > 0;
      tries = 0;
      me = m.id;
      stealth = !!m.stealth;
      clock = m.clock;
      on.link('ok');
      on.hello(m, again);
      m.players.forEach(meet);
    } else if (m.t === 'w') {
      alert = m.alert ?? null;
      searching = !!m.searching;
      // Ease towards the server's clock instead of jumping.
      clock += Math.abs(m.c - clock) > 2 ? m.c - clock : (m.c - clock) * 0.1;
      const at = local(m.n);
      for (const [id, ...s] of m.p) {
        const o = others.get(id);
        if (!o) continue;
        o.track.push({ at, s });
        if (o.track.length > 12) o.track.shift();
      }
      on.foes(m.f, at);
      if (m.b) later.push({ at, run: () => on.boss(m.b) });
      for (const e of m.e ?? []) later.push({ at, run: () => on.news(e) });
    } else if (m.t === 'hurt' || m.t === 'dead') {
      // One's own blow answers at once.
      if (m.by === me) on.news(m); else later.push({ at: local(m.n), run: () => on.news(m) });
    } else if (m.t === 'enter') meet(m);
    else if (m.t === 'leave') drop(m.id);
    else if (m.t === 'back') on.back(m.s);
    else if (m.t === 'gear') on.gear(m);
    else if (m.t === 'do') later.push({ at: local(m.n), run: () => on.deed(m.id, m.d) });
    else on.other(m);
  }
  open();

  return {
    others,
    send,
    get stealth() { return stealth; },
    get alert() { return alert; },
    get searching() { return searching; },
    get id() { return me; },
    get clock() { return clock; },
    get online() { return me > 0; },
    /** The moment that is on the screen now. */
    get shown() { return clockNow() - DELAY; },
    tick(dt, state) {
      clock += dt;
      const t = clockNow() - DELAY;
      for (let i = 0; i < later.length;) if (later[i].at <= t) later.splice(i, 1)[0].run(); else i++;
      if ((wait -= dt) > 0) return;
      wait = SEND;
      send({ t: 's', s: state().map((v) => Math.round(v * 100) / 100) });
    },
    /** Tells the others what I just did, so that they see and hear it. */
    deed(...d) { send({ t: 'do', d: d.map((v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)) }); },
    /** Where another player was a moment ago: blended state plus speed, or null before the first news. */
    sample(o) {
      const t = clockNow() - DELAY, k = o.track;
      if (!k.length) return null;
      let i = k.length - 1;
      while (i > 0 && k[i - 1].at > t) i--;
      const b = k[i], a = k[Math.max(0, i - 1)], span = b.at - a.at;
      const f = span > 0 ? Math.min(1, Math.max(0, (t - a.at) / span)) : 1, mix = (n) => a.s[n] + (b.s[n] - a.s[n]) * f, turn = (n) => a.s[n] + wrap(b.s[n] - a.s[n]) * f;
      const vx = span > 0 && f < 1 ? (b.s[0] - a.s[0]) / span : 0, vz = span > 0 && f < 1 ? (b.s[1] - a.s[1]) / span : 0;
      const before = a.s[14] ?? 0, after = b.s[14] ?? 0;
      return {
        jump: after > before ? after : before + (after - before) * f,
        x: mix(0), z: mix(1), face: turn(2), stance: b.s[3], sneaking: b.s[15] === 1, hx: mix(4), hz: mix(5), hface: turn(6), hv: mix(7), riding: b.s[8] > 0,
        speed: Math.hypot(vx, vz), heading: Math.atan2(vx, vz), hp: b.s[11], scar: b.s[12], hand: b.s[13] ? 'gun' : 'blade',
      };
    },
  };
}
