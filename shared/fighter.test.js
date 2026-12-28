import test from 'node:test';
import assert from 'node:assert/strict';
import { BLADES, GUNS, HEAL, hitPower } from './arsenal.js';
import { dress, newFighter, stepFighter, takeBlow, ceiling } from './fighter.js';
import { newFoot, FOOT } from './move.js';
import { collide, rng } from './world.js';

const tap = { attack: true }, hold = { held: true }, roll = { roll: true };
const build = (type, gun = 'revolver') => ({ blade: { type, el: 'storm', power: 1 }, gun: { type: gun, power: 1 } });
const body = id => ({ id, x: 125, z: -84, face: Math.PI, r: 0.4 });

function hero(type = 'sabre', count = 0) {
  const f = newFighter(build(type)), me = newFoot(125,-85);
  const targets = Array.from({ length: count }, (_,i) => body(i));
  const events = [], by = name => events.filter(e => e.name === name);
  const emit = (name, data) => events.push({ name, ...data });
  function run(n = 1, press = {}) {
    const input = { x: 0, z: 0, ...press };
    for (let i = 0; i < n; i++) {
      stepFighter(f, me, input, targets, 1/60, emit);
      input.attack = input.roll = input.swap = input.heal = false;
    }
  }
  function until(done, input) {
    for (let i = 0; i < 180 && !done(); i++) run(1, input);
    assert.ok(done(), 'timed out in ' + f.act + ' at ' + f.t);
  }
  const blow = (push = 0, dmg = 30) => takeBlow(f, me, { dmg, scar: 5, push, dx: 1, dz: 0 }, emit);
  return { f, me, by, run, until, blow };
}

for (const [type, w] of Object.entries(BLADES)) {
  for (const early of [0,12]) test(type + ' chain wraps, press ' + early + ' frames early', () => {
    const { f, run, by } = hero(type);
    run(1, tap);
    for (const [i,s] of w.chain.entries()) {
      assert.equal(f.swing.step, i);
      assert.equal(by('swing')[i].move, s.move);
      const gate = Math.ceil(60 * (s.wind + s.cut + s.next) - 1e-8);
      run(gate - early - 1);
      run(early + 1, tap);
      assert.equal(by('swing').length, i+1);
      run();
      if (by('swing').length === i+1) run();
      assert.equal(by('swing').length, i+2);
      assert.equal(f.swing.step, (i+1) % w.chain.length);
      assert.equal(f.t, 0);
    }
  });

  test(type + ' keeps chain across roll and loses it after a pause', () => {
    const { run, f, until } = hero(type);
    run(1, tap);
    until(() => f.chain === 1);
    run(30, roll);
    run(1, tap);
    assert.equal(f.swing.step, 1);
    run(130);
    run(1, tap);
    assert.equal(f.swing.step, 0);
  });

  test(type + ' grows stronger with hold and doubles load up to three', () => {
    const damage = [30, 50].map(frames => {
      const { run, f, by } = hero(type, 1);
      run(2, { ...tap, ...hold });
      assert.equal(f.act, 'swing');
      run(frames-2, hold);
      assert.equal(f.act, 'charge');
      assert.equal(by('hit').length, 0);
      run(60);
      assert.equal(by('swing')[1].heavy, true);
      assert.equal(f.drum.length, Math.min(3, 2*w.load));
      return hitPower(f.build, by('hit')[0].hit).dmg;
    });
    assert.ok(damage[1] > damage[0]);
  });

  test(type + ' hits each body once, loads only on hit and respects both limits', () => {
    const miss = hero(type);
    miss.run(95, tap);
    assert.equal(miss.f.drum.length + miss.f.part, 0);
    const single = hero(type, 1);
    single.run(95, tap);
    assert.equal(single.f.drum.length + single.f.part, w.load);
    const { run, f, by } = hero(type, 9);
    run(95, tap);
    assert.equal(by('hit').length, 9);
    assert.equal(new Set(by('hit').map(e => e.foe.id)).size, 9);
    assert.deepEqual(f.drum, Array(3).fill('hot'));
    f.drum.push('hot','hot');
    run(95, tap);
    assert.equal(f.drum.length, GUNS.revolver.room);
    assert.deepEqual(f.drum, Array(GUNS.revolver.room).fill('hot'));
  });
}

test('changing guns keeps only the rounds that fit', () => {
  const f = newFighter(build('sabre'));
  dress(f, build('sabre', 'pistols'));
  assert.deepEqual(f.drum, []);
  f.drum.push('hot', 'hot', 'hot');
  dress(f, build('sabre', 'sawnoff'));
  assert.equal(f.drum.length, 2);
  dress(f, build('sabre'));
  assert.equal(f.drum.length, 2);
});

test('knife loads on the second separate hit', () => {
  const { f, run } = hero('knife',1);
  run(30,tap);
  assert.deepEqual(f.drum, []);
  run(30,tap);
  assert.deepEqual(f.drum, ['hot']);
});

test('holding the sabre pauses at the top before charge', () => {
  const { run, f, by } = hero('sabre',1);
  run(12, { ...tap, ...hold });
  assert.ok(f.t >= f.swing.wind && !f.swing.struck);
  assert.equal(f.act, 'swing');
  run(2, hold);
  assert.equal(f.act, 'charge');
  assert.equal(by('hit').length, 0);
});

test('walking only cancels the second half of sabre recovery', () => {
  const { run, f } = hero();
  run(25, { ...tap, x: 1 });
  assert.equal(f.act, 'swing');
  run(3, { x: 1 });
  assert.equal(f.act, null);
  const idle = hero();
  idle.run(28,tap);
  assert.equal(idle.f.act, 'swing');
});

for (const [act, frames, input] of [
  ['wind',4,tap], ['recovery',18,tap], ['charge',24,{ ...tap,...hold }],
  ['heal',12,{ heal:true }], ['swap',2,{ swap:true }], ['raise',2,tap],
  ['aim',18,{ ...tap,...hold }], ['shot',10,tap],
]) test('roll cancels ' + act, () => {
  const { run, me, f } = hero();
  if (act === 'heal') { f.hp = 30; f.calm = 0; }
  if (['raise','aim','shot'].includes(act)) { f.hand = 'gun'; f.drum.push('hot'); }
  run(frames,input);
  assert.equal(f.act, ['wind','recovery'].includes(act) ? 'swing' : act);
  run(1,roll);
  assert.ok(me.roll > 0);
  assert.equal(f.act, null);
});

test('roll waits through the cut and starts on the first legal frame', () => {
  const { run, me } = hero();
  run(11,tap);
  run(4,roll);
  assert.equal(me.roll,0);
  run();
  assert.ok(me.roll > 0);
});

test('roll clears hit stop immediately, even during the cut', () => {
  const { run, until, f, me } = hero('sabre',1);
  run(1,tap);
  until(() => f.stop > 0);
  run(1,roll);
  assert.equal(f.stop,0);
  until(() => me.roll > 0);
  assert.ok(f.rolled === 0);
});

test('early dodge refunds breath and sharpens only the next shot', () => {
  for (const frames of [8,9]) {
    const { run, f, blow, by } = hero();
    f.hand = 'gun';
    f.drum.push('hot','hot');
    run(1+frames,roll);
    assert.equal(blow(),'dodged');
    assert.equal(f.breath === 2, frames === 8);
    run(22);
    run(40,tap);
    run(40,tap);
    assert.deepEqual(by('shot').map(s => s.aimed), [frames === 8,false]);
  }
});

test('safe for 0.26 seconds, exposed for the rest of the roll', () => {
  const { run, blow } = hero();
  run(16,roll);
  assert.equal(blow(),'dodged');
  run();
  assert.equal(blow(),'hurt');
});

test('third consecutive roll is shorter, stumbles, protects half as long, then breath recovers', () => {
  const { run, me, f, by } = hero();
  run(39,roll);
  const first = me.z + 85;
  run(39,roll);
  const z = me.z;
  run(1,roll);
  assert.equal(f.safe,0.13);
  run(26);
  assert.ok(me.z > z && me.z-z < first && me.rest > FOOT.roll.rest);
  run(240);
  assert.equal(f.breath,2);
  run(1,roll);
  assert.deepEqual(by('roll').map(r => r.tired), [false,false,true,false]);
});

test('light blow leaves the swing running, heals after four calm seconds to scar ceiling', () => {
  const { f, run, blow, by } = hero('sabre',1);
  run(3,tap);
  assert.equal(blow(),'hurt');
  assert.equal(f.act,'swing');
  run(237);
  assert.equal(by('hit').length,1);
  assert.equal(f.hp,70);
  run(12);
  assert.ok(f.hp > 70);
  run(180);
  assert.equal(f.hp,95);
  assert.equal(ceiling(f),95);
});

test('push throws, interrupts and protects for 0.8 seconds', () => {
  const { f, me, blow, run } = hero();
  run(1,tap);
  blow(3);
  assert.equal(f.act,'hurt');
  run(47);
  assert.ok(me.x > 127);
  assert.equal(blow(),'safe');
  run(2);
  assert.equal(blow(),'hurt');
});

test('down blocks all combat actions, damage and recovery', () => {
  const { f, run, blow, by } = hero();
  assert.equal(blow(0,100),'down');
  for (let i=0; i<360; i++) run(1,{ ...tap, ...roll, swap:true, heal:true, held:true });
  assert.equal(blow(),'safe');
  assert.equal(f.act,'down');
  assert.equal(f.hp,0);
  for (const name of ['swing','roll','swap','heal','shot']) assert.equal(by(name).length,0);
});

test('heal applies at 1.45 seconds, caps at scar, interrupted heal gives nothing', () => {
  for (const interrupt of [false,true]) {
    const { run, f, blow } = hero();
    blow();
    run(87,{ heal:true });
    assert.equal(f.hp,70);
    if (interrupt) blow(2);
    run(3);
    assert.equal(f.hp,interrupt ? 40 : 95);
    assert.equal(f.heals,HEAL.count - Number(!interrupt));
  }
});

for (const type in BLADES) for (const gun in GUNS) test(type + '/' + gun + ' random input, 200 seeds x 20 seconds', () => {
  for (let seed=1; seed<=200; seed++) {
    const r = rng(seed), me = newFoot(125,-85), f = newFighter(build(type,gun));
    const targets = [body(1),body(2)], input = {}, check = (name,e) => {
      if (name === 'hit') assert.ok(Number.isFinite(hitPower(f.build,e.hit).dmg));
    };
    let held = 0;
    for (let i=0; i<1200; i++) {
      if (i%18 === 0) {
        const a = r()*6.28;
        input.x = Math.sin(a);
        input.z = Math.cos(a);
        targets[0].x = me.x + input.x;
        targets[0].z = me.z + input.z;
      }
      input.attack = held <= 0 && r()<0.09;
      if (input.attack) held = Math.floor(r()**3*72);
      input.held = held-- > 0;
      input.roll = r()<0.017;
      input.swap = r()<0.025;
      input.heal = r()<0.005;
      stepFighter(f,me,input,targets,1/60,check);
      if (r()<0.005) takeBlow(f,me,{ dmg:9, scar:3, push:r()<0.3 ? 2 : 0, dx:1,dz:0 },check);
      const p = { x:me.x,z:me.z };
      collide(p,FOOT.radius-1e-6);
      if (!(f.hp >= 0 && f.hp <= ceiling(f) && f.drum.length >= 0 && f.drum.length <= f.traits.drum &&
        Number.isFinite(me.x+me.z+me.vx+me.vz+me.face+f.t+f.stop+f.breath+f.part+(f.power??0)) &&
        p.x === me.x && p.z === me.z)) assert.fail(`seed ${seed} frame ${i} at ${me.x},${me.z}`);
    }
  }
});

test('releasing the raised knife before charge must still cut', () => {
  const { run,by } = hero('knife',1);
  run(10,{ ...tap,...hold });
  run(40);
  assert.equal(by('hit').length,1);
});

test('a second close dodge also refunds breath', () => {
  const { run,blow,f } = hero();
  for (let i=0; i<2; i++) {
    run(1,roll);
    assert.equal(blow(),'dodged');
    assert.equal(f.breath,2);
    run(38);
  }
});

test('roll starts on the same frame as the press during frozen recovery', () => {
  const { run,f,me } = hero();
  run(16,tap);
  assert.ok(f.t >= f.swing.wind + f.swing.cut);
  f.stop = 0.1;
  run(1,roll);
  assert.equal(f.stop,0);
  assert.ok(me.roll > 0);
});

test('a roll buffered during a landed cut preserves its chain step', () => {
  const { run,until,f,by } = hero('sabre',1);
  run(1,tap);
  until(() => by('hit').length === 1);
  run(34,roll);
  assert.equal(by('roll').length,1);
  run(1,tap);
  assert.equal(f.swing.step,1);
});
