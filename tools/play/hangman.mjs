// The Hangman in the real game: the bell, every blow he shows, the noose, a leg that gives way, the torn gallows, his death and what he leaves.
//   PLAY_DIR=<dir> [SHOT=<dir>] node tools/play/hangman.mjs
import { launch, sleep, startServer } from './harness.mjs';

process.env.PLAYGROUND = '1';
const server = await startServer({}), b = await launch({}), p = await b.page({ width: 1280, height: 720 });
let bad = 0;
const check = (name, ok, more = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, more); if (!ok) bad++; };
const until = async (test, ms = 6000, ...args) => { for (let t = 0; t < ms; t += 50) { const v = await p.evaluate(test, ...args); if (v) return v; await sleep(50); } return null; };
const shot = (name) => (process.env.SHOT ? p.screenshot(`${process.env.SHOT}/${name}.jpg`) : null);
const press = (code) => p.evaluate((code) => { for (const t of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(t, { code, bubbles: true })); }, code);
const beat = (part, n) => p.evaluate((part, n) => { const g = window.game, o = g.foes.boss, d = Math.hypot(o.x - g.me.x, o.z - g.me.z); for (let i = 0; i < n; i++) g.net.send({ t: 'hit', f: o.id, h: { by: 'blade', step: 3, charge: 1, k: 1 }, dx: (o.x - g.me.x) / d, dz: (o.z - g.me.z) / d, p: part }); }, part, n);
const boss = (more) => p.evaluate((more) => window.game.net.send({ t: 'boss', with: more }), more);
/** Keeps the hero alive and at a given place in the giant's own frame. */
const stand = (side, ahead) => p.evaluate((side, ahead) => { window.keep = { side, ahead }; }, side, ahead);
try {
  await p.join(server.url, { name: 'Ада', body: 'm' });
  await until(() => window.game?.loot.own);
  await p.evaluate(() => {
    const g = window.game, x = 108, z = -74.4;
    g.net.send({ t: 'wake' });
    Object.assign(g.me, { x, z, vx: 0, vz: 0 }); Object.assign(g.steed, { x: 90, z: -60, v: 0 }); g.eye.jump(x, z);
    window.keep = null; window.immortal = true;
    setInterval(() => {
      const f = g.player.fighter, o = g.foes.boss;
      if (window.immortal && f.act !== 'down') { f.hp = 100; f.scar = 0; }
      if (window.keep && o && f.act !== 'hung' && g.player.lift <= 0) {
        const s = Math.sin(o.face), c = Math.cos(o.face), { side, ahead } = window.keep;
        Object.assign(g.me, { x: g.me.x + (o.x + side * c + ahead * s - g.me.x) * 0.12, z: g.me.z + (o.z - side * s + ahead * c - g.me.z) * 0.12, face: Math.atan2(o.x - g.me.x, o.z - g.me.z) });
      }
    }, 16);
  });
  await sleep(600);
  await shot('bell');
  await press('KeyF');
  check('the bell brings him', await until(() => !!window.game.foes.boss));
  check('he wakes', await until(() => window.game.foes.boss?.boss.awake, 25000));
  await sleep(1300);
  await shot('wake');

  // Photograph every kind of blow at the top of the wind-up and at the end of the cut.
  const seen = new Set(), places = [[0, 4.2], [0, 1.9], [0, -3], [2.5, -1.5], [0, 5.2], [-0.5, 2.8]];
  const look = async (ms) => {
    for (let t0 = Date.now(), i = 0; Date.now() - t0 < ms; i++) {
      if (i % 60 === 0) await stand(...places[(i / 60) % places.length]);
      const s = await p.evaluate(() => { const o = window.game.foes.boss; if (!o || o.act < 10) return null; const s = o.k.strikes[o.act - 10]; return { move: s.move, late: o.t > o.wind * 0.8 && o.t < o.wind, end: o.t > o.wind + s.cut * 0.7 }; });
      for (const when of ['late', 'end']) if (s?.[when] && !seen.has(s.move + when)) { seen.add(s.move + when); await shot(`${s.move}-${when}`); }
      await sleep(16);
    }
  };
  await look(28000);
  const phase1 = [...new Set([...seen].map((k) => k.replace(/late|end/, '')))];
  check('he has shown at least six different blows', phase1.length >= 6, phase1.join(' '));

  await stand(0, 8);
  await p.evaluate(() => { window.game.player.fighter.drum.push('fire', 'fire'); });
  check('the noose catches one who stands still', await until(() => window.game.player.fighter.act === 'hung', 45000));
  await until(() => window.game.player.fighter.t > 0.9 || window.game.player.fighter.act !== 'hung');
  await shot('hung');
  await p.evaluate(() => { const c = document.getElementById('view'); for (const [t, k] of [['pointermove', 0], ['pointerdown', 1], ['pointerup', 0]]) c.dispatchEvent(new PointerEvent(t, { pointerType: 'mouse', button: 0, buttons: k, clientX: 640, clientY: 200, bubbles: true })); });
  check('a round cuts the rope', await until(() => window.game.player.fighter.act !== 'hung', 1500));
  check('and he reels from the beam', await until(() => window.game.foes.boss.act === 1, 1500));
  await shot('cut');

  await stand(1.2, 2.2);
  await beat('legL', 34);
  check('the leg gives way', await until(() => window.game.foes.boss.act === 2, 3000));
  await sleep(1100);
  await shot('kneel');
  check('the head can be reached', await p.evaluate(() => window.game.foes.targets().some((o) => o.part === 'head')));
  await boss({ hp: 3900 });
  check('second phase', await until(() => window.game.foes.boss.boss.phase === 2, 12000));
  await beat('arm', 30);
  check('the arm drops the axe', await until(() => window.game.foes.boss.boss.broken.arm, 4000));
  await look(9000);
  await boss({ hp: 1650 });
  check('third phase', await until(() => window.game.foes.boss.boss.phase === 3, 12000));
  await sleep(2600);
  await shot('torn');
  await look(18000);
  check('the post strikes', [...seen].some((k) => k.startsWith('club')), [...seen].filter((k) => k.startsWith('club')).join(' '));
  await boss({ hp: 5 });
  await beat('legR', 1);
  check('he dies', await until(() => window.game.foes.boss?.dead, 5000));
  await sleep(1800);
  await shot('dying');
  await sleep(2400);
  await shot('dead');
  check('no errors in the console', !p.errors.length, [...new Set(p.errors)].slice(0, 5).join(' | '));
} catch (e) { console.log('FAIL', e.stack, [...new Set(p.errors)].slice(0, 5).join(' | ')); bad++; } finally { await b.close(); await server.stop?.(); }
process.exit(bad ? 1 : 0);
