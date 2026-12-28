// The whole circle in the real game: kill, take, hold, open a stash, die, wake, dig the grave, visit the smith.
import { launch, sleep, startServer } from './harness.mjs';

process.env.PLAYGROUND = '1';
const server = await startServer({}), b = await launch({}), p = await b.page({ width: 1280, height: 720 });
let bad = 0;
const check = (name, ok, more = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, more); if (!ok) bad++; };
const until = async (test, ms = 5000) => { for (let t = 0; t < ms; t += 60) { const v = await p.evaluate(test); if (v) return v; await sleep(60); } return null; };
const go = (x, z) => p.evaluate((x, z) => { const g = window.game; g.net.send({ t: 'wake' }); Object.assign(g.me, { x, z, vx: 0, vz: 0 }); Object.assign(g.steed, { x: x + 25, z, v: 0 }); g.eye.jump(x, z); }, x, z);
const press = (code) => p.evaluate((code) => { for (const t of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(t, { code, bubbles: true })); }, code);
try {
  await p.join(server.url, { name: 'Ада', body: 'm' });
  await until(() => window.game?.loot.own);
  await go(60, 60);
  await sleep(300);
  await p.evaluate(() => window.game.net.send({ t: 'gift', type: 'axe', with: { el: 'fire', aura: 'embers', rules: [{ id: 'whirl', k: 1 }, { id: 'bones', k: 1 }], curse: null }, x: 61, z: 60 }));
  check('a find falls and its card shows', await until(() => !document.querySelector('.find').hidden));
  if (process.env.SHOT) await p.screenshot(`${process.env.SHOT}/find.jpg`);
  await press('KeyF');
  check('it goes from rust straight into the hand', await until(() => window.game.player.fighter.build.blade.type === 'axe'));
  await p.evaluate(() => window.game.net.send({ t: 'gift', type: 'knife', x: 60, z: 61 }));
  await until(() => !document.querySelector('.find').hidden);
  await press('KeyF');
  check('the second one goes into the bag', await until(() => window.game.loot.own.bag.length === 1));

  // Fight: strike at whatever stands nearest until nobody does.
  await p.evaluate(() => { const g = window.game; g.net.send({ t: 'summon', kind: 'dead', n: 3, x: g.me.x + 4, z: g.me.z, awake: true }); });
  await until(() => window.game.foes.targets().length);
  const won = await until(() => {
    const g = window.game, c = document.getElementById('view'), o = g.foes.targets().filter((t) => Math.hypot(t.x - g.me.x, t.z - g.me.z) < 16).sort((a, b) => Math.hypot(a.x - g.me.x, a.z - g.me.z) - Math.hypot(b.x - g.me.x, b.z - g.me.z))[0];
    g.player.fighter.hp = 100; g.player.fighter.scar = 0;
    if (!o) return true;
    Object.assign(g.me, { x: o.x - 1.2, z: o.z });
    const ev = (type, down) => c.dispatchEvent(new PointerEvent(type, { pointerType: 'mouse', button: 0, buttons: down ? 1 : 0, clientX: innerWidth / 2 + 200, clientY: innerHeight / 2, bubbles: true }));
    ev('pointermove', 0); ev('pointerdown', 1); ev('pointerup', 0);
    return false;
  }, 40000);
  check('three dead men fall to the axe', won);
  check('goods jump into the pocket', await until(() => Object.values(window.game.loot.own.goods).some((n) => n > 0) || !window.game.loot.things));

  await go(75.5, -9.4);
  await sleep(400);
  await press('KeyF');
  check('a stash opens', await until(() => window.game.loot.opened.has('spur')));
  await sleep(900);
  if (process.env.SHOT) await p.screenshot(`${process.env.SHOT}/stash.jpg`);

  const before = await p.evaluate(() => ({ ...window.game.loot.own.goods }));
  await p.evaluate(() => { const g = window.game; g.player.fighter.mercy = g.player.fighter.safe = 0; g.player.fighter.hp = 1; g.player.danger.bullets.length = 0; g.net.send({ t: 'summon', kind: 'brute', n: 1, x: g.me.x + 2, z: g.me.z + 2, awake: true }); });
  check('one dies', await until(() => window.game.player.fighter.act === 'down', 15000));
  await until(() => document.querySelector('.death button:not([disabled])'), 9000);
  if (process.env.SHOT) await p.screenshot(`${process.env.SHOT}/death.jpg`);
  await p.evaluate(() => document.querySelector('.death button').click());
  check('and wakes in the town', await until(() => window.game.player.fighter.act !== 'down' && window.game.me.z > 150, 6000));
  const grave = await until(() => [...window.game.loot.graves.values()].find((g) => g.own));
  check('the grave holds half of the goods', grave && (await p.evaluate(() => Object.values(window.game.loot.own.goods).reduce((a, b) => a + b))) < Object.values(before).reduce((a, b) => a + b), JSON.stringify(before));
  if (grave) {
    await go(grave.x + 1.5, grave.z);
    await sleep(500);
    await press('KeyF');
    check('dug up again', await until(() => !window.game.loot.graves.size));
  }
  await p.evaluate(() => Object.assign(window.game.loot.own.goods, {}));
  await go(13.4, 172);
  await sleep(500);
  await press('KeyF');
  check('the smith opens the bag', await until(() => window.game.loot.bag.isOpen));
  await sleep(600);
  if (process.env.SHOT) await p.screenshot(`${process.env.SHOT}/smith.jpg`);
  check('no errors in the console', !p.errors.length, [...new Set(p.errors)].slice(0, 5).join(' | '));
} catch (e) { check('the run itself', false, e.stack); } finally { await b.close(); await server.stop(); }
process.exitCode = bad ? 1 : 0;
