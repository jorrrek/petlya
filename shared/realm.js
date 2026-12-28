// The living part of the world: what enemies think, how they move, and what a blow does to them.
// Runs on the server and inside the bot tests. Players report their own dodges and hits; everything else is decided here.
import { BLADES, MARK, hitPower, reactionOf } from './arsenal.js';
import { ACT, ELITE, FOES } from './foes.js';
import { HangmanMind } from './hangman.js';
import { AMBUSH, SEARCH_TIME, canAmbush, notices } from './stealth.js';
import { wrap } from './move.js';
import { mount, ride, sabre, skirmish, twist, unhorse } from './riders.js';
import { Guide, clearWay } from './nav.js';
import { clamp, collide, ray } from './world.js';

const RAD = Math.PI / 180;
const SPACING = 0.45; // blows on one person are planned at least this far apart
const FLINCH = 0.32;
const LEASH = 58;
const BODY_STAYS = 25;

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export class Realm {
  /** say(message) tells the outside world about everything that must be seen or heard at once. */
  constructor({ rand = Math.random, say = () => {} } = {}) {
    this.rand = rand;
    this.say = say;
    this.now = 0;
    this.night = 0;
    this.foes = new Map();
    this.players = new Map(); // id -> { id, x, z, vx, vz, build, perks, down, charging, beacon }
    this.landing = new Map(); // player id -> moments when blows are due
    this.nextId = 1;
    this.blocks = []; // { x, z, r }: what stands in the way for now, like a wagon
  }

  between(a, b) { return a + (b - a) * this.rand(); }

  /** more: { elite } */
  spawn(kind, x, z, pack = { members: [] }, { elite = false } = {}) {
    const k = FOES[kind], p = { x: x + 0.01, z };
    for (let i = 0; i < 4 && collide(p, k.r + 0.1); i++);
    const f = {
      id: this.nextId++, kind, k, x: p.x, z: p.z, vx: 0, vz: 0, face: this.rand() * 6.28, pinned: 0,
      hp: k.hp, max: k.hp, poise: k.poise, calm: 9, act: k.rises ? ACT.rise : ACT.none, t: 0, wind: 0,
      home: { x: p.x, z: p.z }, pack, target: null, lost: 0, guide: new Guide(k.r > 0.6 ? 0.9 : 0.45),
      pause: this.between(...k.pause), side: this.rand() < 0.5 ? 1 : -1, turnIn: 1, ring: this.between(...k.orbit), still: 0,
      want: null, striking: false, last: -1, heavies: 0, away: 0, fear: 0, grit: 0, flinches: 0, behind: 0, blind: 0,
      suspicion: new Map(), lastSeen: null,
      mark: null, weak: 0, bleed: 0, delay: 0, elite,
    };
    if (elite) { f.hp = f.max = k.hp * ELITE.hp; f.poise = f.full = k.poise * ELITE.poise; }
    if (k.rises) f.hidden = true; // lies in the ground until somebody comes close
    if (k.mounted) mount(f);
    if (k.boss) f.mind = new HangmanMind(this, f);
    pack.members.push(f);
    this.foes.set(f.id, f);
    return f;
  }

  remove(f) {
    this.foes.delete(f.id);
    f.pack.members = f.pack.members.filter((o) => o !== f);
  }

  step(dt, night = 0) {
    this.now += dt;
    this.night = night;
    for (const p of this.players.values()) { p.alert = 0; p.searching = false; }
    for (const [id, list] of this.landing) this.landing.set(id, list.filter((t) => t > this.now - SPACING));
    for (const f of this.foes.values()) {
      this.live(f, dt);
      const p = this.players.get(f.target);
      if (!p?.sneaking || f.act === ACT.dead || f.hidden || (f.mind && !f.mind.ready)) continue;
      if (f.lost > 0) {
        p.searching = true;
        p.alert = Math.max(p.alert, 1 - f.lost / SEARCH_TIME);
      } else p.alert = 1;
    }
  }

  // ---------- one enemy, one step ----------

  live(f, dt) {
    f.t += dt;
    if (f.act === ACT.dead) { if (f.t > BODY_STAYS) this.remove(f); return; }
    this.suffer(f, dt);
    if (f.act === ACT.dead) return;
    if (f.mind) return f.mind.live(dt);
    const { k } = f;
    f.calm += dt;
    if (f.calm > 3) f.poise = Math.min(f.full ?? k.poise, f.poise + k.poise * 0.25 * dt);
    if (f.calm > 1.5) f.flinches = 0;
    for (const key of ['grit', 'fear', 'away', 'still', 'delay']) f[key] = Math.max(0, f[key] - dt);

    const prey = this.choosePrey(f, dt);
    if (f.act === ACT.none) {
      if (prey) this.fight(f, prey, dt); else this.roam(f, dt);
    } else if (f.act >= ACT.strike) this.strike(f, prey, dt);
    else {
      if (k.mounted) this.move(f, Math.sin(f.way) * f.v, Math.cos(f.way) * f.v, dt); // the horse does not feel what hit the man
      else this.move(f, 0, 0, dt);
      const over = f.act === ACT.flinch ? FLINCH : f.act === ACT.stagger ? k.stagger : f.act === ACT.rise ? (f.hidden ? Infinity : k.rises) : 0.55;
      if (f.act === ACT.wake && prey) this.face(f, prey, k.turn, dt);
      if (f.hidden && prey && dist(f, prey) < 9) { f.hidden = false; f.t = 0; this.say({ t: 'foe', f: f.id, e: 'rise' }); }
      if (f.t >= over) this.begin(f, ACT.none);
    }
  }

  begin(f, act) { f.act = act; f.t = 0; f.strike = null; }

  /** Marks burn, rot, spark and bleed on their own. */
  suffer(f, dt) {
    if (f.mark) {
      const { el, n, strong } = f.mark, dot = MARK.dot[el] * n * (strong ? 1.5 : 1) * dt;
      f.hp -= dot;
      if (this.now > f.mark.until) f.mark = null;
    }
    if (f.bleed > 0) {
      const drip = Math.min(f.bleed, (f.bleed / 5 + 0.5) * dt);
      f.bleed -= drip;
      f.hp -= drip;
    }
    if (f.hp <= 0) this.die(f, 0, 0, null);
  }

  choosePrey(f, dt) {
    const { k } = f;
    if (f.goHome && f.target === null) {
      if (dist(f, f.home) >= 6) return null;
      f.goHome = false;
      f.hp = f.max;
    }
    let best = null, least = Infinity;
    for (const id of f.suspicion.keys()) {
      const p = this.players.get(id);
      if (!p?.sneaking || p.down || p.sheltered) f.suspicion.delete(id);
    }
    for (const p of this.players.values()) {
      if (p.down || p.sheltered) continue;
      const distance = dist(f, p);
      if (p.sneaking && !f.hidden && !(p.revealed > this.now && f.target === p.id)) {
        if (distance > k.sight * 1.5 && !f.suspicion.has(p.id)) continue;
        if (!notices(f, p, distance, dt, this.night)) continue;
      }
      const d = distance - (p.id === f.target ? 4 : 0) - (p.id === f.anger ? 5 : 0);
      if (d < least) { least = d; best = p; }
    }
    // One can come up from behind, on foot and quietly.
    const hidden = best && !best.sneaking && f.target === null && Math.abs(wrap(Math.atan2(best.x - f.x, best.z - f.z) - f.face)) > 1.9;
    // Some weapons glow in the dark, and everything comes to look.
    const sight = k.sight * (best?.beacon ? 2 : 1) * (f.target !== null ? 1.5 : hidden ? (Math.hypot(best.vx, best.vz) > 6 ? 0.8 : 0.35) : 1), far = !best || dist(f, best) > sight || dist(f, f.home) > (k.leash ?? LEASH);
    if (f.target !== null) {
      const previous = this.players.get(f.target);
      const searching = !best && previous?.sneaking && !previous.down && !previous.sheltered;
      f.lost = far ? f.lost + dt : 0;
      if (searching && f.lost <= SEARCH_TIME) return null;
      if (!best || f.lost > SEARCH_TIME) {
        f.target = f.lastSeen = null;
        f.lost = 0;
        f.striking = false;
        f.goHome = true;
        return null;
      }
      f.target = best.id;
      if (!far) f.lastSeen = { x: best.x, z: best.z };
      return best;
    }
    if (far || f.act === ACT.rise && f.hidden && dist(f, best) > 9) return f.hidden ? best : null;
    this.rouse(f, best);
    return best;
  }

  /** The whole pack wakes, one after another. */
  rouse(f, best) {
    const near = [...this.players.values()].filter((p) => dist(p, best) < 40).length;
    f.pack.members.forEach((o, i) => {
      if (o.target !== null || o.act === ACT.dead) return;
      o.target = best.id;
      o.lastSeen = { x: best.x, z: best.z };
      o.suspicion.delete(best.id);
      if (!o.scaled) { o.scaled = true; const more = 1 + 0.55 * Math.max(0, near - 1); o.max *= more; o.hp *= more; }
      if (o.act === ACT.none) { this.begin(o, ACT.wake); o.t = -0.12 * i; }
      o.pause = this.between(0.3, 1.1) + i * 0.25;
    });
    this.say({ t: 'foe', f: f.id, e: 'wake' });
  }

  /** A shot is heard by everybody around, wherever they look. */
  noise(player, radius) {
    for (const f of this.foes.values()) if (!f.mind && f.target === null && !f.hidden && !f.goHome && f.act !== ACT.dead && dist(f, player) < radius) this.rouse(f, player);
  }

  // ---------- moving ----------

  face(f, p, rate, dt) {
    const off = wrap(Math.atan2(p.x - f.x, p.z - f.z) - f.face);
    f.face = wrap(f.face + clamp(off, -rate * dt, rate * dt));
    if (f.k.mounted) twist(f);
    return Math.abs(off);
  }

  /** Reaches the wanted speed with weight and keeps a little room from its own kind. */
  move(f, vx, vz, dt, accel = f.k.accel) {
    if (f.k.mounted) return ride(this, f, vx, vz, dt);
    if (this.now < f.pinned) vx = vz = 0; // nailed to the ground: he can strike, not walk
    const slow = f.mark?.el === 'rot' ? 1 - MARK.slow.rot * f.mark.n : 1;
    for (const o of f.pack.members) {
      if (o === f || o.act === ACT.dead) continue;
      const dx = f.x - o.x, dz = f.z - o.z, d = Math.hypot(dx, dz), room = f.k.r + o.k.r + 0.75;
      if (d < room && d > 1e-3) { vx += (dx / d) * (room - d) * 3; vz += (dz / d) * (room - d) * 3; }
    }
    const dx = vx * slow - f.vx, dz = vz * slow - f.vz, d = Math.hypot(dx, dz), most = accel * dt;
    if (d <= most) { f.vx += dx; f.vz += dz; } else { f.vx += (dx / d) * most; f.vz += (dz / d) * most; }
    f.x += f.vx * dt;
    f.z += f.vz * dt;
    this.clear(f);
    collide(f, f.k.r);
  }

  /** Nobody walks through a wagon. */
  clear(f) {
    for (const b of this.blocks) {
      const dx = f.x - b.x, dz = f.z - b.z, d = Math.hypot(dx, dz), room = b.r + f.k.r;
      if (d < room && d > 1e-3) { f.x = b.x + (dx / d) * room; f.z = b.z + (dz / d) * room; }
    }
  }

  headFor(f, x, z, speed, dt) {
    const p = f.guide.steer(f.x, f.z, x, z, dt), dx = p.x - f.x, dz = p.z - f.z, d = Math.hypot(dx, dz) || 1;
    this.move(f, (dx / d) * speed, (dz / d) * speed, dt);
    return p;
  }

  roam(f, dt) {
    if (f.lost > 0 && f.lastSeen) {
      // Investigate the last known position without following a hidden player's live coordinates.
      const spot = f.lastSeen;
      if (dist(f, spot) > 1) this.face(f, this.headFor(f, spot.x, spot.z, f.k.walk, dt), f.k.turn, dt);
      else { this.move(f, 0, 0, dt); f.face = wrap(f.face + dt * 1.6); }
      return;
    }
    if (f.goHome) {
      const p = this.headFor(f, f.home.x, f.home.z, f.k.run * 0.8, dt);
      this.face(f, p, f.k.turn, dt);
      return;
    }
    if (f.pack.post) return this.escort(f, f.pack.post(f), dt);
    if (f.pack.trail) return this.patrol(f, f.pack.trail, dt);
    if ((f.pause -= dt) < 0) {
      f.pause = this.between(2, 7);
      f.stroll = this.rand() < 0.55 ? { x: f.home.x + this.between(-7, 7), z: f.home.z + this.between(-7, 7) } : null;
    }
    if (f.stroll && dist(f, f.stroll) > 1) { this.headFor(f, f.stroll.x, f.stroll.z, f.k.walk * 0.6, dt); this.face(f, f.stroll, 2.5, dt); } else this.move(f, 0, 0, dt);
  }

  /** Walks beside whatever he guards. post: { x, z, face, v } is his place there and how fast it moves. */
  escort(f, post, dt) {
    f.home.x = post.x;
    f.home.z = post.z;
    const d = dist(f, post);
    if (d > 0.6) this.face(f, this.headFor(f, post.x, post.z, Math.min(f.k.run, post.v * 0.7 + d * 0.9), dt), 4, dt);
    else { this.move(f, Math.sin(post.face) * post.v, Math.cos(post.face) * post.v, dt); f.face = wrap(f.face + clamp(wrap(post.face - f.face), -3 * dt, 3 * dt)); }
  }

  /** A walking pack: the first one alive leads along the trail, the rest keep behind him. trail: { points, loop, at, way } */
  patrol(f, trail, dt) {
    const up = f.pack.members.filter((o) => o.act !== ACT.dead), rank = up.indexOf(f), first = up[0], pace = trail.brisk ? Math.max(f.k.walk, f.k.run * 0.55) : f.k.walk * 0.8;
    f.home.x = f.x;
    f.home.z = f.z;
    if (rank === 0) {
      let [x, z] = trail.points[trail.at];
      if (Math.hypot(x - f.x, z - f.z) < 2.5) {
        const n = trail.points.length;
        if (!trail.loop && (trail.at + trail.way < 0 || trail.at + trail.way >= n)) trail.way = -trail.way;
        trail.at = (trail.at + trail.way + n) % n;
        [x, z] = trail.points[trail.at];
      }
      this.face(f, this.headFor(f, x, z, pace, dt), 3, dt);
      return;
    }
    const back = 1.1 + Math.ceil(rank / 2) * 1.3, side = (rank % 2 ? 1 : -1) * 0.9, s = Math.sin(first.face), c = Math.cos(first.face);
    const p = { x: first.x - s * back + c * side, z: first.z - c * back - s * side }, d = dist(f, p);
    if (d > 0.5) this.face(f, this.headFor(f, p.x, p.z, Math.min(f.k.run, pace * (0.6 + d * 0.5)), dt), 4, dt); else this.move(f, 0, 0, dt);
  }

  // ---------- fighting ----------

  fight(f, p, dt) {
    if (f.k.mounted) return skirmish(this, f, p, dt);
    const { k } = f, d = dist(f, p), dx = (p.x - f.x) / (d || 1), dz = (p.z - f.z) / (d || 1);
    const off = this.face(f, p, k.turn, dt);
    f.behind = off > 110 * RAD && d < 4 ? f.behind + dt : 0;
    const angry = k.anger && f.hp < f.max * k.anger;

    if (f.fear > 0) { this.move(f, -dx * k.run, -dz * k.run, dt); return; }
    if (f.away > 0) { this.move(f, -dx * k.run * 0.75 + dz * f.side * k.walk, -dz * k.run * 0.75 - dx * f.side * k.walk, dt); return; }

    // Whoever stands behind a busy man does not wait long.
    const unseen = p.face !== undefined && Math.abs(wrap(Math.atan2(-dx, -dz) - p.face)) > 1.2;
    f.pause -= dt * (angry ? 1.5 : 1) * (unseen ? 2 : 1);
    if (!f.striking && f.pause <= 0 && this.mayStrike(f, p)) { f.striking = true; f.want = null; f.hunt = 0; }
    if (!f.striking) return this.circle(f, d, dx, dz, dt);

    // A turn to strike: choose, come into range, go.
    if (f.want === null) f.want = this.chooseStrike(f, p, d, off, angry);
    const s = f.want === null ? null : k.strikes[f.want];
    f.hunt += dt;
    if (!s || f.hunt > 3.2) { this.yield(f); return this.circle(f, d, dx, dz, dt); }
    const open = s.shape !== 'gun' || ray(f.x, f.z, dx, dz, d) >= d - 0.6;
    f.blind = open ? 0 : f.blind + dt;
    if (d >= s.near && d <= s.far && (off < s.cone * RAD || s.behind) && open) {
      if (this.free(p, s)) return this.launch(f, f.want, p);
    }
    if (d > s.far * 0.92) this.headFor(f, p.x, p.z, d > s.far + 2.5 ? k.run : Math.max(k.walk * 1.5, k.run * 0.65), dt);
    else if (d < s.near) this.move(f, -dx * k.run * 0.7, -dz * k.run * 0.7, dt);
    else if (!open) this.move(f, dz * f.side * k.run * 0.8, -dx * f.side * k.run * 0.8, dt);
    else this.move(f, dx * k.walk * 0.5, dz * k.walk * 0.5, dt);
  }

  /** Waiting is not standing: it walks round, changes sides, stops to look, closes in and backs off. */
  circle(f, d, dx, dz, dt) {
    const { k } = f;
    if ((f.turnIn -= dt) < 0) {
      f.turnIn = this.between(1.3, 3.4);
      if (this.rand() < 0.45) f.side = -f.side;
      f.ring = this.between(...k.orbit);
      if (this.rand() < 0.3) f.still = this.between(0.25, 0.7);
    }
    const pull = clamp((d - f.ring) * 0.9, -1, 1.6), round = f.still > 0 || Math.abs(pull) > 1.2 ? 0 : 0.8;
    if (d > f.ring + 5) return void this.headFor(f, f.x + dx * d, f.z + dz * d, k.run, dt);
    this.move(f, (dx * pull + dz * f.side * round) * k.walk * (pull > 1 ? 1.6 : 1), (dz * pull - dx * f.side * round) * k.walk * (pull > 1 ? 1.6 : 1), dt);
  }

  /** A few at a time, and never two guns: a crossfire cannot be read. */
  mayStrike(f, p) {
    let n = 0;
    for (const o of this.foes.values()) {
      if (!o.striking || o.target !== p.id || o.act === ACT.dead) continue;
      if (f.k.shooter && o.k.shooter) return false;
      n++;
    }
    return n < f.k.strikers;
  }

  /** When a strike started now would land, more or less; and whether nothing else lands on him then. */
  due(s) { return this.now + s.wind + s.cut * 0.5; }
  free(p, s) { return (this.landing.get(p.id) ?? []).every((t) => Math.abs(t - this.due(s)) >= SPACING); }

  yield(f) {
    f.striking = false;
    f.want = null;
    f.pause = this.between(...f.k.pause);
  }

  chooseStrike(f, p, d, off, angry) {
    const list = f.k.strikes;
    let total = 0;
    const weights = list.map((s, i) => {
      let w = s.weight;
      if (s.behind) return f.behind > 0.45 && d < s.far ? w * 3 : 0;
      if (s.then === undefined && list.some((o) => o.then?.[0] === i)) w *= 0.6; // follow-ups rarely open
      if (s.heavy && f.heavies >= 2) return 0;
      if (i === f.last) w *= 0.35;
      if (s.move === 'rush' && (d < s.near || !clearWay(f.x, f.z, p.x, p.z, f.k.r))) return 0;
      // Far strikes are for those who keep away, close ones for those who do not.
      const reach = clamp(1 - Math.max(0, d - s.far, s.near - d) / 5, 0.1, 1);
      return w * reach * (angry && s.heavy ? 1.4 : 1);
    });
    for (const w of weights) total += w;
    if (!total) return null;
    let r = this.rand() * total;
    return weights.findIndex((w) => (r -= w) < 0);
  }

  launch(f, i, p) {
    const s = f.k.strikes[i], angry = f.k.anger && f.hp < f.max * f.k.anger;
    this.begin(f, ACT.strike + i);
    f.strike = s;
    // An angry one sometimes holds the blow a little longer, against those who roll too early.
    f.wind = s.wind * (s.heavy && angry && this.rand() < 0.4 ? 1.35 : 1) * (angry && !s.heavy ? 0.88 : 1);
    f.follow = s.then && this.rand() < s.then[1] ? s.then[0] : null;
    f.shot = 0;
    f.dash = null;
    f.guess = this.between(0.68, 1);
    f.last = i;
    f.heavies = s.heavy ? f.heavies + 1 : 0;
    if (!this.landing.has(p.id)) this.landing.set(p.id, []);
    this.landing.get(p.id).push(this.due(s) + f.wind - s.wind);
    this.say({ t: 'foe', f: f.id, e: s.heavy ? 'heavy' : 'light' });
  }

  strike(f, p, dt) {
    if (f.k.mounted) return sabre(this, f, p, dt);
    const s = f.strike, { t, wind } = f, end = wind + s.cut, ahead = [Math.sin(f.face), Math.cos(f.face)];
    if (p) {
      if (t < wind - s.lock) this.face(f, this.ahead(f, p, s, wind - t), s.turn, dt);
      else if (t >= wind && t < end && s.turnCut) this.face(f, p, s.turnCut, dt);
    }
    let v = t < wind ? s.go[0] : t < end ? s.go[1] : s.go[2] * Math.max(0, 1 - (t - end) / 0.3);
    if (p && s.shape !== 'gun' && s.move !== 'rush') {
      const d = dist(f, p);
      // A light strike comes on foot: it keeps closing in while the weapon goes up. A heavy one only shuffles.
      if (t < wind) v = s.heavy ? v + clamp(d - s.reach - s.go[1] * s.cut * 0.7, 0, 1.6) : clamp((d - s.reach * 0.75) * 5, Math.min(0, v), f.k.run * 0.88);
      // The step into the blow is as long as it has to be, within its own strength.
      else if (t < end) {
        if (f.dash === null) { const q = this.ahead(f, p, s, 0); f.dash = clamp((dist(f, q) - s.reach * 0.7) / s.cut, 0, s.go[1] * 1.3); }
        v = f.dash;
      }
      // Never walk through the victim.
      if (d < f.k.r + 0.75 && v > 0) v = 0;
    }
    this.move(f, ahead[0] * v, ahead[1] * v, dt, t >= wind && t < end ? 90 : 26);

    if (s.shape === 'gun') {
      if (!p) { this.begin(f, ACT.none); return this.yield(f); } // nobody left to shoot at
      while (f.shot < s.shots && t >= wind + f.shot * s.gap) { this.fire(f, s, p); f.shot++; }
    }
    if (f.follow !== null && t > end + s.rest * 0.35) {
      const next = f.k.strikes[f.follow];
      if (p && dist(f, p) < next.far + 1.2) { if (this.free(p, next)) return this.launch(f, f.follow, p); } else f.follow = null;
    }
    if (t < end + s.rest) return;
    this.begin(f, ACT.none);
    this.yield(f);
    if (s.back) f.away = s.back / (f.k.run * 0.75) + this.rand() * 0.25;
  }

  /** Where the victim will be when the blow arrives. Someone who runs straight mostly meets it, someone who changes his mind does not. */
  ahead(f, p, s, left) {
    const flight = left + 0.09 + (s.go[1] > 6 ? Math.min(s.cut, Math.max(0, dist(f, p) - 0.9) / s.go[1]) : s.cut * 0.5);
    const v = Math.hypot(p.vx, p.vz), k = flight * f.guess * (v > 5.4 ? 5.4 / v : 1);
    return { x: p.x + p.vx * k, z: p.z + p.vz * k };
  }

  /**
   * He finds the range: the first bullet goes where you were, the last one where you are running to.
   * So run, and change your mind before the last one.
   */
  fire(f, s, p) {
    let a = f.face;
    if (p) {
      const lead = (dist(f, p) / s.speed) * ((f.shot + 0.35) / (s.shots - 0.65) + this.between(-0.15, 0.15));
      a = f.face + clamp(wrap(Math.atan2(p.x + p.vx * lead - f.x, p.z + p.vz * lead - f.z) - f.face), -0.3, 0.3);
    }
    const dx = Math.sin(a), dz = Math.cos(a), x = f.x + dx * 0.7, z = f.z + dz * 0.7;
    this.say({ t: 'bullet', f: f.id, x, z, dx, dz, v: s.speed, far: ray(x, z, dx, dz, 24), dmg: s.dmg * (f.elite ? ELITE.bite : 1) });
  }

  // ---------- being struck ----------

  /** A player says "I hit it". Returns false when that cannot be true. */
  hit(player, id, hit, dx, dz, part = null) {
    const f = this.foes.get(id);
    if (!f || f.act === ACT.dead || f.hidden) return false;
    const ambush = hit.by === 'blade' && !hit.parry && !hit.skill && !hit.ride && !(player.revealed > this.now)
      && canAmbush(f, player, BLADES[player.build.blade.type].reach);
    const power = hitPower(player.build, ambush ? { ...hit, back: true } : hit);
    if (!power) return false;
    if (hit.parry) {
      // Only a strike that is under way can be turned aside, and only once.
      if (f.act < ACT.strike || this.now < (f.turned ?? 0)) return false;
      f.turned = this.now + 0.5;
      // Anybody of common size loses his footing; the big ones only feel it.
      power.poise = f.mind ? power.poise : f.k.tough ? power.poise * 2.2 : f.poise + 1;
    }
    this.how = { h: hit.by, v: hit.by === 'blade' && hit.charge != null };
    this.part = part;
    power.dmg *= 1 + 0.8 * clamp(hit.ride ?? 0, 0, 1);
    if (player.perks?.includes('breaker')) power.poise *= 1.33;
    (f.hurtBy ??= new Set()).add(player.id);
    if (ambush) { power.dmg *= AMBUSH; power.ambush = AMBUSH; }
    this.wound(f, power, dx, dz, player);
    if (player.sneaking && hit.by === 'blade') {
      player.revealed = this.now + 1.5;
      this.noise(player, 6);
    }
    return true;
  }

  wound(f, { dmg, poise, ambush, el, heavy, sharp = false, marks = 1, pin = 0, fling = 0 }, dx, dz, by) {
    const { k } = f, news = { t: 'hurt', f: f.id, by: by?.id ?? 0, dx, dz, heavy: !!heavy };
    if (ambush) news.ambush = ambush;
    if (f.act === ACT.stagger) dmg *= 1.35;
    if (this.now < f.weak) dmg *= 1.25;
    // A careful or a hot shot at a raised weapon: that is what a gun is for.
    const caught = sharp && f.act >= ACT.strike && f.t < f.wind && f.strike;
    if (caught) { poise *= k.tough ? 2.2 : 3; news.caught = true; }
    if (f.mark?.el === 'storm') poise *= 1 + MARK.shake.storm * f.mark.n;

    // Another element on a marked body: the marks are eaten and something happens. It does not matter whose marks they were.
    const r = reactionOf(f.mark?.el, el);
    if (r) {
      const { n } = f.mark;
      f.mark = null;
      news.r = r.kind;
      news.n = n;
      dmg += r.dmg * n;
      poise += (r.poise ?? 0) * n;
      if (r.weak) f.weak = this.now + r.time;
      if (r.bleed) { dmg += f.bleed * r.bleed; f.bleed = 0; }
      if (r.heal && by) news.heal = r.heal * n;
      if (r.radius) {
        const near = [...this.foes.values()].filter((o) => o !== f && o.act !== ACT.dead && !o.hidden && dist(o, f) < r.radius + o.k.r).slice(0, r.marks ? 3 : 12);
        for (const o of near) {
          const d = dist(o, f) || 1;
          if (r.marks) this.mark(o, 'fire', r.marks, false);
          this.wound(o, { dmg: r.dmg * n, poise: r.dmg * n }, (o.x - f.x) / d, (o.z - f.z) / d, by);
        }
      }
    }
    if (pin) { f.pinned = this.now + pin * (k.tough ? 0.4 : 1); news.pin = pin * (k.tough ? 0.4 : 1); }
    if (el) this.mark(f, el, marks, by?.build.gun.el === el && by.build.blade.el === el);
    if (f.mark?.el === 'blood') f.bleed += dmg * 0.25;

    if (f.mind) { dmg = f.mind.wound(this.part, dmg, poise, by); news.part = this.part; }
    f.hp -= dmg;
    f.calm = 0;
    if (by) {
      f.anger = by.id;
      if (f.target === null) { f.target = by.id; f.goHome = false; }
      if (f.target === by.id) { f.lost = 0; f.lastSeen = { x: by.x, z: by.z }; }
    }
    news.hp = Math.max(0, f.hp / f.max);
    if (f.hp <= 0) { this.say(news); return this.die(f, dx, dz, by); }

    if (f.mind) return this.say(news);
    f.poise -= poise;
    if (f.poise <= 0 && f.act !== ACT.stagger) {
      if (k.mounted) { unhorse(f); this.say({ t: 'foe', f: f.id, e: 'thrown' }); }
      f.poise = f.full ?? f.k.poise;
      this.begin(f, ACT.stagger);
      this.yield(f);
      news.broke = true;
    } else if (!k.tough && f.act !== ACT.stagger && f.act !== ACT.rise && f.grit <= 0 && (caught || !this.committed(f, heavy))) {
      // The third blow in a row is endured: it jumps away, or strikes through the pain.
      if (++f.flinches >= 3) {
        f.flinches = 0;
        f.grit = 2.2;
        if (f.act < ACT.strike) { this.begin(f, ACT.none); if (this.rand() < 0.6) f.away = 0.45; else f.pause = 0; }
      } else { this.begin(f, ACT.flinch); this.yield(f); f.pause = this.between(0.15, 0.6); }
    }
    const shove = (fling || Math.min(5, poise * 0.2)) * (k.tough ? 0.15 : f.elite ? 0.6 : 1);
    f.vx += dx * shove;
    f.vz += dz * shove;
    this.say(news);
  }

  /** Once a strike is well under way a light blow no longer stops it: hitting into a raised blade costs blood. */
  committed(f, heavy) {
    return f.act >= ACT.strike && f.t < f.wind + f.strike.cut && (f.strike.armor || (!heavy && f.t > f.wind * 0.4));
  }

  mark(f, el, n, strong) {
    const m = f.mark?.el === el ? f.mark : (f.mark = { el, n: 0 });
    m.n = Math.min(MARK.most, m.n + n);
    m.strong = strong;
    m.until = this.now + MARK.life * (strong ? 2 : 1);
  }

  die(f, dx, dz, by) {
    f.hp = 0;
    f.mind?.free();
    f.striking = false;
    f.mark = null;
    this.begin(f, ACT.dead);
    f.vx = f.vz = 0;
    this.say({ t: 'dead', f: f.id, dx, dz, by: by?.id ?? 0, ...(by ? this.how : {}) });
    this.fallen?.(f, by);
    if (f.k.timid) for (const o of f.pack.members) if (o !== f && dist(o, f) < 14 && this.rand() < f.k.timid) { o.fear = this.between(1, 1.8); this.yield(o); if (o.act >= ACT.strike) this.begin(o, ACT.none); }
  }
}
