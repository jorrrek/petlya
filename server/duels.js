import { BLADES, GUNS } from '../shared/arsenal.js';
import { CURSED_Z, ray } from '../shared/world.js';

const distance = (a, b) => Math.hypot(a.s[0] - b.s[0], a.s[1] - b.s[1]);
const eligible = p => p.s[1] >= CURSED_Z && !p.fallen && p.s[11] > 0 && p.s[3] !== 1 && p.s[3] !== 4;

// A duel owns two temporary health bars. It never writes to the character or the loot system.
export class Duels {
  constructor(players, send) {
    this.players = players;
    this.send = send;
    this.serial = 0;
  }

  update(match, now, hit = null) {
    for (const p of match.pair) {
      const other = match.pair.find(q => q !== p);
      this.send(p.ws, {
        t: 'duel', id: match.id, other: other.id, name: other.name,
        state: match.start ? 'fight' : p === match.pair[0] ? 'sent' : 'invite',
        delay: Math.max(0, (match.start ?? match.until) - now),
        hp: match.hp.get(p), rival: match.hp.get(other), hit,
      });
    }
  }

  end(match, text) {
    for (const p of match.pair) {
      p.duel = null;
      this.send(p.ws, { t: 'duel', state: 'end', text });
    }
  }

  leave(p) {
    if (p.duel) this.end(p.duel, 'Соперник покинул игру.');
  }

  tick(p, now) {
    const m = p.duel;
    if (!m || p !== m.pair[0]) return;
    if (now >= m.until) this.end(m, m.start ? 'Время дуэли истекло. Ничья.' : 'Время приглашения истекло.');
    else if (!m.pair.every(eligible) || distance(...m.pair) > 40) this.end(m, 'Дуэль прервана.');
  }

  hear(p, msg, now = Date.now()) {
    const m = p.duel;
    if (msg.action === 'invite' && !m && !(now < p.nextInvite)) {
      p.nextInvite = now + 5000;
      const q = this.players.get(msg.other);
      if (!q || q === p || q.duel || !eligible(p) || !eligible(q) || distance(p, q) > 30) {
        return this.send(p.ws, { t: 'note', text: 'Для дуэли подойдите на 30 м вне Проклятых земель.' });
      }
      const match = p.duel = q.duel = { id: ++this.serial, pair: [p, q], until: now + 20000,
        hp: new Map([[p, 100], [q, 100]]), next: new Map() };
      return this.update(match, now);
    }
    if (!m || m.id !== msg.id || now >= m.until) return;
    const [a, b] = m.pair, q = p === a ? b : a;
    if (msg.action === 'cancel') return this.end(m, m.start ? q.name + ' побеждает. Соперник сдался.' : 'Вызов отменён.');
    if (!eligible(a) || !eligible(b) || distance(a, b) > 40) return this.end(m, 'Дуэль прервана.');
    if (!m.start && p === b && msg.action === 'accept') {
      m.start = now + 3000;
      m.until = m.start + 120000;
      return this.update(m, now);
    }
    if (!m.start || now < m.start || msg.action !== 'hit' || now < m.next.get(p) || now < q.evadeUntil) return;
    const gun = msg.weapon === 'gun';
    if ((!gun && msg.weapon !== 'blade') || gun !== !!p.s[13]) return;
    const w = gun ? GUNS[p.build.gun.type] : BLADES[p.build.blade.type];
    const d = distance(p, q), dx = (q.s[0] - p.s[0]) / (d || 1), dz = (q.s[1] - p.s[1]) / (d || 1);
    if (d > (gun ? w.range : w.reach) + .85 || ray(p.s[0], p.s[1], dx, dz, d) < d - .25) return;
    if (d > .9 && dx * Math.sin(p.s[2]) + dz * Math.cos(p.s[2]) < (gun ? .8 : -.2)) return;
    m.next.set(p, now + (gun ? w.gap * 900 : 260));
    const damage = Math.min(35, Math.round(w.dmg * (gun ? 1 : 1.4)));
    m.hp.set(q, Math.max(0, m.hp.get(q) - damage));
    this.update(m, now, { victim: q.id, dx, dz, damage });
    if (!m.hp.get(q)) this.end(m, p.name + ' побеждает в дуэли!');
  }
}
