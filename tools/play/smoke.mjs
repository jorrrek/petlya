// node tools/play/smoke.mjs [--build] [--touch]
// Starts its own server and two Chrome profiles, joins both, rides a little, checks they see each other.
// PLAY_ROOT picks the project to test, PLAY_DIR where profiles, saves and screenshots go.
import fs from 'node:fs';
import path from 'node:path';
import { WORK, build, launch, sleep, startServer } from './harness.mjs';

const touch = process.argv.includes('--touch');
const size = touch ? { width: 844, height: 390, dpr: 3, touch: true } : { width: 1280, height: 720 };
let failed = 0;
const check = (ok, what, extra = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${extra}`); if (!ok) failed++; };

if (process.argv.includes('--build')) build();
const saves = path.join(WORK, 'saves-smoke');
fs.rmSync(saves, { recursive: true, force: true });
const server = await startServer({ saves }), browsers = [];
try {
  const pages = [];
  for (const [profile, name, body] of [['smoke-a', 'Ада', 'f'], ['smoke-b', 'Борис', 'm']]) {
    const b = await launch({ profile });
    browsers.push(b);
    const page = await b.page(size);
    await page.join(server.url, { name, body });
    pages.push(page);
  }
  const [a, b] = pages;
  console.log('GPU:', await a.gpu());
  const seen = (p) => p.evaluate(() => [...window.game.crowd.values()].map((o) => ({ name: o.name, visible: o.hero.group.visible, x: o.hero.group.position.x, z: o.hero.group.position.z })));
  check((await seen(a))[0]?.name === 'Борис' && (await seen(b))[0]?.name === 'Ада', 'both see each other by name');
  const before = (await seen(b))[0];
  await a.keyDown('KeyW'); await sleep(700); await a.keyUp('KeyW'); await sleep(400);
  const after = (await seen(b))[0];
  check(before && after && before.z - after.z > 2, 'the other one sees movement', `dz=${before && (before.z - after.z).toFixed(2)}`);
  await a.tapKey('KeyH');
  await a.waitFor(`Math.hypot(game.me.x-game.steed.x, game.me.z-game.steed.z) < 3.4`);
  await a.tapKey('KeyF'); await sleep(900);
  check(await a.evaluate(() => window.game.mode) === 'riding', 'mounted after whistle');
  await a.keyDown('KeyD'); await sleep(1200);
  check(await b.evaluate(() => [...window.game.crowd.values()][0].sat === 1), 'the other one sees riding');
  await a.keyUp('KeyD');
  console.log('frames A:', JSON.stringify(await a.frames(2000)));
  await a.screenshot(path.join(WORK, 'out', `smoke-${touch ? 'touch' : 'desktop'}.jpg`));
  for (const [i, p] of pages.entries()) check(!p.errors.length, `no console errors (${i ? 'B' : 'A'})`, p.errors.join(' | '));
} finally {
  for (const b of browsers) await b.close();
  await server.stop();
}
console.log(failed ? `${failed} check(s) failed` : 'all checks passed', '- screenshots in', path.join(WORK, 'out'));
process.exit(failed ? 1 : 0);
